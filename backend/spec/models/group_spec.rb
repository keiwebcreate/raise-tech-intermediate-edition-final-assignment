require "rails_helper"

# グループの入力の決まりと、中身を見てよい人（group.md 3章・5章）
RSpec.describe Group do
  def build_group(**attributes)
    build(:group, **attributes)
  end

  def errors_on(field, **attributes)
    group = build_group(**attributes)
    group.validate
    group.errors[field]
  end

  describe "名前" do
    [ "\u3164", "\u200B", "\u2800", "　\u3164 \u200B\u2800" ].each do |name|
      it "見えない文字だけの #{name.inspect} は誤りを1つ返す" do
        expect(errors_on(:name, name: name)).to eq([ "グループ名を入力してください" ])
      end
    end

    [ "👨‍👩‍👧", "❤️", "あ\u200B" ].each do |name|
      it "見える文字のある #{name.inspect} は消さずに保存する" do
        expect(create(:group, name: name).reload.name).to eq(name)
      end
    end

    it "NUL だけなら、使えない文字の誤りを1つ返す" do
      expect(errors_on(:name, name: "\u0000")).to eq([ "グループ名に使えない文字が含まれています" ])
    end

    it "50文字は通り、51文字は断る（絵文字も1文字）" do
      expect(errors_on(:name, name: "あ" * 49 + "📚")).to eq([])
      expect(errors_on(:name, name: "あ" * 51)).to eq([ "グループ名は50文字以内で入力してください" ])
    end

    it "前後の空白（全角も）を取る" do
      expect(build_group(name: "　 読書会 \n").name).to eq("読書会")
    end

    [ nil, "", "　 　", "\n" ].each do |name|
      it "#{name.inspect} は入力していないのと同じ" do
        expect(errors_on(:name, name: name)).to eq([ "グループ名を入力してください" ])
      end
    end

    [ "読書\n会", "読書\u0000会", "読書\u2028会" ].each do |name|
      it "目に見えない文字の入った #{name.inspect} は断る" do
        expect(errors_on(:name, name: name)).to eq([ "グループ名に使えない文字が含まれています" ])
      end
    end

    it "ほかのグループと同じ名前でもよい" do
      create(:group, name: "読書会")

      expect(build_group(name: "読書会")).to be_valid
    end
  end

  describe "説明" do
    it "500文字は通り、501文字は断る" do
      expect(errors_on(:description, description: "あ" * 500)).to eq([])
      expect(errors_on(:description, description: "あ" * 501)).to eq([ "説明は500文字以内で入力してください" ])
    end

    it "前後の空白を取り、途中の改行は残す" do
      expect(build_group(description: " 1行目\n2行目\n ").description).to eq("1行目\n2行目")
    end

    it "空になったら、書いていないのと同じ（nil）" do
      expect(build_group(description: "　\n ").description).to be_nil
    end
  end

  describe "参加方法" do
    it "何も指定しなければ open" do
      expect(Group.new.join_policy).to eq("open")
    end

    [ nil, "", "secret" ].each do |value|
      it "#{value.inspect} は断る" do
        expect(errors_on(:join_policy, join_policy: value)).to eq([ "参加方法を選んでください" ])
      end
    end
  end

  describe "探すための名前" do
    it "NFKC と小文字にそろえた形を持ち、名前を変えると一緒に変わる" do
      group = create(:group, name: "Ｒｕｂｙ読書会ﾀﾞ")
      expect(group.name_normalized).to eq("ruby読書会ダ")

      group.update!(name: "Rails")
      expect(group.name_normalized).to eq("rails")
    end

    it "そろえて文字が増えても、200文字に切る" do
      group = create(:group, name: "ﷺ" * 50)

      expect(group.name_normalized.length).to eq(200)
    end
  end

  describe "#contents_visible_to?" do
    let(:owner) { create(:user) }
    let(:member) { create(:user) }
    let(:applicant) { create(:user) }
    let(:stranger) { create(:user) }

    def group_with_people(*traits)
      create(:group, *traits, owner: owner).tap do |group|
        create(:group_membership, group: group, user: member)
        create(:group_membership, :pending, group: group, user: applicant)
      end
    end

    it "誰でも入れるグループは、だれでも見られる" do
      group = group_with_people

      expect([ owner, member, applicant, stranger ].map { |user| group.contents_visible_to?(user) }).to all(be(true))
    end

    it "承認制のグループは、管理者とメンバーだけ。承認待ちと関係ない人は見られない" do
      group = group_with_people(:approval)

      expect(group.contents_visible_to?(owner)).to be(true)
      expect(group.contents_visible_to?(member)).to be(true)
      expect(group.contents_visible_to?(applicant)).to be(false)
      expect(group.contents_visible_to?(stranger)).to be(false)
    end

    it "ほかのグループのメンバーでも見られない" do
      group = group_with_people(:approval)
      other = create(:group, :approval)

      expect(other.contents_visible_to?(member)).to be(false)
      expect(group.contents_visible_to?(other.owner)).to be(false)
    end
  end
end

RSpec.describe Group, "参加中かの判定" do
  %w[open approval].each do |policy|
    %w[owner member pending stranger left].each do |role|
      it "#{policy} の #{role} は member の行があるときだけ true" do
        group = create(:group, join_policy: policy)
        user = role == "owner" ? group.owner : create(:user)
        create(:group_membership, group: group, user: user) if role == "member"
        create(:group_membership, :pending, group: group, user: user) if role == "pending"
        if role == "left"
          create(:group_membership, group: group, user: user).destroy!
        end

        expect(group.member?(user)).to be(%w[owner member].include?(role))
        expect(group.contents_visible_to?(user)).to be(policy == "open" || %w[owner member].include?(role))
      end
    end
  end
end
