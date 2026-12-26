FactoryBot.define do
  factory :book do
    source { "manual" }
    sequence(:title) { |n| "テストの本#{n}" }
  end
end
