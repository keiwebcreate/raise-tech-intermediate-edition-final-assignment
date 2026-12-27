FactoryBot.define do
  factory :post do
    user
    post_type { "normal" }
    content { "本文" }
  end
end
