require "rails_helper"

# 本棚の一覧（book.md 5.6・8.3）
RSpec.describe "ユーザーの API：本棚の一覧", type: :request do
  let(:user) { create(:user, username: "myself") }
  let(:taro) { create(:user, username: "taro") }
  let(:base) { Time.utc(2026, 12, 1) }

  before { sign_in(user) }

  def entry(owner, title, **attributes)
    create(:bookshelf_entry, user: owner, book: create(:book, title: title), **attributes)
  end

  def shelf(username: "taro", **params)
    get "/api/users/#{username}/bookshelf", params: params
  end

  def titles
    response.parsed_body["items"].map { |item| item["book"]["title"] }
  end

  describe "GET /api/users/{username}/bookshelf" do
    it "他の人には公開の記録だけを返す" do
      entry(taro, "公開", status: "read", rating: 5, review: "よかった")
      entry(taro, "自分だけ", status: "read", is_public: false)

      shelf

      expect(response).to have_http_status(:ok)
      expect(titles).to eq([ "公開" ])
      expect(response.parsed_body["items"].first).to include("status" => "read", "rating" => 5, "review" => "よかった",
                                                             "isPublic" => true, "coverUrl" => nil)
      expect(response.parsed_body["nextCursor"]).to be_nil
    end

    it "自分には、自分だけの記録も返す", openapi: false do
      entry(user, "公開の本", created_at: base)
      entry(user, "自分だけの本", created_at: base + 1, is_public: false)

      shelf(username: "myself")

      expect(titles).to eq([ "自分だけの本", "公開の本" ])
    end

    # ★1つのテストで何回もリクエストすると、Prosopite が同じ SQL を N+1 と数えるので、状態ごとに分ける
    { "read" => "読了", "reading" => "読書中", "want_to_read" => "読みたい" }.each do |status, title|
      it "#{status} で絞り込める", openapi: false do
        entry(taro, "読了", status: "read")
        entry(taro, "読書中", status: "reading")
        entry(taro, "読みたい", status: "want_to_read")

        shelf(status: status)

        expect(titles).to eq([ title ])
      end
    end

    it "「すべて」は、読了の日（なければ入れた日）の新しい順", openapi: false do
      entry(taro, "あとで入れた読みたい本", status: "want_to_read", created_at: base + 3.days)
      entry(taro, "昔入れて最近読了", status: "read", created_at: base, finished_at: base + 5.days)
      entry(taro, "間に入れた読書中", status: "reading", created_at: base + 4.days)

      shelf

      expect(titles).to eq([ "昔入れて最近読了", "間に入れた読書中", "あとで入れた読みたい本" ])
    end

    it "続きがあれば nextCursor を返す" do
      21.times { |i| entry(taro, "本#{i}") }

      shelf

      expect(response.parsed_body["nextCursor"]).to be_present
    end

    it "20件ずつで、同じ時刻（マイクロ秒だけ違う）でも抜けや重なりがない", openapi: false do
      25.times do |i|
        entry(taro, "本#{i}", status: "read", finished_at: base + Rational(i, 1_000_000), created_at: base)
      end

      shelf
      first_page = titles
      cursor = response.parsed_body["nextCursor"]
      shelf(cursor: cursor)

      expect(first_page.size).to eq(20)
      expect(titles.size).to eq(5)
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(first_page + titles).to eq(24.downto(0).map { |i| "本#{i}" })
    end

    it "他人の「自分だけ」の記録は、2ページ目にも出ない", openapi: false do
      25.times do |i|
        entry(taro, "公開#{i}", created_at: base + i.minutes)
        entry(taro, "自分だけ#{i}", created_at: base + i.minutes, is_public: false)
      end

      shelf
      first_page = titles
      shelf(cursor: response.parsed_body["nextCursor"])

      expect(first_page + titles).to eq(24.downto(0).map { |i| "公開#{i}" })
      expect(response.parsed_body["nextCursor"]).to be_nil
    end

    it "まったく同じ時刻は id の順で、抜けない", openapi: false do
      25.times { |i| entry(taro, "本#{i}", created_at: base) }

      shelf
      first_page = titles
      shelf(cursor: response.parsed_body["nextCursor"])

      expect((first_page + titles).uniq.size).to eq(25)
    end

    it "知らない status は 400（いない人でも、先に 400）" do
      shelf(username: "nobody", status: "finished")

      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    end

    it "読めない cursor は 400", openapi: false do
      shelf(cursor: "%%%")

      expect(response).to have_http_status(:bad_request)
    end

    it "いない人は 404" do
      shelf(username: "nobody")

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("USER_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      shelf

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
