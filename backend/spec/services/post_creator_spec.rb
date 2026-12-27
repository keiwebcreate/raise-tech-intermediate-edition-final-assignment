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

    it "画像・動画はまだ付けられない" do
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
end
