require "rails_helper"

# グループを探す（GR-02。group.md 4.2・7章）
RSpec.describe GroupSearch do
  def search(query, cursor: nil)
    described_class.call(query: query, cursor: cursor)
  end

  def names(query, cursor: nil)
    search(query, cursor: cursor).first.map(&:name)
  end

  def expect_code(code, &block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq(code) }
  end

  it "言葉がなければ、承認制も含めた全部を新しく作られた順に返す" do
    create(:group, name: "古い", created_at: 2.days.ago)
    create(:group, :approval, name: "新しい", created_at: 1.hour.ago)
    create(:group, name: "中くらい", created_at: 1.day.ago)

    [ nil, "", "　 " ].each do |query|
      expect(names(query)).to eq(%w[新しい 中くらい 古い])
    end
  end

  it "名前の途中に当たり、全角・半角と大文字・小文字は同じ" do
    create(:group, name: "週末のＲｕｂｙ読書会")
    create(:group, name: "別の集まり")

    expect(names("ruby")).to eq([ "週末のＲｕｂｙ読書会" ])
    expect(names("　ＲＵＢＹ ")).to eq([ "週末のＲｕｂｙ読書会" ])
  end

  it "ひらがなとカタカナは別の文字" do
    create(:group, name: "タロウの会")

    expect(names("たろう")).to eq([])
  end

  it "% と _ はただの文字" do
    create(:group, name: "100%の会")
    create(:group, name: "a_b の会")
    create(:group, name: "axb の会")

    expect(names("%")).to eq([ "100%の会" ])
    expect(names("a_b")).to eq([ "a_b の会" ])
    expect(names("\\")).to eq([])
  end

  it "50文字までは探し、51文字は 422" do
    expect(names("あ" * 50)).to eq([])
    expect { search("あ" * 51) }.to raise_error(ApiError) { |error|
      expect(error.errors).to eq([ { field: "q", message: "検索する言葉は50文字以内で入力してください" } ])
    }
  end

  it "文字でない言葉と、読めない目印は 400。長すぎる言葉より目印が先" do
    expect_code("BAD_REQUEST") { search([ "a" ]) }
    expect_code("BAD_REQUEST") { search("\xff".dup.force_encoding("UTF-8")) }
    expect_code("BAD_REQUEST") { search("あ" * 51, cursor: "xxx") }
  end

  it "まったく同じ日時がページの境目をまたいでも、抜けも重なりもない" do
    owner = create(:user)
    at = 1.day.ago.change(usec: 123_456)
    groups = create_list(:group, 25, owner: owner, created_at: at)

    first, cursor = search(nil)
    second, last_cursor = search(nil, cursor: cursor)

    expect(first.size).to eq(20)
    expect((first + second).map(&:id)).to eq(groups.map(&:id).reverse)
    expect(last_cursor).to be_nil
  end

  it "続きは、言葉で絞ったまま" do
    owner = create(:user)
    matched = create_list(:group, 21, owner: owner, name: "読書会")
    create(:group, owner: owner, name: "別")

    _, cursor = search("読書")

    expect(search("読書", cursor: cursor).first.map(&:id)).to eq([ matched.first.id ])
  end
end
