require "rails_helper"

RSpec.describe "通知の API：GET /api/notifications", type: :request do
  include NotificationHelpers
  before do
    notification_people
    sign_in(@recipient)
  end

  it "自分あてだけを新しい順に、11項目の Notification で返し、読むだけでは既読にしない" do
    post = notification_post
    comment = notification_comment(post: post)
    first = notice(notification_type: "post_commented", post_id: post.id, comment_id: comment.id,
                   excerpt: "コメントの先頭", dedupe_key: nil)
    second = notice(actor: nil, notification_type: "event_canceled", subject_text: "保存した題名")
    notice(recipient: @other)

    get "/api/notifications"

    expect(response.parsed_body.keys).to contain_exactly("items", "nextCursor")
    expect(notification_items).to eq([
      { "id" => second.id, "type" => "event_canceled", "actor" => nil, "subjectText" => "保存した題名",
        "excerpt" => nil, "postId" => nil, "commentId" => nil, "groupId" => nil,
        "isArticle" => false, "readAt" => nil, "createdAt" => second.created_at.utc.iso8601(3) },
      { "id" => first.id, "type" => "post_commented",
        "actor" => { "id" => @actor.id, "username" => @actor.username,
                     "displayName" => @actor.display_name, "iconUrl" => nil },
        "subjectText" => nil, "excerpt" => "コメントの先頭", "postId" => post.id, "commentId" => comment.id,
        "groupId" => nil, "isArticle" => false, "readAt" => nil, "createdAt" => first.created_at.utc.iso8601(3) }
    ])
    expect(response.parsed_body["nextCursor"]).to be_nil
    expect(Notification.where(recipient: @recipient).pluck(:read_at)).to eq([ nil, nil ])
    expect(response.body).not_to include(@actor.email, "dedupeKey", "recipientId")
  end

  it "0件なら空の items と null の nextCursor", openapi: false do
    get "/api/notifications"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil)
  end

  it "他人の recipientId と通知の目印を送っても、自分あてだけを返す", openapi: false do
    own = notice
    hidden = notice(recipient: @other, subject_text: "他人だけに見せる題名")

    get "/api/notifications", params: { recipientId: @other.id, cursor: PageCursor.encode(i: hidden.id + 1) }

    expect(notification_items.pluck("id")).to eq([ own.id ])
    expect(response.body).not_to include("他人だけに見せる題名")
    expect(hidden.reload.read_at).to be_nil
  end

  it "名前・アイコンは、通知を作ったあとに変えた現在のもの", openapi: false do
    notice
    @actor.update!(display_name: "現在の名前", icon_image_key: "icons/current.webp")
    allow(MediaStorage).to receive(:url).with("icons/current.webp").and_return("https://example.com/current.webp")

    get "/api/notifications"

    expect(notification_items.sole["actor"]).to eq(
      "id" => @actor.id, "username" => @actor.username, "displayName" => "現在の名前",
      "iconUrl" => "https://example.com/current.webp"
    )
  end

  [ 20, 21 ].each do |count|
    it "#{count}件の境目と続きに抜け・重なりがなく、目印は id だけ", openapi: false do
      rows = create_list(:notification, count, recipient: @recipient, actor: @actor)
      Prosopite.pause do
        get "/api/notifications"
        expect(notification_items.pluck("id")).to eq(rows.reverse.first(20).map(&:id))
        cursor = response.parsed_body["nextCursor"]
        if count == 20
          expect(cursor).to be_nil
        else
          expect(JSON.parse(Base64.urlsafe_decode64(cursor))).to eq("i" => rows[1].id)
          # 間に新しい通知が届いても続きには混ざらない。
          notice
          get "/api/notifications", params: { cursor: cursor }
          expect(notification_items.pluck("id")).to eq([ rows.first.id ])
          expect(response.parsed_body["nextCursor"]).to be_nil
        end
      end
    end
  end

  it "created_at の順ではなく id の新しい順", openapi: false do
    first = notice(created_at: 1.hour.ago)
    second = notice(created_at: 1.day.ago)
    get "/api/notifications"
    expect(notification_items.pluck("id")).to eq([ second.id, first.id ])
  end

  it "時計を止めて90日の境目を含み、1秒古い通知は隠す", openapi: false do
    freeze_time do
      notice(created_at: 90.days.ago - 1.second)
      edge = notice(created_at: 90.days.ago)
      recent = notice
      get "/api/notifications"
      expect(notification_items.pluck("id")).to eq([ recent.id, edge.id ])
    end
  end

  [ "xxx", "", PageCursor.encode({}), PageCursor.encode(i: "1"), PageCursor.encode(i: 0),
    PageCursor.encode(i: 2**63), [ "bad" ] ].each_with_index do |cursor, index|
    it "読めない目印 #{cursor.inspect} は 400", openapi: (index.zero? ? {} : false) do
      get "/api/notifications", params: { cursor: cursor }
      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    end
  end

  it "ログインなしは、不正な目印でも先に 401" do
    cookies.delete("access_token")
    get "/api/notifications", params: { cursor: "bad" }
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
  end

  it "画面の人が違えば、不正な目印でも先に 409" do
    get "/api/notifications", params: { cursor: "bad" }, headers: { "X-User-Id" => @other.id.to_s }
    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body["code"]).to eq("USER_CHANGED")
  end

  it "記事だけ isArticle が true で、見られる投稿を1回の visible_to で調べる", openapi: false do
    normal = notification_post
    article = notification_article(user: @recipient)
    notice(post_id: normal.id)
    notice(post_id: article.id)
    expect(Post).to receive(:visible_to).with(have_attributes(id: @recipient.id)).once.and_call_original
    get "/api/notifications"
    expect(notification_items.map { |item| [ item["postId"], item["isArticle"] ] })
      .to eq([ [ article.id, true ], [ normal.id, false ] ])
  end

  it "人と投稿が1件から12件に増えても SELECT の本数は同じ", openapi: false do
    notice(post_id: notification_post.id)
    Prosopite.pause do
      first = recorded_sql { get "/api/notifications" }.grep(/\ASELECT/)
      expect(notification_items.size).to eq(1)
      11.times do
        actor = create(:user)
        notice(actor: actor, post_id: create(:post, user: actor).id)
      end
      many = recorded_sql { get "/api/notifications" }.grep(/\ASELECT/)
      expect(notification_items.size).to eq(12)
      expect(first.size).to be_positive
      expect(many.size).to eq(first.size)
    end
  end
end
