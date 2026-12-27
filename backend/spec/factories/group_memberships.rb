FactoryBot.define do
  factory :group_membership do
    group
    user
    status { "member" }
    joined_at { Time.current }

    trait :pending do
      status { "pending" }
      joined_at { nil }
    end
  end
end
