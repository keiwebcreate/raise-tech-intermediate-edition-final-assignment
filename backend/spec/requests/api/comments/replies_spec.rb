require "rails_helper"

# 返信の一覧（comment.md 4.2・7章）
RSpec.describe "コメントの API：返信の一覧", type: :request do
  let(:user) { create(:user) }
  let!(:top) { create(:comment) }

  before { sign_in(user) }

  def list(params = {}, id: top.id)
    get "/api/comments/#{id}/replies", params: params
  end

  def contents
    response.parsed_body["items"].map { |item| item["content"] }
  end

  def reply(parent, content, at, by: create(:user))
    create(:comment, parent_comment: parent, content: content, created_at: at, user: by)
  end

  describe "GET /api/comments/{id}/replies" do
    it "返信の返信も1つの並びで古い順に返す。返信先は replyTo" do
      first_writer = create(:user, username: "first_writer")
      second_writer = create(:user, username: "second")
      first = reply(top, "1番目", 3.hours.ago, by: first_writer)
      reply(top, "3番目", 1.hour.ago, by: user)
      nested = reply(first, "2番目", 2.hours.ago, by: second_writer)
      create(:comment_like, comment: nested, user: user)
      create(:follow, follower: user, following: second_writer)
      reply(create(:comment, post: top.post), "ほかのコメントの返信", 1.hour.ago)

      list

      expect(response).to have_http_status(:ok)
      expect(contents).to eq(%w[1番目 2番目 3番目])
      items = response.parsed_body["items"]
      expect(items.map { |item| item["replyTo"]["username"] })
        .to eq([ top.user.username, "first_writer", top.user.username ])
      expect(items.map { |item| item["parentCommentId"] }).to eq([ top.id, first.id, top.id ])
      expect(items.map { |item| item["rootCommentId"] }).to eq([ top.id ] * 3)
      expect(items.map { |item| item.values_at("replyCount", "threadReplyCount") }).to eq([ [ 1, 0 ], [ 0, 0 ], [ 0, 0 ] ])
      expect(items.map { |item| item.values_at("likeCount", "liked", "mine") })
        .to eq([ [ 0, false, false ], [ 1, true, false ], [ 0, false, true ] ])
      expect(items.map { |item| item["author"]["following"] }).to eq([ false, true, false ])
      expect(response.body).not_to include("@example.com")
    end

    it "51件なら続きがある", openapi: false do
      51.times { |n| reply(top, "返信#{n}", n.seconds.from_now) }

      Prosopite.pause do
        list
        expect(response.parsed_body["items"].size).to eq(50)

        list({ cursor: response.parsed_body["nextCursor"] })
        expect(contents).to eq([ "返信50" ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "返信の id は 404" do
      child = reply(top, "返信", Time.current)

      list(id: child.id)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "COMMENT_NOT_FOUND", "message" => "このコメントは見つかりません",
                                         "errors" => [])
    end

    it "ないコメントは 404", openapi: false do
      list(id: 99_999_999_999_999_999_999)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("COMMENT_NOT_FOUND")
    end

    it "読めない目印は、コメントがなくても 400" do
      list({ cursor: "xxx" }, id: 0)

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      list

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
