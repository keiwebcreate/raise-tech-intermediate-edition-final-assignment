require "rails_helper"

# ハッシュタグを探す API（hashtag.md 7章）
RSpec.describe "ハッシュタグの API：検索", type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  def use(name, at: Time.current)
    post = create(:post, content: "##{name}", created_at: at)
    # 準備の記録は1件ずつなので、N+1 の見張りを止める
    Prosopite.pause { Post.transaction { HashtagRecorder.call(post: post, text: post.content, at: at) } }
  end

  def search(params)
    get "/api/hashtags", params: params
  end

  def names
    response.parsed_body["items"].map { |item| item["name"] }
  end

  def expect_invalid_q
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq(
      "code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
      "errors" => [ { "field" => "q", "message" => "ハッシュタグは30文字以内で入力してください" } ]
    )
  end

  describe "GET /api/hashtags" do
    it "名前だけを返す（投稿の数や日時は返さない）" do
      use("読書会", at: 2.days.ago)
      use("読書メモ", at: 1.day.ago)

      search(q: "#読書")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("items" => [ { "name" => "読書メモ" }, { "name" => "読書会" } ])
    end

    it "一致がなければ空の一覧", openapi: false do
      search(q: "読書")

      expect(response).to have_http_status(:ok)
      expect(names).to eq([])
    end

    it "30文字は通る", openapi: false do
      use("あ" * 30)

      search(q: "あ" * 30)

      expect(names).to eq([ "あ" * 30 ])
    end

    it "q がない・空・# だけ・31文字は 422" do
      Prosopite.pause do
        [ {}, { q: "" }, { q: "#" }, { q: "あ" * 31 } ].each do |params|
          search(params)

          expect_invalid_q
        end
      end
    end

    it "q が配列なら 400" do
      search(q: [ "読書" ])

      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    end

    it "q が壊れた文字なら 400", openapi: false do
      get "/api/hashtags?q=%FF"

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      search(q: "読書")

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
