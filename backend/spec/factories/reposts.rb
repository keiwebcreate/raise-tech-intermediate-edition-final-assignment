FactoryBot.define do
  factory :repost do
    # 投稿・利用者のIDと一致して取り違えを見逃さないよう、専用の範囲を使う。
    sequence(:id) { |n| 91_120_000_000 + n }
    post
    user
  end
end
