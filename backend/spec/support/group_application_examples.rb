RSpec.shared_context "退会すると取り消す申し込みの準備" do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, :approval) }

  def applied_event(group: self.group, status: "participating", **attributes)
    event = group_event(group: group, **attributes)
    create(:event_participation, event: event, user: user, status: status)
    event
  end

  def prepare_applications
    applied_event
    applied_event(status: "waiting")
    applied_event(starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
    applied_event(starts_at: 2.hours.ago, ends_at: Time.current)
    applied_event(canceled_at: Time.current)
    applied_event(group: create(:group, :approval))
    create(:event_participation, event: create(:event), user: user)
    create(:event_participation, event: group_event(group: group))
  end
end
