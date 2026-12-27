require "rails_helper"

# 投稿する（post.md 7.2）。細かい入力の確かめは PostCreator の spec に書き、ここは API の受け渡しを見る
RSpec.describe "投稿の API：作る", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  before { sign_in(user) }

  def submit(**params)
    post "/api/posts", params: { type: "normal", content: "はじめての投稿" }.merge(params), as: :json
  end

  describe "POST /api/posts" do
    it "本を付けて投稿すると 201 で Post を返す" do
      submit(bookId: book.id)

      expect(response).to have_http_status(:created)
      created = Post.sole
      expect(response.parsed_body).to eq(
        "id" => created.id, "type" => "normal", "content" => "はじめての投稿",
        "author" => { "id" => user.id, "username" => user.username, "displayName" => user.display_name,
                      "iconUrl" => nil },
        "book" => { "id" => book.id, "title" => book.title, "authors" => book.authors,
                    "publisher" => book.publisher, "publishedYear" => book.published_year,
                    "isbn13" => book.isbn13, "source" => book.source },
        "createdAt" => created.created_at.iso8601(3), "editedAt" => nil, "mine" => true, "canDelete" => true,
        "media" => [],
        "likeCount" => 0, "liked" => false, "commentCount" => 0
      )
    end

    it "画像を付けて投稿すると、送った順の media を返す" do
      submit(media: [ tmp_image_key(user, "a"), tmp_image_key(user, "b") ])

      expect(response).to have_http_status(:created)
      keys = PostMedium.order(:position).pluck(:s3_key)
      media = response.parsed_body["media"]
      expect(media.map(&:keys)).to all(contain_exactly("type", "key", "url"))
      expect(media.map { |item| item.values_at("type", "key") }).to eq(keys.map { |key| [ "image", key ] })
      expect(media.first["url"]).to include(keys.first, "X-Amz-Expires=3600")
    end

    it "本なしでも投稿できる" do
      submit

      expect(response).to have_http_status(:created)
      expect(response.parsed_body["book"]).to be_nil
    end

    it "ない本は 404" do
      submit(bookId: 0)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("BOOK_NOT_FOUND")
    end

    it "整数でない bookId は 404", openapi: false do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ "#{book.id}abc", [ book.id ] ].each do |value|
          submit(bookId: value)

          expect(response).to have_http_status(:not_found), "bookId: #{value.inspect}"
        end
      end
      expect(Post.count).to eq(0)
    end

    it "グループはまだ使えないので 409" do
      submit(groupId: 1)

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body).to eq("code" => "NOT_GROUP_MEMBER", "message" => "このグループには投稿できません",
                                         "errors" => [])
      expect(Post.count).to eq(0)
    end

    it "入力の誤りは項目ごとの 422" do
      submit(type: "event", content: "あ" * 281, media: [ "tmp/1/a.webp" ])

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["code"]).to eq("VALIDATION_ERROR")
      expect(response.parsed_body["errors"]).to contain_exactly(
        { "field" => "content", "message" => "280文字以内で入力してください" },
        { "field" => "type", "message" => "投稿の種類を選び直してください" },
        { "field" => "media", "message" => "画像・動画が見つかりません。選び直してください" }
      )
    end

    it "本文が文字でなくても 500 にせず 422", openapi: false do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ 1, [ "a" ], { a: "b" }, nil ].each do |value|
          submit(content: value)

          expect(response).to have_http_status(:unprocessable_content), "content: #{value.inspect}"
          expect(response.parsed_body["errors"]).to eq([ { "field" => "content", "message" => "本文を入力してください" } ])
        end
      end
      expect(Post.count).to eq(0)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      submit

      expect(response).to have_http_status(:unauthorized)
      expect(Post.count).to eq(0)
    end
  end
end
