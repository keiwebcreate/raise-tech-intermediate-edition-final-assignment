require "rails_helper"

RSpec.describe "記事の公開 API", type: :request do
  include ArticleHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  def submit(**attributes)
    post "/api/articles", params: { title: "題名", blocks: [ paragraph ], **attributes }, as: :json
  end

  def expect_error(status, code, message, errors = [])
    expect(response).to have_http_status(status)
    expect(response.parsed_body).to eq("code" => code, "message" => message, "errors" => errors)
  end

  [ false, true ].each do |from_draft|
    it "101種類のタグは公開せず、画像・タグ・下書きを保つ（下書き #{from_draft}）", openapi: false do
      draft = create(:article_draft, user: user) if from_draft
      original_draft = draft&.attributes
      attributes = { headerImageKey: tmp_image_key(user),
                     blocks: [ paragraph((1..101).map { |number| "#tag#{number}" }.join(" ")) ] }
      attributes[:draftId] = draft.id if draft
      allow(MediaStorage).to receive(:copy).and_call_original
      before_counts = [ Post.count, Hashtag.count, PostHashtag.count ]
      submit(**attributes)
      aggregate_failures do
        expect_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください",
                     [ field_error("blocks", "ハッシュタグは1つの記事に100個までです") ])
        expect([ Post.count, Hashtag.count, PostHashtag.count ]).to eq(before_counts)
        expect(MediaStorage).not_to have_received(:copy)
        expect(draft.reload.attributes).to eq(original_draft) if draft
      end
    end
  end

  it "100種類ちょうどは公開し、全種類を記録する（#138）", openapi: false do
    names = (1..100).map { |number| "tag#{number}" }
    submit(blocks: [ paragraph(names.map { |name| "##{name}" }.join(" ")) ])
    expect(response).to have_http_status(:created)
    expect(Post.count).to eq(1)
    expect(PostHashtag.count).to eq(100)
    expect(Hashtag.pluck(:name)).to match_array(names)
  end

  it "同じタグ200回と見出し・説明のタグは本文1種類だけ記録する（#138）", openapi: false do
    submit(blocks: [ paragraph(([ "#SF", "#sf" ] * 100).join(" ")),
                    { "type" => "heading", "text" => "#見出し" }, image_block(tmp_image_key(user), "#説明") ])
    expect(response).to have_http_status(:created)
    expect(PostHashtag.count).to eq(1)
    expect(Hashtag.pluck(:name)).to eq([ "sf" ])
  end

  it "下書きは101種類でも保存できる（#138）", openapi: false do
    blocks = [ paragraph((1..101).map { |number| "#tag#{number}" }.join(" ")) ]
    post "/api/articles/drafts", params: { title: "下書き", blocks: blocks }, as: :json
    expect(response).to have_http_status(:created)
    expect(ArticleDraft.sole.blocks).to eq(blocks)
    expect([ Post.count, Hashtag.count, PostHashtag.count ]).to eq([ 0, 0, 0 ])
  end

  it "draftId を付けると下書きを消して送った内容を201で公開する" do
    draft = create(:article_draft, user: user, title: "保存した題名")
    submit(draftId: draft.id, title: "公開する題名", requestKey: "d" * 32)
    expect(response).to have_http_status(:created)
    expect(ArticleDraft.exists?(draft.id)).to be(false)
    expect(response.parsed_body.fetch("article").fetch("title")).to eq("公開する題名")
    expect(response.parsed_body.fetch("article")).not_to have_key("blocks")
  end

  %w[他人 グループ管理者].each do |kind|
    it "#{kind}でも他人の下書きは公開できず404", openapi: false do
      group = kind == "グループ管理者" ? create(:group, owner: user) : create(:group)
      draft = create(:article_draft, group: group)
      submit(draftId: draft.id)
      expect_error(:not_found, "DRAFT_NOT_FOUND", "この下書きは見つかりません")
      expect(ArticleDraft.exists?(draft.id)).to be(true)
      expect(Post.count).to eq(0)
    end
  end

  it "グループ・本・requestKey を付けて公開すると 201" do
    group = create(:group)
    create(:group_membership, group: group, user: user)
    book = create(:book)
    submit(groupId: group.id, bookId: book.id, requestKey: "b" * 32)
    expect(response).to have_http_status(:created)
    expect(Post.sole).to have_attributes(group_id: group.id, book_id: book.id, request_key: "b" * 32)
    expect(response.parsed_body.fetch("group")).to include("id" => group.id)
    expect(response.parsed_body.fetch("book")).to include("id" => book.id)
  end

  it "201 は Post の正確な項目と ArticleCard。blocks は返さない" do
    submit(headerImageKey: tmp_image_key(user), blocks: [
      { "type" => "heading", "text" => "見出し" }, paragraph, { "type" => "quote", "text" => "引用" },
      { "type" => "list", "items" => [ "項目1", "項目2" ] }, image_block(tmp_image_key(user, "b"), "説明")
    ])
    expect(response).to have_http_status(:created)
    json = response.parsed_body
    expect(json.keys).to contain_exactly(*%w[id type content author book media event group article createdAt editedAt mine canDelete likeCount liked commentCount repostCount reposted canRepost])
    expect(json.fetch("author").keys).to contain_exactly(*%w[id username displayName iconUrl])
    expect_article_card(json, Article.sole)
    expect(json).to include("id" => Post.sole.id, "mine" => true, "canDelete" => true,
                           "repostCount" => 0, "reposted" => false, "canRepost" => true,
                           "likeCount" => 0, "liked" => false, "commentCount" => 0, "book" => nil, "group" => nil)
    expect(response.body).not_to include("imageKey", "imageUrl", "headerImageKey", '"blocks"')
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    submit
    expect_error(:unauthorized, "UNAUTHENTICATED", "ログインの有効期限が切れました。もう一度ログインしてください")
  end

  [ [ { requestKey: "x", draftId: 1, bookId: 0, groupId: 0 }, :bad_request, "BAD_REQUEST", "リクエストが正しくありません" ],
    [ { draftId: 1, bookId: 0, groupId: 0 }, :not_found, "DRAFT_NOT_FOUND", "この下書きは見つかりません" ],
    [ { bookId: 0, groupId: 0 }, :not_found, "BOOK_NOT_FOUND", "この本は見つかりません" ],
    [ { groupId: 0, title: "" }, :conflict, "NOT_GROUP_MEMBER", "このグループには投稿できません" ] ].each do |attributes, status, code, message|
    it "#{code} の code・文言と優先順位" do
      submit(**attributes)
      expect_error(status, code, message)
      expect(Post.count).to eq(0)
    end
  end

  [ [ { title: "" }, "title", "題名を入力してください" ],
    [ { title: "あ" * 101 }, "title", "題名は100文字以内で入力してください" ],
    [ { blocks: [] }, "blocks", "本文を入力してください" ],
    [ { blocks: [ { "type" => "paragraph", "text" => "a" * 10_001 } ] }, "blocks", "本文は10,000文字以内で入力してください" ],
    [ { blocks: Array.new(101) { { "type" => "paragraph", "text" => "" } } }, "blocks", "ブロックは100個までです" ],
    [ { blocks: [ { "type" => "heading", "text" => "a" * 101 } ] }, "blocks.0", "見出しは100文字以内で入力してください" ],
    [ { blocks: [ { "type" => "list", "items" => [ "a" ] * 31 } ] }, "blocks.0", "箇条書きの項目は30個までです" ],
    [ { headerImageKey: "wrong" }, "headerImageKey", "画像・動画が見つかりません。選び直してください" ],
    [ { blocks: [ { "type" => "image", "imageKey" => "wrong", "caption" => "a" * 101 } ] }, "blocks.0", "画像の説明は100文字以内で入力してください" ],
    [ { blocks: [ { "type" => "unknown" } ] }, "blocks.0", "記事の内容が正しくありません" ] ].each do |attributes, field, message|
    it "422 の #{field}：#{message}", openapi: (attributes == { title: "" } ? {} : false) do
      submit(**attributes)
      expect_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください", [ field_error(field, message) ])
      expect(Post.count).to eq(0)
    end
  end

  it "文中11枚は blocks の枚数エラー", openapi: false do
    keys = Array.new(11) { "tmp/#{user.id}/#{SecureRandom.hex(16)}.webp" }
    submit(blocks: [ paragraph ] + keys.map { |key| image_block(key) })
    expect_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください",
                 [ field_error("blocks", "記事の中の画像は10枚までです") ])
  end

  it "誤りは題名・見出し画像・全体・元の番号の順", openapi: false do
    submit(title: "", headerImageKey: "wrong", blocks: [ paragraph(" "), paragraph("a" * 10_001),
      { "type" => "quote", "text" => 1 }, image_block("wrong") ])
    expect_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください", [
      field_error("title", "題名を入力してください"), field_error("headerImageKey", missing_image_message),
      field_error("blocks", "本文は10,000文字以内で入力してください"),
      field_error("blocks.2", "記事の内容が正しくありません"), field_error("blocks.3", missing_image_message)
    ])
  end

  it "同じ requestKey は違う内容でも同じ201を返す", openapi: false do
    Prosopite.pause do
      submit(requestKey: "a" * 32)
      expect(response).to have_http_status(:created)
      first = response.parsed_body
      submit(requestKey: "a" * 32, title: "", draftId: 1, bookId: 0)
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(first)
    end
    expect(Post.count).to eq(1)
  end

  it "元画像の消失は camelCase の欄に422" do
    allow(TemporaryImage).to receive(:copy).and_raise(MediaStorage::NotFound)
    submit(headerImageKey: tmp_image_key(user))
    expect_error(:unprocessable_content, "VALIDATION_ERROR", "入力内容を確認してください",
                 [ field_error("headerImageKey", missing_image_message) ])
  end
end
