require "rails_helper"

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

    it "画像・動画はまだ付けられない" do
      expect(post_error { edit({ media: [ "tmp/1/a.webp" ] }) })
        .to eq(media: [ "画像・動画が見つかりません。選び直してください" ])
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
end
