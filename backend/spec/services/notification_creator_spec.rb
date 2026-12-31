require "rails_helper"

# #143 A8：まとめて作る通知は、相手の id の小さい順に作る（同じ相手どうしは、もとの順）
RSpec.describe NotificationCreator do
  include EventNotificationHelpers

  before { event_notification_fixture }

  it "繰り上げの通知は、渡した順でなく、相手の id の小さい順に作る" do
    user_ids = @people.map(&:id).sort.reverse

    described_class.event_promoted(event: @event, user_ids: user_ids)

    expect(Notification.order(:id).pluck(:recipient_id)).to eq(user_ids.sort)
  end

  # 並べ替えが順を保たないと入れ替わるので、人数を多めにする
  it "日時と場所を一緒に変えた通知は、相手の id の順に作り、相手ごとに日時→場所にする" do
    people = bulk_notification_users(50)
    people.reverse_each { |user| seat(user, status: "waiting") }

    described_class.event_changed(event: @event, time: true, place: true)

    expect(Notification.order(:id).pluck(:recipient_id, :notification_type))
      .to eq(people.map(&:id).sort.product(%w[event_time_changed event_place_changed]))
  end
end
