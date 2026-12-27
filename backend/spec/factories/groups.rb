FactoryBot.define do
  factory :group do
    association :owner, factory: :user
    name { "読書会" }

    trait :approval do
      join_policy { "approval" }
    end

    # 管理者の行がないグループは、本物にはない（GroupCreator が一緒に作る）
    after(:create) do |group|
      create(:group_membership, group: group, user: group.owner)
    end
  end
end
