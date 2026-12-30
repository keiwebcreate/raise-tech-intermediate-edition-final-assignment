require "rails_helper"

RSpec.describe "記事画像の削除 post（#120）" do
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
    PostDeletionService.call(user: user, post_id: article.post_id)
    expect(scheduled_s3_keys).to contain_exactly(*keys)
    expect(Article.exists?(article.id)).to be(false)
    expect(other.reload.header_image_key).to eq("articles/2026/12/keep.webp")
  end
end

RSpec.describe PostDeletionService, "動画の削除" do
  it "投稿の動画キーを削除予約に入れ、ほかの投稿の動画を残す" do
    user = create(:user)
    post = create(:post, user: user)
    video = create(:post_medium, post: post, media_type: "video", s3_key: "posts/2026/12/delete.mp4")
    other = create(:post_medium, media_type: "video", s3_key: "posts/2026/12/keep.mp4")
    expect { described_class.call(user: user, post_id: post.id) }
      .to have_enqueued_job(S3ObjectsDeleteJob).with([ video.s3_key ])
    expect(PostMedium.exists?(video.id)).to be(false)
    expect(PostMedium.exists?(other.id)).to be(true)
  end
end

RSpec.describe PostDeletionService, "通知（②）" do
  include EventNotificationHelpers
  before { event_notification_fixture }

  def delete_notification_post(user = @host)
    described_class.call(user: user, post_id: @event.post_id)
  end

  it "参加と待ちだけへ、投稿IDとactorのない #12 を残す" do
    seat(@people[0])
    seat(@people[1], status: "waiting")
    delete_notification_post
    expect_notices(*@people.first(2).map { |user| event_notice("event_canceled", user, post_id: nil) })
  end

  it "開催中のイベントも中止として知らせる" do
    @event.update_columns(starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
    seat(@people[0])
    delete_notification_post
    expect_notices(event_notice("event_canceled", @people[0], post_id: nil))
  end

  it "終了ちょうどのイベントは知らせない" do
    seat(@people[0])
    travel_to(@event.ends_at) { delete_notification_post }
    expect_notices
    expect(Post.exists?(@event.post_id)).to be(false)
  end

  it "すでに中止したイベントを消しても増やさず、前の中止通知のpost_idだけNULLになる" do
    seat(@people[0])
    EventParticipationService.call_off(event_id: @event.id, host: @host)
    expect_notices(event_notice("event_canceled", @people[0]))
    previous_id = Notification.sole.id
    delete_notification_post
    expect_notices(event_notice("event_canceled", @people[0], post_id: nil))
    expect(Notification.sole.id).to eq(previous_id)
  end

  it "通知のない中止済みイベントを消しても、新しい通知は作らない" do
    @event.update_columns(canceled_at: Time.current)
    seat(@people[0])
    delete_notification_post
    expect_notices
  end

  it "消した管理者自身が申し込んでいても、本人には届かず、ほかの参加と待ちへ届く" do
    @event.post.update!(user: @people[0])
    seat(@host)
    seat(@people[1])
    seat(@people[2], status: "waiting")
    delete_notification_post
    expect_notices(*@people[1..2].map { |user| event_notice("event_canceled", user, post_id: nil) })
  end

  it "投稿→イベントをロックしてから通知を作り、最後に元の通知を消す" do
    seat(@people[0])
    queries = recorded_sql { delete_notification_post }
    indices = [ /FROM `posts`.*FOR UPDATE/, /FROM `events`.*FOR UPDATE/,
                /\AINSERT (?:IGNORE )?INTO `notifications`/, /\ADELETE FROM `notifications`/ ]
              .map { |pattern| queries.index { |sql| sql.match?(pattern) } }
    expect(indices).to all(be_present)
    expect(indices).to eq(indices.sort)
  end

  it "1,001人への中止通知を欠かさず、INSERT は1,000人と1人の2回" do
    users = bulk_notification_users(1001)
    EventParticipation.insert_all!(users.each_with_index.map do |user, i|
      { event_id: @event.id, user_id: user.id, status: i < 2 ? "participating" : "waiting",
        created_at: Time.current, updated_at: Time.current }
    end)
    queries = recorded_sql { delete_notification_post }
    expect_notices(*users.map { |user| event_notice("event_canceled", user, post_id: nil) })
    expect(notification_inserts(queries).size).to eq(2)
  end

  it "通知の後で削除が失敗すれば、新しい中止通知も元の行も戻る" do
    seat(@people[0])
    allow(CommentTreeDeleter).to receive(:delete_all_of).and_raise("削除失敗")
    expect { delete_notification_post }.to raise_error(RuntimeError, "削除失敗")
    expect_notices
    expect(Post.exists?(@event.post_id)).to be(true)
    expect(EventParticipation.where(event: @event).count).to eq(1)
  end
end

RSpec.describe "投稿削除のリポスト（#112）" do
  include_examples "リポストの連鎖削除と原子性", :post
end

# 投稿を消す（post.md 4.5・7.2）。本人と、グループの中の投稿ならそのグループの管理者
RSpec.describe PostDeletionService do
  let(:user) { create(:user) }

  def delete_post(post_id)
    PostDeletionService.call(user: user, post_id: post_id)
  end

  it "自分の投稿を消す。付いた本は残る" do
    book = create(:book)
    post = create(:post, user: user, book: book)

    expect { delete_post(post.id) }.to change(Post, :count).by(-1)
    expect(Book.exists?(book.id)).to be(true)
  end

  it "いいねの付いた投稿を消すと、いいねも消える" do
    post = create(:post, user: user)
    create(:post_like, post: post)

    expect { delete_post(post.id) }.to change(PostLike, :count).by(-1)
  end

  it "30段の返信が付いた投稿を消せる（連鎖削除の15段を超える）" do
    post = create(:post, user: user)
    last = create(:comment, post: post)
    30.times { last = create(:comment, parent_comment: last) }

    expect { delete_post(post.id) }.to change(Comment, :count).by(-31)
    expect(Post.exists?(post.id)).to be(false)
  end

  it "画像は、行を消して、S3 のファイルを消す仕事を予約する" do
    post = create(:post, user: user)
    keys = [ 1, 2 ].map { |position| create(:post_medium, post: post, position: position).s3_key }

    expect { delete_post(post.id) }.to have_enqueued_job(S3ObjectsDeleteJob).with(match_array(keys))

    expect(PostMedium.count).to eq(0)
  end

  it "画像とコメントが両方付いた投稿を消すと、どちらも消える。ほかの投稿のものは残る" do
    post = create(:post, user: user)
    key = create(:post_medium, post: post, position: 1).s3_key
    create(:comment_like, comment: create(:comment, parent_comment: create(:comment, post: post)))
    create(:post_medium, position: 1)
    create(:comment)

    expect { delete_post(post.id) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ key ])

    expect([ PostMedium.count, Comment.count, CommentLike.count ]).to eq([ 1, 1, 0 ])
  end

  it "他人の投稿は POST_NOT_FOUND で、消えない" do
    post = create(:post_medium).post
    create(:comment, post: post)

    expect { expect(post_error { delete_post(post.id) }).to eq("POST_NOT_FOUND") }
      .not_to have_enqueued_job(S3ObjectsDeleteJob)
    expect(Post.exists?(post.id)).to be(true)
    expect(Comment.count).to eq(1)
  end

  it "ない投稿は POST_NOT_FOUND" do
    expect(post_error { delete_post(0) }).to eq("POST_NOT_FOUND")
  end

  it "ハッシュタグの付いた投稿を消せる。hashtags の行は残る" do
    post = create(:post, user: user, content: "#読書")
    Post.transaction { HashtagRecorder.call(post: post, text: post.content) }

    expect { delete_post(post.id) }.to change(PostHashtag, :count).by(-1)
    expect(Hashtag.count).to eq(1)
  end

  it "申し込みのあるイベントの投稿を消すと、イベントと申し込みも消える" do
    event = create(:event, post: create(:post, user: user, post_type: "event"))
    create(:event_participation, event: event)
    create(:event_participation, :waiting, event: event)

    delete_post(event.post_id)

    expect([ Event.count, EventParticipation.count ]).to eq([ 0, 0 ])
  end
end

RSpec.describe "投稿の削除と通知（①）" do
  include NotificationHelpers
  before { notification_people }

  it "中止以外の投稿の通知を消し、中止は post_id を NULL にして残し、別の投稿の通知は残す" do
    post = notification_post
    types = %w[post_liked comment_liked post_commented comment_replied post_reposted event_applied event_waitlisted
               event_participation_canceled event_promoted event_time_changed event_place_changed]
    removed = types.map { |type| notice(notification_type: type, post_id: post.id) }
    canceled = notice(notification_type: "event_canceled", actor: nil, post_id: post.id, subject_text: "残す題名")
    other_post = create(:post, user: @recipient)
    other = notice(post_id: other_post.id)

    PostDeletionService.call(user: @recipient, post_id: post.id)

    expect(Notification.where(id: removed.map(&:id))).to be_empty
    expect(Notification.ids).to match_array([ canceled.id, other.id ])
    expect(canceled.reload).to have_attributes(post_id: nil, subject_text: "残す題名")
    expect(other.reload.post_id).to eq(other_post.id)
  end

  it "コメントを消したあとに失敗したら、先に消した通知も投稿もコメントも戻る" do
    post = notification_post
    comment = notification_comment(post: post)
    row = notice(notification_type: "post_commented", post_id: post.id, comment_id: comment.id)
    before = row.attributes
    allow(CommentTreeDeleter).to receive(:delete_all_of).and_wrap_original do |original, *args|
      original.call(*args)
      raise "削除の途中の失敗"
    end

    expect { PostDeletionService.call(user: @recipient, post_id: post.id) }
      .to raise_error(RuntimeError, "削除の途中の失敗")

    expect(row.reload.attributes).to eq(before)
    expect(Post.exists?(post.id)).to be(true)
    expect(Comment.exists?(comment.id)).to be(true)
  end

  it "投稿をロックしてから共通の delete_for_posts を呼び、コメントより先に通知を消す" do
    post = notification_post
    notice(post_id: post.id)
    expect(Notification).to receive(:delete_for_posts).with([ post.id ]).and_call_original
    queries = recorded_sql { PostDeletionService.call(user: @recipient, post_id: post.id) }
    lock = queries.index { |sql| sql.match?(/FROM `posts`.*FOR UPDATE/) }
    notifications = queries.index { |sql| sql.start_with?("DELETE FROM `notifications`") }
    comments = queries.index { |sql| sql.start_with?("DELETE FROM `comments`") }
    expect([ lock, notifications, comments ]).to all(be_present)
    expect(lock).to be < notifications
    expect(notifications).to be < comments
  end
end

# グループの管理者が、ほかの人の投稿を消す（GR-08。要件 6.1 #12・post.md 4.5）
RSpec.describe PostDeletionService, "グループの管理者" do
  include GroupPostsHelpers
  let(:owner) { create(:user) }
  let(:author) { create(:user) }

  def delete_as(user, post_id)
    PostDeletionService.call(user: user, post_id: post_id)
  end

  def group_for(policy)
    create(:group, join_policy: policy, owner: owner).tap do |group|
      create(:group_membership, group: group, user: author)
    end
  end

  %w[open approval].each do |policy|
    it "#{policy}：ほかの人のふつうの投稿を消せる。コメントと画像も消え、画像を消す仕事を予約する" do
      post = create(:post, group: group_for(policy), user: author)
      key = create(:post_medium, post: post).s3_key
      create(:comment, parent_comment: create(:comment, post: post))

      expect { delete_as(owner, post.id) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ key ])

      expect([ Post.exists?(post.id), Comment.count, PostMedium.count ]).to eq([ false, 0, 0 ])
    end
  end

  it "ほかの人のイベントの投稿を消すと、イベントと申し込みも消える" do
    event = group_event(group: group_for("approval"), user: author)
    create(:event_participation, event: event)

    delete_as(owner, event.post_id)

    expect([ Post.exists?(event.post_id), Event.count, EventParticipation.count ]).to eq([ false, 0, 0 ])
  end

  it "抜けた人の投稿も消せる" do
    group = group_for("approval")
    post = create(:post, group: group, user: author)
    GroupMembership.where(group_id: group.id, user_id: author.id).delete_all

    delete_as(owner, post.id)

    expect(Post.exists?(post.id)).to be(false)
  end

  %w[member other_owner stranger].each do |role|
    it "#{role} は、ほかの人のグループの投稿を消せない（POST_NOT_FOUND）" do
      group = group_for("open")
      post = create(:post, group: group, user: author)
      actor = role == "other_owner" ? create(:group).owner : create(:user)
      create(:group_membership, group: group, user: actor) if %w[member other_owner].include?(role)

      expect { expect(post_error { delete_as(actor, post.id) }).to eq("POST_NOT_FOUND") }
        .not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(Post.exists?(post.id)).to be(true)
    end
  end

  it "管理者でも、グループの外の投稿は消せない" do
    group_for("open")
    post = create(:post, user: author)

    expect(post_error { delete_as(owner, post.id) }).to eq("POST_NOT_FOUND")
    expect(Post.exists?(post.id)).to be(true)
  end

  it "消すのは指した投稿だけで、同じグループのほかの投稿は残る" do
    group = group_for("open")
    target = create(:post, group: group, user: author)
    other = create(:post, group: group, user: author)

    delete_as(owner, target.id)

    expect(Post.exists?(other.id)).to be(true)
  end

  # ロックの前に普通の読み取りが走ると、ロックを待つ間に足された画像を見落とす
  { "本人" => :author, "管理者" => :owner }.each do |label, who|
    it "#{label}が消すとき、最初の読み取りは、id だけで投稿の行を排他ロックする" do
      post = create(:post, group: group_for("open"), user: author)
      actor = public_send(who)

      queries = recorded_sql { delete_as(actor, post.id) }

      first = queries.grep(/\ASELECT/).first
      expect(first).to match(/FROM `posts`.*FOR UPDATE/)
      expect(first).not_to match(/`groups`|user_id|EXISTS/)
    end
  end
end
