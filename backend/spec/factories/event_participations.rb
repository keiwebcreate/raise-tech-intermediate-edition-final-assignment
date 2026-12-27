FactoryBot.define do
  factory :event_participation do
    event
    user
    status { "participating" }

    trait :waiting do
      status { "waiting" }
    end
  end
end
