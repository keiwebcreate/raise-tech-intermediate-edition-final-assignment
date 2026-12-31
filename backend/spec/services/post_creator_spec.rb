require "rails_helper"

RSpec.describe PostCreator, "動画" do
  self.use_transactional_tests = false
  let(:user) { create(:user) }

  after do
    Post.delete_all
    User.delete_all
  end

  def submit_video(**attributes)
    described_class.call(user: user, attributes: { type: "normal", content: "本文", media: [ video_key ], **attributes })
  end

  include_examples "投稿動画の保存と後始末"

  def insert_winner(owner, request_key)
    start = Queue.new
    thread = Thread.new do
      start.pop(timeout: 1)
      ActiveRecord::Base.connection_pool.with_connection do
        create(:post, user: owner, request_key: request_key)
      end
    end
    start << true
    thread.value
  ensure
    thread&.join
  end

  [ false, true ].each do |cached|
    it "動画の消失前に確定した同じ番号の投稿を返す（キャッシュ #{cached}、#138）" do
      request_key = "c" * 32
      winner = nil
      allow(PostVideo).to receive(:store) do |_, to:|
        stored_keys << to
        winner = insert_winner(user, request_key)
        # 別接続の INSERT では、呼び出し元の「まだない」というキャッシュは消えない。
        expect(PostInput.find_sent(user, request_key)).to be_nil if cached
        raise MediaStorage::NotFound
      end
      result = if cached
        ActiveRecord::Base.cache { submit_video(request_key: request_key) }
      else
        submit_video(request_key: request_key)
      end
      expect(result.id).to eq(winner.id)
      expect(Post.count).to eq(1)
      expect(PostMedium.count).to eq(0)
      expect(scheduled_keys).to eq([ stored_keys ])
    end
  end

  [ :no_key, :other_user, :other_error ].each do |kind|
    it "#{kind} は先行投稿を返さず入力の誤りを保つ（#138）" do
      request_key = kind == :no_key ? nil : "c" * 32
      owner = kind == :other_user ? create(:user) : user
      allow(PostVideo).to receive(:store) do |_, to:|
        stored_keys << to
        insert_winner(owner, request_key)
        raise PostVideo::Rejected, "MP4 の動画を選んでください" if kind == :other_error

        raise MediaStorage::NotFound
      end
      message = kind == :other_error ? "MP4 の動画を選んでください" : "画像・動画が見つかりません。選び直してください"
      expect { submit_video(request_key: request_key) }.to raise_error(ActiveRecord::RecordInvalid) do |error|
        expect(error.record.errors.to_hash).to eq(media: [ message ])
      end
      expect(Post.count).to eq(1)
      expect(PostMedium.count).to eq(0)
    end
  end

  it "イベント項目が不正なら動画を落とさず調べない" do
    expect(PostVideo).not_to receive(:store)
    expect(MediaStorage).not_to receive(:download)
    expect(VideoInspector).not_to receive(:call)
    errors = post_error { submit_video(type: "event", event: {}) }
    expect(errors).to have_key(:"event.title")
    expect(errors).not_to have_key(:media)
  end

  it "同じ requestKey の再送は store を増やさない" do
    first = submit_video(request_key: "a" * 32)
    expect(PostVideo).not_to receive(:store)
    result = submit_video(request_key: "a" * 32)
    expect(result.id).to eq(first.id)
    expect(Post.count).to eq(1)
  end

  it "store 中に同じ requestKey が保存されたら勝者を返し、余分な正式キーだけ消す" do
    winner = nil
    allow(PostVideo).to receive(:store) do |_, to:|
      stored_keys << to
      winner = create(:post, user: user, request_key: "a" * 32)
    end
    result = submit_video(request_key: "a" * 32)
    expect(result.id).to eq(winner.id)
    expect(stored_keys.size).to eq(1)
    expect(scheduled_keys).to eq([ stored_keys ])
    expect(PostMedium.count).to eq(0)
  end
end

# 投稿を作る（post.md 4.1・7.2）。確かめる順は 本 404 → グループ 409 → 入力 422
RSpec.describe PostCreator do
  let(:user) { create(:user) }

  describe "送り直し" do
    let(:request_key) { "a" * 32 }

    it "同じ番号はハッシュタグも1回だけ記録する" do
      expect(HashtagRecorder).to receive(:call).once.and_call_original
      first = create_post(content: "#読書会", request_key: request_key)
      second = create_post(content: "#別のタグ", request_key: request_key)
      expect(second.id).to eq(first.id)
      expect(Post.count).to eq(1)
      expect(PostHashtag.where(post_id: first.id).count).to eq(1)
      expect(Hashtag.pluck(:name)).to eq([ "読書会" ])
    end

    it "画像付きの2回目は写し直さない" do
      first = create_post(media: [ tmp_image_key(user) ], request_key: request_key)
      expect(MediaStorage).not_to receive(:copy)
      expect(create_post(media: [ tmp_image_key(user) ], request_key: request_key).id).to eq(first.id)
      expect(Post.count).to eq(1)
      expect(PostMedium.count).to eq(1)
    end

    it "ほかの人の同じ番号は別の投稿" do
      first = create_post(request_key: request_key)
      other = PostCreator.call(user: create(:user), attributes: { type: "normal", content: "本文", request_key: request_key })
      expect(other.id).not_to eq(first.id)
      expect(Post.count).to eq(2)
    end

    it "消したあとの同じ番号は新しく作る" do
      first = create_post(request_key: request_key)
      PostDeletionService.call(user: user, post_id: first.id)
      expect(create_post(request_key: request_key).id).not_to eq(first.id)
      expect(Post.count).to eq(1)
    end

    it "写している間に同じ番号が保存されたら、前の投稿を返し、余分な画像を消す予約にする" do
      winner = nil
      copied = []
      allow(MediaStorage).to receive(:copy) do |to:, **|
        copied << to
        winner = create(:post, user: user, request_key: request_key)
      end

      result = nil
      expect { result = create_post(media: [ tmp_image_key(user) ], request_key: request_key) }
        .to have_enqueued_job(S3ObjectsDeleteJob).with { |keys| expect(keys).to eq(copied) }
      expect(result.id).to eq(winner.id)
      expect(copied.size).to eq(1)
      expect(Post.count).to eq(1)
      expect(PostMedium.count).to eq(0)
    end

    it "同じ番号の投稿がない RecordNotUnique は握りつぶさず、画像を消す予約にする" do
      allow_any_instance_of(Post).to receive(:save!).and_raise(ActiveRecord::RecordNotUnique, "別の索引")
      expect do
        expect { create_post(media: [ tmp_image_key(user) ], request_key: request_key) }
          .to raise_error(ActiveRecord::RecordNotUnique, "別の索引")
      end.to have_enqueued_job(S3ObjectsDeleteJob)
        .with { |keys| expect(keys).to eq(s3_copies.map { |request| request[:params][:key] }) }
      expect(Post.count).to eq(0)
    end
  end

  def create_post(**attributes)
    PostCreator.call(user: user, attributes: { type: "normal", content: "本文" }.merge(attributes))
  end

  it "自分の投稿を作る" do
    post = create_post(content: "  はじめての投稿\n")

    expect(post).to be_persisted
    expect(post).to have_attributes(user: user, post_type: "normal", content: "はじめての投稿",
                                    book: nil, edited_at: nil)
  end

  it "本を付けられる" do
    book = create(:book)

    expect(create_post(book_id: book.id).book).to eq(book)
  end

  it "bookId・groupId が null、media が null か空の並びなら、付けないのと同じ" do
    expect(create_post(book_id: nil, group_id: nil, media: nil)).to be_persisted
    expect(create_post(media: [])).to be_persisted
  end

  describe "本" do
    it "ない本は BOOK_NOT_FOUND" do
      expect(post_error { create_post(book_id: 0) }).to eq("BOOK_NOT_FOUND")
    end

    it "整数でない bookId は BOOK_NOT_FOUND（12abc を 12 と読まない）" do
      book = create(:book)

      [ "#{book.id}abc", book.id.to_s, 1.5, true, [ book.id ], { "id" => book.id }, 2**64 ].each do |value|
        expect(post_error { create_post(book_id: value) }).to eq("BOOK_NOT_FOUND"), "book_id: #{value.inspect}"
      end
      expect(Post.count).to eq(0)
    end
  end

  describe "グループ（参加していないグループ・形の違う groupId は断る）" do
    it "groupId があれば NOT_GROUP_MEMBER" do
      [ 1, "1", "", false, [] ].each do |value|
        expect(post_error { create_post(group_id: value) }).to eq("NOT_GROUP_MEMBER"), "group_id: #{value.inspect}"
      end
      expect(Post.count).to eq(0)
    end
  end

  describe "入力" do
    it "本文が文字でなければ、入力してください（500 にしない）" do
      [ nil, 123, true, [ "a" ], { "a" => "b" } ].each do |value|
        expect(post_error { create_post(content: value) })
          .to eq(content: [ "本文を入力してください" ]), "content: #{value.inspect}"
      end
    end

    it "本文がなければ、入力してください" do
      expect(post_error { PostCreator.call(user: user, attributes: { type: "normal" }) })
        .to eq(content: [ "本文を入力してください" ])
    end

    it "type は normal と event だけ" do
      [ nil, "article", "video", 1 ].each do |value|
        expect(post_error { create_post(type: value) })
          .to eq(type: [ "投稿の種類を選び直してください" ]), "type: #{value.inspect}"
      end
    end

    it "media が並びでない・キーの形でなければ 422" do
      [ [ "tmp/1/a.webp" ], "tmp/1/a.webp", {}, "" ].each do |value|
        expect(post_error { create_post(media: value) })
          .to eq(media: [ "画像・動画が見つかりません。選び直してください" ]), "media: #{value.inspect}"
      end
    end

    it "いくつも誤りがあれば、項目ごとに返す" do
      expect(post_error { create_post(type: "video", content: " ", media: [ "a" ]) }.keys)
        .to contain_exactly(:content, :type, :media)
    end
  end

  describe "画像" do
    let(:not_found) { { media: [ "画像・動画が見つかりません。選び直してください" ] } }

    def keys(count)
      %w[a b c d e].first(count).map { |letter| tmp_image_key(user, letter) }
    end

    it "画像だけの投稿では一時キーを消す予約をしない（#138）" do
      expect(S3ObjectsDeleteJob).not_to receive(:schedule)
      expect(create_post(media: keys(1))).to be_persisted
    end

    it "一時置き場から posts/{年}/{月}/ へ写して、送った順に付ける" do
      travel_to Time.utc(2026, 3, 5, 12) do
        post = create_post(media: keys(4))

        expect(post.media.map(&:position)).to eq([ 1, 2, 3, 4 ])
        expect(post.media.map(&:media_type).uniq).to eq([ "image" ])
        expect(post.media.map(&:s3_key)).to all(match(%r{\Aposts/2026/03/[0-9a-f]{32}\.webp\z}))
        expect(s3_copies.map { |request| request[:params][:copy_source] })
          .to eq(keys(4).map { |key| "hontomo-test/#{key}" })
        expect(s3_copies.map { |request| request[:params][:key] }).to eq(post.media.map(&:s3_key))
      end
    end

    it "5枚は 422 で、何も写さない" do
      expect(post_error { create_post(media: keys(5)) }).to eq(media: [ "画像は4枚までです" ])
      expect(s3_copies).to be_empty
      expect(Post.count).to eq(0)
    end

    it "他人の一時置き場・正式な場所・動画・同じキー2つ・文字でない値は 422 で、何も写さない" do
      mine = tmp_image_key(user)
      existing = create(:post_medium).s3_key
      [ [ tmp_image_key(create(:user)) ], [ existing ], [ tmp_image_key(create(:user)).sub(".webp", ".mp4") ], [ "#{mine}/../x" ],
        [ mine, mine ], [ mine, 1 ], [ mine, nil ], [ [ mine ] ], [ { "key" => mine } ] ].each do |value|
        expect(post_error { create_post(media: value) }).to eq(not_found), "media: #{value.inspect}"
      end
      expect(s3_copies).to be_empty
    end

    it "本文の誤りがあれば、画像は写さない" do
      expect(post_error { create_post(content: "", media: keys(1)) }.keys).to eq([ :content ])
      expect(s3_copies).to be_empty
    end

    it "2枚目がもうなければ 422 にして、写した1枚目は消す" do
      MediaStorage.client.stub_responses(:copy_object, [ MediaStorage.client.stub_data(:copy_object), "NoSuchKey" ])
      error = nil

      expect { error = post_error { create_post(media: keys(2)) } }
        .to have_enqueued_job(S3ObjectsDeleteJob).with { |deleted| expect(deleted).to eq([ s3_copies.first[:params][:key] ]) }

      expect(error).to eq(not_found)
      expect(Post.count).to eq(0)
    end

    it "保存に失敗したら、写した画像を消し、投稿も残さない" do
      allow(PostMedium).to receive(:create!).and_raise(ActiveRecord::StatementInvalid, "失敗")

      expect { expect { create_post(media: keys(2)) }.to raise_error(ActiveRecord::StatementInvalid) }
        .to have_enqueued_job(S3ObjectsDeleteJob)
        .with { |deleted| expect(deleted).to eq(s3_copies.map { |request| request[:params][:key] }) }

      expect(Post.count).to eq(0)
    end
  end

  describe "2つ重なったとき" do
    it "本の 404 が、グループの 409 より先" do
      expect(post_error { create_post(book_id: 0, group_id: 1) }).to eq("BOOK_NOT_FOUND")
    end

    it "グループの 409 が、入力の 422 より先" do
      expect(post_error { create_post(group_id: 1, content: "") }).to eq("NOT_GROUP_MEMBER")
    end

    it "本の 404 が、入力の 422 より先" do
      expect(post_error { create_post(book_id: 0, content: "") }).to eq("BOOK_NOT_FOUND")
    end
  end

  describe "イベント" do
    let(:event_attributes) do
      { "title" => "  読書会  ", "starts_at" => 3.days.from_now.change(min: 0, sec: 0).iso8601,
        "ends_at" => (3.days.from_now.change(min: 0, sec: 0) + 2.hours).iso8601,
        "location_type" => "venue", "venue" => "渋谷の会議室", "capacity" => 6,
        "deadline_at" => 2.days.from_now.iso8601 }
    end

    def create_event_post(overrides = {}, **attributes)
      create_post(type: "event", event: event_attributes.merge(overrides), **attributes)
    end

    it "会場のイベントを開く。開催者の申し込みの行は作らない" do
      post = create_event_post

      expect(post.reload).to have_attributes(post_type: "event", content: "本文")
      expect(post.event).to have_attributes(title: "読書会", location_type: "venue", venue: "渋谷の会議室",
                                            online_url: nil, capacity: 6)
      expect(EventParticipation.count).to eq(0)
    end

    it "オンラインのイベントを開く。課題本も付けられる" do
      book = create(:book)
      post = create_event_post({ "location_type" => "online", "online_url" => "https://example.com/room" },
                               book_id: book.id)

      expect(post.reload.book).to eq(book)
      expect(post.event).to have_attributes(location_type: "online", venue: nil,
                                            online_url: "https://example.com/room")
    end

    it "本文とイベントの誤りを、1回で全部返す" do
      errors = post_error { create_event_post({ "title" => "", "capacity" => "6", "starts_at" => nil }, content: " ") }

      expect(errors).to eq(content: [ "本文を入力してください" ], "event.title": [ "題名を入力してください" ],
                           "event.starts_at": [ "開始日時を入力してください" ],
                           "event.capacity": [ "定員は2〜100人で入力してください" ])
      expect([ Post.count, Event.count ]).to eq([ 0, 0 ])
    end

    it "イベントの誤りがあれば、投稿も画像も残らない" do
      errors = post_error { create_event_post({ "venue" => "" }, media: [ tmp_image_key(user) ]) }

      expect(errors.keys).to eq([ :"event.venue" ])
      expect(s3_copies).to be_empty
      expect(Post.count).to eq(0)
    end

    it "event がない・ハッシュでないときは、項目ごとの誤り" do
      [ nil, [ "a" ], "a" ].each do |value|
        errors = post_error { create_post(type: "event", event: value) }

        expect(errors.keys).to contain_exactly(
          :"event.title", :"event.starts_at", :"event.ends_at", :"event.location_type", :"event.capacity",
          :"event.deadline_at"
        ), value.inspect
      end
    end

    it "ふつうの投稿に event が付いていれば断る" do
      expect(post_error { create_post(event: event_attributes) }).to eq(type: [ "投稿の種類を選び直してください" ])
      expect([ Post.count, Event.count ]).to eq([ 0, 0 ])
    end

    it "グループは 409 のまま" do
      expect(post_error { create_event_post({}, group_id: 1) }).to eq("NOT_GROUP_MEMBER")
    end

    it "イベントの保存に失敗したら、投稿も残らない" do
      allow_any_instance_of(Event).to receive(:save!).and_raise(ActiveRecord::StatementInvalid, "失敗")

      expect { create_event_post }.to raise_error(ActiveRecord::StatementInvalid)
      expect([ Post.count, Event.count ]).to eq([ 0, 0 ])
    end

    it "説明のハッシュタグも記録する" do
      post = create_event_post({}, content: "一緒に読みます #読書会")

      expect(PostHashtag.where(post_id: post.id).count).to eq(1)
    end
  end

  describe "ハッシュタグ" do
    def names_of(post)
      PostHashtag.where(post_id: post.id).joins(:hashtag).pluck("hashtags.name")
    end

    it "本文のハッシュタグを記録する" do
      post = create_post(content: "読了 #読書会")

      expect(names_of(post)).to eq([ "読書会" ])
    end

    it "入力の誤りなら何も残らない" do
      expect(post_error { create_post(content: "#読書会", type: "video") }).to be_present

      expect([ Post.count, Hashtag.count ]).to eq([ 0, 0 ])
    end

    it "記録に失敗したら、投稿も残らない" do
      allow(HashtagRecorder).to receive(:call).and_raise(ActiveRecord::Deadlocked)

      expect { create_post(content: "#読書会") }.to raise_error(ActiveRecord::Deadlocked)
      expect(Post.count).to eq(0)
    end
  end
end

RSpec.describe PostInput, "グループの受け渡し" do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, :approval) }

  it "find_group(nil, user) は nil" do
    expect(described_class.find_group(nil, user)).to be_nil
  end

  %w[owner member].each do |role|
    it "find_group は #{role} の整数の番号から Group を返す" do
      actor = role == "owner" ? group.owner : user
      create(:group_membership, group: group, user: user) if role == "member"
      expect(described_class.find_group(group.id, actor)).to eq(group)
    end
  end

  it "グループ外の recheck_group! は groups を一度も読まない" do
    post = create(:post, user: user)
    queries = recorded_sql { Post.transaction { described_class.recheck_group!(post) } }
    expect(queries.grep(/`groups`/)).to be_empty
  end
end

RSpec.describe PostCreator, "グループへの投稿" do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, :approval) }

  def submit(**attributes)
    described_class.call(user: user, attributes: { type: "normal", content: "本文", **attributes })
  end

  %w[normal event].each do |type|
    %w[owner member].each do |role|
      it "#{role} は #{type} をグループに出せる" do
        actor = role == "owner" ? group.owner : user
        create(:group_membership, group: group, user: user) if role == "member"
        result = described_class.call(user: actor, attributes: {
          type: type, content: "本文", group_id: group.id, event: (event_input if type == "event")
        })
        expect(result.reload.group).to eq(group)
        expect(result.event.present?).to be(type == "event")
      end
    end

    %w[string float array missing pending left stranger].each do |invalid|
      it "#{type}：#{invalid} のグループ指定は 409 で行も画像も残らない" do
        create(:group_membership, group: group, user: user) if %w[string float array].include?(invalid)
        create(:group_membership, :pending, group: group, user: user) if invalid == "pending"
        create(:group_membership, group: group, user: user).destroy! if invalid == "left"
        value = case invalid
        when "string" then group.id.to_s
        when "float" then group.id.to_f
        when "array" then [ group.id ]
        when "missing" then 0
        else group.id
        end
        expect(MediaStorage).not_to receive(:copy)
        expect_api_error("NOT_GROUP_MEMBER") do
          submit(type: type, group_id: value, event: (event_input if type == "event"), media: [ tmp_image_key(user) ])
        end
        expect([ Post.count, Event.count, PostMedium.count ]).to eq([ 0, 0, 0 ])
      end
    end

    it "#{type}：find_group のあとに退会すると保存直前の再確認で 409、コピー画像は削除予約" do
      membership = create(:group_membership, group: group, user: user)
      allow(PostInput).to receive(:find_group).and_wrap_original do |original, *args|
        original.call(*args).tap { membership.destroy! }
      end
      copies = []
      allow(MediaStorage).to receive(:copy) { |to:, **| copies << to }
      expect(S3ObjectsDeleteJob).to receive(:schedule) { |keys| expect(keys).to eq(copies) }

      expect_api_error("NOT_GROUP_MEMBER") do
        submit(type: type, group_id: group.id, event: (event_input if type == "event"), media: [ tmp_image_key(user) ])
      end
      expect(copies.size).to eq(1)
      expect([ Post.count, Event.count, PostMedium.count ]).to eq([ 0, 0, 0 ])
    end
  end

  it "同じ requestKey は退会後も前の投稿を返し、ハッシュタグと画像を増やさない" do
    membership = create(:group_membership, group: group, user: user)
    first = submit(group_id: group.id, request_key: "a" * 32, content: "#前の言葉", media: [ tmp_image_key(user) ])
    membership.destroy!
    expect(MediaStorage).not_to receive(:copy)

    result = submit(group_id: group.id, request_key: "a" * 32, book_id: 0, content: "")

    expect(result.id).to eq(first.id)
    expect([ Post.count, PostMedium.count, PostHashtag.count ]).to eq([ 1, 1, 1 ])
  end

  it "グループなしは groups を読まず、nil の指定で作れる" do
    queries = recorded_sql { expect(submit(group_id: nil)).to be_persisted }
    expect(queries.grep(/`groups`/)).to be_empty
  end

  it "本の 404 はグループの 409 より先" do
    expect_api_error("BOOK_NOT_FOUND") { submit(book_id: 0, group_id: group.id, content: "") }
  end

  it "グループの 409 は本文の 422 より先" do
    expect_api_error("NOT_GROUP_MEMBER") { submit(group_id: group.id, content: "") }
  end

  it "メンバーなら入力の 422 まで確かめる" do
    create(:group_membership, group: group, user: user)
    expect { submit(group_id: group.id, content: "") }.to raise_error(ActiveRecord::RecordInvalid)
    expect(Post.count).to eq(0)
  end

  it "番号の 400 は本とグループより先" do
    expect_api_error("BAD_REQUEST") { submit(request_key: "x", book_id: 0, group_id: group.id) }
  end

  [ -1, 2**64 ].each do |value|
    it "groupId の #{value} は 409 NOT_GROUP_MEMBER で、何も残らない" do
      expect_api_error("NOT_GROUP_MEMBER") { submit(group_id: value) }
      expect(Post.count).to eq(0)
    end
  end
end

# 画像を写す間に承認制へ変わった投稿が、古い参加方法でハッシュタグの日時を変えると、
# 検索の並びから、中で使われたことが分かる。別の接続の確定を使うので、テストをトランザクションで包まない
RSpec.describe PostCreator, "確かめ直したグループの参加方法" do
  self.use_transactional_tests = false

  let!(:owner) { create(:user) }
  let!(:user) { create(:user) }
  let!(:group) { create(:group, owner: owner) }
  let!(:used_at) { 1.day.ago.change(usec: 0) }
  let!(:hashtag) { Hashtag.create!(name: "読書", last_used_at: used_at, created_at: used_at) }

  before { create(:group_membership, group: group, user: user) }

  after do
    Post.where(user_id: [ owner.id, user.id ]).delete_all
    Group.where(owner_id: owner.id).delete_all
    User.where(id: [ owner.id, user.id ]).delete_all
    Hashtag.delete_all
  end

  def submit
    described_class.call(user: user, attributes: { type: "normal", content: "#読書", group_id: group.id,
                                                   media: [ tmp_image_key(user) ] })
  end

  it "参加方法が変わらなければ、もうあるハッシュタグの日時は変わる" do
    allow(MediaStorage).to receive(:copy)

    submit

    expect(hashtag.reload.last_used_at).to be > used_at
  end

  it "画像を写す間に承認制へ変わったら、投稿はできて、もうあるハッシュタグの日時は変わらない" do
    changed = false
    allow(MediaStorage).to receive(:copy) do
      # ほかの人（管理者）の変更を、別の接続で確定させる
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          Group.where(id: group.id).update_all(join_policy: "approval")
        end
      end.join
      changed = true
    end

    post = submit

    expect(changed).to be(true)
    expect(post.reload.group_id).to eq(group.id)
    expect(PostHashtag.where(post_id: post.id, hashtag_id: hashtag.id)).to be_present
    expect(hashtag.reload.last_used_at).to eq(used_at)
  end
end
