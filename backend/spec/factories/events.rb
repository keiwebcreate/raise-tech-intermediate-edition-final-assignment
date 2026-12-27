FactoryBot.define do
  factory :event do
    post { association :post, post_type: "event" }
    title { "読書会" }
    starts_at { 3.days.from_now.change(min: 0, sec: 0, usec: 0) }
    ends_at { starts_at + 2.hours }
    location_type { "venue" }
    venue { "渋谷の会議室" }
    capacity { 3 }
    deadline_at { starts_at - 1.day }

    trait :online do
      location_type { "online" }
      venue { nil }
      online_url { "https://example.com/meeting/secret-room" }
    end

    trait :canceled do
      canceled_at { Time.current }
    end

    # 締め切りを過ぎ、開始の前
    trait :closed do
      deadline_at { 1.hour.ago }
    end

    # 開始を過ぎ、終了の前
    trait :ongoing do
      starts_at { 1.hour.ago.change(sec: 0, usec: 0) }
      ends_at { 1.hour.from_now }
      deadline_at { starts_at }
    end

    trait :ended do
      starts_at { 2.days.ago.change(sec: 0, usec: 0) }
      deadline_at { starts_at }
    end

    # 過去の日時はモデルの確かめで断られるので、確かめずに入れる
    to_create { |event| event.save!(validate: false) }
  end
end
