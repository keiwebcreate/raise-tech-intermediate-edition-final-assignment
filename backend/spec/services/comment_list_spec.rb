require "rails_helper"

# コメントと返信の一覧（comment.md 4.2・7章）。古い順に50件ずつ
RSpec.describe CommentList do
  let(:user) { create(:user) }
  let(:target) { create(:post) }
  let(:base) { Time.utc(2026, 12, 1, 10, 0, 0) }

  def top_page(position = nil, post_id: target.id)
    described_class.top(user: user, post_id: post_id, position: position)
  end

  def reply_page(root, position = nil)
    described_class.replies(user: user, comment_id: root.id, position: position)
  end

  # 目印の文字列を通して、次のページの位置にする
  def position_of(cursor)
    PageCursor.decode(cursor, t: :time, i: :id)
  end

  def comment_at(time, **attributes)
    create(:comment, post: target, created_at: time, **attributes)
  end

  describe ".top" do
    it "古い順（id の順ではない）。返信と、ほかの投稿のコメントは混ざらない" do
      late = comment_at(base + 2)
      early = comment_at(base)
      middle = comment_at(base + 1)
      create(:comment, parent_comment: early)
      create(:comment)

      comments, next_cursor = top_page

      expect(comments).to eq([ early, middle, late ])
      expect(next_cursor).to be_nil
    end

    it "50件ちょうどなら nextCursor は nil" do
      50.times { |n| comment_at(base + n) }

      comments, next_cursor = top_page

      expect(comments.size).to eq(50)
      expect(next_cursor).to be_nil
    end

    it "51件なら続きがある" do
      list = Array.new(51) { |n| comment_at(base + n) }

      first, cursor = top_page
      second, last_cursor = top_page(position_of(cursor))

      expect(first).to eq(list.first(50))
      expect(second).to eq([ list.last ])
      expect(last_cursor).to be_nil
    end

    it "マイクロ秒だけ違う2件がページの境目をまたいでも、抜けも重なりもない" do
      list = Array.new(49) { |n| comment_at(base + n) }
      # 同じミリ秒の中の2件。50件目と51件目になる
      list << comment_at(base + 100 + Rational(123_001, 1_000_000))
      list << comment_at(base + 100 + Rational(123_002, 1_000_000))

      first, cursor = top_page
      second, = top_page(position_of(cursor))

      expect(first + second).to eq(list)
    end

    it "同じ日時なら id の順で、境目でも抜けない" do
      list = Array.new(51) { comment_at(base) }

      first, cursor = top_page
      second, = top_page(position_of(cursor))

      expect(first + second).to eq(list)
    end

    it "ない投稿・見られない投稿は POST_NOT_FOUND" do
      expect(post_error { top_page(post_id: 0) }).to eq("POST_NOT_FOUND")

      comment_at(base)
      allow(Post).to receive(:visible_to).with(user).and_return(Post.none)
      expect(post_error { top_page }).to eq("POST_NOT_FOUND")
    end
  end

  describe ".replies" do
    let!(:root) { comment_at(base) }

    it "返信の返信も1つの並びで、古い順。ほかのコメントの返信は混ざらない" do
      first = create(:comment, parent_comment: root, created_at: base + 1)
      other = create(:comment, parent_comment: root, created_at: base + 3)
      nested = create(:comment, parent_comment: first, created_at: base + 2)
      create(:comment, parent_comment: comment_at(base))

      replies, next_cursor = reply_page(root)

      expect(replies).to eq([ first, nested, other ])
      expect(next_cursor).to be_nil
    end

    it "51件なら続きがある" do
      list = Array.new(51) { |n| create(:comment, parent_comment: root, created_at: base + n + 1) }

      first, cursor = reply_page(root)
      second, = reply_page(root, position_of(cursor))

      expect(first + second).to eq(list)
      expect(first.size).to eq(50)
    end

    it "一番上でないコメント・ないコメントは COMMENT_NOT_FOUND" do
      reply = create(:comment, parent_comment: root)

      expect(post_error { reply_page(reply) }).to eq("COMMENT_NOT_FOUND")
      expect(post_error { described_class.replies(user: user, comment_id: 0, position: nil) }).to eq("COMMENT_NOT_FOUND")
    end

    it "投稿が見られなければ COMMENT_NOT_FOUND" do
      allow(Post).to receive(:visible_to).with(user).and_return(Post.none)

      expect(post_error { reply_page(root) }).to eq("COMMENT_NOT_FOUND")
    end
  end
end
