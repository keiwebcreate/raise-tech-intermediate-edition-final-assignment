require "rails_helper"

# 投稿を作る（post.md 4.1・7.2）。確かめる順は 本 404 → グループ 409 → 入力 422
RSpec.describe PostCreator do
  let(:user) { create(:user) }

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

  describe "グループ（まだ作っていないので断る）" do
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

    it "type は normal だけ" do
      [ nil, "event", "article", "video", 1 ].each do |value|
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
      expect(post_error { create_post(type: "event", content: " ", media: [ "a" ]) }.keys)
        .to contain_exactly(:content, :type, :media)
    end
  end

  describe "画像" do
    let(:not_found) { { media: [ "画像・動画が見つかりません。選び直してください" ] } }

    def keys(count)
      %w[a b c d e].first(count).map { |letter| tmp_image_key(user, letter) }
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
      [ [ tmp_image_key(create(:user)) ], [ existing ], [ mine.sub(".webp", ".mp4") ], [ "#{mine}/../x" ],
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
