require "rails_helper"

# 管理者の操作と、ほかの操作の同時の動き（group.md 4.8・4.9）。毎回5回。
# 接続は本体を含め5つなので、スレッドは4つまで。
# 出てよい失敗はそれぞれの例に書く。デッドロックなど、ほかの例外は不合格
RSpec.describe "グループの管理者の操作の同時実行" do
  include GroupPostsHelpers
  self.use_transactional_tests = false

  let!(:owner) { create(:user) }
  let!(:users) { create_list(:user, 5) }

  after do
    ids = [ owner.id, *users.map(&:id) ]
    Post.where(user_id: ids).delete_all
    Group.where(owner_id: ids).delete_all
    User.where(id: ids).delete_all
    Hashtag.delete_all
  end

  def new_group(*traits, members: [])
    create(:group, *traits, owner: owner).tap do |group|
      members.each { |user| create(:group_membership, group: group, user: user) }
    end
  end

  # そろってから同時に始めて、それぞれの結果（"OK"・ApiError の code・そのほかの例外）を返す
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

  def change_policy(group, policy)
    -> { GroupEditor.call(owner: owner, group_id: group.id, attributes: { join_policy: policy }) }
  end

  def apply(event, user)
    -> { EventParticipationService.apply(event_id: event.id, user: user) }
  end

  def destroy_group(group)
    -> { GroupDeletionService.call(owner: owner, group_id: group.id) }
  end

  def post_to(group, user, media: nil)
    attributes = { type: "normal", content: "本文", group_id: group.id, media: media }.compact
    -> { PostCreator.call(user: user, attributes: attributes) }
  end

  def join(group, user)
    -> { GroupMembershipService.join(group_id: group.id, user: user) }
  end

  it "承認制への変更と、メンバーでない人の申し込みが同時でも、申し込みは残らず、申し込みは共有ロックを使う" do
    stranger = users[0]
    5.times do
      group = new_group
      event = group_event(group: group)
      shared_locks = Queue.new
      # ロックを外す変更を確実に赤にする。スレッドの順番だけで通るのを防ぐ
      listener = ->(_name, _start, _finish, _id, payload) do
        shared_locks << payload[:sql] if payload[:sql].match?(/FROM `groups`.*FOR SHARE/i)
      end

      results = ActiveSupport::Notifications.subscribed(listener, "sql.active_record") do
        at_once(change_policy(group, "approval"), apply(event, stranger))
      end

      expect(results.first).to eq("OK")
      expect(results).to all(be_in([ "OK", "POST_NOT_FOUND" ]))
      expect(shared_locks.size).to be_positive
      expect(group.reload.join_policy).to eq("approval")
      expect(EventParticipation.where(event: event, user: stranger)).to be_empty
    end
  end

  it "承認制への変更と、メンバーでない参加者の取り消しと、メンバーの申し込みが同時でも、定員を守り、空きがあるのに待つメンバーはいない" do
    seated_member, waiting_member, new_member, stranger_seated, stranger_waiting = users
    5.times do
      group = new_group(members: [ seated_member, waiting_member, new_member ])
      event = group_event(group: group, capacity: 2)
      create(:event_participation, event: event, user: stranger_seated)
      create(:event_participation, event: event, user: seated_member)
      create(:event_participation, :waiting, event: event, user: stranger_waiting, created_at: 2.minutes.ago)
      create(:event_participation, :waiting, event: event, user: waiting_member, created_at: 1.minute.ago)

      results = at_once(change_policy(group, "approval"),
                        -> { EventParticipationService.cancel(event_id: event.id, user: stranger_seated) },
                        apply(event, new_member))

      # どの順で流れても、メンバーの2人が参加で、あとから申し込んだメンバーが待ちになる
      expect(results).to eq([ "OK", "OK", "OK" ])
      expect(EventParticipation.where(event: event, status: "participating").pluck(:user_id))
        .to match_array([ seated_member.id, waiting_member.id ])
      expect(EventParticipation.where(event: event, status: "waiting").pluck(:user_id)).to eq([ new_member.id ])
      expect(EventParticipation.where(event: event, user: [ stranger_seated, stranger_waiting ])).to be_empty
    end
  end

  it "誰でも入れるへの変更と、参加の申請が同時でも、承認待ちの行は残らない" do
    5.times do
      group = new_group(:approval)

      results = at_once(change_policy(group, "open"), join(group, users[0]), join(group, users[1]))

      expect(results).to eq([ "OK", "OK", "OK" ])
      expect(GroupMembership.where(group_id: group.id, status: "pending")).to be_empty
      expect(GroupMembership.where(group_id: group.id, user_id: users.first(2)).pluck(:status)).to eq(%w[member member])
    end
  end

  it "メンバーを外すのと、その人の申し込みと投稿が同時でも、申し込みは残らず、投稿は「できて残る」か 409" do
    target = users[0]
    5.times do
      group = new_group(:approval, members: [ target ])
      event = group_event(group: group)
      removal = -> { GroupMembershipService.remove(owner: owner, group_id: group.id, username: target.username) }

      results = at_once(removal, apply(event, target), post_to(group, target))

      removed, applied, posted = results
      expect(removed).to eq("OK")
      expect(applied).to be_in([ "OK", "POST_NOT_FOUND" ])
      expect(posted).to be_in([ "OK", "NOT_GROUP_MEMBER" ])
      expect(GroupMembership.where(group_id: group.id, user_id: target.id)).to be_empty
      expect(EventParticipation.where(event: event, user: target)).to be_empty
      expect(Post.where(group_id: group.id, user_id: target.id).count).to eq(posted == "OK" ? 1 : 0)
    end
  end

  it "グループの削除と、コメント・投稿の編集・申し込みが同時でも、何も残らず、画像のキーは漏れない" do
    member, commenter, applicant = users
    scheduled = Queue.new
    copied = Queue.new
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| keys.each { |key| scheduled << key } }
    allow(MediaStorage).to receive(:copy) { |to:, **| copied << to }

    5.times do
      scheduled.clear
      copied.clear
      group = new_group(:approval, members: [ member, commenter, applicant ])
      medium = create(:post_medium, post: create(:post, group: group, user: member))
      event = group_event(group: group)
      edit = lambda do
        PostEditor.call(user: member, post_id: medium.post_id,
                        attributes: { media: [ medium.s3_key, tmp_image_key(member) ] })
      end
      comment = -> { CommentCreator.call(user: commenter, post_id: medium.post_id, attributes: { content: "本文" }) }

      results = at_once(destroy_group(group), comment, edit, apply(event, applicant))

      expect(results.first).to eq("OK")
      expect(results).to all(be_in([ "OK", "POST_NOT_FOUND" ]))
      expect(Group.exists?(group.id)).to be(false)
      expect(Post.where(id: [ medium.post_id, event.post_id ])).to be_empty
      # このラウンドの行だけを数える（ほかの spec の残りで落ちないように）
      expect([ Comment.where(post_id: medium.post_id), EventParticipation.where(event_id: event.id),
               Event.where(id: event.id), PostMedium.where(post_id: medium.post_id) ].map(&:count))
        .to eq([ 0, 0, 0, 0 ])
      expect(Array.new(scheduled.size) { scheduled.pop }.sort)
        .to eq((Array.new(copied.size) { copied.pop } + [ medium.s3_key ]).sort)
    end
  end

  it "グループの削除と、グループへの投稿・参加・管理者による投稿の削除が同時でも、何も残らない" do
    member, newcomer = users
    scheduled = Queue.new
    copied = Queue.new
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| keys.each { |key| scheduled << key } }
    allow(MediaStorage).to receive(:copy) { |to:, **| copied << to }

    5.times do
      scheduled.clear
      copied.clear
      group = new_group(members: [ member ])
      medium = create(:post_medium, post: create(:post, group: group, user: member))
      deletion = -> { PostDeletionService.call(user: owner, post_id: medium.post_id) }

      results = at_once(destroy_group(group), post_to(group, member, media: [ tmp_image_key(member) ]),
                        join(group, newcomer), deletion)

      destroyed, posted, joined, deleted = results
      expect(destroyed).to eq("OK")
      expect(posted).to be_in([ "OK", "NOT_GROUP_MEMBER" ])
      expect(joined).to be_in([ "OK", "GROUP_NOT_FOUND" ])
      expect(deleted).to be_in([ "OK", "POST_NOT_FOUND" ])
      expect(Group.exists?(group.id)).to be(false)
      expect(GroupMembership.where(group_id: group.id)).to be_empty
      expect(Post.where(user_id: member.id)).to be_empty
      # 新しくできた投稿の画像は、投稿がなければ残れない（外部キー）。上の Post の確かめで足りる
      expect(PostMedium.where(post_id: medium.post_id)).to be_empty
      expect(Array.new(scheduled.size) { scheduled.pop }.sort)
        .to eq((Array.new(copied.size) { copied.pop } + [ medium.s3_key ]).sort)
    end
  end

  it "グループの削除と、投稿のいいね・コメントのいいね・コメントの削除が同時でも、何も残らない" do
    member, liker = users
    5.times do
      group = new_group(:approval, members: [ member, liker ])
      target = create(:post, group: group, user: member)
      comment = create(:comment, post: target, user: member)
      create(:comment, parent_comment: comment, user: member)
      comment_ids = Comment.where(post_id: target.id).ids

      results = at_once(destroy_group(group),
                        -> { PostLikeCreator.call(user: liker, post_id: target.id) },
                        -> { CommentLikeCreator.call(user: liker, comment_id: comment.id) },
                        -> { CommentRemover.call(user: member, comment_id: comment.id) })

      destroyed, post_liked, comment_liked, removed = results
      expect(destroyed).to eq("OK")
      expect(post_liked).to be_in([ "OK", "POST_NOT_FOUND" ])
      expect(comment_liked).to be_in([ "OK", "COMMENT_NOT_FOUND" ])
      expect(removed).to be_in([ "OK", "COMMENT_NOT_FOUND" ])
      expect(Group.exists?(group.id)).to be(false)
      expect([ Post.where(id: target.id), PostLike.where(post_id: target.id), Comment.where(id: comment_ids),
               CommentLike.where(comment_id: comment_ids) ].map(&:count)).to eq([ 0, 0, 0, 0 ])
    end
  end

  it "グループの削除と、取り消し（繰り上げ）・中止・申し込みが同時でも、何も残らない" do
    seated, waiting, applicant, other = users
    5.times do
      group = new_group(:approval, members: [ seated, waiting, applicant, other ])
      event = group_event(group: group, capacity: 2)
      create(:event_participation, event: event, user: seated)
      # 利用者はいつも let! の人を使う（ほかの人を作ると、後片付けから漏れて次の実行に残る）
      create(:event_participation, event: event, user: other)
      create(:event_participation, :waiting, event: event, user: waiting)

      results = at_once(destroy_group(group),
                        -> { EventParticipationService.cancel(event_id: event.id, user: seated) },
                        -> { EventParticipationService.call_off(event_id: event.id, host: owner) },
                        apply(event, applicant))

      destroyed, canceled, called_off, applied = results
      expect(destroyed).to eq("OK")
      expect(canceled).to be_in([ "OK", "POST_NOT_FOUND", "EVENT_CANCELED" ])
      expect(called_off).to be_in([ "OK", "POST_NOT_FOUND" ])
      expect(applied).to be_in([ "OK", "POST_NOT_FOUND", "EVENT_CANCELED" ])
      expect(Group.exists?(group.id)).to be(false)
      expect([ Post.where(id: event.post_id), Event.where(id: event.id),
               EventParticipation.where(event_id: event.id) ].map(&:count)).to eq([ 0, 0, 0 ])
    end
  end

  it "中止済みのイベントを含む2つのグループを同時に削除しても、両方消え、中止の知らせは残る" do
    member = users[0]
    5.times do |round|
      groups = Array.new(2) { new_group(members: [ member ]) }
      events = groups.each_with_index.map do |group, index|
        event = group_event(group: group, title: "中止済み#{round}-#{index}")
        create(:event_participation, event: event, user: member)
        EventParticipationService.call_off(event_id: event.id, host: owner)
        event
      end
      notices = Notification.where(notification_type: "event_canceled", post_id: events.map(&:post_id)).pluck(:id)
      expect(notices.size).to eq(2)

      results = at_once(*groups.map { |group| destroy_group(group) })

      expect(results).to eq([ "OK", "OK" ])
      expect(Group.where(id: groups.map(&:id))).to be_empty
      expect(Post.where(group_id: groups.map(&:id))).to be_empty
      expect(GroupMembership.where(group_id: groups.map(&:id))).to be_empty
      expect(Event.where(id: events.map(&:id))).to be_empty
      expect(EventParticipation.where(event_id: events.map(&:id))).to be_empty
      expect(Notification.where(id: notices).order(:id).pluck(:id, :post_id))
        .to eq(notices.sort.map { |id| [ id, nil ] })
    end
  end

  it "2つのグループの削除と、3つ目のグループへの投稿・参加が同時でも、3つ目は無事" do
    member, newcomer = users
    5.times do
      groups = 3.times.map { new_group(members: [ member ]) }
      groups.first(2).each do |group|
        target = create(:post, group: group, user: member)
        create(:comment, parent_comment: create(:comment, post: target, user: member), user: member)
        create(:event_participation, event: group_event(group: group), user: member)
      end

      results = at_once(destroy_group(groups[0]), destroy_group(groups[1]), post_to(groups[2], member),
                        join(groups[2], newcomer))

      expect(results).to eq([ "OK", "OK", "OK", "OK" ])
      expect(Group.where(id: groups.map(&:id)).pluck(:id)).to eq([ groups[2].id ])
      expect(Post.where(group_id: groups.map(&:id)).pluck(:group_id)).to eq([ groups[2].id ])
      expect(GroupMembership.where(group_id: groups[2].id, status: "member").pluck(:user_id))
        .to match_array([ owner.id, member.id, newcomer.id ])
      Post.where(user_id: member.id).delete_all
    end
  end
end
