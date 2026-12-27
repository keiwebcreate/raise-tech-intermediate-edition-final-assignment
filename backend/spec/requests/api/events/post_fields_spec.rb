require "rails_helper"

# 投稿を返す API の event（detailed-design.md 3.3・3.4）。
# オンラインの URL は、投稿の詳細と申し込み・取り消しで、開催者と参加者にだけ返す（N-25）
RSpec.describe "投稿の API：イベントの項目", type: :request do
  let(:user) { create(:user) }
  let(:host) { create(:user, username: "host_user") }
  let(:book) { create(:book) }
  let(:url) { "https://example.com/meeting/secret-room" }
  let(:event) do
    create(:event, :online, capacity: 6,
                            post: create(:post, user: host, post_type: "event", book: book, content: "説明 #読書会"))
  end

  before { sign_in(user) }

  def participate(event, user = create(:user), status: "participating", created_at: Time.current)
    create(:event_participation, event: event, user: user, status: status, created_at: created_at)
  end

  describe "GET /api/posts/{id}" do
    def show
      get "/api/posts/#{event.post_id}"
    end

    def detail
      response.parsed_body["event"]
    end

    def expect_url(shown)
      expect(response).to have_http_status(:ok)
      expect(detail.key?("onlineUrl")).to be(shown)
      expect(response.body.include?("secret-room")).to be(shown)
    end

    it "参加者には URL を返す" do
      participate(event, user)

      show

      expect_url(true)
      expect(detail).to include("onlineUrl" => url, "myRole" => "participating", "participantCount" => 1)
    end

    it "開催者には URL を返す" do
      sign_in(host)

      show

      expect_url(true)
      expect(detail).to include("myRole" => "host", "participantCount" => 0)
    end

    it "申し込んでいない人には URL のキーがない" do
      participate(event)

      show

      expect_url(false)
      expect(detail).to include("myRole" => nil)
    end

    it "キャンセル待ちの人には URL のキーがない", openapi: false do
      participate(event, user, status: "waiting")

      show

      expect_url(false)
      expect(detail).to include("myRole" => "waiting", "myWaitingNumber" => 1)
    end

    it "取り消した人には URL のキーがない", openapi: false do
      participate(event, user)
      EventParticipationService.cancel(event_id: event.id, user: user)

      show

      expect_url(false)
    end

    it "会場のイベントには onlineUrl のキーがない", openapi: false do
      sign_in(host)
      venue = create(:event, post: create(:post, user: host, post_type: "event"))

      get "/api/posts/#{venue.post_id}"

      expect(detail).to include("venue" => "渋谷の会議室")
      expect(detail).not_to have_key("onlineUrl")
    end

    it "participantsPreview は参加者だけを申し込んだ順に5人まで。メールアドレスは入らない" do
      users = create_list(:user, 7)
      users.each.with_index do |one, index|
        participate(event, one, created_at: (10 - index).minutes.ago, status: index == 1 ? "waiting" : "participating")
      end

      show

      expect(detail["participantsPreview"].map { |one| one["id"] })
        .to eq(users.values_at(0, 2, 3, 4, 5).map(&:id))
      expect(response.body).not_to include(users.first.email, host.email)
    end

    it "ふつうの投稿の event は null", openapi: false do
      get "/api/posts/#{create(:post).id}"

      expect(response.parsed_body.fetch("event")).to be_nil
    end
  end

  describe "一覧の event" do
    let(:venue_event) do
      create(:event, capacity: 2, post: create(:post, user: host, post_type: "event", book: book,
                                                      content: "会場 #読書会", created_at: 1.hour.ago))
    end

    before do
      participate(event, user)
      participate(event)
      participate(venue_event)
      participate(venue_event)
      participate(venue_event, user, status: "waiting")
      normal = create(:post, user: host, book: book, content: "ふつう #読書会", created_at: 2.hours.ago)
      # 準備の SQL は、N+1 の見張り（Prosopite）の外にする
      Prosopite.pause do
        [ event.post, venue_event.post, normal ].each do |post|
          Post.transaction { HashtagRecorder.call(post: post, text: "#読書会") }
        end
      end
    end

    # 新しい順に、オンライン・会場・ふつう。人数の違うイベント2件があるので、1件ずつ読むと Prosopite が失敗にする
    def expect_events(posts)
      expect(response).to have_http_status(:ok)
      expect(posts.map { |post| post["event"]&.slice("participantCount", "waitingCount", "status", "myRole", "myWaitingNumber") })
        .to eq([
          { "participantCount" => 2, "waitingCount" => 0, "status" => "open", "myRole" => "participating",
            "myWaitingNumber" => nil },
          { "participantCount" => 2, "waitingCount" => 1, "status" => "full", "myRole" => "waiting",
            "myWaitingNumber" => 1 },
          nil
        ])
      expect(posts.first["event"].keys).to contain_exactly(
        "title", "startsAt", "endsAt", "deadlineAt", "locationType", "venue", "capacity", "participantCount",
        "waitingCount", "status", "myRole", "myWaitingNumber"
      )
      expect(response.body).not_to include("secret-room")
    end

    def items
      response.parsed_body["items"]
    end

    it "タイムライン" do
      get "/api/timeline"

      expect_events(items.map { |item| item["post"] })
    end

    it "本のページの投稿" do
      get "/api/books/#{book.id}/posts"

      expect_events(items)
    end

    it "プロフィールの投稿" do
      get "/api/users/host_user/posts"

      expect_events(items.map { |item| item["post"] })
    end

    it "ハッシュタグの投稿" do
      get "/api/hashtags/#{CGI.escape('読書会')}/posts"

      expect_events(items)
    end

    it "開催者が見ても URL がない", openapi: false do
      sign_in(host)

      get "/api/timeline"

      expect(items.first["post"]["event"]).to include("myRole" => "host")
      expect(response.body).not_to include("secret-room")
    end
  end
end
