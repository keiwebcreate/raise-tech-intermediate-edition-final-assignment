require "rails_helper"

# 投稿のコメントの一覧と、コメント・返信を書く（comment.md 7章）
RSpec.describe "投稿の API：コメント", type: :request do
  let(:user) { create(:user, username: "myself", display_name: "わたし") }
  let!(:target) { create(:post) }

  before { sign_in(user) }

  include_examples "送り直しの番号を受ける API", Comment

  it "番号の 400 は、返信先の 404 より先", openapi: false do
    submit(requestKey: "invalid", parentCommentId: 0)
    expect(response).to have_http_status(:bad_request)
    expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    expect(Comment.count).to eq(0)
  end

  it "同じ番号のコメントは返信先の 404・本文の 422 より先に返す", openapi: false do
    Prosopite.pause do
      submit(requestKey: "a" * 32)
      first = response.parsed_body
      submit(requestKey: "a" * 32, parentCommentId: 0, content: "")
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(first)
      expect(Comment.count).to eq(1)
    end
  end

  it "同じ番号があっても投稿がなければ 404", openapi: false do
    Prosopite.pause do
      submit(requestKey: "a" * 32)
      submit(id: 0, requestKey: "a" * 32)
      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
      expect(Comment.count).to eq(1)
    end
  end

  def list(params = {}, id: target.id)
    get "/api/posts/#{id}/comments", params: params
  end

  def submit(id: target.id, headers: {}, **params)
    post "/api/posts/#{id}/comments", params: { content: "いいですね" }.merge(params), headers: headers, as: :json
  end

  def contents
    response.parsed_body["items"].map { |item| item["content"] }
  end

  describe "GET /api/posts/{id}/comments" do
    let(:followed) { create(:user, username: "followed", display_name: "花子", bio: "本が好き") }
    let(:follower) { create(:user, username: "follower") }
    let!(:first) { create(:comment, post: target, user: followed, content: "1番目", created_at: 3.hours.ago) }
    let!(:second) { create(:comment, post: target, user: follower, content: "2番目", created_at: 2.hours.ago) }
    let!(:third) { create(:comment, post: target, user: user, content: "3番目", created_at: 1.hour.ago) }

    before do
      create(:follow, follower: user, following: followed)
      create(:follow, follower: follower, following: user)
      create(:comment_like, comment: first, user: user)
      create(:comment_like, comment: first)
      create(:comment_like, comment: second)
      reply = create(:comment, parent_comment: first, content: "返信")
      create(:comment, parent_comment: reply, content: "返信の返信")
      create(:comment, content: "ほかの投稿のコメント")
    end

    it "投稿に直接付いたコメントを古い順に返す" do
      list

      expect(response).to have_http_status(:ok)
      expect(contents).to eq(%w[1番目 2番目 3番目])
      expect(response.parsed_body["nextCursor"]).to be_nil
    end

    it "項目は Comment の形。数と状態は、見ている自分から見た値で、メールアドレスは入らない", openapi: false do
      list

      expect(response.parsed_body["items"].first).to eq(
        "id" => first.id, "postId" => target.id, "parentCommentId" => nil, "rootCommentId" => nil, "replyTo" => nil,
        "content" => "1番目",
        "author" => { "id" => followed.id, "username" => "followed", "displayName" => "花子", "iconUrl" => nil,
                      "isMe" => false, "following" => true, "followedBy" => false, "bio" => "本が好き" },
        "createdAt" => first.created_at.iso8601(3), "likeCount" => 2, "liked" => true,
        "replyCount" => 1, "threadReplyCount" => 2, "mine" => false, "canDelete" => false
      )
      expect(response.parsed_body["items"].map { |item| item.values_at("likeCount", "liked", "mine", "canDelete") })
        .to eq([ [ 2, true, false, false ], [ 1, false, false, false ], [ 0, false, true, true ] ])
      expect(response.parsed_body["items"].map { |item| item["author"].values_at("following", "followedBy", "isMe") })
        .to eq([ [ true, false, false ], [ false, true, false ], [ false, false, true ] ])
      expect(response.body).not_to include("@example.com")
    end

    it "51件なら続きがある", openapi: false do
      more = Array.new(48) { |n| create(:comment, post: target, content: "追加#{n}", created_at: n.seconds.from_now) }

      Prosopite.pause do
        list
        expect(response.parsed_body["items"].size).to eq(50)

        list({ cursor: response.parsed_body["nextCursor"] })
        expect(contents).to eq([ more.last.content ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "コメントがなければ空", openapi: false do
      list(id: create(:post).id)

      expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil)
    end

    it "読めない目印は、投稿がなくても 400" do
      list({ cursor: "xxx" }, id: 0)

      expect(response).to have_http_status(:bad_request)
    end

    it "ない投稿は 404" do
      list(id: 0)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
    end

    it "問い合わせで id を上書きしても、URL の投稿のコメントを返す", openapi: false do
      other = create(:post)

      get "/api/posts/#{target.id}/comments?Id[]=#{other.id}"

      expect(contents).to eq(%w[1番目 2番目 3番目])
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      list

      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe "POST /api/posts/{id}/comments" do
    it "コメントして 201 で Comment を返す。本文は前後の空白を取って保存する" do
      submit(content: "　 いいですね \n")

      expect(response).to have_http_status(:created)
      created = Comment.sole
      expect(created.content).to eq("いいですね")
      expect(response.parsed_body).to eq(
        "id" => created.id, "postId" => target.id, "parentCommentId" => nil, "rootCommentId" => nil, "replyTo" => nil,
        "content" => "いいですね",
        "author" => { "id" => user.id, "username" => "myself", "displayName" => "わたし", "iconUrl" => nil,
                      "isMe" => true, "following" => false, "followedBy" => false, "bio" => nil },
        "createdAt" => created.created_at.iso8601(3), "likeCount" => 0, "liked" => false,
        "replyCount" => 0, "threadReplyCount" => 0, "mine" => true, "canDelete" => true
      )
    end

    it "返信の返信は、返信先の人と、一番上のコメントの id を返す" do
      writer = create(:user, username: "writer", display_name: "返信した人")
      top = create(:comment, post: target)
      reply = create(:comment, parent_comment: top, user: writer)

      submit(parentCommentId: reply.id)

      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to include(
        "parentCommentId" => reply.id, "rootCommentId" => top.id,
        "replyTo" => { "id" => writer.id, "username" => "writer", "displayName" => "返信した人", "iconUrl" => nil }
      )
    end

    it "空の本文・長すぎる本文は 422" do
      submit(content: "　")

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq(
        "code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
        "errors" => [ { "field" => "content", "message" => "コメントを入力してください" } ]
      )

      Prosopite.pause { submit(content: "あ" * 281) }
      expect(response.parsed_body["errors"]).to eq([ { "field" => "content", "message" => "280文字以内で入力してください" } ])
      expect(Comment.count).to eq(0)
    end

    it "返信先がなければ 404 PARENT_COMMENT_NOT_FOUND" do
      other = create(:comment)

      submit(parentCommentId: other.id)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "PARENT_COMMENT_NOT_FOUND",
                                         "message" => "返信先のコメントは削除されました", "errors" => [])
      expect(Comment.count).to eq(1)
    end

    it "数字の文字列・配列の parentCommentId は 404", openapi: false do
      top = create(:comment, post: target)

      Prosopite.pause do
        [ top.id.to_s, [ top.id ] ].each do |value|
          submit(parentCommentId: value)

          expect(response.parsed_body["code"]).to eq("PARENT_COMMENT_NOT_FOUND"), "value: #{value.inspect}"
        end
      end
      expect(Comment.count).to eq(1)
    end

    it "ない投稿は 404 POST_NOT_FOUND", openapi: false do
      submit(id: 0)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
      expect(Comment.count).to eq(0)
    end

    it "問い合わせや本文の id で、書き込み先の投稿は変わらない", openapi: false do
      other = create(:post)

      post "/api/posts/#{target.id}/comments?Id[]=#{other.id}",
           params: { content: "本文", id: other.id, postId: other.id }, as: :json

      expect(Comment.sole.post_id).to eq(target.id)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      submit

      expect(response).to have_http_status(:unauthorized)
      expect(Comment.count).to eq(0)
    end
  end
end
