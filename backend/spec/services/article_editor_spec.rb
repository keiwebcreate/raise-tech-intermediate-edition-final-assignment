require "rails_helper"

RSpec.describe "ArticleEditor" do
  include ArticleHelpers
  include_context "記事の確定と後始末（PR A）"
  let(:user) { create(:user) }
  let(:article) do
    published_article(user: user, post_attributes: { book: create(:book), created_at: 1.day.ago },
                      header_image_key: "articles/2026/12/header.webp",
                      blocks: [ paragraph("#前"), image_block("articles/2026/12/body.webp") ])
  end

  def edit(**attributes)
    ArticleEditor.call(user: user, post_id: article.post_id, attributes: attributes)
  end

  it "送った題名だけを変更し、created_at・本文・画像・本を保つ" do
    before = article.post.attributes
    blocks = article.blocks.deep_dup
    expect(TemporaryImage).not_to receive(:copy)
    result = edit(title: "変更後")
    expect(result.reload.created_at).to eq(before.fetch("created_at"))
    expect(result.book_id).to eq(before.fetch("book_id"))
    expect(result.edited_at).to be_present
    expect(result.article).to have_attributes(title: "変更後", blocks: blocks, header_image_key: article.header_image_key)
    expect(scheduled_s3_keys).to be_empty
  end

  it "同じ内容や省略だけなら edited_at は変わらない" do
    article
    [ {}, { title: " 記事の題名 " }, { blocks: article.blocks }, { header_image_key: article.header_image_key } ].each do |attributes|
      expect(edit(**attributes).reload.edited_at).to be_nil
    end
    changed_at = edit(title: "変更").edited_at
    expect(edit(title: "変更").edited_at).to eq(changed_at)
  end

  it "本の付け替え・null で外すと edited_at が入り、移動用の項目は読まない" do
    book = create(:book)
    original_group = article.post.group_id
    result = edit(book_id: book.id, group_id: 0, draft_id: 0, request_key: "bad")
    expect(result).to have_attributes(book_id: book.id, group_id: original_group)
    expect(result.edited_at).to be_present
    expect(edit(book_id: nil).reload.book_id).to be_nil
  end

  it "外した画像だけを消す予約に入れ、残す画像は写さない" do
    old_header = article.header_image_key
    kept = article.blocks.last
    expect(TemporaryImage).not_to receive(:copy)
    result = edit(header_image_key: nil, blocks: [ paragraph("変更"), kept ])
    expect(result.article.image_keys).to eq([ kept.fetch("imageKey") ])
    expect(scheduled_s3_keys).to eq([ old_header ])
  end

  it "グループを抜けた本人も編集できる" do
    group = create(:group, :approval)
    article.post.update!(group: group)
    membership = create(:group_membership, group: group, user: user)
    membership.destroy!
    expect(edit(title: "脱退後").article.title).to eq("脱退後")
  end

  it "コピー中に削除されたら404で、新しく写した分を消す予約" do
    post_id = article.post_id
    allow(MediaStorage).to receive(:copy) { Post.where(id: post_id).delete_all }
    copied = []
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap { |key| copied << key }
    end
    expect_api_error("POST_NOT_FOUND") { edit(header_image_key: tmp_image_key(user)) }
    expect(copied.size).to eq(1)
    expect(scheduled_s3_keys).to eq(copied)
    expect(Post.exists?(post_id)).to be(false)
  end

  %i[title blocks].each do |field|
    it "#{field} の明示した null は422で変更しない" do
      original = article.attributes
      message = field == :title ? "題名を入力してください" : "本文を入力してください"
      expect(validation_errors { edit(**{ field => nil }) }).to eq([ field_error(field.to_s, message) ])
      expect(article.reload.attributes).to eq(original)
    end
  end

  it "他人・ふつうの投稿・存在しないIDは404。本の404は入力の422より先" do
    [ published_article.post_id, create(:post, user: user).id, 0 ].each do |id|
      expect_api_error("POST_NOT_FOUND") { ArticleEditor.call(user: user, post_id: id, attributes: { title: "" }) }
    end
    expect_api_error("BOOK_NOT_FOUND") { edit(book_id: 0, title: "") }
  end

  it "本文を変えたときだけハッシュタグを記録し直す" do
    article
    expect(HashtagRecorder).not_to receive(:call)
    edit(title: "変更")
  end

  it "本文変更で以前のハッシュタグを外し、新しいものを記録" do
    article
    Post.transaction { HashtagRecorder.call(post: article.post, text: "#前") }
    edit(blocks: [ paragraph("#後") ])
    expect(PostHashtag.where(post_id: article.post_id).joins(:hashtag).pluck("hashtags.name")).to eq([ "後" ])
  end

  it "ハッシュタグ更新の失敗は記事・投稿・削除予約を戻し、新規コピーだけ消す" do
    original = article.attributes
    allow(HashtagRecorder).to receive(:call).and_raise("タグ失敗")
    expect { edit(header_image_key: tmp_image_key(user), blocks: [ paragraph("変更") ]) }
      .to raise_error(RuntimeError, "タグ失敗")
    expect(article.reload.attributes).to eq(original)
    expect(article.post.reload.edited_at).to be_nil
    expect(scheduled_s3_keys).to eq(s3_copies.map { |request| request[:params][:key] })
    expect(scheduled_s3_keys.size).to eq(1)
  end

  it "別の接続が変えた未送信の画像を、query cache の古い値で戻さない" do
    article
    allow(ArticleImages).to receive(:new).and_wrap_original do |original, **kwargs|
      original.call(**kwargs).tap do
        Thread.new do
          ActiveRecord::Base.connection_pool.with_connection do
            Article.where(id: article.id).update_all(header_image_key: "articles/2026/12/other-tab.webp")
          end
        end.value
      end
    end
    Post.cache do
      result = edit(title: "題名だけ")
      expect(result.article).to have_attributes(title: "題名だけ", header_image_key: "articles/2026/12/other-tab.webp")
    end
    expect(article.reload.header_image_key).to eq("articles/2026/12/other-tab.webp")
    expect(scheduled_s3_keys).to be_empty
  end
end
