require "rails_helper"

RSpec.describe "記事の編集 API", type: :request do
  include ArticleHelpers
  let(:user) { create(:user) }
  let(:article) { published_article(user: user) }
  before { sign_in(user) }

  it "101種類への編集は記事・タグ・画像を変えず422（#138）", openapi: false do
    original = article.attributes
    before_counts = [ Post.count, Hashtag.count, PostHashtag.count ]
    allow(MediaStorage).to receive(:copy).and_call_original
    patch "/api/articles/#{article.post_id}", params: { headerImageKey: tmp_image_key(user),
      blocks: [ paragraph((1..101).map { |number| "#tag#{number}" }.join(" ")) ] }, as: :json
    aggregate_failures do
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq("code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
        "errors" => [ field_error("blocks", "ハッシュタグは1つの記事に100個までです") ])
      expect(article.reload.attributes).to eq(original)
      expect([ Post.count, Hashtag.count, PostHashtag.count ]).to eq(before_counts)
      expect(MediaStorage).not_to have_received(:copy)
    end
  end

  it "題名だけ直すときも保存済みの本文101種類を数え直す（#138）", openapi: false do
    article.update!(blocks: [ paragraph((1..101).map { |number| "#tag#{number}" }.join(" ")) ])
    original = article.attributes
    patch "/api/articles/#{article.post_id}", params: { title: "変更" }, as: :json
    aggregate_failures do
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to include("code" => "VALIDATION_ERROR",
        "errors" => [ field_error("blocks", "ハッシュタグは1つの記事に100個までです") ])
      expect(article.reload.attributes).to eq(original)
    end
  end

  it "100種類ちょうどへの編集は全部記録する（#138）", openapi: false do
    patch "/api/articles/#{article.post_id}", params: {
      blocks: [ paragraph((1..100).map { |number| "#tag#{number}" }.join(" ")) ]
    }, as: :json
    expect(response).to have_http_status(:ok)
    expect(PostHashtag.where(post_id: article.post_id).count).to eq(100)
  end

  it "見出し画像・本文・本を変えると 200" do
    book = create(:book)
    header_key = tmp_image_key(user, "a")
    body_key = tmp_image_key(user, "b")
    patch "/api/articles/#{article.post_id}", params: { headerImageKey: header_key, bookId: book.id, blocks: [
      { "type" => "heading", "text" => "見出し" }, paragraph, { "type" => "quote", "text" => "引用" },
      { "type" => "list", "items" => [ "項目1", "項目2" ] }, image_block(body_key, "説明")
    ] }, as: :json
    expect(response).to have_http_status(:ok)
    expect_article_card(response.parsed_body, article.reload)
    expect(article.title).to eq("記事の題名")
    expect(article.image_keys).to all(start_with("articles/"))
    expect(article.image_keys.size).to eq(2)
    expect(article.blocks.map { |block| block.fetch("type") }).to eq(%w[heading paragraph quote list image])
    expect(article.post.book_id).to eq(book.id)
    expect(response.parsed_body.fetch("book")).to include("id" => book.id)
    expect(response.parsed_body.fetch("editedAt")).to be_present
  end

  it "200 はカードだけで、送っていない本文は保つ" do
    patch "/api/articles/#{article.post_id}", params: { title: "変更" }, as: :json
    expect(response).to have_http_status(:ok)
    expect_article_card(response.parsed_body, article.reload)
    expect(response.parsed_body.keys).to contain_exactly(*%w[id type content author book media event group article createdAt editedAt mine canDelete likeCount liked commentCount repostCount reposted canRepost])
    expect(article.blocks).to eq([ paragraph("記事の本文") ])
    expect(response.parsed_body.fetch("editedAt")).to be_present
  end

  it "他人・通常投稿・存在しない ID は同じ404" do
    ids = Prosopite.pause { [ published_article.post_id, create(:post, user: user).id, 0 ] }
    Prosopite.pause do
      ids.each do |id|
        patch "/api/articles/#{id}", params: { title: "変更" }, as: :json
        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body).to eq("code" => "POST_NOT_FOUND", "message" => "この投稿は見つかりません", "errors" => [])
      end
    end
  end

  it "本の404は入力の422より先" do
    patch "/api/articles/#{article.post_id}", params: { bookId: 0, title: "" }, as: :json
    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body).to eq("code" => "BOOK_NOT_FOUND", "message" => "この本は見つかりません", "errors" => [])
  end

  it "題名と本文の null は両方の422。変更はない", openapi: false do
    original = article.attributes
    patch "/api/articles/#{article.post_id}", params: { title: nil, blocks: nil }, as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq("code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください", "errors" => [
      field_error("title", "題名を入力してください"), field_error("blocks", "本文を入力してください")
    ])
    expect(article.reload.attributes).to eq(original)
  end

  it "空の題名は422で変更しない" do
    original = article.attributes
    patch "/api/articles/#{article.post_id}", params: { title: "" }, as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq("code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
      "errors" => [ field_error("title", "題名を入力してください") ])
    expect(article.reload.attributes).to eq(original)
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    patch "/api/articles/0", params: { title: "変更" }, as: :json
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body.fetch("code")).to eq("UNAUTHENTICATED")
  end
end
