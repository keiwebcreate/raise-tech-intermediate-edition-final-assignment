require "rails_helper"

# イベントを直す（PATCH /api/posts/{id}。event.md 4.6・7.1）。細かい確かめは EventChange の spec に書き、ここは API の受け渡しを見る
RSpec.describe "イベントの API：変更", type: :request do
  let(:user) { create(:user) }
  let(:url) { "https://example.com/meeting/secret-room" }
  let(:post_record) { create(:post, user: user, post_type: "event", content: "説明", created_at: 1.day.ago) }
  let!(:event) { create(:event, :online, post: post_record, capacity: 3) }

  before { sign_in(user) }

  def edit(id = post_record.id, **params)
    patch "/api/posts/#{id}", params: params, as: :json
  end

  def expect_error(status, code, message, errors: [])
    expect(response).to have_http_status(status)
    expect(response.parsed_body).to eq("code" => code, "message" => message, "errors" => errors)
  end

  describe "PATCH /api/posts/{id}" do
    it "新しい値の入った Post を返す。開催者でも onlineUrl は返さない" do
      edit(event: { title: "勉強会", capacity: 5, onlineUrl: "https://example.com/meeting/new-room" })

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["event"]).to include("title" => "勉強会", "capacity" => 5, "myRole" => "host")
      expect(response.parsed_body["event"]).not_to have_key("onlineUrl")
      expect(response.body).not_to include("new-room", "secret-room")
      expect(response.parsed_body["editedAt"]).to be_present
      expect(event.reload.online_url).to eq("https://example.com/meeting/new-room")
    end

    it "入力の誤りは、event. の付いた名前の 422" do
      edit(event: { startsAt: 1.day.ago.change(sec: 0, usec: 0).iso8601 })

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"])
        .to include("field" => "event.startsAt", "message" => "開始日時は今より後にしてください")
    end

    it "定員を参加者の数より減らすと 409 で、errors は定員の欄" do
      create_list(:event_participation, 3, event: event)

      edit(event: { capacity: 2 })

      message = "定員は今の参加者の数（3人）より少なくできません"
      expect_error(:conflict, "CAPACITY_BELOW_PARTICIPANTS", message,
                   errors: [ { "field" => "event.capacity", "message" => message } ])
    end

    it "中止したイベントは 409" do
      event.update_columns(canceled_at: Time.current)

      edit(content: "直した説明")

      expect_error(:conflict, "EVENT_CANCELED", "このイベントは中止されました")
    end

    it "開始のあとは 409。ない本なら 404 が先" do
      travel_to(event.starts_at) do
        headers = cookie_header(access_token: AccessToken.issue(user))
        patch "/api/posts/#{post_record.id}", params: { event: { title: "勉強会" } }, headers: headers, as: :json
        expect_error(:conflict, "EVENT_STARTED", "開始したイベントは取り消し・変更できません")

        patch "/api/posts/#{post_record.id}", params: { bookId: 0 }, headers: headers, as: :json
        expect_error(:not_found, "BOOK_NOT_FOUND", "この本は見つかりません")
      end
    end

    it "他人のイベントは 404 で、変わらない" do
      sign_in(create(:user))

      edit(event: { title: "勉強会" })

      expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")
      expect(event.reload.title).to eq("読書会")
    end
  end
end
