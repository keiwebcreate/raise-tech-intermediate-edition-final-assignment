require "rails_helper"

# 各組を5回、最大3スレッド。同時処理は全員を join してから成否を確かめる。
RSpec.describe "通知ときっかけの処理の同時実行（①）" do
  include GroupPostsHelpers
  self.use_transactional_tests = false

  let!(:recipient) { create(:user, id: 401_001) }
  let!(:actor) { create(:user, id: 401_002) }
  let!(:other) { create(:user, id: 401_003) }

  after do
    ids = [ recipient.id, actor.id, other.id ]
    # 未実装のときも後片付けを妨げず、実装後は SET NULL で残った通知も先に消す。
    if ActiveRecord::Base.connection.data_source_exists?("notifications")
      rows = Class.new(ActiveRecord::Base) { self.table_name = "notifications" }
      rows.where(recipient_id: ids).or(rows.where(actor_id: ids)).delete_all
    end
    Post.where(user_id: ids).delete_all
    Group.where(owner_id: ids).delete_all
    User.where(id: ids).delete_all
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
          error
        end
      end
    end
    jobs.size.times { ready.pop }
    jobs.size.times { start << true }
    threads.each(&:join)
    threads.map(&:value)
  ensure
    # expect や別のスレッドの失敗を、動いている処理を残したまま外へ出さない。
    threads&.each(&:join)
  end

  def target_post(round, offset = 0)
    create(:post, id: 502_000 + round * 10 + offset, user: recipient)
  end

  def like_post(post)
    -> { PostLikeCreator.call(user: actor, post_id: post.id) }
  end

  def delete_post(post)
    -> { PostDeletionService.call(user: recipient, post_id: post.id) }
  end

  %w[post comment].each do |kind|
    it "同じ人の同じ#{kind}へのいいね3つは、すべて成功し、いいねも通知も1件" do
      5.times do |round|
        post = target_post(round)
        if kind == "post"
          job = like_post(post)
          likes = PostLike.where(post_id: post.id, user_id: actor.id)
        else
          comment = create(:comment, id: 603_000 + round * 100, post: post, user: recipient)
          job = -> { CommentLikeCreator.call(user: actor, comment_id: comment.id) }
          likes = CommentLike.where(comment_id: comment.id, user_id: actor.id)
        end
        expect(at_once(job, job, job)).to eq([ "OK" ] * 3)
        expect(likes.count).to eq(1)
        expect(Notification.where(post_id: post.id).pluck(:recipient_id, :actor_id, :notification_type))
          .to eq([ [ recipient.id, actor.id, "#{kind}_liked" ] ])
      end
    end
  end

  it "コメントのいいね・コメントの削除・投稿の編集で、消えたコメントの通知を残さない" do
    5.times do |round|
      post = target_post(round)
      comment = create(:comment, id: 603_000 + round * 100, post: post, user: recipient)
      create(:notification, recipient: recipient, actor: other, notification_type: "comment_liked",
             post_id: post.id, comment_id: comment.id)
      jobs = [ -> { CommentLikeCreator.call(user: actor, comment_id: comment.id) },
               -> { CommentRemover.call(user: recipient, comment_id: comment.id) },
               -> { PostEditor.call(user: recipient, post_id: post.id, attributes: { content: "編集後" }) } ]
      results = at_once(*jobs)
      expect(results[0]).to be_in([ "OK", "COMMENT_NOT_FOUND" ])
      expect(results.drop(1)).to eq([ "OK", "OK" ])
      expect(Comment.exists?(comment.id)).to be(false)
      expect(Notification.where(comment_id: comment.id)).to be_empty
      expect(post.reload.content).to eq("編集後")
    end
  end

  it "投稿の削除・いいね・コメントで、その投稿の通知が残らない" do
    5.times do |round|
      post = target_post(round)
      create(:notification, recipient: recipient, actor: other, notification_type: "post_liked", post_id: post.id)
      comment = -> { CommentCreator.call(user: actor, post_id: post.id, attributes: { content: "コメント" }) }
      results = at_once(delete_post(post), like_post(post), comment)
      expect(results.first).to eq("OK")
      expect(results.drop(1)).to all(be_in([ "OK", "POST_NOT_FOUND" ]))
      expect(Post.exists?(post.id)).to be(false)
      expect(Comment.where(post_id: post.id)).to be_empty
      expect(Notification.where(recipient_id: recipient.id)).to be_empty
    end
  end

  it "グループの削除・中の投稿へのいいね・コメントで、投稿とグループ削除以外の通知が残らない" do
    5.times do |round|
      previous_notice_ids = Notification.ids
      group = create(:group, :approval, owner: recipient)
      [ actor, other ].each { |user| create(:group_membership, group: group, user: user) }
      post = create(:post, id: 502_000 + round * 10, user: other, group: group)
      existing = create(:notification, recipient: other, actor: recipient,
                        notification_type: "post_liked", post_id: post.id)
      deletion = -> { GroupDeletionService.call(owner: recipient, group_id: group.id) }
      comment = -> { CommentCreator.call(user: actor, post_id: post.id, attributes: { content: "同時のコメント" }) }

      results = at_once(deletion, like_post(post), comment)

      expect(results.first).to eq("OK")
      expect(results.drop(1)).to all(be_in([ "OK", "POST_NOT_FOUND" ]))
      expect(Group.exists?(group.id)).to be(false)
      expect(Post.exists?(post.id)).to be(false)
      expect(Comment.where(post_id: post.id)).to be_empty
      expect(PostLike.where(post_id: post.id)).to be_empty
      expect(Notification.exists?(existing.id)).to be(false)
      # 前の回に残った group_deleted は、この回の結果に含めない。
      remaining = Notification.where(recipient_id: [ recipient.id, actor.id, other.id ])
                              .where.not(id: previous_notice_ids)
      expect(remaining.where.not(notification_type: "group_deleted")).to be_empty
    end
  end

  it "同じ人からのフォロー3つは、すべて成功し、フォローも通知も1件" do
    5.times do
      follow = -> { FollowCreator.call(user: actor, target: recipient) }
      expect(at_once(follow, follow, follow)).to eq([ "OK" ] * 3)
      expect(Follow.where(follower: actor, following: recipient).count).to eq(1)
      expect(Notification.where(recipient: recipient).pluck(:actor_id, :notification_type, :dedupe_key))
        .to eq([ [ actor.id, "followed", "followed:#{actor.id}:#{recipient.id}" ] ])
      FollowRemover.call(user: actor, target: recipient)
    end
  end

  it "すべて既読・返信の多いコメントの削除・新しいいいねが、どれも成功する" do
    5.times do |round|
      post = target_post(round)
      root = create(:comment, id: 603_000 + round * 100, post: post, user: recipient)
      replies = create_list(:comment, 30, parent_comment: root, user: actor)
      replies.each do |reply|
        create(:notification, recipient: recipient, actor: actor, notification_type: "comment_replied",
               post_id: post.id, comment_id: reply.id)
      end
      last_id = Notification.maximum(:id)
      new_post = target_post(round, 1)
      reader = -> { NotificationReader.call(user: recipient, until_id: last_id) }
      remover = -> { CommentRemover.call(user: recipient, comment_id: root.id) }
      expect(at_once(reader, remover, like_post(new_post))).to eq([ "OK" ] * 3)
      expect(Notification.where(comment_id: replies.map(&:id))).to be_empty
      expect(Notification.where(post_id: new_post.id).pluck(:notification_type)).to eq([ "post_liked" ])
    end
  end

  it "ほかの処理がロックしている通知を待たずに飛ばし、次の既読で処理する" do
    locked = create(:notification, recipient: recipient, actor: actor)
    free = create(:notification, recipient: recipient, actor: other)
    ready = Queue.new
    release = Queue.new
    results = Queue.new
    holder = Thread.new do
      ActiveRecord::Base.connection_pool.with_connection do
        Notification.transaction do
          Notification.where(id: locked.id).lock.pick(:id)
          ready << true
          release.pop
        end
      end
    rescue StandardError => error
      ready << error
      error
    end
    readiness = ready.pop
    if readiness.is_a?(StandardError)
      holder.join
      raise readiness
    end
    reader = Thread.new do
      ActiveRecord::Base.connection_pool.with_connection do
        results << NotificationReader.call(user: recipient, until_id: free.id)
      rescue StandardError => error
        results << error
      end
    end
    begin
      finished_while_locked = reader.join(5)
    ensure
      release << true
      [ holder, reader ].each(&:join)
    end

    expect(finished_while_locked).to be_present
    expect(holder.value).not_to be_a(StandardError)
    expect(results.pop).to be_a(Time)
    expect(locked.reload.read_at).to be_nil
    previous = free.reload.read_at
    expect(previous).to be_present
    NotificationReader.call(user: recipient, until_id: free.id)
    expect(locked.reload.read_at).to be_present
    expect(free.reload.read_at).to eq(previous)
  end

  [ true, false ].each do |with_canceled|
    it "別々の投稿の削除3つ（中止通知=#{with_canceled}）がすべて成功し、中止通知は残る" do
      5.times do |round|
        posts = 3.times.map { |offset| target_post(round, offset) }
        canceled = if with_canceled
          posts.map do |post|
            create(:notification, recipient: recipient, actor: nil, notification_type: "event_canceled",
                   post_id: post.id, subject_text: "残す中止")
          end
        else
          []
        end
        queries = Queue.new
        listener = ->(_name, _start, _finish, _id, payload) { queries << payload[:sql] }
        results = ActiveSupport::Notifications.subscribed(listener, "sql.active_record") do
          at_once(*posts.map { |post| delete_post(post) })
        end
        expect(results).to eq([ "OK" ] * 3)
        expect(Post.where(id: posts.map(&:id))).to be_empty
        expect(Notification.where(post_id: posts.map(&:id))).to be_empty
        expect(canceled.map { |row| row.reload.post_id }).to eq([ nil ] * canceled.size)
        expect(Notification.where(id: canceled.map(&:id)).count).to eq(canceled.size)
        sql = Array.new(queries.size) { queries.pop }
        expect(sql.grep(/ISOLATION LEVEL READ COMMITTED/i).size).to eq(3)
      end
    end
  end
end
