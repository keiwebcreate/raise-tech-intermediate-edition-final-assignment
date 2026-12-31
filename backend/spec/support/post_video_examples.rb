# 作る・直すの両方で、S3 の失敗と保存の失敗を同じ契約で確かめる。
RSpec.shared_examples "投稿動画の保存と後始末" do
  let(:video_key) { tmp_video_key(user) }
  let(:stored_keys) { [] }
  let(:scheduled_keys) { [] }

  before do
    allow(PostVideo).to receive(:store) do |from, to:|
      expect(from).to eq(video_key)
      expect(to).to match(%r{\Aposts/\d{4}/\d{2}/[0-9a-f]{32}\.mp4\z})
      stored_keys << to
    end
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| scheduled_keys << keys.dup }
  end

  it "成功した動画の一時キーだけを確定後に1回削除予約する（#138）" do
    committed_media = []
    allow(S3ObjectsDeleteJob).to receive(:schedule) do |keys|
      expect(ActiveRecord::Base.connection.transaction_open?).to be(false)
      committed_media << PostMedium.where(s3_key: stored_keys).pluck(:s3_key)
      scheduled_keys << keys.dup
    end
    result = submit_video
    expect(result).to be_persisted
    expect(scheduled_keys).to eq([ [ video_key ] ])
    expect(committed_media).to eq([ stored_keys ])
    expect(result.reload.media.pluck(:s3_key)).to eq(stored_keys)
  end

  it "一時キーと正式キーを store に渡し、トランザクション外で1回だけ処理して video として付ける" do
    expect(PostVideo).to receive(:store).with(video_key, to: anything).once do |_, to:|
      expect(ActiveRecord::Base.connection.transaction_open?).to be(false)
      stored_keys << to
    end
    expect(MediaStorage).not_to receive(:copy)
    result = submit_video
    expect(stored_keys.size).to eq(1)
    expect(result.media.map { |medium| [ medium.media_type, medium.s3_key, medium.position ] })
      .to eq([ [ "video", stored_keys.sole, 1 ] ])
  end

  [ "MP4 の動画を選んでください", "動画は100MB・2分20秒までです" ].each do |message|
    it "Rejected #{message} は media の422相当で、正式キーと一時キーの2回を削除予約" do
      allow(PostVideo).to receive(:store) do |_, to:|
        stored_keys << to
        raise PostVideo::Rejected, message
      end
      expect(post_error { submit_video }).to eq(media: [ message ])
      expect(stored_keys.size).to eq(1)
      expect(scheduled_keys).to contain_exactly(stored_keys, [ video_key ])
      expect(PostMedium.where(s3_key: stored_keys)).to be_empty
    end
  end

  it "一時ファイルがなければ見つからない422相当で、正式キーだけ削除予約" do
    allow(PostVideo).to receive(:store) do |_, to:|
      stored_keys << to
      raise MediaStorage::NotFound
    end
    expect(post_error { submit_video }).to eq(media: [ "画像・動画が見つかりません。選び直してください" ])
    expect(stored_keys.size).to eq(1)
    expect(scheduled_keys).to eq([ stored_keys ])
  end

  [ :tool, :s3 ].each do |failure|
    it "#{failure} の障害は伝播し、部分保存した正式キーを削除予約して一時キーを残す" do
      error = failure == :tool ? VideoCommand::Unavailable.new : Aws::S3::Errors::ServiceError.new(nil, "失敗")
      allow(PostVideo).to receive(:store) do |_, to:|
        stored_keys << to
        raise error
      end
      expect { submit_video }.to raise_error(error.class)
      expect(stored_keys.size).to eq(1)
      expect(scheduled_keys).to eq([ stored_keys ])
      expect(PostMedium.where(s3_key: stored_keys)).to be_empty
    end
  end

  it "DB保存失敗では正式キーだけ削除予約して一時キーを残す" do
    allow(PostMedium).to receive(:create!).and_raise(ActiveRecord::StatementInvalid, "保存失敗")
    expect { submit_video }.to raise_error(ActiveRecord::StatementInvalid, "保存失敗")
    expect(stored_keys.size).to eq(1)
    expect(scheduled_keys).to eq([ stored_keys ])
    expect(PostMedium.where(s3_key: stored_keys)).to be_empty
  end

  it "本文に誤りがあれば store・download・Inspector を呼ばない" do
    expect(PostVideo).not_to receive(:store)
    expect(MediaStorage).not_to receive(:download)
    expect(VideoInspector).not_to receive(:call)
    expect(post_error { submit_video(content: "") }).to eq(content: [ "本文を入力してください" ])
    expect(scheduled_keys).to be_empty
  end
end
