FactoryBot.define do
  # モデルを参照するのは、このファクトリを使ったときだけ。
  factory :notification, class: "Notification" do
    association :recipient, factory: :user
    notification_type { "followed" }
    created_at { Time.current }
  end
end
