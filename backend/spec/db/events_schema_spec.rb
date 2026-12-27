require "rails_helper"

# events・event_participations の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.8・3.9・4章）。
# モデルを通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "イベントの表の決まり" do
  let(:events) { Class.new(ActiveRecord::Base) { self.table_name = "events" } }
  let(:participations) { Class.new(ActiveRecord::Base) { self.table_name = "event_participations" } }
  let(:starts_at) { Time.utc(2027, 1, 10, 5) }

  def insert_event(target: create(:post, post_type: "event"), **attributes)
    events.insert!({ post_id: target.id, title: "読書会", starts_at: starts_at, ends_at: starts_at + 2.hours,
                     location_type: "venue", venue: "会場", capacity: 3, deadline_at: starts_at }.merge(attributes))
    events.order(:id).last
  end

  def broken(constraint)
    raise_error(ActiveRecord::StatementInvalid, /#{constraint}/)
  end

  describe "events" do
    it "決まりどおりの会場とオンラインは入る" do
      expect do
        insert_event
        insert_event(location_type: "online", venue: nil, online_url: "https://example.com/a")
      end.to change(events, :count).by(2)
    end

    it "終了は開始より後" do
      expect { insert_event(ends_at: starts_at) }.to broken("events_ends_after_start")
    end

    it "締め切りは開始まで" do
      expect { insert_event(deadline_at: starts_at + 1.second) }.to broken("events_deadline_before_start")
    end

    it "定員は2〜100" do
      expect { insert_event(capacity: 1) }.to broken("events_capacity")
      expect { insert_event(capacity: 101) }.to broken("events_capacity")
      expect { insert_event(capacity: 2) }.to change(events, :count).by(1)
      expect { insert_event(capacity: 100) }.to change(events, :count).by(1)
    end

    it "オンラインの URL は https:// だけ" do
      expect { insert_event(location_type: "online", venue: nil, online_url: "http://example.com") }
        .to broken("events_online_url_https")
    end

    it "会場かオンラインのどちらか一方だけ" do
      [ { venue: nil },
        { online_url: "https://example.com" },
        { location_type: "online" },
        { location_type: "online", venue: nil },
        { location_type: "hybrid" } ].each do |attributes|
        expect { insert_event(**attributes) }.to broken("events_location"), attributes.inspect
      end
    end

    it "1つの投稿にイベントは1つ" do
      target = create(:post, post_type: "event")
      insert_event(target: target)

      expect { insert_event(target: target) }.to raise_error(ActiveRecord::RecordNotUnique)
    end

    it "投稿を消すとイベントと申し込みも消える" do
      event = create(:event)
      create(:event_participation, event: event)

      Post.where(id: event.post_id).delete_all

      expect([ events.count, participations.count ]).to eq([ 0, 0 ])
    end

    it "索引がある" do
      indexes = ActiveRecord::Base.connection.indexes(:events).map { |index| [ index.columns, index.unique ] }

      expect(indexes).to contain_exactly([ [ "post_id" ], true ], [ [ "starts_at" ], false ])
    end
  end

  describe "event_participations" do
    let(:event) { create(:event) }
    let(:user) { create(:user) }

    def insert_participation(by: user, status: "participating")
      participations.insert!({ event_id: event.id, user_id: by.id, status: status })
    end

    it "status は participating・waiting だけ" do
      expect { insert_participation(status: "canceled") }.to broken("event_participations_status")
    end

    it "同じ人は2回入らない" do
      insert_participation

      expect { insert_participation(status: "waiting") }.to raise_error(ActiveRecord::RecordNotUnique)
    end

    it "利用者を消すと行が消える" do
      insert_participation

      expect { User.where(id: user.id).delete_all }.to change(participations, :count).by(-1)
    end

    it "数・順番・自分の行に使う索引がある" do
      columns = ActiveRecord::Base.connection.indexes(:event_participations).map(&:columns)

      expect(columns).to contain_exactly(%w[event_id user_id], %w[event_id status created_at id], %w[user_id status])
    end
  end
end
