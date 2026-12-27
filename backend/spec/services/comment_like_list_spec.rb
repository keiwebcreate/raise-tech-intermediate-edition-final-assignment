require "rails_helper"

# コメントにいいねした人の一覧（like.md 4.3・4.4・7章）。新しくいいねした順に20件ずつ
RSpec.describe CommentLikeList do
  let(:user) { create(:user) }
  let(:target) { create(:comment) }

  def likers(position = nil, comment_id: target.id)
    described_class.call(user: user, comment_id: comment_id, position: position)
  end

  def like(by)
    create(:comment_like, comment: target, user: by)
  end

  it "新しくいいねした順。ほかのコメントのいいねは混ざらない" do
    first, second, third = create_list(:user, 3)
    [ second, third, first ].each { |other| like(other) }
    create(:comment_like)

    people, next_cursor = likers

    expect(people).to eq([ first, third, second ])
    expect(next_cursor).to be_nil
  end

  it "21件なら続きがある" do
    others = create_list(:user, 21)
    others.each { |other| like(other) }

    first, cursor = likers
    second, last_cursor = likers(PageCursor.decode(cursor, i: :id))

    expect(first).to eq(others.reverse.first(20))
    expect(second).to eq([ others.first ])
    expect(last_cursor).to be_nil
  end

  it "ないコメント・見られないコメントは COMMENT_NOT_FOUND" do
    expect(post_error { likers(comment_id: 0) }).to eq("COMMENT_NOT_FOUND")

    comment = target
    allow(Post).to receive(:visible_to).with(user).and_return(Post.none)
    expect(post_error { likers(comment_id: comment.id) }).to eq("COMMENT_NOT_FOUND")
  end
end
