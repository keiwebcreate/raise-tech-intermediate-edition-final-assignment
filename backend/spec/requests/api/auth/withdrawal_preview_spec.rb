require "rails_helper"

# 退会の下見（docs/plan/107-account-deletion-api.md の「受け渡しの形」1・detailed-design.md 3.7）
RSpec.describe "認証の API：退会の下見", type: :request do
  include GroupPostsHelpers

  # ほかの表の id とたまたま同じにならない範囲にする
  let!(:leaver) { create(:user, id: 861_001, display_name: "退会ぽん太") }
  let!(:alice) { create(:user, id: 861_002, display_name: "申し込む人の名前") }
  let!(:bob) { create(:user, id: 861_003) }

  def preview(user = leaver)
    sign_in(user) if user
    get "/api/auth/withdrawal_preview"
  end

  def body
    expect(response).to have_http_status(:ok)
    response.parsed_body
  end

  def hour(offset)
    Time.current.change(min: 0, sec: 0, usec: 0) + offset.hours
  end

  # starts は今からの時間（負なら始まっている）。締め切りは開始と同じにする
  def event_of(host, title:, starts:, ends: starts + 2, group: nil, **attributes)
    post = create(:post, user: host, group: group, post_type: "event", content: "説明の本文")
    create(:event, post: post, title: title, starts_at: hour(starts), ends_at: hour(ends),
                   deadline_at: hour(starts), **attributes)
  end

  def join(event, user, status: "participating")
    create(:event_participation, event: event, user: user, status: status)
  end

  def hosted_item(event, participants: 0, waiting: 0)
    { "postId" => event.post_id, "title" => event.title, "startsAt" => event.starts_at.iso8601(3),
      "endsAt" => event.ends_at.iso8601(3), "participantCount" => participants, "waitingCount" => waiting }
  end

  def application_item(event, role)
    { "postId" => event.post_id, "title" => event.title, "startsAt" => event.starts_at.iso8601(3), "myRole" => role }
  end

  describe "GET /api/auth/withdrawal_preview" do
    it "200 で、消えるグループ・中止になるイベント・取り消しになる申し込みを返す" do
      first_group = create(:group, owner: leaver, name: "自分のグループ1")
      second_group = create(:group, :approval, owner: leaver, name: "自分のグループ2")
      create(:group_membership, group: first_group, user: alice)
      create(:group_membership, :pending, group: second_group, user: alice)
      # メンバーになっているだけの、ほかの人のグループは入らない
      others = create(:group, owner: alice, name: "ほかの人のグループ")
      create(:group_membership, group: others, user: leaver)

      late = event_of(leaver, title: "あとのイベント", starts: 48)
      soon = event_of(leaver, title: "近いイベント", starts: 24, group: first_group, capacity: 2)
      join(soon, alice)
      join(soon, bob, status: "waiting")
      applied_late = event_of(alice, title: "待っているイベント", starts: 72, capacity: 2)
      join(applied_late, leaver, status: "waiting")
      applied_soon = event_of(bob, title: "参加するイベント", starts: 36)
      join(applied_soon, leaver)
      join(applied_soon, alice)

      preview

      expect(body).to eq(
        "groups" => [
          { "id" => first_group.id, "name" => "自分のグループ1", "memberCount" => 2 },
          { "id" => second_group.id, "name" => "自分のグループ2", "memberCount" => 1 }
        ],
        "hostedEvents" => [ hosted_item(soon, participants: 1, waiting: 1), hosted_item(late) ],
        "applications" => [ application_item(applied_soon, "participating"),
                            application_item(applied_late, "waiting") ]
      )
    end

    it "何もなければ、3つとも空の配列", openapi: false do
      preview

      expect(body).to eq("groups" => [], "hostedEvents" => [], "applications" => [])
    end

    it "開始の早い順で、同じ時刻なら id の小さい順", openapi: false do
      # 投稿とイベントを順に作るので、id の順はどちらで数えても同じ
      tie_first = event_of(leaver, title: "同じ時刻1", starts: 30)
      tie_second = event_of(leaver, title: "同じ時刻2", starts: 30)
      earliest = event_of(leaver, title: "いちばん早い", starts: 20)
      applied_first = event_of(alice, title: "申し込み同じ時刻1", starts: 30)
      applied_second = event_of(bob, title: "申し込み同じ時刻2", starts: 30)
      applied_earliest = event_of(bob, title: "申し込みがいちばん早い", starts: 20)
      [ applied_second, applied_earliest, applied_first ].each { |event| join(event, leaver) }

      preview

      expect(body["hostedEvents"].pluck("title")).to eq([ earliest, tie_first, tie_second ].map(&:title))
      expect(body["applications"].pluck("title"))
        .to eq([ applied_earliest, applied_first, applied_second ].map(&:title))
    end

    it "始まっているものは入り、終わった・ちょうど終わる・中止のものは入らない", openapi: false do
      freeze_time do
        ongoing = event_of(leaver, title: "開催中", starts: -1, ends: 3)
        event_of(leaver, title: "終了", starts: -5, ends: -3)
        event_of(leaver, title: "終了ちょうど", starts: -2, ends: 1).update_columns(ends_at: Time.current)
        event_of(leaver, title: "中止", starts: 24, canceled_at: Time.current)
        applied_ongoing = event_of(alice, title: "申し込みの開催中", starts: -1, ends: 3)
        applied_ended = event_of(alice, title: "申し込みの終了", starts: -5, ends: -3)
        applied_just_ended = event_of(alice, title: "申し込みの終了ちょうど", starts: -2, ends: 1)
        applied_just_ended.update_columns(ends_at: Time.current)
        applied_canceled = event_of(alice, title: "申し込みの中止", starts: 24, canceled_at: Time.current)
        [ applied_ongoing, applied_ended, applied_just_ended, applied_canceled ].each { |event| join(event, leaver) }

        preview

        expect(body["hostedEvents"].pluck("title")).to eq([ ongoing.title ])
        expect(body["applications"].pluck("title")).to eq([ applied_ongoing.title ])
      end
    end

    it "自分のグループの中の、ほかの人のイベントは中止になる一覧に入れない。申し込んでいれば申し込みに入る", openapi: false do
      group = create(:group, owner: leaver)
      create(:group_membership, group: group, user: alice)
      member_event = event_of(alice, title: "メンバーのイベント", starts: 24, group: group)
      applied = event_of(alice, title: "申し込んだメンバーのイベント", starts: 48, group: group)
      join(applied, leaver)
      join(member_event, bob)

      preview

      expect(body["hostedEvents"]).to eq([])
      expect(body["applications"]).to eq([ application_item(applied, "participating") ])
    end

    it "ほかの人のグループ・イベント・申し込みは入らない", openapi: false do
      create(:group, owner: alice, name: "アリスのグループ")
      event = event_of(alice, title: "アリスのイベント", starts: 24)
      join(event, bob)

      preview

      expect(body).to eq("groups" => [], "hostedEvents" => [], "applications" => [])
    end

    it "オンラインの URL・会場・説明・申し込んだ人の名前は返さない", openapi: false do
      group = create(:group, owner: leaver, description: "グループの説明文")
      hosted = event_of(leaver, title: "オンライン", starts: 24, group: group,
                                location_type: "online", venue: nil, online_url: "https://example.com/secret-room")
      join(hosted, alice)
      applied = event_of(bob, title: "会場", starts: 24, venue: "秘密の会議室")
      join(applied, leaver)

      preview

      expect(body["groups"].first.keys).to contain_exactly("id", "name", "memberCount")
      expect(body["hostedEvents"].first.keys)
        .to contain_exactly("postId", "title", "startsAt", "endsAt", "participantCount", "waitingCount")
      expect(body["applications"].first.keys).to contain_exactly("postId", "title", "startsAt", "myRole")
      expect(response.body.dup.force_encoding(Encoding::UTF_8))
        .not_to include("secret-room", "秘密の会議室", "グループの説明文", "説明の本文", "申し込む人の名前")
    end

    it "ページに分けず、21件を全部返す", openapi: false do
      events = Array.new(21) { |i| event_of(leaver, title: "イベント#{i}", starts: 24 + i) }

      preview

      expect(body["hostedEvents"].pluck("postId")).to eq(events.map(&:post_id))
      expect(body.keys).to contain_exactly("groups", "hostedEvents", "applications")
    end

    it "何も変えない", openapi: false do
      create(:group, owner: leaver)
      event = event_of(leaver, title: "残る", starts: 24)
      join(event, alice)

      counts = -> { [ User, Group, Post, Event, EventParticipation, Notification ].map(&:count) }
      before = counts.call

      preview

      expect(response).to have_http_status(:ok)
      expect(counts.call).to eq(before)
    end

    it "ログインしていなければ 401", openapi: false do
      preview(nil)

      expect(response).to have_http_status(:unauthorized)
      expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
    end

    it "グループ・イベント・申し込みが1件でも3件でも、SQL の本数は同じ", openapi: false do
      # 同じ要求を繰り返すので、N+1 の見張りは止める（毎回のログインの確かめを、N+1 と取り違える）。
      # 要求の中の N+1 は、下の本数の比べと、上の2件ずつの例（見張りあり）で分かる
      counts = Prosopite.pause do
        [ 1, 3 ].map do |size|
          user = create(:user)
          size.times do |i|
            group = create(:group, owner: user, name: "本数#{size}-#{i}")
            create(:group_membership, group: group, user: alice)
            hosted = event_of(user, title: "開催#{size}-#{i}", starts: 24 + i)
            join(hosted, alice)
            applied = event_of(bob, title: "申込#{size}-#{i}", starts: 24 + i, capacity: 2)
            join(applied, user, status: "waiting")
          end

          queries = recorded_sql { preview(user) }
          expect(body.values.map(&:size)).to eq([ size, size, size ])
          queries.size
        end
      end

      expect(counts.size).to eq(2)
      expect(counts.last).to eq(counts.first)
    end
  end
end
