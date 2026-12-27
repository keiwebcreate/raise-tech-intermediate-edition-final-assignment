require "rails_helper"

# ハッシュタグの投稿一覧（hashtag.md 4.2・7章）
RSpec.describe HashtagPosts do
  let(:user) { create(:user) }
  let(:base) { Time.utc(2026, 12, 1, 0, 0, 0) }

  def create_post(content, at: base)
    post = create(:post, content: content, created_at: at)
    Post.transaction { HashtagRecorder.call(post: post, text: content, at: at) }
    post
  end

  def page(name, cursor = nil)
    HashtagPosts.call(user: user, name: name, position: PageCursor.decode(cursor, t: :time, i: :id))
  end

  it "そのハッシュタグの投稿だけを新しい順に返す" do
    create_post("#読書 古い", at: base - 1)
    create_post("#読書 新しい")
    create_post("#映画")
    create_post("ハッシュタグなし")

    posts, next_cursor = page("読書")

    expect(posts.map(&:content)).to eq([ "#読書 新しい", "#読書 古い" ])
    expect(next_cursor).to be_nil
  end

  it "#SF・ＳＦ・sf は同じ" do
    create_post("#sf")

    [ "#SF", "ＳＦ", "sf" ].each do |name|
      expect(page(name).first.size).to eq(1), "name: #{name}"
    end
  end

  it "ないハッシュタグ・# だけ・記号を含む言葉は空" do
    create_post("#読書")

    [ "ない", "#", "", ".", "/", "%", "_" ].each do |name|
      expect(page(name)).to eq([ [], nil ]), "name: #{name.inspect}"
    end
  end

  it "20件ちょうどなら nextCursor は null" do
    20.times { |i| create_post("#読書 #{i}", at: base + i) }

    posts, next_cursor = page("読書")

    expect(posts.size).to eq(20)
    expect(next_cursor).to be_nil
  end

  it "20件ずつで、マイクロ秒だけ違っても抜けや重なりがない" do
    25.times { |i| create_post("#読書 #{i}", at: base + Rational(i, 1_000_000)) }

    first, cursor = page("読書")
    second, last_cursor = page("読書", cursor)

    expect(first.size).to eq(20)
    expect((first + second).map(&:content)).to eq(24.downto(0).map { |i| "#読書 #{i}" })
    expect(last_cursor).to be_nil
  end

  it "見せる相手（Post.visible_to）を通して読み、隠した投稿は出ない" do
    hidden = create_post("#読書 隠す")
    shown = create_post("#読書 見せる")
    allow(Post).to receive(:visible_to).with(user).and_return(Post.where.not(id: hidden.id))

    expect(page("読書").first).to eq([ shown ])
  end
end
