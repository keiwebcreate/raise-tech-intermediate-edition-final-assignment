require "rails_helper"

# 本のページの「イベント」タブ（GET /api/books/{id}/events。book.md 5.7・8.2）。並びの細かい確かめは EventPage の spec
RSpec.describe "本の API：イベント", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  before { sign_in(user) }

  def event_at(hours, book: self.book, **attributes)
    starts_at = hours.hours.from_now.change(min: 0, sec: 0, usec: 0)
    create(:event, :online, post: create(:post, user: user, post_type: "event", book: book),
                            starts_at: starts_at, ends_at: starts_at + 1.hour, deadline_at: starts_at, **attributes)
  end

  def items
    response.parsed_body["items"]
  end

  describe "GET /api/books/{id}/events" do
    it "この本が課題本のイベントを、これから → 終わった・中止の順に返す。onlineUrl は返さない" do
      ended = event_at(-24)
      upcoming = event_at(24)
      canceled = event_at(48, canceled_at: Time.current)
      event_at(24, book: create(:book))
      create(:post, user: user, book: book)

      get "/api/books/#{book.id}/events"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(items.map { |item| item["id"] }).to eq([ upcoming, canceled, ended ].map(&:post_id))
      expect(items.map { |item| item["event"]["status"] }).to eq(%w[open canceled ended])
      expect(response.body).not_to include("onlineUrl", "secret-room")
    end

    it "ない本は 404" do
      get "/api/books/0/events"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("BOOK_NOT_FOUND")
    end

    it "読めない目印は、本があるかより先に 400", openapi: false do
      get "/api/books/0/events", params: { cursor: "x" }

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/books/#{book.id}/events"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
