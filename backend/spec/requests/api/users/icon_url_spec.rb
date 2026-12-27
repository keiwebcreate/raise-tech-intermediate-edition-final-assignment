require "rails_helper"

# 人を返すどの API にも、アイコンの期限付き URL が入る（detailed-design.md 3.1）
RSpec.describe "人の返事の iconUrl", type: :request, openapi: false do
  let(:key) { "icons/#{'b' * 32}.webp" }
  let(:user) { create(:user, username: "myself", icon_image_key: key) }
  let(:book) { create(:book) }
  let!(:target) { create(:post, user: user) }

  before { sign_in(user) }

  def expect_url(value)
    expect(value).to include(key, "X-Amz-Expires=3600")
    # キーだけの値は、どの返事にも入らない
    expect(response.body).not_to include(%("#{key}"), "iconImageKey", "iconKey")
  end

  it "自分（GET /api/auth/me）" do
    get "/api/auth/me"

    expect_url(response.parsed_body["iconUrl"])
  end

  it "投稿の詳細" do
    get "/api/posts/#{target.id}"

    expect_url(response.parsed_body.dig("author", "iconUrl"))
  end

  it "タイムライン" do
    get "/api/timeline"

    expect_url(response.parsed_body["items"].first.dig("post", "author", "iconUrl"))
  end

  it "本の感想" do
    create(:bookshelf_entry, user: user, book: book, status: "read", review: "名作")

    get "/api/books/#{book.id}/reviews"

    expect_url(response.parsed_body["items"].first.dig("user", "iconUrl"))
  end

  it "プロフィール" do
    get "/api/users/myself"

    expect_url(response.parsed_body["iconUrl"])
  end

  it "アイコンのない人は null" do
    create(:user, username: "noicon")

    get "/api/users/noicon"

    expect(response.parsed_body).to include("iconUrl" => nil)
  end
end
