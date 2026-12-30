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
end
