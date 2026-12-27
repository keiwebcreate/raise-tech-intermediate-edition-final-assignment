require "rails_helper"

# 退会とほかの操作の3通りを、毎回5回。接続は本体を含め5つなのでスレッドは4つまで。
RSpec.describe "グループの退会の同時操作" do
  include GroupPostsHelpers
  self.use_transactional_tests = false

  let!(:owner) { create(:user) }
  let!(:users) { create_list(:user, 5) }

  after do
    ids = [ owner.id, *users.map(&:id) ]
    Post.where(user_id: ids).delete_all
    Group.where(owner_id: ids).delete_all
    User.where(id: ids).delete_all
  end

  def new_group
    create(:group, :approval, owner: owner).tap do |group|
      users.each { |user| create(:group_membership, group: group, user: user) }
    end
  end

  def at_once(*jobs)
    ready = Queue.new
    start = Queue.new
    threads = jobs.map do |job|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          job.call
          "OK"
        rescue ApiError => error
          error.code
        rescue StandardError => error
          error # デッドロックなどを握りつぶさず、本体の expect で失敗させる
        end
      end
    end
    jobs.size.times { ready.pop }
    jobs.size.times { start << true }
    threads.map(&:value)
  end

  def leave(group, user)
    -> { GroupMembershipService.leave(group_id: group.id, user: user) }
  end

  def apply(event, user)
    -> { EventParticipationService.apply(event_id: event.id, user: user) }
  end

  it "承認制の退会と本人の申し込みが同時でも残らず、申し込みは共有ロックを使う" do
    5.times do
      group = new_group
      event = group_event(group: group)
      shared_locks = Queue.new
      # ロックを外す変更を確実に赤にする。スレッドの順番だけで通るのを防ぐ。
      listener = ->(_name, _start, _finish, _id, payload) do
        shared_locks << payload[:sql] if payload[:sql].match?(/FROM `groups`.*FOR SHARE/i)
      end
      results = ActiveSupport::Notifications.subscribed(listener, "sql.active_record") do
        at_once(leave(group, users[0]), apply(event, users[0]))
      end
      expect(results).to all(be_in([ "OK", "POST_NOT_FOUND" ]))
      expect(results.first).to eq("OK")
      expect(shared_locks.size).to be_positive
      expect(GroupMembership.where(group: group, user: users[0])).to be_empty
      expect(EventParticipation.where(event: event, user: users[0])).to be_empty
    end
  end

  it "2人の退会と別の人の申し込みが同時でも、定員2を埋めて先頭の待ちが繰り上がる" do
    5.times do
      group = new_group
      event = group_event(group: group, capacity: 2)
      users.first(2).each { |user| create(:event_participation, event: event, user: user) }
      users[2..3].each_with_index do |user, index|
        create(:event_participation, :waiting, event: event, user: user, created_at: (2 - index).minutes.ago)
      end

      expect(at_once(leave(group, users[0]), leave(group, users[1]), apply(event, users[4])))
        .to eq([ "OK", "OK", "OK" ])

      expect(EventParticipation.where(event: event, status: "participating").pluck(:user_id))
        .to match_array(users[2..3].map(&:id))
      expect(EventParticipation.where(event: event, status: "waiting").pluck(:user_id)).to eq([ users[4].id ])
      expect(EventParticipation.where(event: event, user: users.first(2))).to be_empty
    end
  end

  it "退会・投稿削除・グループへの投稿・申し込みが同時でもデッドロックしない" do
    5.times do
      group = new_group
      event = group_event(group: group)
      deletion = -> { PostDeletionService.call(user: owner, post_id: event.post_id) }
      creation = -> { PostCreator.call(user: users[0], attributes: { type: "normal", content: "本文", group_id: group.id }) }

      results = at_once(leave(group, users[0]), deletion, creation, apply(event, users[0]))

      expect(results).to all(be_in([ "OK", "POST_NOT_FOUND", "NOT_GROUP_MEMBER" ]))
      expect(results.first(2)).to eq([ "OK", "OK" ])
      expect(EventParticipation.where(user: users[0], event_id: event.id)).to be_empty
    end
  end
end
