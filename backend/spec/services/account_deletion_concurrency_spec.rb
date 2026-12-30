require "rails_helper"

RSpec.describe "退会の途中で下書きのグループが増える（PR B）" do
  include ArticleDraftHelpers
  include_context "記事の確定と後始末（PR A）"

  around do |example|
    deadlocks = Queue.new
    listener = ->(*args) do
      deadlocks << args.last[:sql] if args.last[:exception]&.first == "ActiveRecord::Deadlocked"
    end
    ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { example.run }
    expect(deadlocks.size).to eq(0), "やり直し中のデッドロック: #{deadlocks.size}件"
  end

  [ false, true ].each do |cached|
    it "ロックの間に増えた下書きのグループを最初からロックし直す（キャッシュ#{cached}）" do
      user = create(:user)
      group = create(:group)
      draft = create(:article_draft, user: user)
      checked = nil
      hook = sql_hook(AccountDeletionHelpers::USERS_LOCK) do |count|
        if count == 1
          on_another_connection { ArticleDraft.where(id: draft.id).update_all(group_id: group.id) }
        elsif count == 2
          checked = on_another_connection { |connection| unlocked_ids(connection, "groups", [ group.id ]) }
        end
      end
      action = -> { with_sql_hook(hook) { AccountDeletionService.call(user: user) } }
      cached ? User.cache { action.call } : action.call
      expect(hook.count).to eq(2)
      expect(checked).to eq([])
      expect_user_gone(user.id)
      expect(ArticleDraft.exists?(draft.id)).to be(false)
      expect(Group.exists?(group.id)).to be(true)
    end
  end
end

# 退会と、ほかの操作の同時の動き（docs/plan/107-account-deletion-api.md の「同時のテスト」の12行）。
# 毎回5回。接続は本体を含め5つなので、スレッドは4つまで。
# 出てよい失敗はそれぞれの例に書く。デッドロックなど、ほかの例外は不合格
RSpec.describe "退会の同時実行", aggregate_failures: true do
  include AccountDeletionHelpers
  self.use_transactional_tests = false

  # SQL の例外を数えるので、サービス内のやり直しで隠れたデッドロックも見逃さない。
  # スレッドの目印で退会と本人のトークン更新を区別し、ほかの処理の分を混ぜない。
  around do |example|
    deadlocks = Queue.new
    listener = ->(_name, _start, _finish, _id, payload) do
      next unless payload[:exception]&.first == "ActiveRecord::Deadlocked"

      deadlocks << { operation: Thread.current[:account_deletion_test_role] || :other, sql: payload[:sql] }
    end
    ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { example.run }
    found = drain(deadlocks)
    if found.any?
      puts "ACCOUNT_DELETION_DEADLOCKS #{JSON.generate(example: example.description, deadlocks: found)}"
    end
    if example.metadata[:no_deletion_deadlocks]
      expect(found.select { |entry| entry[:operation] == :withdraw }).to eq([]),
        "退会の側でデッドロックが起きました: #{found.inspect}"
    end
  end

  before do
    @baseline = table_counts
    @user_ids = []
    @book_ids = []
    @scheduled = Queue.new
    @copied = Queue.new
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| keys.each { |key| @scheduled << key } }
    allow(MediaStorage).to receive(:copy) { |to:, **| @copied << to }
  end

  after do
    cleanup_accounts(@user_ids)
    Book.where(id: @book_ids).delete_all
    expect(table_counts).to eq(@baseline)
  end

  def person
    create(:user).tap { |user| @user_ids << user.id }
  end

  def people(size)
    Array.new(size) { person }
  end

  # スレッドで User.find すると、先に終わった側のせいで RecordNotFound になるので、本体で読んでおく
  def withdraw(user)
    leaver = User.find(user.id)
    -> { measured_operation(:withdraw) { AccountDeletionService.call(user: leaver) } }
  end

  def measured_operation(role)
    previous = Thread.current[:account_deletion_test_role]
    Thread.current[:account_deletion_test_role] = role
    yield
  ensure
    Thread.current[:account_deletion_test_role] = previous
  end

  def event_of(host, group: nil, **attributes)
    create(:event, post: create(:post, user: host, group: group, post_type: "event"), **attributes)
  end

  def seat(event, user, *traits, **attributes)
    create(:event_participation, *traits, event: event, user: user, **attributes)
  end

  def apply(event, user)
    -> { EventParticipationService.apply(event_id: event.id, user: user) }
  end

  def cancel(event, user)
    -> { EventParticipationService.cancel(event_id: event.id, user: user) }
  end

  def reply(user, post, parent: nil)
    attributes = { content: "同時のコメント", parent_comment_id: parent&.id }.compact
    -> { CommentCreator.call(user: user, post_id: post.id, attributes: attributes) }
  end

  def drain(queue)
    Array.new(queue.size) { queue.pop }
  end

  def expect_only(results, *allowed)
    expect(results).to all(be_in([ "OK", *allowed ]))
  end

  it "1. 自分の投稿への、ほかの人のいいね・コメント・コメントのいいね", :no_deletion_deadlocks do
    5.times do
      leaver, liker, commenter, comment_liker = people(4)
      target = create(:post, user: leaver)
      existing = create(:comment, post: target, user: commenter)

      results = at_once(withdraw(leaver),
                        -> { PostLikeCreator.call(user: liker, post_id: target.id) },
                        reply(commenter, target),
                        -> { CommentLikeCreator.call(user: comment_liker, comment_id: existing.id) })

      expect(results.first).to eq("OK")
      expect_only(results.drop(1), "POST_NOT_FOUND", "COMMENT_NOT_FOUND")
      expect(Post.exists?(target.id)).to be(false)
      expect([ Comment.where(post_id: target.id), PostLike.where(post_id: target.id),
               CommentLike.where(comment_id: existing.id) ].map(&:count)).to eq([ 0, 0, 0 ])
      expect_user_gone(leaver.id)
    end
  end

  it "2. ほかの人の投稿にある自分のコメントへの、返信といいね", :no_deletion_deadlocks do
    5.times do
      leaver, owner, replier, liker = people(4)
      target = create(:post, user: owner)
      mine = create(:comment, post: target, user: leaver)
      unrelated = create(:comment, post: target, user: owner)

      results = at_once(withdraw(leaver), reply(replier, target, parent: mine),
                        -> { CommentLikeCreator.call(user: liker, comment_id: mine.id) })

      expect(results.first).to eq("OK")
      expect_only(results.drop(1), "PARENT_COMMENT_NOT_FOUND", "COMMENT_NOT_FOUND")
      expect(Comment.where(post_id: target.id).ids).to eq([ unrelated.id ])
      expect(CommentLike.where(comment_id: mine.id)).to be_empty
      expect_user_gone(leaver.id)
    end
  end

  it "3. 自分がいいね・コメントした投稿の、持ち主による削除と、別の投稿のコメントの削除", :no_deletion_deadlocks do
    5.times do
      leaver, owner = people(2)
      removed_post = create(:post, user: owner)
      other_post = create(:post, user: owner)
      # 持ち主のコメントは、退会する人のコメントの下にしない（下だと、一緒に消えて正しく COMMENT_NOT_FOUND になる）
      own_comment = create(:comment, post: other_post, user: owner)
      [ removed_post, other_post ].each do |target|
        PostLikeCreator.call(user: leaver, post_id: target.id)
        CommentCreator.call(user: leaver, post_id: target.id, attributes: { content: "退会する人のコメント" })
      end
      CommentLikeCreator.call(user: leaver, comment_id: own_comment.id)

      results = at_once(withdraw(leaver),
                        -> { PostDeletionService.call(user: owner, post_id: removed_post.id) },
                        -> { CommentRemover.call(user: owner, comment_id: own_comment.id) })

      expect(results).to eq([ "OK", "OK", "OK" ])
      expect(Post.where(id: [ removed_post.id, other_post.id ]).ids).to eq([ other_post.id ])
      expect(Comment.where(post_id: [ removed_post.id, other_post.id ])).to be_empty
      expect(PostLike.where(post_id: other_post.id)).to be_empty
      expect_user_gone(leaver.id)
    end
  end

  it "4. 自分へのフォローと、自分がフォローしている人の退会（お互いにフォロー）" do
    5.times do
      first, second, follower = people(3)
      FollowCreator.call(user: first, target: second)
      FollowCreator.call(user: second, target: first)

      results = at_once(withdraw(first), withdraw(second),
                        -> { FollowCreator.call(user: follower, target: first) })

      expect(results.first(2)).to eq([ "OK", "OK" ])
      expect_only(results.drop(2), "USER_NOT_FOUND")
      expect(Follow.where(follower_id: follower.id)).to be_empty
      expect_user_gone(first.id)
      expect_user_gone(second.id)
    end
  end

  it "5. 自分のイベントへの申し込みと取り消し。申し込めた人には中止の知らせが1つ", :no_deletion_deadlocks do
    5.times do |round|
      leaver, applicant, canceling, staying = people(4)
      title = "同時の中止#{round}"
      event = event_of(leaver, capacity: 3, title: title)
      seat(event, canceling)
      seat(event, staying)

      results = at_once(withdraw(leaver), apply(event, applicant), cancel(event, canceling))

      withdrawn, applied, canceled = results
      expect(withdrawn).to eq("OK")
      expect_only([ applied, canceled ], "POST_NOT_FOUND")
      recipients = [ staying.id ]
      recipients << applicant.id if applied == "OK"
      recipients << canceling.id unless canceled == "OK"
      expect(Notification.where(notification_type: "event_canceled", subject_text: title).pluck(:recipient_id))
        .to match_array(recipients)
      expect(Event.exists?(event.id)).to be(false)
      expect(EventParticipation.where(event_id: event.id)).to be_empty
      expect_user_gone(leaver.id)
    end
  end

  it "6. 自分が参加しているイベントの、ほかの人の申し込み・取り消し・日時の変更。定員を超えず、空きがあるのに待つ人はいない", :no_deletion_deadlocks do
    5.times do
      leaver, host, seated, waiting, applicant = people(5)
      event = event_of(host, capacity: 2)
      seat(event, leaver)
      seat(event, seated)
      seat(event, waiting, :waiting)
      # 追加と繰り上げの直後にも、同じ接続で人数を数える（あとで減って見えなくなる超過を見逃さない）
      counts = Queue.new
      main = Thread.current
      listener = ->(_name, _start, _finish, _id, payload) do
        next if Thread.current == main || payload[:exception]
        next unless payload[:sql].match?(/\A(?:INSERT INTO|UPDATE) `event_participations`/)

        counts << EventParticipation.where(event_id: event.id, status: "participating").count
      end
      change = lambda do
        PostEditor.call(user: host, post_id: event.post_id,
                        attributes: { event: { "ends_at" => (event.ends_at + 1.hour).iso8601 } })
      end

      results = ActiveSupport::Notifications.subscribed(listener, "sql.active_record") do
        at_once(withdraw(leaver), apply(event, applicant), cancel(event, seated), change)
      end

      expect(results).to eq([ "OK" ] * 4)
      seats = EventParticipation.where(event_id: event.id).pluck(:user_id, :status).to_h
      # 残る申し込みは、待っていた人と新しい人の2人。2人とも参加
      expect(seats).to eq(waiting.id => "participating", applicant.id => "participating")
      expect(drain(counts)).to all(be <= 2)
      expect_user_gone(leaver.id)
    end
  end

  it "7. 自分の申請の承認と、参加方法の変更。管理者の操作は必ず終わる", :no_deletion_deadlocks do
    5.times do
      leaver, owner = people(2)
      group = create(:group, :approval, owner: owner)
      create(:group_membership, :pending, group: group, user: leaver)
      approve = -> { GroupMembershipService.approve(owner: owner, group_id: group.id, username: leaver.username) }
      change = -> { GroupEditor.call(owner: owner, group_id: group.id, attributes: { join_policy: "open" }) }

      results = at_once(withdraw(leaver), approve, change)

      withdrawn, approved, changed = results
      expect([ withdrawn, changed ]).to eq([ "OK", "OK" ])
      expect_only([ approved ], "JOIN_REQUEST_NOT_FOUND")
      expect(group.reload.join_policy).to eq("open")
      expect(GroupMembership.where(group_id: group.id).pluck(:user_id)).to eq([ owner.id ])
      expect_user_gone(leaver.id)
    end
  end

  it "8. 自分がメンバーのグループの、管理者による削除。ほかのメンバーに削除の知らせが1つ", :no_deletion_deadlocks do
    5.times do |round|
      leaver, owner, first, second = people(4)
      name = "同時に消すグループ#{round}"
      group = create(:group, owner: owner, name: name)
      [ leaver, first, second ].each { |user| create(:group_membership, group: group, user: user) }

      results = at_once(withdraw(leaver), -> { GroupDeletionService.call(owner: owner, group_id: group.id) })

      expect(results).to eq([ "OK", "OK" ])
      expect(Group.exists?(group.id)).to be(false)
      expect(Notification.where(notification_type: "group_deleted", subject_text: name).pluck(:recipient_id))
        .to match_array([ first.id, second.id ])
      expect_user_gone(leaver.id)
    end
  end

  it "9. 自分のグループへの、ほかの人の投稿・参加・中のイベントへの申し込み。何も残らない", :no_deletion_deadlocks do
    5.times do
      leaver, member, applicant, newcomer = people(4)
      group = create(:group, owner: leaver)
      [ member, applicant ].each { |user| create(:group_membership, group: group, user: user) }
      event = event_of(member, group: group)
      drain(@scheduled)
      drain(@copied)
      posting = lambda do
        PostCreator.call(user: member, attributes: { type: "normal", content: "本文", group_id: group.id,
                                                     media: [ tmp_image_key(member) ] })
      end

      results = at_once(withdraw(leaver), posting,
                        -> { GroupMembershipService.join(group_id: group.id, user: newcomer) },
                        apply(event, applicant))

      expect(results.first).to eq("OK")
      expect_only(results.drop(1), "NOT_GROUP_MEMBER", "GROUP_NOT_FOUND", "POST_NOT_FOUND")
      expect(Group.exists?(group.id)).to be(false)
      expect([ Post.where(group_id: group.id), Post.where(id: event.post_id),
               GroupMembership.where(group_id: group.id), Event.where(id: event.id),
               EventParticipation.where(event_id: event.id) ].map(&:count)).to eq([ 0, 0, 0, 0, 0 ])
      # 写した画像は、投稿ができて退会で消えても、投稿できなくても、消す予約に入る
      expect(drain(@copied) - drain(@scheduled)).to eq([])
      expect_user_gone(leaver.id)
    end
  end

  it "10. 本人の別のタブのトークンの更新・投稿・表紙の差し替え。退会は成功し、画像は消し残さない" do
    5.times do |round|
      leaver = person
      book = create(:book)
      @book_ids << book.id
      old_cover = "covers/old-#{round}.webp"
      create(:bookshelf_entry, user: leaver, book: book, cover_image_key: old_cover)
      raw = RefreshToken.issue_for(leaver)
      tab = User.find(leaver.id)
      cover_tab = User.find(leaver.id)
      drain(@scheduled)
      drain(@copied)
      # rotate は、使えないときに例外を出さず nil を返す
      rotate = -> { measured_operation(:refresh) { RefreshToken.rotate(raw) or raise ApiError.unauthenticated } }
      posting = lambda do
        PostCreator.call(user: tab, attributes: { type: "normal", content: "別のタブ",
                                                  media: [ tmp_image_key(tab) ] })
      end
      # 本人がもういないことによる入力の誤り（belongs_to の user）だけは、「見つからない」に数える
      cover = lambda do
        BookshelfRecorder.call(user: cover_tab, book: book,
                               attributes: { status: "reading", rating: nil, review: nil, is_public: true,
                                             cover_key: tmp_image_key(cover_tab, "b") })
      rescue ActiveRecord::RecordInvalid => error
        raise unless error.record.errors.attribute_names == [ :user ]

        raise ApiError.user_not_found
      end

      results = at_once(withdraw(leaver), rotate, posting, cover)

      expect(results.first).to eq("OK")
      own = results.drop(1).map do |result|
        case result
        when ActiveRecord::InvalidForeignKey, ActiveRecord::RecordNotFound then "OK"
        when /_NOT_FOUND\z/, "UNAUTHENTICATED" then "OK"
        else result
        end
      end
      expect(own).to eq([ "OK" ] * 3)
      scheduled = drain(@scheduled)
      expect(scheduled).to include(old_cover)
      expect(drain(@copied) - scheduled).to eq([])
      expect_user_gone(leaver.id)
    end
  end

  it "11. お互いのイベントに申し込み、お互いのグループに入っている2人の退会" do
    5.times do
      first, second = people(2)
      groups = [ create(:group, owner: first), create(:group, owner: second) ]
      create(:group_membership, group: groups[0], user: second)
      create(:group_membership, group: groups[1], user: first)
      first_event = event_of(first)
      second_event = event_of(second)
      seat(first_event, second)
      seat(second_event, first)
      create(:post, user: second, group: groups[0])
      create(:post, user: first, group: groups[1])

      results = at_once(withdraw(first), withdraw(second))

      expect(results).to eq([ "OK", "OK" ])
      expect(Group.where(id: groups.map(&:id))).to be_empty
      expect(Event.where(id: [ first_event.id, second_event.id ])).to be_empty
      expect_user_gone(first.id)
      expect_user_gone(second.id)
    end
  end

  it "12. 同じ人の退会が2つ。1つが成功し、もう1つは UNAUTHENTICATED" do
    5.times do
      leaver, follower = people(2)
      create(:post, user: leaver)
      create(:group, owner: leaver)
      create(:follow, follower: follower, following: leaver)
      RefreshToken.issue_for(leaver)

      results = at_once(withdraw(leaver), withdraw(leaver))

      expect(results).to contain_exactly("OK", "UNAUTHENTICATED")
      expect_user_gone(leaver.id)
    end
  end

  # ---- 13〜15：ほかの人が「取り消す」側
  # 自然に競わせると、重なる瞬間が短すぎて当たらないので、順番を固定する。
  # 本体の接続が行の一部を先につかんで、取り消しと退会の両方を途中で待たせてから放す。
  # 取り消しが先の順は、取り消しの DELETE があとで変える索引の1件を、退会が先の順（14・15）は行の本体をつかむ

  def crowd(size)
    now = Time.current
    token = SecureRandom.hex(3)
    User.insert_all!(Array.new(size) do |index|
      { email: "crowd-#{token}-#{index}@example.com", username: "c#{token}#{index}", display_name: "まとめて",
        display_name_normalized: "まとめて", password_digest: "x", created_at: now, updated_at: now }
    end)
    User.where("username LIKE ?", "c#{token}%").order(:id).to_a.tap { |users| @user_ids.concat(users.map(&:id)) }
  end

  # このテストの DB で、ロックを待っている所の一覧（待っている表と索引と、相手がつかんでいる索引）
  def lock_waits
    sql = <<~SQL
      SELECT r.OBJECT_NAME AS waiting_table, r.INDEX_NAME AS waiting_index, b.INDEX_NAME AS blocking_index
      FROM performance_schema.data_lock_waits w
      JOIN performance_schema.data_locks r ON r.ENGINE_LOCK_ID = w.REQUESTING_ENGINE_LOCK_ID
      JOIN performance_schema.data_locks b ON b.ENGINE_LOCK_ID = w.BLOCKING_ENGINE_LOCK_ID
      WHERE r.OBJECT_SCHEMA = DATABASE()
    SQL
    ActiveRecord::Base.uncached { ActiveRecord::Base.connection.select_all(sql).to_a }
  end

  def wait_for_lock_waits(size, thread)
    deadline = 10.seconds.from_now
    loop do
      waits = lock_waits
      return waits if waits.size >= size

      raise "ロック待ちが #{size} 件になりません: #{waits.inspect}" if thread.join(0.01) || Time.current > deadline
    end
  end

  # table の id の行のうち、index の1件だけを共有ロックしておき、first（:cancel か :withdraw）の側から順に始めて、
  # 両方が待ったら放す。[退会の結果, 取り消しの結果] を返す
  def crossed(leaver, table:, index:, column:, value:, id:, first: :cancel, &cancel)
    jobs = { cancel: -> { measured_operation(:cancel) { cancel.call } }, withdraw: withdraw(leaver) }
    second = first == :cancel ? :withdraw : :cancel
    threads = {}
    ActiveRecord::Base.transaction(isolation: :read_committed) do
      held = ActiveRecord::Base.connection.select_values(
        "SELECT id FROM #{table} FORCE INDEX (#{index}) WHERE #{column} = #{value.to_i} AND id = #{id.to_i} FOR SHARE"
      )
      expect(held).to eq([ id ])
      threads[first] = Thread.new { at_once(jobs[first]).first }
      wait_for_lock_waits(1, threads[first])
      threads[second] = Thread.new { at_once(jobs[second]).first }
      wait_for_lock_waits(2, threads[second])
    end
    [ threads[:withdraw].value, threads[:cancel].value ]
  ensure
    threads&.each_value(&:join)
  end

  # 取り消しが先（索引の1件で止める）と、退会が先（行の本体で止める）の両方の順
  def both_orders(index)
    { cancel: index, withdraw: "PRIMARY" }
  end

  it "13. 自分へのフォローを、ほかの人がやめる" do
    5.times do
      leaver = person
      followers = crowd(300)
      Follow.insert_all!(followers.map { |user| { follower_id: user.id, following_id: leaver.id, created_at: Time.current } })
      canceling = followers[150]
      row = Follow.find_by!(follower_id: canceling.id, following_id: leaver.id)

      withdrawn, canceled = crossed(leaver, table: "follows", index: "index_follows_on_follower_id_and_id",
                                            column: "follower_id", value: canceling.id, id: row.id) do
        FollowRemover.call(user: canceling, target: leaver)
      end

      expect(withdrawn).to eq("OK")
      expect_only([ canceled ], "USER_NOT_FOUND")
      expect(Follow.where(following_id: leaver.id)).to be_empty
      expect_user_gone(leaver.id)
    end
  end

  it "14. 自分の投稿のいいねを、ほかの人が取り消す" do
    both_orders("index_post_likes_on_post_id_and_id").to_a.product((1..5).to_a).each do |(first, index), _round|
      leaver = person
      target = create(:post, user: leaver)
      likers = crowd(300)
      PostLike.insert_all!(likers.map { |user| { post_id: target.id, user_id: user.id, created_at: Time.current } })
      canceling = likers[150]
      row = PostLike.find_by!(post_id: target.id, user_id: canceling.id)

      withdrawn, canceled = crossed(leaver, table: "post_likes", index: index, first: first,
                                            column: "post_id", value: target.id, id: row.id) do
        PostLikeRemover.call(user: canceling, post_id: target.id)
      end

      expect(withdrawn).to eq("OK")
      expect_only([ canceled ], "POST_NOT_FOUND")
      expect(PostLike.where(post_id: target.id)).to be_empty
      expect_user_gone(leaver.id)
    end
  end

  it "15. ほかの人の投稿にある自分のコメントのいいねを、ほかの人が取り消す" do
    both_orders("index_comment_likes_on_comment_id_and_id").to_a.product((1..5).to_a).each do |(first, index), _round|
      leaver, owner = people(2)
      comment = create(:comment, post: create(:post, user: owner), user: leaver)
      likers = crowd(300)
      CommentLike.insert_all!(likers.map { |user| { comment_id: comment.id, user_id: user.id, created_at: Time.current } })
      canceling = likers[150]
      row = CommentLike.find_by!(comment_id: comment.id, user_id: canceling.id)

      withdrawn, canceled = crossed(leaver, table: "comment_likes", index: index, first: first,
                                            column: "comment_id", value: comment.id, id: row.id) do
        CommentLikeRemover.call(user: canceling, comment_id: comment.id)
      end

      expect(withdrawn).to eq("OK")
      expect_only([ canceled ], "COMMENT_NOT_FOUND")
      expect(CommentLike.where(comment_id: comment.id)).to be_empty
      expect_user_gone(leaver.id)
    end
  end
end
