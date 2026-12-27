require "rails_helper"

# 本のページの「投稿」の一覧（book.md 5.7・8.2）
RSpec.describe BookPosts do
  let(:user) { create(:user) }
  let(:book) { create(:book) }
  let(:base) { Time.utc(2026, 12, 1, 0, 0, 0) }

  def create_post(content, at: base, book: self.book)
    create(:post, content: content, book: book, created_at: at)
  end

  def page(cursor = nil)
    BookPosts.call(user: user, book: book, position: PageCursor.decode(cursor, t: :time, i: :id))
  end

  it "この本が付いた投稿だけを新しい順に返す" do
    create_post("古い", at: base - 1)
    create_post("新しい")
    create_post("別の本", book: create(:book))
    create_post("本なし", book: nil)

    posts, next_cursor = page

    expect(posts.map(&:content)).to eq([ "新しい", "古い" ])
    expect(next_cursor).to be_nil
  end

  it "20件ずつで、マイクロ秒だけ違っても抜けや重なりがない" do
    25.times { |i| create_post("投稿#{i}", at: base + Rational(i, 1_000_000)) }

    first, cursor = page
    second, last_cursor = page(cursor)

    expect(first.size).to eq(20)
    expect((first + second).map(&:content)).to eq(24.downto(0).map { |i| "投稿#{i}" })
    expect(last_cursor).to be_nil
  end

  it "見せる相手（Post.visible_to）を通して読む" do
    expect(Post).to receive(:visible_to).with(user).and_call_original

    page
  end
end
