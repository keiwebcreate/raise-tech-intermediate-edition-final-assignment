require "rails_helper"

RSpec.describe "通知の表とモデルの決まり" do
  include NotificationHelpers

  let(:rows) { Class.new(ActiveRecord::Base) { self.table_name = "notifications" } }
  let(:types) do
    %w[post_liked comment_liked post_commented comment_replied followed post_reposted
       event_applied event_waitlisted event_participation_canceled event_promoted event_time_changed
       event_place_changed event_canceled event_application_revoked group_join_requested group_join_approved group_deleted]
  end

  before { notification_people }

  def insert_notice(**attributes)
    rows.insert!({ recipient_id: @recipient.id, actor_id: @actor.id, notification_type: "followed",
                   created_at: Time.current, **attributes })
  end

  it "索引は指定の8つだけで、dedupe_key だけが一意" do
    indexes = ActiveRecord::Base.connection.indexes(:notifications)
    expect(indexes.map { |index| [ index.columns, index.unique ] }).to contain_exactly(
      [ %w[recipient_id id], false ], [ %w[recipient_id read_at], false ], [ %w[dedupe_key], true ],
      [ %w[created_at], false ], [ %w[actor_id], false ], [ %w[post_id], false ],
      [ %w[comment_id], false ], [ %w[group_id], false ]
    )
  end

  it "列は設計どおりで、updated_at はなく、日時はマイクロ秒まで持つ" do
    columns = ActiveRecord::Base.connection.columns(:notifications).index_by(&:name)
    expect(columns.keys).to contain_exactly(*%w[id recipient_id actor_id notification_type post_id comment_id
                                               group_id subject_text excerpt dedupe_key read_at created_at])
    expect(columns.values_at("notification_type", "subject_text", "excerpt", "dedupe_key").map(&:limit))
      .to eq([ 40, 50, 31, 100 ])
    expect(columns.values_at("read_at", "created_at").map(&:precision)).to eq([ 6, 6 ])
    expect(columns.values_at("recipient_id", "notification_type", "created_at").map(&:null)).to eq([ false ] * 3)
  end

  it "CHECK notifications_type は17種類すべてを許し、それ以外を断る" do
    types.each { |type| insert_notice(notification_type: type) }
    expect(rows.pluck(:notification_type)).to match_array(types)
    expect(ActiveRecord::Base.connection.check_constraints(:notifications).map(&:name)).to include("notifications_type")
    expect { insert_notice(notification_type: "unknown") }.to raise_error(ActiveRecord::StatementInvalid)
  end

  it "dedupe_key の重なりは DB が断る" do
    insert_notice(dedupe_key: "followed:#{@actor.id}:#{@recipient.id}")
    expect { insert_notice(dedupe_key: "followed:#{@actor.id}:#{@recipient.id}") }
      .to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "dedupe_key の NULL は何行でも入る" do
    3.times { insert_notice }
    expect(rows.count).to eq(3)
  end

  it "投稿を DB で消すと通知を残して post_id を NULL にする" do
    post = notification_post
    insert_notice(post_id: post.id, notification_type: "event_canceled")
    Post.where(id: post.id).delete_all
    expect(rows.pluck(:post_id)).to eq([ nil ])
  end

  %w[comment group recipient actor].each do |parent|
    it "#{parent} を DB で消すと、その通知だけが連鎖で消える" do
      case parent
      when "comment"
        record = notification_comment(post: notification_post)
        insert_notice(comment_id: record.id)
      when "group"
        record = create(:group, owner: @other)
        insert_notice(group_id: record.id)
      when "recipient"
        record = @recipient
        insert_notice
      when "actor"
        record = @actor
        insert_notice
      end
      insert_notice(recipient_id: @other.id, actor_id: nil)
      record.class.where(id: record.id).delete_all
      expect(rows.pluck(:recipient_id, :actor_id)).to eq([ [ @other.id, nil ] ])
    end
  end

  it "モデルは17種類・保持期間・書き出しの長さ・関連を公開する" do
    expect(Notification::TYPES).to match_array(types)
    expect(Notification::RETENTION).to eq(90.days)
    expect(Notification::EXCERPT_LENGTH).to eq(30)
    expect(Notification.reflect_on_association(:recipient).klass).to eq(User)
    actor = Notification.reflect_on_association(:actor)
    expect(actor.klass).to eq(User)
    expect(actor.options[:optional]).to be(true)
    expect(build(:notification, recipient: @recipient, actor: nil)).to be_valid
  end

  it "recent(now) はちょうど90日前を含み、1秒古いものを除く" do
    freeze_time do
      old = notice(created_at: 90.days.ago - 1.second)
      edge = notice(created_at: 90.days.ago)
      recent = notice
      expect(Notification.recent(Time.current).ids).to match_array([ edge.id, recent.id ])
      expect(Notification.recent(Time.current).ids).not_to include(old.id)
    end
  end
end
