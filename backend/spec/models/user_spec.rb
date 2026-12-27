require "rails_helper"

# ユーザー（authentication.md 3.1・5章、database-design.md 3.1）
RSpec.describe User do
  # そろえた後の値と、その項目のエラーの文言を返す
  def errors_on(field, **attributes)
    user = build(:user, **attributes)
    user.valid?
    user.errors[field]
  end

  it "決まりどおりの値なら保存できる" do
    expect(build(:user).save).to be(true)
  end

  describe "パスワード" do
    let(:message) { "パスワードは8〜64文字の半角英数字・記号で入力してください" }

    it "8文字と64文字は通る" do
      expect(errors_on(:password, password: "a" * 8)).to be_empty
      expect(errors_on(:password, password: "~!" * 32)).to be_empty
    end

    it "7文字と65文字は断る" do
      expect(errors_on(:password, password: "a" * 7)).to eq([ message ])
      expect(errors_on(:password, password: "a" * 65)).to eq([ message ])
    end

    it "空・nil は断る" do
      expect(errors_on(:password, password: "")).to eq([ message ])
      expect(errors_on(:password, password: nil)).to eq([ message ])
    end

    it "空白・全角・日本語は断る" do
      expect(errors_on(:password, password: "pass word1")).to eq([ message ])
      expect(errors_on(:password, password: "ｐａｓｓｗｏｒｄ")).to eq([ message ])
      expect(errors_on(:password, password: "ぱすわーどです！")).to eq([ message ])
    end

    it "NUL 文字が入っていても、例外にならずに断る" do
      expect(errors_on(:password, password: "abcd\u0000efgh")).to eq([ message ])
    end

    it "bcrypt のハッシュにして持つ" do
      user = create(:user, password: "password123")

      expect(user.password_digest).to start_with("$2a$")
      expect(user.authenticate("password123")).to eq(user)
      expect(user.authenticate("password124")).to be(false)
    end

    it "読み直したユーザーは、パスワードを入れなくても表示名を変えられる" do
      user = User.find(create(:user).id)

      expect(user.update(display_name: "新しい名前")).to be(true)
    end
  end

  describe "ユーザー名" do
    let(:message) { "ユーザー名は3〜15文字の半角英数字と _ で入力してください" }

    it "3文字と15文字は通る" do
      expect(errors_on(:username, username: "a_1")).to be_empty
      expect(errors_on(:username, username: "a" * 15)).to be_empty
    end

    it "2文字と16文字、使えない文字は断る" do
      [ "ab", "a" * 16, "ab-c", "ab c", "たろう", "ａｂｃ", "abc\n" ].each do |username|
        expect(errors_on(:username, username: username)).to eq([ message ]), username.inspect
      end
    end

    it "小文字にそろえて保存する" do
      expect(create(:user, username: "Taro_01").username).to eq("taro_01")
    end

    it "大文字・小文字が違うだけの名前は、使われている" do
      create(:user, username: "taro")

      expect(errors_on(:username, username: "TARO")).to eq([ "このユーザー名は使われています" ])
    end
  end

  describe "メールアドレス" do
    let(:message) { "メールアドレスの形式で入力してください" }

    it "前後の空白（全角も）を取り、小文字にそろえる" do
      expect(create(:user, email: "　 Taro@Example.COM \n").email).to eq("taro@example.com")
    end

    it "検索の条件も同じようにそろえる" do
      user = create(:user, email: "taro@example.com")

      expect(User.find_by(email: " TARO@example.com ")).to eq(user)
    end

    it "形がおかしいものは断る" do
      [ "", "abc", "a@b", "a@b.c", "a b@example.com", "a@@example.com", "a@example..com",
        "全角@example.com", "a@例え.jp", "a@example.com\nb" ].each do |email|
        expect(errors_on(:email, email: email)).to eq([ message ]), email.inspect
      end
    end

    it "254文字は通り、255文字は断る" do
      domain = "@example.com"

      expect(errors_on(:email, email: ("a" * (254 - domain.length)) + domain)).to be_empty
      expect(errors_on(:email, email: ("a" * (255 - domain.length)) + domain)).to eq([ message ])
    end

    it "大文字・小文字が違うだけのアドレスは、登録済み" do
      create(:user, email: "taro@example.com")

      expect(errors_on(:email, email: "TARO@example.com")).to eq([ "このメールアドレスは登録済みです" ])
    end
  end

  describe "表示名" do
    [ "", "\u3164", "\u200B", "\u2800", "　\u3164 \u200B\u2800" ].each do |name|
      it "見えない文字だけの #{name.inspect} は誤りを1つ返す" do
        expect(errors_on(:display_name, display_name: name)).to eq([ "表示名を入力してください" ])
      end
    end

    [ "👨‍👩‍👧", "❤️", "あ\u200B" ].each do |name|
      it "見える文字のある #{name.inspect} は消さずに保存する" do
        expect(create(:user, display_name: name).reload.display_name).to eq(name)
      end
    end

    it "前後の空白（全角も）を取る" do
      expect(create(:user, display_name: "　 山田　太郎 　").display_name).to eq("山田　太郎")
    end

    it "全角の空白だけは、空とみなす" do
      expect(errors_on(:display_name, display_name: "　　")).to eq([ "表示名を入力してください" ])
    end

    it "50文字は通り、51文字は断る（絵文字も1文字）" do
      expect(errors_on(:display_name, display_name: "😀" * 50)).to be_empty
      expect(errors_on(:display_name, display_name: "あ" * 51)).to eq([ "表示名は50文字以内で入力してください" ])
    end

    it "改行や NUL などの目に見えない文字は断る" do
      [ "山\n田", "山\r\n田", "山\t田", "山\u0000田", "山田\u0000", "山\u007F田", "山\u0085田", "山\u2028田", "山\u2029田", "\u0001" ].each do |name|
        expect(errors_on(:display_name, display_name: name)).to eq([ "表示名に使えない文字が含まれています" ]), name.inspect
      end
    end

    it "文字をつないで1つに見せる絵文字（家族など）は通る" do
      # 👨‍👩‍👧 は、目に見えない文字（U+200D）でつないでいる
      expect(errors_on(:display_name, display_name: "山田👨\u200D👩\u200D👧")).to be_empty
    end

    it "そろえた形を自動で作り、名前を変えると一緒に変わる" do
      user = create(:user, display_name: "ＴＡＲＯ")
      expect(user.display_name_normalized).to eq("taro")

      user.update!(display_name: "ﾊﾅｺ")
      expect(user.display_name_normalized).to eq("ハナコ")
    end

    it "そろえると長くなる名前は、200文字に切って保存する" do
      # 「ﷺ」は NFKC で 18文字になる
      user = create(:user, display_name: "ﷺ" * 50)

      expect(user.display_name_normalized.length).to eq(200)
    end
  end

  describe "自己紹介" do
    let(:message) { "自己紹介は160文字以内で入力してください" }

    it "160文字（絵文字も1文字）まで通り、161文字は断る" do
      expect(errors_on(:bio, bio: "📚" * 160)).to be_empty
      expect(errors_on(:bio, bio: "あ" * 161)).to eq([ message ])
    end

    it "前後の空白と改行は取ってから数え、途中の改行は残る" do
      expect(build(:user, bio: "　\n1行目\n2行目 ").bio).to eq("1行目\n2行目")
      expect(errors_on(:bio, bio: " #{'あ' * 160}\n")).to be_empty
    end

    it "空になったら nil" do
      expect(build(:user, bio: " 　\n").bio).to be_nil
      expect(errors_on(:bio, bio: nil)).to be_empty
    end
  end
end
