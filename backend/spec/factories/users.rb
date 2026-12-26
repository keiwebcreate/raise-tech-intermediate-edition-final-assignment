FactoryBot.define do
  factory :user do
    sequence(:email) { |n| "user#{n}@example.com" }
    sequence(:username) { |n| "user#{n}" }
    display_name { "テスト太郎" }
    password { "password123" }
  end
end
