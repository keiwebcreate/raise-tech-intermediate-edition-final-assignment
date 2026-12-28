require "rails_helper"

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
