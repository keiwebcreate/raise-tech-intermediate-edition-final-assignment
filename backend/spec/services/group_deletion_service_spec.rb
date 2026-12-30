require "rails_helper"

RSpec.describe "グループ削除と下書き（PR B）" do
  include ArticleDraftHelpers
  include_context "記事の確定と後始末（PR A）"

  it "予定の下書きは残り、group_id だけNULL。本文・日時・画像は変わらず画像を消さない" do
    owner = create(:user)
    group = create(:group, owner: owner)
    draft = draft_with_images(user: create(:user), group: group, updated_at: 1.day.ago)
    before = draft.attributes
    GroupDeletionService.call(owner: owner, group_id: group.id)
    expect(draft.reload.attributes).to eq(before.merge("group_id" => nil))
    expect(scheduled_s3_keys).to be_empty
    expect(s3_copies).to be_empty
  end
end

RSpec.describe "記事画像の削除 group（#120）" do
  include ArticleHelpers
  include_context "記事の確定と後始末（PR A）"

  it "消える記事の全画像を1回ずつ削除予約し、残る記事の画像は予約しない" do
    user = create(:user)
    group = create(:group, owner: user)
    article = published_article(user: user, post_attributes: { group: group },
                                header_image_key: "articles/2026/12/header.webp",
                                blocks: [ paragraph, image_block("articles/2026/12/body.webp") ])
    other = published_article(header_image_key: "articles/2026/12/keep.webp")
    keys = article.image_keys
    GroupDeletionService.call(owner: user, group_id: group.id)
    expect(scheduled_s3_keys).to contain_exactly(*keys)
    expect(Article.exists?(article.id)).to be(false)
    expect(other.reload.header_image_key).to eq("articles/2026/12/keep.webp")
  end
end

RSpec.describe GroupDeletionService, "動画の削除" do
  it "中の投稿の動画キーを削除予約に入れ、ほかのグループの動画を残す" do
    group = create(:group)
    video = create(:post_medium, post: create(:post, group: group), media_type: "video", s3_key: "posts/2026/12/delete.mp4")
    other = create(:post_medium, media_type: "video", s3_key: "posts/2026/12/keep.mp4")
    expect { described_class.call(owner: group.owner, group_id: group.id) }
      .to have_enqueued_job(S3ObjectsDeleteJob).with([ video.s3_key ])
    expect(PostMedium.exists?(video.id)).to be(false)
    expect(PostMedium.exists?(other.id)).to be(true)
  end
end

RSpec.describe GroupDeletionService, "通知（②）" do
  include EventNotificationHelpers
  before { event_notification_fixture }

  def delete_notification_group
    described_class.call(owner: @host, group_id: @group.id)
  end

  it "メンバーには #16、中のイベントに申し込んだ参加と待ちには #12 も届け、管理者・承認待ち・他人に削除は知らせない" do
    create(:group_membership, group: @group, user: @people[0])
    create(:group_membership, :pending, group: @group, user: @people[1])
    seat(@people[0])
    seat(@people[2], status: "waiting")
    delete_notification_group
    expect_notices(group_notice("group_deleted", @people[0], group_id: nil),
                   *@people.values_at(0, 2).map { |user| event_notice("event_canceled", user, post_id: nil) })
  end

  it "消した管理者自身の申し込みには #12 を作らず、ほかの人へは作る" do
    @event.post.update!(user: @people[0])
    seat(@host)
    seat(@people[1])
    seat(@people[2], status: "waiting")
    delete_notification_group
    expect_notices(*@people[1..2].map { |user| event_notice("event_canceled", user, post_id: nil) })
  end

  it "開催中は知らせ、終了ちょうどと中止済みは知らせない" do
    freeze_time do
      @event.update_columns(starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
      ended = group_event(group: @group, starts_at: 2.hours.ago, ends_at: Time.current, title: "終了")
      canceled = group_event(group: @group, canceled_at: Time.current, title: "中止")
      [ @event, ended, canceled ].each { |event| seat(@people[0], event: event) }
      delete_notification_group
      expect_notices(event_notice("event_canceled", @people[0], post_id: nil))
    end
  end

  it "中止済みの通知は増やさず、以前の通知をpost_idがNULLのまま残す" do
    seat(@people[0])
    EventParticipationService.call_off(event_id: @event.id, host: @host)
    expect_notices(event_notice("event_canceled", @people[0]))
    previous_id = Notification.sole.id
    delete_notification_group
    expect_notices(event_notice("event_canceled", @people[0], post_id: nil))
    expect(Notification.sole.id).to eq(previous_id)
  end

  it "イベントのないグループでもメンバーだけへ削除を知らせる" do
    Post.where(id: @event.post_id).delete_all
    create(:group_membership, group: @group, user: @people[0])
    delete_notification_group
    expect_notices(group_notice("group_deleted", @people[0], group_id: nil))
  end

  it "1,001メンバー全員へ削除と中止を知らせ、各種類1,000人と1人に分けてINSERTする" do
    users = bulk_notification_users(1001)
    GroupMembership.insert_all!(users.map do |user|
      { group_id: @group.id, user_id: user.id, status: "member", joined_at: Time.current,
        created_at: Time.current, updated_at: Time.current }
    end)
    EventParticipation.insert_all!(users.each_with_index.map do |user, i|
      { event_id: @event.id, user_id: user.id, status: i < 2 ? "participating" : "waiting",
        created_at: Time.current, updated_at: Time.current }
    end)
    queries = recorded_sql { delete_notification_group }
    expect_notices(*users.flat_map do |user|
      [ group_notice("group_deleted", user, group_id: nil), event_notice("event_canceled", user, post_id: nil) ]
    end)
    expect(notification_inserts(queries).size).to eq(4)
  end

  it "イベントとメンバーが1件でも3件でもSQL本数は同じで、投稿→イベントid順→通知の順を守る" do
    measurements = [ 1, 3 ].map do |size|
      target = create(:group, owner: @host)
      @people.first(size).each { |user| create(:group_membership, group: target, user: user) }
      events = size.times.map do |i|
        group_event(group: target, title: "削除#{size}-#{i}").tap { |event| seat(@people[0], event: event) }
      end
      queries = recorded_sql do
        ActiveRecord::Base.uncached { described_class.call(owner: @host, group_id: target.id) }
      end
      locks = queries.grep(/\ASELECT .*FROM `events`.*FOR UPDATE/)
      expect(locks.size).to eq(1)
      expect(locks.sole).to match(/ORDER BY `events`.`id` ASC/)
      post_lock = queries.index { |sql| sql.match?(/FROM `posts`.*FOR UPDATE/) }
      event_lock = queries.index(locks.sole)
      insert = queries.index { |sql| sql.match?(/\AINSERT (?:IGNORE )?INTO `notifications`/) }
      expect([ post_lock, event_lock, insert ]).to all(be_present)
      expect(post_lock).to be < event_lock
      expect(event_lock).to be < insert
      expected = events.map { |event| event_notice("event_canceled", @people[0], event: event, post_id: nil) }
      expected += @people.first(size).map { |user| group_notice("group_deleted", user, group: target, group_id: nil) }
      expect_notices(*expected, scope: Notification.where(subject_text: events.map(&:title) + [ target.name ]))
      # このラウンドだけの通知を消して、次の比較に混ぜない。
      Notification.where(subject_text: events.map(&:title) + [ target.name ]).delete_all
      queries.size
    end
    expect(measurements.last).to eq(measurements.first)
  end

  it "通知のあとでグループ削除に失敗すれば、通知もメンバーもイベントも戻る" do
    create(:group_membership, group: @group, user: @people[0])
    seat(@people[0])
    allow(CommentTreeDeleter).to receive(:delete_all_of).and_raise("削除失敗")
    expect { delete_notification_group }.to raise_error(RuntimeError, "削除失敗")
    expect_notices
    expect(Group.exists?(@group.id)).to be(true)
    expect(Event.exists?(@event.id)).to be(true)
    expect(GroupMembership.where(group: @group, user: @people[0]).count).to eq(1)
  end
end

RSpec.describe "グループ削除のリポスト（#112）" do
  include_examples "リポストの連鎖削除と原子性", :group
end

# グループを消す（GR-09。group.md 4.9・database-design.md 7章）。
# まだないクラスを読み込み時に参照すると全部のテストが止まるので、説明は文字列にする
RSpec.describe "グループの削除（GroupDeletionService）" do
  include GroupPostsHelpers

  let(:owner) { create(:user) }
  let(:group) { create(:group, :approval, owner: owner) }
  let(:author) { create(:group_membership, group: group).user }

  def destroy_group(target = group, by: owner)
    GroupDeletionService.call(owner: by, group_id: target.id)
  end

  # グループに、消えるはずのものを一通り作る。返すのは画像のキー
  def fill(target)
    member = create(:group_membership, group: target).user
    left = create(:group_membership, group: target).user
    create(:group_membership, :pending, group: target)
    normal = create(:post, group: target, user: member, content: "#読書会")
    Post.transaction { HashtagRecorder.call(post: normal, text: normal.content) }
    keys = [ 1, 2 ].map { |position| create(:post_medium, post: normal, position: position).s3_key }
    by_left = create(:post, group: target, user: left)
    keys << create(:post_medium, post: by_left, position: 1).s3_key
    GroupMembership.where(group_id: target.id, user_id: left.id).delete_all # 抜けた人の投稿も消える
    last = create(:comment, post: normal)
    30.times { last = create(:comment, parent_comment: last) }
    create(:comment_like, comment: last)
    create(:post_like, post: normal)
    event = group_event(group: target, user: member)
    create(:event_participation, event: event)
    create(:event_participation, :waiting, event: event)
    keys << create(:post_medium, post: event.post, position: 1).s3_key
    keys
  end

  def counts
    [ Group, GroupMembership, Post, Comment, CommentLike, PostLike, PostMedium, PostHashtag, Event,
      EventParticipation, Hashtag, Book, BookshelfEntry ].index_with(&:count)
  end

  it "グループと、中の投稿・コメント・いいね・画像・ハッシュタグの記録・イベント・申し込み・メンバー・承認待ちが消える" do
    keys = fill(group)
    # 消す前に id を控えて、このグループの行だけを数える
    post_ids = Post.where(group_id: group.id).ids
    comment_ids = Comment.where(post_id: post_ids).ids
    event_ids = Event.where(post_id: post_ids).ids
    rows = [ Comment.where(id: comment_ids), CommentLike.where(comment_id: comment_ids),
             PostLike.where(post_id: post_ids), PostMedium.where(post_id: post_ids),
             PostHashtag.where(post_id: post_ids), Event.where(id: event_ids),
             EventParticipation.where(event_id: event_ids) ]
    expect(rows.map(&:count)).to all(be_positive) # 消える対象が、消す前にはある

    expect { destroy_group }.to have_enqueued_job(S3ObjectsDeleteJob).with(match_array(keys))

    expect(Group.exists?(group.id)).to be(false)
    expect(GroupMembership.where(group_id: group.id)).to be_empty
    expect(Post.where(group_id: group.id)).to be_empty
    expect(rows.map(&:count)).to all(eq(0))
  end

  it "ほかのグループ・グループの外の投稿・本・本棚の記録・hashtags の行は残り、残った投稿の画像は消さない" do
    keys = fill(group)
    other_group = create(:group, :approval, owner: owner)
    fill(other_group)
    book = create(:book)
    entry = create(:bookshelf_entry, book: book)
    outside = create(:post, user: author, book: book, content: "#外の言葉")
    Post.transaction { HashtagRecorder.call(post: outside, text: outside.content) }
    create(:post_medium, post: outside, position: 1)
    create(:comment, post: outside)
    create(:post_like, post: outside)
    before = counts
    in_other = Post.where(group_id: other_group.id).order(:id).pluck(:id)

    expect { destroy_group }.to have_enqueued_job(S3ObjectsDeleteJob).with(match_array(keys))

    expect(Group.exists?(other_group.id)).to be(true)
    expect(Post.where(group_id: other_group.id).order(:id).pluck(:id)).to eq(in_other)
    expect(Post.exists?(outside.id)).to be(true)
    expect(Comment.where(post_id: outside.id).count).to eq(1)
    expect(Book.exists?(book.id)).to be(true)
    expect(BookshelfEntry.exists?(entry.id)).to be(true)
    expect(Hashtag.count).to eq(before[Hashtag])
    # 半分（消したグループの分）だけが減る
    expect(Event.count).to eq(before[Event] - 1)
    expect(PostMedium.count).to eq(before[PostMedium] - keys.size)
  end

  it "投稿が0件でも消せる。画像を消す予約はしない" do
    create(:group_membership, :pending, group: group)

    expect { destroy_group }.not_to have_enqueued_job(S3ObjectsDeleteJob)

    expect(Group.exists?(group.id)).to be(false)
    expect(GroupMembership.where(group_id: group.id)).to be_empty
  end

  it "画像が500枚を超えるグループは、仕事を分けて、全部のキーを1回ずつ予約する" do
    posts = create_list(:post, 126, group: group, user: owner)
    rows = posts.product((1..4).to_a).map do |post, position|
      { post_id: post.id, media_type: "image", s3_key: "posts/2026/12/#{post.id}-#{position}.webp",
        position: position, created_at: Time.current }
    end
    PostMedium.insert_all!(rows)
    keys = rows.pluck(:s3_key)
    # サービスの spec は、例のあいだで仕事のキューが空にならない。前の例の仕事を数えないように、ここで空にする
    ActiveJob::Base.queue_adapter.enqueued_jobs.clear

    destroy_group

    scheduled = ActiveJob::Base.queue_adapter.enqueued_jobs
                                .select { |job| job[:job] == S3ObjectsDeleteJob }
                                .map { |job| job[:args].first }
    expect(scheduled.map(&:size)).to contain_exactly(500, 4)
    expect(scheduled.flatten).to match_array(keys)
  end

  describe "管理者だけ" do
    %w[member pending stranger other_owner].each do |role|
      it "#{role} には、ないグループと同じ 404 で、何も消えない" do
        fill(group)
        actor = role == "other_owner" ? create(:group).owner : create(:user)
        create(:group_membership, group: group, user: actor) if %w[member other_owner].include?(role)
        create(:group_membership, :pending, group: group, user: actor) if role == "pending"
        before = counts

        expect { expect(post_error { destroy_group(by: actor) }).to eq("GROUP_NOT_FOUND") }
          .not_to have_enqueued_job(S3ObjectsDeleteJob)

        expect(counts).to eq(before)
      end
    end

    it "ないグループは 404" do
      expect(post_error { GroupDeletionService.call(owner: owner, group_id: 0) }).to eq("GROUP_NOT_FOUND")
    end

    it "2回目は 404" do
      destroy_group

      expect(post_error { destroy_group }).to eq("GROUP_NOT_FOUND")
    end
  end

  describe "途中で失敗したら、何も消えず、画像を消す予約もしない" do
    it "コメントを消したところで失敗" do
      fill(group)
      before = counts
      allow(CommentTreeDeleter).to receive(:delete_all_of).and_wrap_original do |original, *args|
        original.call(*args)
        raise "意図した失敗"
      end

      expect { expect { destroy_group }.to raise_error(RuntimeError, "意図した失敗") }
        .not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(counts).to eq(before)
    end

    it "グループの行を消した直後に失敗" do
      fill(group)
      before = counts
      listener = ->(_name, _start, _finish, _id, payload) do
        raise "意図した失敗" if payload[:sql].start_with?("DELETE FROM `groups`")
      end

      expect do
        ActiveSupport::Notifications.subscribed(listener, "sql.active_record") do
          expect { destroy_group }.to raise_error { |error| expect(error.message).to include("意図した失敗") }
        end
      end.not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(counts).to eq(before)
    end
  end

  it "グループの行 → 投稿の行（id の順）の順にロックし、画像のキーはそのあとで読む" do
    fill(group)

    queries = recorded_sql { destroy_group }

    selects = queries.grep(/\ASELECT/)
    expect(selects.first).to match(/FROM `groups`.*FOR UPDATE/)
    posts_lock = queries.index { |sql| sql.match?(/FROM `posts` .*ORDER BY `posts`\.`id` ASC FOR UPDATE/) }
    comments = queries.index { |sql| sql.start_with?("DELETE FROM `comments`") }
    media = queries.index { |sql| sql.match?(/\ASELECT .*FROM `post_media`/) }
    group_delete = queries.index { |sql| sql.start_with?("DELETE FROM `groups`") }
    expect([ posts_lock, comments, media, group_delete ]).to all(be_present)
    expect(posts_lock).to be < comments
    expect(posts_lock).to be < media
    expect(media).to be < group_delete
  end
end

RSpec.describe "グループの削除と通知（①）" do
  include NotificationHelpers
  before { notification_people }
  let(:group) { create(:group, :approval, owner: @recipient) }

  it "中の投稿の中止以外とグループを指す通知を消し、中止と外の投稿の通知は残す" do
    posts = create_list(:post, 3, group: group, user: @recipient)
    removed = posts.map { |post| notice(notification_type: "post_liked", post_id: post.id) }
    canceled = posts.map do |post|
      notice(notification_type: "event_canceled", actor: nil, post_id: post.id, subject_text: "残す題名")
    end
    %w[group_join_requested group_join_approved].each { |type| notice(notification_type: type, group_id: group.id) }
    outside_post = create(:post, user: @recipient)
    outside = notice(post_id: outside_post.id)

    GroupDeletionService.call(owner: @recipient, group_id: group.id)

    expect(Notification.where(id: removed.map(&:id))).to be_empty
    expect(Notification.ids).to match_array(canceled.map(&:id) + [ outside.id ])
    expect(canceled.map { |row| row.reload.post_id }).to eq([ nil ] * 3)
    expect(canceled.map(&:subject_text)).to eq([ "残す題名" ] * 3)
    expect(outside.reload.post_id).to eq(outside_post.id)
  end

  it "コメントを消したあとに失敗したら、通知・投稿・グループが全部戻る" do
    post = create(:post, group: group, user: @recipient)
    comment = notification_comment(post: post)
    notice(post_id: post.id, comment_id: comment.id)
    notice(notification_type: "group_join_requested", group_id: group.id)
    before = Notification.order(:id).map(&:attributes)
    allow(CommentTreeDeleter).to receive(:delete_all_of).and_wrap_original do |original, *args|
      original.call(*args)
      raise "削除の途中の失敗"
    end

    expect { GroupDeletionService.call(owner: @recipient, group_id: group.id) }
      .to raise_error(RuntimeError, "削除の途中の失敗")

    expect(Notification.order(:id).map(&:attributes)).to eq(before)
    expect(Post.exists?(post.id)).to be(true)
    expect(Comment.exists?(comment.id)).to be(true)
    expect(Group.exists?(group.id)).to be(true)
  end

  it "投稿が1件でも3件でも、共通関数を1回だけ呼び、通知の DELETE の SQL は1回" do
    [ 1, 3 ].each do |count|
      target = create(:group, owner: @recipient)
      posts = create_list(:post, count, group: target, user: @recipient)
      posts.each { |post| notice(post_id: post.id) }
      expect(Notification).to receive(:delete_for_posts).with(match_array(posts.map(&:id))).once.and_call_original
      queries = recorded_sql { GroupDeletionService.call(owner: @recipient, group_id: target.id) }
      expect(queries.grep(/\ADELETE FROM `notifications`/).size).to eq(1)
      expect(Notification.where(post_id: posts.map(&:id))).to be_empty
    end
  end
end
