require "rails_helper"

# ユーザー検索の API（user-search.md 7章）
RSpec.describe "ユーザーの API：検索", type: :request do
  let(:user) { create(:user, username: "hon_me", display_name: "わたし") }

  before { sign_in(user) }

  def search(params)
    get "/api/users", params: params
  end

  def items
    response.parsed_body["items"]
  end

  describe "GET /api/users" do
    it "検索の言葉をログ用の URL と項目に残さない", openapi: false do
      search(q: "secret_search_words", tab: "users", sequence: "3")

      expect(response).to have_http_status(:ok)
      expect(request.filtered_path).not_to include("secret_search_words")
      expect(request.filtered_parameters).to include("q" => "[FILTERED]", "tab" => "users", "sequence" => "3")
      expect(request.filtered_parameters.to_s).not_to include("secret_search_words")
    end

    it "UserListItem の形で返す。following・followedBy は見ている自分から見た値で、自分は isMe。メールアドレスは入らない" do
      freeze_time do
        followed = create(:user, username: "hon_followed", display_name: "花子", bio: "本が好き")
        follower = create(:user, username: "hon_follower", display_name: "次郎", icon_image_key: "icons/1/a.webp")
        create(:follow, follower: user, following: followed)
        create(:follow, follower: follower, following: user)

        search(q: "hon")

        expect(response).to have_http_status(:ok)
        expect(response.parsed_body).to eq(
          "items" => [
            { "id" => user.id, "username" => "hon_me", "displayName" => "わたし", "iconUrl" => nil,
              "isMe" => true, "following" => false, "followedBy" => false, "bio" => nil },
            { "id" => followed.id, "username" => "hon_followed", "displayName" => "花子", "iconUrl" => nil,
              "isMe" => false, "following" => true, "followedBy" => false, "bio" => "本が好き" },
            { "id" => follower.id, "username" => "hon_follower", "displayName" => "次郎",
              "iconUrl" => MediaStorage.url("icons/1/a.webp"),
              "isMe" => false, "following" => false, "followedBy" => true, "bio" => nil }
          ],
          "nextCursor" => nil
        )
        expect(response.body).not_to include(followed.email)
      end
    end

    it "21人なら nextCursor で続きを読める", openapi: false do
      others = Array.new(21) { |n| create(:user, username: format("zzz%02d", n)) }

      Prosopite.pause do
        search(q: "zzz")
        expect(items.map { |item| item["username"] }).to eq(others.first(20).map(&:username))
        cursor = response.parsed_body["nextCursor"]

        search(q: "zzz", cursor: cursor)
        expect(items.map { |item| item["username"] }).to eq([ others.last.username ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "q がない・空・@ だけは、200 の空の一覧", openapi: false do
      Prosopite.pause do
        [ {}, { q: "" }, { q: "@" } ].each do |params|
          search(params)

          expect(response).to have_http_status(:ok)
          expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil)
        end
      end
    end

    it "51文字は 422（field は q）" do
      search(q: "a" * 51)

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq(
        "code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
        "errors" => [ { "field" => "q", "message" => "検索する言葉は50文字以内で入力してください" } ]
      )
    end

    it "読めない cursor は 400（q が長すぎても 400 が先）" do
      search(q: "a" * 51, cursor: "xxx")

      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    end

    it "q が配列なら 400", openapi: false do
      search(q: [ "a" ])

      expect(response).to have_http_status(:bad_request)
    end

    it "q が UTF-8 として読めないバイト列なら 400", openapi: false do
      get "/api/users?q=%FF"

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      search(q: "hon")

      expect(response).to have_http_status(:unauthorized)
    end
  end

  it "GET /api/users/{username} は今のまま動く", openapi: false do
    get "/api/users/hon_me"

    expect(response.parsed_body["username"]).to eq("hon_me")
  end
end
