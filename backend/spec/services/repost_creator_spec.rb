require "rails_helper"

RSpec.describe "RepostCreator（#112 受け渡し2）" do
  include GroupPostsHelpers
  let(:actor) { create(:user) }
  let(:author) { create(:user) }
  let(:target) { create(:post, user: author) }

  def repost(to: target, by: actor)
    RepostCreator.call(user: by, post_id: to.id)
  end

  it "true を返して1行と投稿者への通知を保存する" do
    expect(repost).to be(true)
    expect(Repost.sole).to have_attributes(post_id: target.id, user_id: actor.id)
    expect(Notification.sole).to have_attributes(
      recipient_id: author.id, actor_id: actor.id, post_id: target.id, notification_type: "post_reposted",
      dedupe_key: "post_reposted:#{actor.id}:#{target.id}", read_at: nil,
      comment_id: nil, group_id: nil, subject_text: nil, excerpt: nil
    )
  end

  it "2回目は false で、id・日時も通知も変わらない" do
    freeze_time do
      repost
      before = Repost.sole.attributes
      notice = Notification.sole.attributes
      travel 1.hour
      expect(repost).to be(false)
      expect(Repost.sole.attributes).to eq(before)
      expect(Notification.sole.attributes).to eq(notice)
    end
    expect(Time.current.to_f).to be_within(1).of(Process.clock_gettime(Process::CLOCK_REALTIME))
  end

  it "取り消してやり直すと id・日時が新しくなり、元の通知だけ残る" do
    freeze_time do
      repost
      original = Repost.sole
      notice = Notification.sole.attributes
      RepostRemover.call(user: actor, post_id: target.id)
      expect(Repost.count).to eq(0)
      expect(Notification.sole.attributes).to eq(notice)
      travel 1.hour
      expect(repost).to be(true)
      expect(Repost.sole.id).to be > original.id
      expect(Repost.sole.created_at).to eq(Time.current)
      expect(Notification.sole.attributes).to eq(notice)
    end
    expect(Time.current.to_f).to be_within(1).of(Process.clock_gettime(Process::CLOCK_REALTIME))
  end

  %w[outside open approval].product(%w[author member stranger]).each do |place, role|
    it "#{place} × #{role} は可視性と参加方法で判断する" do
      group = create(:group, join_policy: place) unless place == "outside"
      by = role == "author" ? author : actor
      create(:group_membership, group: group, user: by) if group && role == "member"
      post = create(:post, user: author, group: group)
      if place == "approval"
        code = role == "stranger" ? "POST_NOT_FOUND" : "REPOST_NOT_ALLOWED"
        expect_api_error(code) { repost(to: post, by: by) }
        expect([ Repost.count, Notification.count ]).to eq([ 0, 0 ])
      else
        expect(repost(to: post, by: by)).to be(true)
        expect(Repost.sole).to have_attributes(post_id: post.id, user_id: by.id)
        expect(Notification.count).to eq(role == "author" ? 0 : 1)
      end
    end
  end

  it "イベントの投稿もリポストできる" do
    event = create(:event, post: create(:post, user: author, post_type: "event"))
    expect(repost(to: event.post)).to be(true)
    expect(Repost.sole.post_id).to eq(event.post_id)
  end

  it "公開した記事の投稿もリポストできる" do
    article = build(:post, user: author, post_type: "article", content: nil)
    article.save!(validate: false)
    expect(repost(to: article)).to be(true)
    expect(Repost.sole.post_id).to eq(article.id)
  end

  it "ない投稿は404で何も作らない" do
    expect_api_error("POST_NOT_FOUND") { RepostCreator.call(user: actor, post_id: 0) }
    expect([ Repost.count, Notification.count ]).to eq([ 0, 0 ])
  end

  it "別の人・別の投稿の通知はそれぞれ作る" do
    repost
    other = create(:user)
    second = create(:post, user: author)
    repost(by: other)
    repost(to: second)
    expect(Repost.count).to eq(3)
    expect(Notification.pluck(:dedupe_key)).to contain_exactly(
      "post_reposted:#{actor.id}:#{target.id}", "post_reposted:#{other.id}:#{target.id}",
      "post_reposted:#{actor.id}:#{second.id}"
    )
  end

  it "通知の保存後に失敗してもリポストと通知をともに戻し、既存行は残す" do
    kept = create(:repost)
    before = Notification.order(:id).map(&:attributes)
    allow(NotificationCreator).to receive(:post_reposted).and_wrap_original do |original, **args|
      original.call(**args)
      raise "通知の失敗"
    end
    expect { repost }.to raise_error(RuntimeError, "通知の失敗")
    expect(Repost.ids).to eq([ kept.id ])
    expect(Notification.order(:id).map(&:attributes)).to eq(before)
  end

  it "同時の一意制約違反は false、通知を増やさない" do
    allow(Repost).to receive(:insert!).and_raise(ActiveRecord::RecordNotUnique)
    expect(repost).to be(false)
    expect([ Repost.count, Notification.count ]).to eq([ 0, 0 ])
  end

  it "本人の退会による外部キー違反を404に置き換えず外へ出す" do
    allow(Repost).to receive(:insert!).and_raise(ActiveRecord::InvalidForeignKey)
    expect { repost }.to raise_error(ActiveRecord::InvalidForeignKey)
    expect(Notification.count).to eq(0)
  end

  it "グループ→投稿の共有ロック→追加の順に行う" do
    group = create(:group)
    post = create(:post, user: author, group: group)
    queries = recorded_sql { repost(to: post) }
    group_lock = queries.index { |sql| sql.match?(/FROM `groups`.*FOR SHARE/) }
    post_lock = queries.index { |sql| sql.match?(/FROM `posts`.*FOR SHARE/) }
    insert = queries.index { |sql| sql.start_with?("INSERT INTO `reposts`") }
    expect([ group_lock, post_lock, insert ]).to all(be_present)
    expect(group_lock).to be < post_lock
    expect(post_lock).to be < insert
  end

  %w[post group].each do |kind|
    it "見えることを確かめたあと #{kind} が消えたら404で何も作らない" do
      group = create(:group)
      post = create(:post, user: author, group: group)
      allow(Post).to receive(:visible_to).with(actor).and_wrap_original do |original, *args|
        scope = original.call(*args)
        allow(scope).to receive(:find_by).and_wrap_original do |find, **attributes|
          found = find.call(**attributes)
          kind == "post" ? Post.where(id: post.id).delete_all : Group.where(id: group.id).delete_all
          found
        end
        scope
      end
      expect_api_error("POST_NOT_FOUND") { repost(to: post) }
      expect([ Repost.count, Notification.count ]).to eq([ 0, 0 ])
    end
  end
end

RSpec.describe "RepostCreator の分離レベルとキャッシュ（#112）" do
  include AccountDeletionHelpers
  self.use_transactional_tests = false

  before do
    @baseline = table_counts
    @user_ids = []
    @author = create(:user).tap { |user| @user_ids << user.id }
    @actor = create(:user).tap { |user| @user_ids << user.id }
    @group = create(:group, owner: @author)
    create(:group_membership, group: @group, user: @actor)
    @post = create(:post, group: @group, user: @author)
  end

  after do
    cleanup_accounts(@user_ids)
    expect(table_counts).to eq(@baseline)
  end

  it "最外のREAD COMMITTEDのトランザクションを1つだけ作る" do
    queries = recorded_sql { RepostCreator.call(user: @actor, post_id: @post.id) }
    expect(queries.grep(/ISOLATION LEVEL READ COMMITTED/i).size).to eq(1)
    expect(queries.grep(/\ABEGIN/i).size).to eq(1)
    expect(queries.grep(/\ACOMMIT/i).size).to eq(1)
  end

  it "共有ロック前に承認制へ変わったら古いキャッシュを使わず409で行も通知も作らない" do
    hook = sql_hook(/\ASELECT .*FROM `groups`.*FOR SHARE/) do |count|
      next unless count == 1
      on_another_connection { Group.where(id: @group.id).update_all(join_policy: "approval") }
    end
    Group.cache do
      expect(Group.find_by(id: @group.id).join_policy).to eq("open")
      expect_api_error("REPOST_NOT_ALLOWED") do
        with_sql_hook(hook) { RepostCreator.call(user: @actor, post_id: @post.id) }
      end
    end
    expect(hook.count).to eq(1)
    expect([ Repost.count, Notification.count ]).to eq([ 0, 0 ])
    expect(@group.reload.join_policy).to eq("approval")
  end
end
