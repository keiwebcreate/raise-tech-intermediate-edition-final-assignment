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

RSpec.describe PostMediaChange, "動画のキーと誤りの順" do
  let(:user) { create(:user) }
  let(:post) { build(:post, user: user) }

  def check(value, existing = [])
    described_class.new(user: user, value: value).check(post, existing)
    post.errors[:media]
  end

  it "並び以外は見つからない" do
    expect(check("video.mp4")).to eq([ "画像・動画が見つかりません。選び直してください" ])
  end

  it "5つ以上で全部 mp4 は、重複や他人のキーより本数が先" do
    expect(check([ tmp_video_key(create(:user)) ] * 5)).to eq([ "動画は1本までです" ])
  end

  it "5つ以上で画像があれば、不正キーや混在より画像枚数が先" do
    expect(check([ tmp_video_key(user) ] * 4 + [ 1 ])).to eq([ "画像は4枚までです" ])
  end

  it "重複は動画の本数より先" do
    expect(check([ tmp_video_key(user) ] * 2)).to eq([ "画像・動画が見つかりません。選び直してください" ])
  end

  it "使えないキーは画像と動画の混在より先" do
    expect(check([ tmp_image_key(user), tmp_video_key(create(:user)) ]))
      .to eq([ "画像・動画が見つかりません。選び直してください" ])
  end

  it "混在は動画の本数より先" do
    expect(check([ tmp_image_key(user), tmp_video_key(user), tmp_video_key(user, "b") ]))
      .to eq([ "画像と動画は一緒に投稿できません" ])
  end

  it "違う動画が2つなら動画は1本まで" do
    expect(check([ tmp_video_key(user), tmp_video_key(user, "b") ])).to eq([ "動画は1本までです" ])
  end

  it "自分の動画を1つ受ける" do
    expect(check([ tmp_video_key(user) ])).to be_empty
  end

  it "全体一致しない動画キーを受けない" do
    key = tmp_video_key(user)
    [ "#{key}\n", "#{key}/../a", key.upcase, 1, nil ].each do |bad|
      post.errors.clear
      expect(check([ bad ])).to eq([ "画像・動画が見つかりません。選び直してください" ])
    end
  end

  it "ほかの投稿の正式な動画キーを受けない" do
    expect(check([ "posts/2026/12/#{'b' * 32}.mp4" ]))
      .to eq([ "画像・動画が見つかりません。選び直してください" ])
  end

  it "replace は mp4 を video、webp を image で保存する" do
    saved = create(:post, user: user)
    keys = [ "posts/2026/12/#{'a' * 32}.mp4", "posts/2026/12/#{'b' * 32}.webp" ]
    described_class.replace(saved, keys)
    expect(saved.media.map { |medium| [ medium.s3_key, medium.media_type, medium.position ] })
      .to eq([ [ keys.first, "video", 1 ], [ keys.last, "image", 2 ] ])
  end
end
