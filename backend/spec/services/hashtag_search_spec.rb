require "rails_helper"

# ハッシュタグを探す（hashtag.md 4.3・7章）
RSpec.describe HashtagSearch do
  let(:viewer) { create(:user) }
  let(:base) { Time.utc(2026, 12, 1, 0, 0, 0) }

  def use(name, at: base)
    post = create(:post, content: "##{name}", created_at: at)
    Post.transaction { HashtagRecorder.call(post: post, text: post.content, at: at) }
    post
  end

  def search(query)
    HashtagSearch.call(query: query, viewer: viewer).map(&:name)
  end

  def error_of(query)
    HashtagSearch.call(query: query, viewer: viewer)
    nil
  rescue ApiError => error
    error
  end

  it "前方一致が、日時の新しい部分一致より先。同じ順位は last_used_at の新しい順" do
    use("読書会", at: base)
    use("読書メモ", at: base + 1)
    use("秋の読書", at: base + 2)
    use("映画", at: base + 3)

    expect(search("読書")).to eq(%w[読書メモ 読書会 秋の読書])
  end

  it "最後に使われた日時が同じなら、新しく作ったほうが先" do
    use("sf_a")
    use("sf_b")

    expect(search("sf")).to eq(%w[sf_b sf_a])
  end

  it "#・＃・全角・大文字の言葉でも同じ" do
    use("sf")

    [ "SF", "#sf", "＃ＳＦ " ].each do |query|
      expect(search(query)).to eq([ "sf" ]), "query: #{query.inspect}"
    end
  end

  it "% と _ はただの文字" do
    use("a_b")
    use("axb")

    expect(search("%")).to eq([])
    expect(search("a_")).to eq([ "a_b" ])
  end

  it "20件まで" do
    21.times { |i| use("読書#{i}", at: base + i) }

    expect(search("読書").size).to eq(20)
  end

  it "投稿のないハッシュタグは出ない" do
    use("読書")
    Post.delete_all

    expect(search("読書")).to eq([])
  end

  it "見てよい投稿がないハッシュタグは出ない（N-25）" do
    hidden = use("秘密の読書")
    use("読書")
    allow(Post).to receive(:visible_to).with(viewer).and_return(Post.where.not(id: hidden.id))

    expect(search("読書")).to eq([ "読書" ])
  end

  it "30文字は探せる" do
    use("あ" * 30)

    expect(search("あ" * 30)).to eq([ "あ" * 30 ])
  end

  it "q がない・空・# だけ・31文字以上は VALIDATION_ERROR（field は q）" do
    [ nil, "", "  ", "#", "＃＃ ", "あ" * 31 ].each do |query|
      error = error_of(query)

      expect(error&.code).to eq("VALIDATION_ERROR"), "query: #{query.inspect}"
      expect(error.errors).to eq([ { field: "q", message: "ハッシュタグは30文字以内で入力してください" } ])
    end
  end

  it "長さは、そろえた形で数える（NFKC で増える文字）" do
    expect(error_of("㍿" * 8)&.code).to eq("VALIDATION_ERROR") # 4文字 × 8 = 32文字
  end

  it "文字列でない q・壊れた文字は BAD_REQUEST" do
    [ [ "読書" ], { "a" => "b" }, 1, "\xff".dup.force_encoding("UTF-8") ].each do |query|
      expect(error_of(query)&.code).to eq("BAD_REQUEST"), "query: #{query.inspect}"
    end
  end
end
