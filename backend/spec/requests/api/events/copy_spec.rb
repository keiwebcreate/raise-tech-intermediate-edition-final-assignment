require "rails_helper"

# イベントの複製（event.md 4.11・7.2、計画 #94 の手順4）。保存は既存の POST /api/posts を使う。
RSpec.describe "イベントの API：複製", type: :request do
  let(:host) { create(:user) }
  let(:book) do
    create(:book, title: "次の読書会の本", authors: "著者", publisher: "出版社", published_year: 2026)
  end
  let(:source_post) { create(:post, user: host, post_type: "event", content: "課題本を読みます", book: book) }
  let(:event) { create(:event, post: source_post, title: "毎月の読書会", capacity: 8) }
  let(:path) { "/api/posts/#{event.post_id}/event_copy" }
  let(:copy_keys) { %w[title content locationType venue onlineUrl capacity book group groupPostable] }

  before { sign_in(host) }

  def expect_post_not_found
    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body).to eq(
      "code" => "POST_NOT_FOUND", "message" => "この投稿は見つかりません", "errors" => []
    )
  end

  describe "GET /api/posts/{id}/event_copy" do
    # 手順4-1：最初の成功例を API の仕様書の見本にする。
    it "会場のイベントは、本を含む9つのキーと値だけを返す。グループの外でも投稿できる" do
      get path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "title" => "毎月の読書会", "content" => "課題本を読みます", "locationType" => "venue",
        "venue" => "渋谷の会議室", "onlineUrl" => nil, "capacity" => 8,
        "book" => { "id" => book.id, "title" => "次の読書会の本", "authors" => "著者", "publisher" => "出版社",
                    "publishedYear" => 2026, "isbn13" => nil, "source" => "manual" },
        "group" => nil, "groupPostable" => true
      )
    end

    # 手順4-2
    it "オンラインのイベントは URL を返し、会場と課題本がなければ null", openapi: false do
      online = create(:event, :online, post: create(:post, user: host, post_type: "event"))

      get "/api/posts/#{online.post_id}/event_copy"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.keys).to match_array(copy_keys)
      expect(response.parsed_body).to include(
        "locationType" => "online", "onlineUrl" => online.online_url, "venue" => nil, "book" => nil
      )
    end

    # 手順4-3。開催中も API の受け渡しの形に含まれる。
    { "開催中" => :ongoing, "終了した" => :ended, "中止した" => :canceled }.each do |label, trait|
      it "#{label}イベントも複製できる", openapi: false do
        starts_at = case trait
        when :ongoing then 1.hour.ago.change(min: 0, sec: 0, usec: 0)
        when :ended then 2.days.ago.change(min: 0, sec: 0, usec: 0)
        else 3.days.from_now.change(min: 0, sec: 0, usec: 0)
        end
        original = create(:event, trait, starts_at: starts_at, ends_at: starts_at + 2.hours,
                           post: create(:post, user: host, post_type: "event"))

        get "/api/posts/#{original.post_id}/event_copy"

        expect(response).to have_http_status(:ok)
        expect(response.parsed_body.keys).to match_array(copy_keys)
        expect(response.parsed_body).to include("title" => original.title, "content" => original.post.content)
      end
    end

    # 手順4-4
    it "画像・参加者・キャンセル待ちがあっても9つのキーだけで、画像や人の名前を返さない", openapi: false do
      image = create(:post_medium, post: event.post)
      participant = create(:user, display_name: "複製に入れない参加者")
      waiting = create(:user, display_name: "複製に入れない待機者")
      create(:event_participation, event: event, user: participant)
      create(:event_participation, :waiting, event: event, user: waiting)

      get path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.keys).to match_array(copy_keys)
      expect(response.body).not_to include(image.s3_key, participant.display_name, waiting.display_name)
    end

    # 手順4-5：公開範囲と、現在の所属の両方を確かめる。
    %w[approval open].each do |policy|
      context "#{policy} のグループ", openapi: false do
        let(:group) { create(:group, join_policy: policy) }
        let(:source_post) { create(:post, user: host, post_type: "event", group: group) }
        let!(:membership) { create(:group_membership, group: group, user: host) }

        it "参加中なら元のグループと groupPostable: true を返す" do
          get path

          expect(response).to have_http_status(:ok)
          expect(response.parsed_body).to include(
            "group" => { "id" => group.id, "name" => group.name, "joinPolicy" => policy }, "groupPostable" => true
          )
        end

        it "退会したあとも自分のイベントのグループは返し、groupPostable: false にする" do
          event
          membership.destroy!

          get path

          expect(response).to have_http_status(:ok)
          expect(response.parsed_body).to include(
            "group" => { "id" => group.id, "name" => group.name, "joinPolicy" => policy }, "groupPostable" => false
          )
        end
      end
    end

    it "承認待ちに戻った開催者にはグループを返し、groupPostable: false にする", openapi: false do
      group = create(:group, :approval)
      membership = create(:group_membership, group: group, user: host)
      original = create(:event, post: create(:post, user: host, post_type: "event", group: group))
      membership.destroy!
      create(:group_membership, :pending, group: group, user: host)

      get "/api/posts/#{original.post_id}/event_copy"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include(
        "group" => { "id" => group.id, "name" => group.name, "joinPolicy" => "approval" }, "groupPostable" => false
      )
    end

    it "イベントを読んだ直後に元のグループが削除されたら404 POST_NOT_FOUND", openapi: false do
      group = create(:group, :approval, owner: host)
      original = create(:event, post: create(:post, user: host, post_type: "event", group: group))
      deleted_after_event_read = false
      # SQL の件数やサービスのメソッドには依存せず、イベントの取得が終わった所に削除を挟む。
      listener = lambda do |*, payload|
        next if deleted_after_event_read || payload[:name] == "SCHEMA" || payload[:cached]
        next unless payload[:sql].match?(/\ASELECT\b/i) && payload[:sql].match?(/\bFROM\s+[`"]?events\b/i)

        deleted_after_event_read = true
        group.destroy! # 投稿とイベントも DB の連鎖削除で消える。
      end

      ActiveSupport::Notifications.subscribed(listener, "sql.active_record") do
        get "/api/posts/#{original.post_id}/event_copy"
      end

      # SQL の読み方が変わっても、削除を挟めていないのに通ることを防ぐ。
      expect(deleted_after_event_read).to be(true)
      expect(Group.exists?(group.id)).to be(false)
      expect(Post.exists?(original.post_id)).to be(false)
      expect(Event.exists?(original.id)).to be(false)
      expect_post_not_found
    end

    # 手順4-6。存在しない投稿の返事との比較だけでなく、code と文言も確かめる。
    %w[参加者 キャンセル待ちの人 申し込んでいない人 グループの管理者].each do |role|
      it "他人のオンラインのイベントは#{role}でも、ない投稿とまったく同じ404で URL を漏らさない", openapi: false do
        viewer = create(:user)
        group = create(:group, owner: viewer)
        create(:group_membership, group: group, user: host)
        original = create(:event, :online,
                           post: create(:post, user: host, post_type: "event", group: role == "グループの管理者" ? group : nil))
        create(:event_participation, event: original, user: viewer) if role == "参加者"
        create(:event_participation, :waiting, event: original, user: viewer) if role == "キャンセル待ちの人"

        Prosopite.pause do
          sign_in(viewer)
          get "/api/posts/#{original.post_id}/event_copy"
          expect_post_not_found
          expect(response.body).not_to include(original.online_url, original.title, original.post.content)
          forbidden_body = response.body

          get "/api/posts/0/event_copy"
          expect_post_not_found
          expect(response.body).to eq(forbidden_body)
        end
      end
    end

    # 手順4-7
    it "自分のふつうの投稿は404 POST_NOT_FOUND", openapi: false do
      get "/api/posts/#{create(:post, user: host).id}/event_copy"

      expect_post_not_found
    end

    it "ない投稿は404 POST_NOT_FOUND" do
      get "/api/posts/0/event_copy"

      expect_post_not_found
    end

    it "数字でない id は404", openapi: false do
      get "/api/posts/not-a-number/event_copy"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("NOT_FOUND")
    end

    # 手順4-8
    it "ログインしていなければ401 UNAUTHENTICATED" do
      cookies.delete("access_token")

      get path

      expect(response).to have_http_status(:unauthorized)
      expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
    end

    # 手順4-9：コピー用の値を、既存の投稿作成 API の形に組み立て直す。
    it "返った値に日時を足して別のイベントを作れる。元のイベントと申し込みは変わらない", openapi: false do
      group = create(:group, owner: host)
      source_post.update!(group: group)
      image = create(:post_medium, post: event.post)
      create(:event_participation, event: event)
      create(:event_participation, :waiting, event: event)
      original_post = source_post.reload.attributes
      original_event = event.reload.attributes
      original_participations = event.event_participations.order(:id).map(&:attributes)

      Prosopite.pause do
        get path
        expect(response).to have_http_status(:ok)
        copied = response.parsed_body
        starts_at = 7.days.from_now.change(min: 0, sec: 0, usec: 0)
        dates = { "startsAt" => starts_at.iso8601, "endsAt" => (starts_at + 2.hours).iso8601,
                  "deadlineAt" => (starts_at - 1.day).iso8601 }
        input = { type: "event", content: copied.fetch("content"), bookId: copied.fetch("book").fetch("id"),
                  groupId: copied.fetch("group").fetch("id"), requestKey: SecureRandom.hex(16),
                  event: copied.slice("title", "locationType", "venue", "onlineUrl", "capacity").merge(dates) }

        expect { post "/api/posts", params: input, as: :json }.to change(Post, :count).by(1).and change(Event, :count).by(1)

        expect(response).to have_http_status(:created)
        created = Post.find(response.parsed_body.fetch("id"))
        expect(created.id).not_to eq(source_post.id)
        expect(created).to have_attributes(user_id: host.id, post_type: "event", content: copied.fetch("content"),
                                          book_id: book.id, group_id: group.id)
        expect(created.event).to have_attributes(
          title: copied.fetch("title"), location_type: copied.fetch("locationType"), venue: copied.fetch("venue"),
          online_url: copied.fetch("onlineUrl"), capacity: copied.fetch("capacity"), starts_at: starts_at,
          ends_at: starts_at + 2.hours, deadline_at: starts_at - 1.day, canceled_at: nil
        )
        expect(created.event.event_participations).to be_empty
        expect(created.media).to be_empty
        expect(source_post.reload.attributes).to eq(original_post)
        expect(event.reload.attributes).to eq(original_event)
        expect(event.event_participations.order(:id).map(&:attributes)).to eq(original_participations)
        expect(image.reload.post_id).to eq(source_post.id)
      end
    end
  end
end
