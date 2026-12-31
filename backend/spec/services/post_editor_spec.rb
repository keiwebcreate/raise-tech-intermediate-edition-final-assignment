require "rails_helper"

RSpec.describe PostEditor, "動画" do
  self.use_transactional_tests = false
  let(:user) { create(:user) }
  let(:target) { create(:post, user: user) }

  after do
    Post.delete_all
    User.delete_all
  end

  def submit_video(**attributes)
    described_class.call(user: user, post_id: target.id, attributes: { media: [ video_key ], **attributes })
  end

  include_examples "投稿動画の保存と後始末"

  it "画像を動画に替えて古い画像と使い終わった一時動画を消す" do
    image = create(:post_medium, post: target)
    result = submit_video
    expect(result.media.sole.media_type).to eq("video")
    expect(scheduled_keys).to eq([ [ image.s3_key ], [ video_key ] ])
  end

  it "動画を画像に替えて古い動画だけ消す" do
    video = create(:post_medium, post: target, media_type: "video", s3_key: "posts/2026/12/old.mp4")
    expect(PostVideo).not_to receive(:store)
    result = described_class.call(user: user, post_id: target.id, attributes: { media: [ tmp_image_key(user) ] })
    expect(result.media.sole.media_type).to eq("image")
    expect(scheduled_keys).to eq([ [ video.s3_key ] ])
  end

  it "動画を外すと古い動画だけ消す" do
    video = create(:post_medium, post: target, media_type: "video", s3_key: "posts/2026/12/old.mp4")
    expect(PostVideo).not_to receive(:store)
    result = described_class.call(user: user, post_id: target.id, attributes: { media: [] })
    expect(result.media).to be_empty
    expect(scheduled_keys).to eq([ [ video.s3_key ] ])
  end

  [ false, true ].each do |send_media|
    it "本文だけ直す（既存キー送信 #{send_media}）と動画は写さず調べずそのまま" do
      video = create(:post_medium, post: target, media_type: "video", s3_key: "posts/2026/12/kept.mp4")
      expect(PostVideo).not_to receive(:store)
      expect(MediaStorage).not_to receive(:copy)
      expect(MediaStorage).not_to receive(:download)
      expect(VideoInspector).not_to receive(:call)
      attributes = { content: "変更後" }
      attributes[:media] = [ video.s3_key ] if send_media
      result = described_class.call(user: user, post_id: target.id, attributes: attributes)
      expect(result.media.sole).to have_attributes(media_type: "video", s3_key: video.s3_key)
      expect(scheduled_keys).to be_empty
    end
  end

  it "store 中に投稿が消えれば POST_NOT_FOUND で、正式キーを削除予約" do
    target_id = target.id
    allow(PostVideo).to receive(:store) do |_, to:|
      stored_keys << to
      Post.where(id: target_id).delete_all
    end
    expect { submit_video }.to raise_error(ApiError) { |error| expect(error.code).to eq("POST_NOT_FOUND") }
    expect(stored_keys.size).to eq(1)
    expect(scheduled_keys).to eq([ stored_keys ])
    expect(Post.exists?(target_id)).to be(false)
  end
end

# 投稿を直す（post.md 4.4・7.2）。本人だけ。送られた項目だけ変える
RSpec.describe PostEditor do
  let(:user) { create(:user) }
  let(:book) { create(:book) }
  let(:post) { create(:post, user: user, book: book, content: "はじめの本文", created_at: 1.day.ago) }

  def edit(attributes, post_id: post.id)
    PostEditor.call(user: user, post_id: post_id, attributes: attributes)
  end

  it "本文を直すと editedAt が入り、createdAt は変わらない" do
    created_at = post.reload.created_at

    edited = edit({ content: " 直した本文 " })

    expect(edited.content).to eq("直した本文")
    expect(edited.edited_at).to be_within(5.seconds).of(Time.current)
    expect(edited.reload.created_at).to eq(created_at)
  end

  it "何も変わらなければ editedAt は入らない" do
    [ {}, { content: "はじめの本文" }, { content: "はじめの本文\n" }, { book_id: book.id }, { media: [] },
      { media: nil } ].each do |attributes|
      expect(edit(attributes).reload.edited_at).to be_nil, "attributes: #{attributes.inspect}"
    end
  end

  it "一度直した投稿を無変更で保存しても、editedAt は前のまま" do
    edited_at = edit({ content: "直した本文" }).reload.edited_at

    expect(edit({ content: "直した本文" }).reload.edited_at).to eq(edited_at)
  end

  describe "本" do
    it "bookId を送らなければそのまま" do
      expect(edit({ content: "直した本文" }).book).to eq(book)
    end

    it "bookId: null で外す" do
      edited = edit({ book_id: nil })

      expect(edited.reload.book).to be_nil
      expect(edited.edited_at).to be_present
    end

    it "別の本に替える" do
      other = create(:book)

      edited = edit({ book_id: other.id })

      expect(edited.reload.book).to eq(other)
      expect(edited.edited_at).to be_present
    end

    it "ない本・整数でない bookId は BOOK_NOT_FOUND で、何も変えない" do
      [ 0, "#{book.id}abc", [ book.id ] ].each do |value|
        expect(post_error { edit({ book_id: value, content: "直した本文" }) }).to eq("BOOK_NOT_FOUND")
      end
      expect(post.reload.content).to eq("はじめの本文")
    end
  end

  it "ふつうの投稿に event があれば 422 で、何も変えない" do
    [ { "title" => "新しい題名" }, {}, "a", false ].each do |value|
      expect(post_error { edit({ content: "直した本文", event: value }) })
        .to eq(event: [ "イベントの内容が正しくありません" ]), "event: #{value.inspect}"
    end
    expect(post.reload).to have_attributes(content: "はじめの本文", edited_at: nil)
  end

  it "イベントの投稿も、本文は直せる。event が null なら送っていないのと同じ" do
    event = create(:event, post: create(:post, user: user, post_type: "event"))

    edited = edit({ content: "直した説明", event: nil }, post_id: event.post_id)

    expect(edited.reload).to have_attributes(content: "直した説明", post_type: "event")
  end

  # 定員を守るため（database-design.md 6.1 の6）。ふつうの投稿は変えない
  it "イベントの投稿を直すときだけ、READ COMMITTED にする" do
    event = create(:event, post: create(:post, user: user, post_type: "event"))
    levels = []
    allow(Post).to receive(:transaction).and_wrap_original do |original, **options, &block|
      levels << options[:isolation]
      original.call(**options, &block)
    end

    edit({ content: "直した本文" })
    edit({ content: "直した説明" }, post_id: event.post_id)

    expect(levels).to eq([ nil, :read_committed ])
  end

  it "type と groupId は送っても無視する" do
    edited = edit({ type: "article", group_id: 1 })

    expect(edited.reload).to have_attributes(post_type: "normal", edited_at: nil)
  end

  describe "入力の誤り" do
    it "本文が空・文字でなければ 422 で、何も変えない" do
      [ "", "　", nil, 1, [ "a" ], { "a" => "b" } ].each do |value|
        expect(post_error { edit({ content: value }) })
          .to eq(content: [ "本文を入力してください" ]), "content: #{value.inspect}"
      end
      expect(post.reload.content).to eq("はじめの本文")
    end

    it "281文字は 422" do
      expect(post_error { edit({ content: "あ" * 281 }) }).to eq(content: [ "280文字以内で入力してください" ])
    end
  end

  describe "画像" do
    let(:not_found) { { media: [ "画像・動画が見つかりません。選び直してください" ] } }
    let(:first) { create(:post_medium, post: post, position: 1).s3_key }
    let(:second) { create(:post_medium, post: post, position: 2).s3_key }

    before { [ first, second ] }

    def media_keys
      PostMedium.where(post_id: post.id).order(:position).pluck(:s3_key)
    end

    def copied_keys
      s3_copies.map { |request| request[:params][:key] }
    end

    it "media を送らなければ、そのまま" do
      expect { edit({ content: "直した本文" }) }.not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(media_keys).to eq([ first, second ])
    end

    it "同じ並びを送れば「編集済み」にしない" do
      expect { edit({ media: [ first, second ] }) }.not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(post.reload.edited_at).to be_nil
      expect(s3_copies).to be_empty
    end

    it "並びを変えるだけでも「編集済み」。何も消さない" do
      expect { edit({ media: [ second, first ] }) }.not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(media_keys).to eq([ second, first ])
      expect(post.reload.edited_at).to be_present
    end

    it "外した画像だけを消す。返す投稿にも反映する" do
      edited = nil

      expect { edited = edit({ media: [ second ] }) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ first ])

      expect(media_keys).to eq([ second ])
      expect(edited.media.map(&:s3_key)).to eq([ second ])
      expect(edited.edited_at).to be_present
    end

    it "残すものと足すものを、送った順に付ける" do
      edit({ media: [ tmp_image_key(user), second ] })

      expect(media_keys).to eq([ copied_keys.sole, second ])
    end

    it "空の並びなら全部外す" do
      expect { edit({ media: [] }) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ first, second ])

      expect(media_keys).to be_empty
      expect(post.reload.edited_at).to be_present
    end

    it "ほかの投稿の画像（自分の投稿でも）・他人の一時置き場は 422 で、何も変えない" do
      another = create(:post_medium, post: create(:post, user: user)).s3_key

      [ another, tmp_image_key(create(:user)) ].each do |key|
        expect(post_error { edit({ media: [ first, key ] }) }).to eq(not_found), "key: #{key}"
      end
      expect(media_keys).to eq([ first, second ])
      expect(s3_copies).to be_empty
    end

    it "合わせて5枚は 422" do
      keys = [ first, second ] + %w[a b c].map { |letter| tmp_image_key(user, letter) }

      expect(post_error { edit({ media: keys }) }).to eq(media: [ "画像は4枚までです" ])
      expect(s3_copies).to be_empty
    end

    it "写すのに失敗したら、写した分を消して、何も変えない" do
      MediaStorage.client.stub_responses(:copy_object, [ MediaStorage.client.stub_data(:copy_object), "NoSuchKey" ])
      error = nil

      expect { error = post_error { edit({ media: [ tmp_image_key(user, "a"), tmp_image_key(user, "b") ] }) } }
        .to have_enqueued_job(S3ObjectsDeleteJob).with { |deleted| expect(deleted).to eq([ copied_keys.first ]) }

      expect(error).to eq(not_found)
      expect(media_keys).to eq([ first, second ])
    end

    # 確かめてから保存するまでの間に、別の操作が入った場合（ロックの中で確かめ直す）
    it "写している間に残す画像が外されたら 422 にして、写した分を消す" do
      allow(MediaStorage).to receive(:copy) { PostMedium.where(s3_key: first).delete_all }
      error = nil

      expect { error = post_error { edit({ media: [ first, tmp_image_key(user) ] }) } }
        .to have_enqueued_job(S3ObjectsDeleteJob)

      expect(error).to eq(not_found)
      expect(media_keys).to eq([ second ])
    end

    it "写している間に投稿が消されたら POST_NOT_FOUND で、写した分を消す" do
      target = post.id
      copied = nil
      allow(MediaStorage).to receive(:copy) do |to:, **|
        copied = to
        Post.where(id: target).delete_all
      end
      error = nil

      expect { error = post_error { edit({ media: [ tmp_image_key(user) ] }, post_id: target) } }
        .to have_enqueued_job(S3ObjectsDeleteJob).with { |deleted| expect(deleted).to eq([ copied ]) }

      expect(error).to eq("POST_NOT_FOUND")
    end
  end

  describe "他人の投稿" do
    it "POST_NOT_FOUND で、変わらない" do
      other = create(:post, content: "他人の本文")

      expect(post_error { edit({ content: "書き換え" }, post_id: other.id) }).to eq("POST_NOT_FOUND")
      expect(other.reload).to have_attributes(content: "他人の本文", edited_at: nil)
    end

    it "投稿の 404 が、本の 404 や入力の 422 より先" do
      other = create(:post)

      expect(post_error { edit({ book_id: 0, content: "" }, post_id: other.id) }).to eq("POST_NOT_FOUND")
    end

    it "ない投稿も POST_NOT_FOUND" do
      expect(post_error { edit({}, post_id: 0) }).to eq("POST_NOT_FOUND")
    end
  end

  describe "ハッシュタグ" do
    def names_of(post)
      PostHashtag.where(post_id: post.id).joins(:hashtag).pluck("hashtags.name")
    end

    it "本文を直すと記録し直す" do
      edit({ content: "#読書" })
      edit({ content: "#映画" })

      expect(names_of(post)).to eq([ "映画" ])
    end

    it "本文を変えなければ記録しない（本だけ変える・同じ本文を送る）" do
      post
      expect(HashtagRecorder).not_to receive(:call)

      edit({ book_id: nil })
      edit({ content: "はじめの本文" })
    end

    it "入力の誤りなら何も変わらない" do
      edit({ content: "#読書" })

      expect(post_error { edit({ content: "#映画 #{'あ' * 280}" }) }).to be_present

      expect(names_of(post)).to eq([ "読書" ])
    end

    it "記録に失敗したら、本文も変わらない" do
      post
      allow(HashtagRecorder).to receive(:call).and_raise(ActiveRecord::Deadlocked)

      expect { edit({ content: "#映画" }) }.to raise_error(ActiveRecord::Deadlocked)
      expect(post.reload.content).to eq("はじめの本文")
    end
  end
end

RSpec.describe PostEditor, "退会後の投稿" do
  let(:user) { create(:user) }

  it "退会した自分の投稿を編集でき、group_id を送っても場所は変わらない" do
    group = create(:group, :approval)
    membership = create(:group_membership, group: group, user: user)
    target = create(:post, group: group, user: user)
    membership.destroy!

    described_class.call(user: user, post_id: target.id, attributes: { content: "変更", group_id: nil })

    expect(target.reload).to have_attributes(content: "変更", group_id: group.id)
  end
end
