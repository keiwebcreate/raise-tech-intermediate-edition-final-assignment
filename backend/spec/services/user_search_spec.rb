require "rails_helper"

# ユーザー検索（US-01。user-search.md 3章・7章）
RSpec.describe UserSearch do
  # ユーザー名と表示名を指定して作る。表示名の既定は、探す言葉とぶつからないもの
  def person(username, display_name = "名無し", followers: 0)
    create(:user, username: username, display_name: display_name).tap do |user|
      followers.times { create(:follow, following: user) }
    end
  end

  def search(query, cursor: nil)
    described_class.call(query: query, cursor: cursor)
  end

  def names(query, cursor: nil)
    search(query, cursor: cursor).first.map(&:username)
  end

  def expect_code(code, &block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq(code) }
  end

  describe "当たり方" do
    it "ユーザー名の途中と、表示名の途中に当たる。当たらない人は出ない" do
      person("xxtaroxx")
      person("hanako", "山田taro郎")
      person("jiro", "次郎")

      expect(names("taro")).to contain_exactly("xxtaroxx", "hanako")
    end

    it "大文字・小文字と全角・半角は同じ（「ＴＡＲＯ」と taro、「ﾀﾛｳ」と「タロウ」）" do
      person("taro", "タロウ")

      expect(names("ＴＡＲＯ")).to eq([ "taro" ])
      expect(names("ﾀﾛｳ")).to eq([ "taro" ])
    end

    it "ひらがなとカタカナは別の文字" do
      person("taro", "タロウ")

      expect(names("たろう")).to eq([])
    end
  end

  describe "記号はただの文字" do
    before do
      person("aaa1")
      person("aaa_1")
      person("percent", "100%の人")
    end

    it "% で全員が出ない" do
      expect(names("%")).to eq([ "percent" ])
    end

    it "_ は _ の入った人だけ" do
      expect(names("_1")).to eq([ "aaa_1" ])
    end

    it "\\ と ' で失敗しない" do
      expect(names("\\")).to eq([])
      expect(names("'")).to eq([])
    end
  end

  describe "@ と空白" do
    before { person("taro") }

    [ "@taro", "＠taro", "　@ taro　", "  taro \n" ].each do |query|
      it "#{query.inspect} は taro と同じ" do
        expect(names(query)).to eq([ "taro" ])
      end
    end

    it "取る @ は1つだけ" do
      person("atto", "@taroさん")

      expect(names("@@taro")).to eq([ "atto" ])
    end

    [ nil, "", "　 ", "@", "＠ " ].each do |query|
      it "#{query.inspect} は空の一覧" do
        expect(search(query)).to eq([ [], nil ])
      end
    end
  end

  describe "入力の確かめ" do
    it "50文字は通り、51文字は q の 422" do
      expect { search("あ" * 50) }.not_to raise_error
      expect { search("あ" * 51) }.to raise_error(ApiError) { |error|
        expect(error.code).to eq("VALIDATION_ERROR")
        expect(error.errors).to eq([ { field: "q", message: "検索する言葉は50文字以内で入力してください" } ])
      }
    end

    it "数えるのは、空白と先頭の @ を取ったあと（@＋50文字は通る）" do
      expect { search("　@#{"あ" * 50}　") }.not_to raise_error
    end

    it "絵文字も1文字。NFKC で増える文字も、そろえる前に数える" do
      expect { search("📚" * 50) }.not_to raise_error
      expect { search("ﷺ" * 50) }.not_to raise_error
    end

    it "言葉が文字でない（配列・ハッシュ）は 400" do
      expect_code("BAD_REQUEST") { search([ "a" ]) }
      expect_code("BAD_REQUEST") { search(ActionController::Parameters.new(a: "b")) }
    end

    it "読めない cursor は 400。言葉が長すぎても 400 が先" do
      expect_code("BAD_REQUEST") { search("taro", cursor: "%%%") }
      expect_code("BAD_REQUEST") { search("あ" * 51, cursor: PageCursor.encode(i: 0)) }
    end
  end

  describe "並び" do
    it "① ユーザー名が同じ → ② どちらかが言葉で始まる → ③ そのほか。順位はフォロワーの数より先" do
      person("zzz_hon", followers: 3)
      person("honda", followers: 1)
      person("abc", "honの虫", followers: 2)
      person("hon")

      expect(names("hon")).to eq(%w[hon abc honda zzz_hon])
    end

    it "同じ順位はフォロワーの多い順、それも同じなら先に登録した順" do
      person("hon_a")
      person("hon_b", followers: 2)
      person("hon_c")
      person("hon_d", followers: 1)

      expect(names("hon")).to eq(%w[hon_b hon_d hon_a hon_c])
    end

    it "_ の入った名前も、完全に同じなら ① になる" do
      person("a_bc", followers: 2)
      person("a_b")

      expect(names("a_b")).to eq(%w[a_b a_bc])
    end
  end

  describe "続き" do
    def people(count)
      Array.new(count) { |n| person(format("hon%02d", n)).username }
    end

    it "21人なら続きがあり、2ページで重なりも抜けもない" do
      expected = people(21)

      first, cursor = search("hon")
      second, last_cursor = search("hon", cursor: cursor)

      expect(first.map(&:username)).to eq(expected.first(20))
      expect(second.map(&:username)).to eq(expected.last(1))
      expect(last_cursor).to be_nil
    end

    it "20人ちょうどなら nextCursor は nil" do
      people(20)

      users, cursor = search("hon")

      expect(users.size).to eq(20)
      expect(cursor).to be_nil
    end

    it "最後より先の目印は空（とても大きくても失敗しない）" do
      people(1)

      expect(search("hon", cursor: PageCursor.encode(i: 100))).to eq([ [], nil ])
      expect(search("hon", cursor: PageCursor.encode(i: PageCursor::MAX_ID))).to eq([ [], nil ])
    end
  end

  it "メールアドレスとパスワードのハッシュは読まない" do
    person("taro")

    user = search("taro").first.first

    expect(user.has_attribute?(:email)).to be(false)
    expect(user.has_attribute?(:password_digest)).to be(false)
  end
end
