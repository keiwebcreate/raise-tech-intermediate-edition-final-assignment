require "rails_helper"

RSpec.describe PostMediaChange do
  self.use_transactional_tests = false

  after do
    Post.delete_all
    User.delete_all
    Hashtag.delete_all
  end

  it "画像のない投稿への replace は post_media への DELETE を出さない" do
    post = create(:post)
    keys = [ "posts/2026/12/first.webp", "posts/2026/12/second.webp" ]
    deletes = []
    subscriber = lambda do |*args|
      sql = args.last.fetch(:sql)
      deletes << sql if sql.match?(/\A\s*DELETE\s+FROM\s+`?post_media`?\b/i)
    end

    ActiveSupport::Notifications.subscribed(subscriber, "sql.active_record") do
      described_class.replace(post, keys)
    end

    expect(deletes).to be_empty
    expect(post.media.order(:position).pluck(:s3_key, :position)).to eq([ [ keys[0], 1 ], [ keys[1], 2 ] ])
  end

  it "画像のある投稿への replace は前の行を消して送った順に付け、ほかの投稿の画像を残す" do
    post = create(:post)
    first = create(:post_medium, post: post, position: 1)
    second = create(:post_medium, post: post, position: 2)
    other = create(:post_medium)
    other_attributes = other.attributes
    keys = [ second.s3_key, "posts/2026/12/new.webp", first.s3_key ]
    post.media.load # 読み込み済みの関連も入れ替わることを確かめる

    described_class.replace(post, keys)

    expect(PostMedium.where(id: [ first.id, second.id ])).to be_empty
    expect(post.media.map(&:s3_key)).to eq(keys)
    expect(post.media.map(&:position)).to eq([ 1, 2, 3 ])
    expect(other.reload.attributes).to eq(other_attributes)
  end
end
