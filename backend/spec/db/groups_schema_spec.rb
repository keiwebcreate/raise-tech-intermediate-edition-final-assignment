require "rails_helper"

# groups・group_memberships の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.16・3.17・4章）。
# モデルを通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "グループの表の決まり" do
  let(:groups) { Class.new(ActiveRecord::Base) { self.table_name = "groups" } }
  let(:memberships) { Class.new(ActiveRecord::Base) { self.table_name = "group_memberships" } }
  let(:owner) { create(:user) }

  def insert_group(**attributes)
    groups.insert!({ owner_id: owner.id, name: "読書会", name_normalized: "読書会" }.merge(attributes))
    groups.order(:id).last
  end

  def insert_membership(group, user: create(:user), **attributes)
    memberships.insert!({ group_id: group.id, user_id: user.id, status: "member",
                          joined_at: Time.current }.merge(attributes))
  end

  def broken(constraint)
    raise_error(ActiveRecord::StatementInvalid, /#{constraint}/)
  end

  describe "groups" do
    it "参加方法は open と approval だけ。何も指定しなければ open" do
      expect(insert_group.join_policy).to eq("open")
      expect { insert_group(join_policy: "approval") }.to change(groups, :count).by(1)
      expect { insert_group(join_policy: "secret") }.to broken("groups_join_policy")
    end

    it "管理者の利用者を消すと、グループもメンバーの行も消える" do
      group = insert_group
      insert_membership(group, user: owner)

      User.where(id: owner.id).delete_all

      expect([ groups.count, memberships.count ]).to eq([ 0, 0 ])
    end

    it "一覧に使う索引がある" do
      columns = ActiveRecord::Base.connection.indexes(:groups).map(&:columns)

      expect(columns).to contain_exactly(%w[owner_id], %w[created_at])
    end
  end

  describe "group_memberships" do
    let(:group) { insert_group }

    it "状態は member と pending だけ" do
      expect { insert_membership(group, status: "banned", joined_at: nil) }.to broken("group_memberships_status")
    end

    it "member は参加した日時が要り、pending は持てない" do
      expect { insert_membership(group, joined_at: nil) }.to broken("group_memberships_joined_at")
      expect { insert_membership(group, status: "pending") }.to broken("group_memberships_joined_at")
      expect { insert_membership(group, status: "pending", joined_at: nil) }.to change(memberships, :count).by(1)
    end

    it "同じグループの同じ人は1行だけ" do
      user = create(:user)
      insert_membership(group, user: user)

      expect { insert_membership(group, user: user, status: "pending", joined_at: nil) }
        .to raise_error(ActiveRecord::RecordNotUnique)
    end

    it "グループを消すと行が消える" do
      insert_membership(group)

      expect { groups.where(id: group.id).delete_all }.to change(memberships, :count).by(-1)
    end

    it "利用者を消すと行が消える" do
      user = create(:user)
      insert_membership(group, user: user)

      expect { User.where(id: user.id).delete_all }.to change(memberships, :count).by(-1)
    end

    it "一覧と確かめに使う索引がある" do
      columns = ActiveRecord::Base.connection.indexes(:group_memberships).map(&:columns)

      expect(columns).to contain_exactly(%w[group_id user_id], %w[group_id status joined_at],
                                         %w[user_id status joined_at])
    end
  end
end
