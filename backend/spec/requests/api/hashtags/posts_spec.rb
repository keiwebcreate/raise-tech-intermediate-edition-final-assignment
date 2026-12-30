require "rails_helper"

RSpec.describe "記事の一覧 hashtag（#120）", type: :request, openapi: false do
  include_examples "記事カードの一覧（PR A）", :hashtag
end

# ハッシュタグの投稿一覧の API（hashtag.md 7章）
RSpec.describe "ハッシュタグの API：投稿の一覧", type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  def create_post(content, user: create(:user), at: Time.current, **attributes)
    post = create(:post, user: user, content: content, created_at: at, **attributes)
    # 準備の記録は1件ずつなので、N+1 の見張りを止める
    Prosopite.pause { Post.transaction { HashtagRecorder.call(post: post, text: content, at: at) } }
    post
  end

  def hashtag_posts(name, params = {})
    get "/api/hashtags/#{ERB::Util.url_encode(name)}/posts", params: params
  end

  def contents
    response.parsed_body["items"].map { |item| item["content"] }
  end

  describe "GET /api/hashtags/{言葉}/posts" do
    it "そのハッシュタグの投稿を新しい順に返す（items は Post）。メールアドレスは入らない" do
      author = create(:user)
      create_post("#読書 古い", user: user, at: 2.days.ago)
      create_post("#読書 新しい", user: author, at: 1.day.ago, book: create(:book), edited_at: Time.current)
      create_post("#映画")

      hashtag_posts("読書")

      expect(response).to have_http_status(:ok)
      expect(contents).to eq([ "#読書 新しい", "#読書 古い" ])
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(response.parsed_body["items"].last).to include("mine" => true, "type" => "normal")
      expect(response.body).not_to include(author.email)
    end

    # 投稿ごとに画像やいいねを1件ずつ読むと、Prosopite が失敗にする
    it "画像やいいねの付いた投稿がいくつあっても、まとめて読む", openapi: false do
      media = 2.times.map do |i|
        post = create_post("#読書 #{i}", at: i.minutes.ago)
        create(:post_like, post: post)
        create(:post_medium, post: post)
      end

      hashtag_posts("読書")

      expect(response.parsed_body["items"].map { |item| item["media"].map { |m| m["key"] } })
        .to eq(media.map { |medium| [ medium.s3_key ] })
      expect(response.parsed_body["items"].map { |item| item["likeCount"] }).to eq([ 1, 1 ])
    end

    it "# の付いた言葉・大文字・全角でも同じ", openapi: false do
      create_post("#sf")

      Prosopite.pause do
        [ "#SF", "ＳＦ", "sf" ].each do |name|
          hashtag_posts(name)

          expect(contents).to eq([ "#sf" ]), "name: #{name}"
        end
      end
    end

    it "ないハッシュタグ・「.」「/」「%」を含む言葉は、200 の空の一覧" do
      create_post("#読書")

      Prosopite.pause do
        [ "ない", "読書.json", ".", "a/b", "100%", "#" ].each do |name|
          hashtag_posts(name)

          expect(response).to have_http_status(:ok), "name: #{name.inspect}"
          expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil)
        end
      end
    end

    it "21件あれば nextCursor を返し、続きを読める", openapi: false do
      author = create(:user)
      21.times { |i| create_post("#読書 #{i}", user: author, at: i.minutes.ago) }

      Prosopite.pause do
        hashtag_posts("読書")
        hashtag_posts("読書", cursor: response.parsed_body["nextCursor"])
      end

      expect(contents).to eq([ "#読書 20" ])
    end

    it "読めない cursor は 400" do
      hashtag_posts("読書", cursor: "%%%")

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      hashtag_posts("読書")

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
