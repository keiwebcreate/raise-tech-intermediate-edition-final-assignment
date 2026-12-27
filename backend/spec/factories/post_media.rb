FactoryBot.define do
  factory :post_medium do
    post
    media_type { "image" }
    sequence(:s3_key) { |n| "posts/2026/12/#{n.to_s.rjust(32, '0')}.webp" }
    position { 1 }
  end
end
