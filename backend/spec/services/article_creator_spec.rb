require "rails_helper"

RSpec.describe "ArticleCreator" do
  include ArticleHelpers
  include_context "記事の確定と後始末（PR A）"
  let(:user) { create(:user) }

  def submit(**attributes)
    ArticleCreator.call(user: user, attributes: article_attributes(**attributes))
  end

  it "Post と Article を1行ずつ、同じ created_at で作る" do
    result = nil
    expect { result = submit }.to change(Post, :count).by(1).and change { Article.count }.by(1)
    expect(result.reload).to have_attributes(post_type: "article", content: nil, edited_at: nil)
    expect(result.article).to have_attributes(title: "題名", blocks: [ paragraph ], created_at: result.created_at)
    expect(result.media).to be_empty
    expect(result.event).to be_nil
  end

  it "本とグループを付け、画像はトランザクション外の当月へ写す" do
    group = create(:group, owner: user)
    book = create(:book)
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      expect(ActiveRecord::Base.connection.open_transactions).to eq(0)
      expect(kwargs.fetch(:directory)).to eq("articles/#{Time.current.strftime('%Y/%m')}")
      original.call(*args, **kwargs)
    end
    result = submit(group_id: group.id, book_id: book.id, header_image_key: tmp_image_key(user))
    expect(result).to have_attributes(group_id: group.id, book_id: book.id)
    expect(result.article.header_image_key).to match(%r{\Aarticles/})
  end

  it "題名や本文に誤りがあれば S3 を呼ばず何も作らない" do
    expect(TemporaryImage).not_to receive(:copy)
    expect(validation_errors { submit(title: "", blocks: [], header_image_key: tmp_image_key(user)) })
      .to eq([ field_error("title", "題名を入力してください"), field_error("blocks", "本文を入力してください") ])
    expect([ Post.count, Article.count ]).to eq([ 0, 0 ])
  end

  [ [ { request_key: "x", draft_id: 1, book_id: 0, group_id: 0 }, "BAD_REQUEST" ],
    [ { draft_id: 1, book_id: 0, group_id: 0 }, "DRAFT_NOT_FOUND" ],
    [ { book_id: 0, group_id: 0 }, "BOOK_NOT_FOUND" ],
    [ { group_id: 0, title: "" }, "NOT_GROUP_MEMBER" ] ].each do |attributes, code|
    it "誤りの順 #{code}" do
      expect(TemporaryImage).not_to receive(:copy)
      expect_api_error(code) { submit(**attributes) }
      expect(Post.count).to eq(0)
    end
  end

  it "グループを確かめたあとに抜けると409、行は残らず写した画像だけ削除予約" do
    group = create(:group)
    membership = create(:group_membership, group: group, user: user)
    allow(PostInput).to receive(:find_group).and_wrap_original do |original, *args|
      original.call(*args).tap { membership.destroy! }
    end
    expect_api_error("NOT_GROUP_MEMBER") { submit(group_id: group.id, header_image_key: tmp_image_key(user)) }
    expect([ Post.count, Article.count ]).to eq([ 0, 0 ])
    expect(s3_copies.size).to eq(1)
    expect(scheduled_s3_keys).to eq(s3_copies.map { |request| request[:params][:key] })
  end

  it "ハッシュタグは段落・引用・項目だけを最後に記録" do
    blocks = [ { "type" => "heading", "text" => "#見出し" }, paragraph("#段落"),
               { "type" => "quote", "text" => "#引用" }, { "type" => "list", "items" => [ "#項目" ] },
               image_block(tmp_image_key(user), "#説明") ]
    allow(HashtagRecorder).to receive(:call).and_wrap_original do |original, **args|
      expect(args.fetch(:post)).to be_persisted
      expect(args.fetch(:post).article).to be_persisted
      expect(args.fetch(:text)).to eq("#段落\n#引用\n#項目")
      original.call(**args)
    end
    result = submit(title: "#題名", blocks: blocks)
    expect(PostHashtag.where(post_id: result.id).joins(:hashtag).pluck("hashtags.name"))
      .to contain_exactly("段落", "引用", "項目")
  end

  it "ハッシュタグの失敗で全部戻り、写した画像は消す予約" do
    allow(HashtagRecorder).to receive(:call).and_raise(ActiveRecord::Deadlocked)
    expect { submit(header_image_key: tmp_image_key(user)) }.to raise_error(ActiveRecord::Deadlocked)
    expect([ Post.count, Article.count, PostHashtag.count ]).to eq([ 0, 0, 0 ])
    expect(scheduled_s3_keys).to eq(s3_copies.map { |request| request[:params][:key] })
    expect(scheduled_s3_keys.size).to eq(1)
  end

  it "同じ requestKey は内容・draftId・本・グループより先で、画像とタグも増えない" do
    first = submit(request_key: "a" * 32, blocks: [ paragraph("#最初") ], header_image_key: tmp_image_key(user))
    expect(TemporaryImage).not_to receive(:copy)
    result = submit(request_key: "a" * 32, title: "", blocks: [], draft_id: 9, book_id: 0, group_id: 0)
    expect(result.id).to eq(first.id)
    expect([ Post.count, Article.count, PostHashtag.count, s3_copies.size ]).to eq([ 1, 1, 1, 1 ])
  end

  it "同じ番号でも本人の投稿だけを再利用する" do
    other = create(:post, request_key: "a" * 32)
    expect(submit(request_key: "a" * 32).id).not_to eq(other.id)
  end

  [ false, true ].each do |with_draft|
    it "画像コピー中に本人が退会したら外部キー違反を401にし、行もコピーも残さない（下書き#{with_draft ? 'あり' : 'なし'}）" do
      draft = create(:article_draft, user: user) if with_draft
      allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
        original.call(*args, **kwargs).tap do
          on_another_connection { AccountDeletionService.call(user: user) }
        end
      end

      User.cache do
        expect(User.exists?(user.id)).to be(true)
        expect { submit(draft_id: draft&.id, header_image_key: tmp_image_key(user)) }.to raise_error(ApiError) do |error|
          expect(error.status).to eq(:unauthorized)
          expect(error.code).to eq("UNAUTHENTICATED")
          expect(error.cause).to be_a(ActiveRecord::InvalidForeignKey)
        end
      end

      expect_user_gone(user.id)
      expect([ Post.count, Article.count, ArticleDraft.count ]).to eq([ 0, 0, 0 ])
      expect(s3_copies.size).to eq(1)
      expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
    end
  end

  it "本人が残る別原因の外部キー違反は401に変えず、コピーを削除予約する" do
    book = create(:book)
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap { on_another_connection { Book.where(id: book.id).delete_all } }
    end
    expect { submit(book_id: book.id, header_image_key: tmp_image_key(user)) }
      .to raise_error(ActiveRecord::InvalidForeignKey)
    expect(User.exists?(user.id)).to be(true)
    expect([ Post.count, Article.count ]).to eq([ 0, 0 ])
    expect(s3_copies.size).to eq(1)
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
  end
end

RSpec.describe "ArticleCreator 下書きからの公開（PR B）" do
  include ArticleDraftHelpers
  include_context "記事の確定と後始末（PR A）"
  let(:user) { create(:user) }

  def publish(draft, **attributes)
    ArticleCreator.call(user: user, attributes: article_attributes(draft_id: draft.id, **attributes))
  end

  it "送った内容で公開して下書きを消し、使わなかった画像も全て1回ずつ削除予約" do
    draft = draft_with_images(user: user, group: create(:group), book: create(:book), created_at: 1.day.ago)
    old_keys = draft.image_keys
    result = publish(draft, title: "新しい題名", blocks: [ paragraph("#公開"), image_block(old_keys.last) ])
    expect(result).to have_attributes(group_id: nil, book_id: nil)
    expect(result.article).to have_attributes(title: "新しい題名", header_image_key: nil)
    expect(result.article.blocks.first).to eq(paragraph("#公開"))
    expect(result.article.image_keys.size).to eq(1)
    expect(result.article.image_keys).to all(start_with("articles/#{Time.current.strftime('%Y/%m')}/"))
    expect(ArticleDraft.exists?(draft.id)).to be(false)
    expect(s3_copies.map { |copy| copy[:params][:copy_source] }).to all(end_with(old_keys.last))
    expect(scheduled_s3_keys).to contain_exactly(*old_keys)
    expect(result.created_at).to be > draft.created_at
    expect(PostHashtag.where(post_id: result.id).joins(:hashtag).pluck("hashtags.name")).to eq([ "公開" ])
  end

  it "下書きの見出し画像と文中の画像も正式な置き場へ全部写す" do
    draft = draft_with_images(user: user)
    result = publish(draft, header_image_key: draft.header_image_key, blocks: draft.blocks)
    expect(result.article.image_keys.size).to eq(2)
    expect(result.article.image_keys).to all(start_with("articles/"))
    expect(result.article.image_keys & draft.image_keys).to be_empty
    expect(s3_copies.size).to eq(2)
    expect(scheduled_s3_keys).to contain_exactly(*draft.image_keys)
  end

  it "ロック前に別タブで増えた画像も、ロック後のキーで集めて消す" do
    draft = draft_with_images(user: user)
    old_keys = draft.image_keys
    added = draft_key(user, "added")
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap do
        on_another_connection { ArticleDraft.where(id: draft.id).update_all(blocks: [ paragraph, image_block(added) ]) }
      end
    end
    result = Post.cache { publish(draft, header_image_key: draft.header_image_key) }
    expect(ArticleDraft.exists?(draft.id)).to be(false)
    expect(scheduled_s3_keys).to contain_exactly(old_keys.first, added)
    expect(scheduled_s3_keys).not_to include(result.article.header_image_key)
  end

  it "draftId なしで自分の下書きのキーを指しても422" do
    draft = draft_with_images(user: user)
    expect(validation_errors do
      ArticleCreator.call(user: user, attributes: article_attributes(header_image_key: draft.header_image_key))
    end).to eq([ field_error("headerImageKey", missing_image_message) ])
    expect(s3_copies).to be_empty
    expect(ArticleDraft.exists?(draft.id)).to be(true)
  end

  it "別の下書きの画像は draftId があっても使えない" do
    draft = create(:article_draft, user: user)
    other = draft_with_images(user: user)
    expect(validation_errors { publish(draft, header_image_key: other.header_image_key) })
      .to eq([ field_error("headerImageKey", missing_image_message) ])
    expect(scheduled_s3_keys).to be_empty
  end

  [ "1", "1abc", 1.0, true, [], {} ].each do |id|
    it "整数でない draftId #{id.inspect} は404" do
      create(:article_draft, user: user)
      expect_api_error("DRAFT_NOT_FOUND") do
        ArticleCreator.call(user: user, attributes: article_attributes(draft_id: id))
      end
      expect(Post.count).to eq(0)
    end
  end

  it "ない・他人の draftId は本や入力より先に404で、下書きは残る" do
    draft = draft_with_images(user: create(:user))
    [ draft.id, 0 ].each do |id|
      expect_api_error("DRAFT_NOT_FOUND") do
        ArticleCreator.call(user: user, attributes: article_attributes(draft_id: id, book_id: 0, title: ""))
      end
    end
    expect(ArticleDraft.exists?(draft.id)).to be(true)
    expect(s3_copies).to be_empty
    expect(scheduled_s3_keys).to be_empty
  end

  %i[title blocks].each do |field|
    it "送らない #{field} は下書きから補わず422" do
      draft = draft_with_images(user: user)
      attributes = article_attributes(draft_id: draft.id).except(field)
      message = field == :title ? "題名を入力してください" : "本文を入力してください"
      expect(validation_errors { ArticleCreator.call(user: user, attributes: attributes) })
        .to eq([ field_error(field.to_s, message) ])
      expect(ArticleDraft.exists?(draft.id)).to be(true)
      expect(scheduled_s3_keys).to be_empty
    end
  end

  it "公開の失敗なら下書きと旧画像は残り、コピーだけ消す" do
    draft = draft_with_images(user: user)
    before = draft.attributes
    allow(HashtagRecorder).to receive(:call).and_raise("記録失敗")
    expect { publish(draft, header_image_key: draft.header_image_key) }.to raise_error(RuntimeError, "記録失敗")
    expect(draft.reload.attributes).to eq(before)
    expect([ Post.count, Article.count, PostHashtag.count ]).to eq([ 0, 0, 0 ])
    expect(s3_copies.size).to eq(1)
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
  end

  it "コピー後に下書きが消えたら404で投稿も記事も戻し、コピーだけ消す" do
    draft = draft_with_images(user: user)
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap { ArticleDraft.where(id: draft.id).delete_all }
    end
    expect_api_error("DRAFT_NOT_FOUND") { publish(draft, header_image_key: draft.header_image_key) }
    expect([ Post.count, Article.count ]).to eq([ 0, 0 ])
    expect(s3_copies.size).to eq(1)
    expect(scheduled_s3_keys).to contain_exactly(*s3_copies.map { |copy| copy[:params][:key] })
  end

  it "同じ requestKey の送り直しは下書き消去後も内容と画像を確かめず同じ記事" do
    draft = draft_with_images(user: user)
    first = publish(draft, request_key: "a" * 32, header_image_key: draft.header_image_key)
    expect(TemporaryImage).not_to receive(:copy)
    result = publish(draft, request_key: "a" * 32, title: "", blocks: [], book_id: 0, group_id: 0)
    expect(result.id).to eq(first.id)
    expect([ Post.count, Article.count ]).to eq([ 1, 1 ])
    expect(scheduled_s3_keys).to contain_exactly(*draft.image_keys)
  end

  [ :before_draft, :before_copy ].each do |point|
    [ true, false ].each do |with_key|
      it "#{point} で先行の公開が完了：番号#{with_key ? 'ありは同じ記事' : 'なしは元のエラー'}（キャッシュあり）" do
        draft = draft_with_images(user: user)
        key = with_key ? "b" * 32 : nil
        attributes = article_attributes(draft_id: draft.id, header_image_key: draft.header_image_key, request_key: key)
        first = nil
        entered = false
        if point == :before_draft
          allow(PostInput).to receive(:find_sent).and_wrap_original do |original, *args|
            original.call(*args).tap do
              unless entered
                entered = true
                first = on_another_connection { ArticleCreator.call(user: user, attributes: attributes) }
              end
            end
          end
        else
          allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
            if entered
              original.call(*args, **kwargs)
            else
              entered = true
              first = on_another_connection { ArticleCreator.call(user: user, attributes: attributes) }
              raise MediaStorage::NotFound
            end
          end
        end
        Post.cache do
          if with_key
            result = ArticleCreator.call(user: user, attributes: attributes)
            expect(result.id).to eq(first.id)
          else
            expect_api_error(point == :before_draft ? "DRAFT_NOT_FOUND" : "VALIDATION_ERROR") do
              ArticleCreator.call(user: user, attributes: attributes)
            end
          end
        end
        expect(entered).to be(true)
        expect(first).to be_a(Post)
        expect([ Post.count, Article.count ]).to eq([ 1, 1 ])
        expect(ArticleDraft.exists?(draft.id)).to be(false)
        expect(scheduled_s3_keys).to contain_exactly(*draft.image_keys)
      end
    end
  end
end
