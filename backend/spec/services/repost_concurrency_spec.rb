require "rails_helper"

# #112 同時のテストの全7行。各5回、最大4スレッド。やり直しで隠れた Deadlocked も不合格。
RSpec.describe "リポストの同時実行（#112）" do
  include AccountDeletionHelpers
  self.use_transactional_tests = false

  before do
    @baseline = table_counts
    @user_ids = []
    allow(S3ObjectsDeleteJob).to receive(:schedule)
  end

  around do |example|
    deadlocks = Queue.new
    listener = ->(_name, _start, _finish, _id, payload) do
      deadlocks << payload[:sql] if payload[:exception]&.first == "ActiveRecord::Deadlocked"
    end
    ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { example.run }
    expect(deadlocks.size).to eq(0), "処理内でデッドロックが起きました"
  end

  after do
    cleanup_accounts(@user_ids)
    expect(table_counts).to eq(@baseline)
  end

  def person
    create(:user).tap { |user| @user_ids << user.id }
  end

  def concurrently(*jobs)
    ready = Queue.new
    start = Queue.new
    threads = jobs.map do |job|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do |connection|
          connection.execute("SET SESSION innodb_lock_wait_timeout = 5")
          ready << true
          start.pop
          begin
            job.call
          rescue ApiError => error
            error.code
          rescue StandardError => error
            error
          ensure
            connection.execute("SET SESSION innodb_lock_wait_timeout = DEFAULT")
          end
        end
      end
    end
    jobs.size.times { raise "スレッドの準備が終わりません" unless ready.pop(timeout: 15) }
    jobs.size.times { start << true }
    threads.each { |thread| raise "同時実行が終わりません" unless thread.join(30) }
    threads.map(&:value)
  ensure
    threads&.each do |thread|
      thread.kill if thread.alive?
      thread.join
    end
  end

  def create_repost(user, post)
    -> { RepostCreator.call(user: user, post_id: post.id); "OK" }
  end

  def remove_repost(user, post)
    -> { RepostRemover.call(user: user, post_id: post.id); "OK" }
  end

  def close_group(group)
    -> { GroupEditor.call(owner: group.owner, group_id: group.id, attributes: { join_policy: "approval" }); "OK" }
  end

  # 本人の退会中の外部キー違反は ApiErrors が401へ変えるので、この行だけ本物のAPIを通す。
  def api_repost(user, post, verb)
    token = AccessToken.issue(user)
    -> do
      session = ActionDispatch::Integration::Session.new(Rails.application)
      session.public_send(verb, "/api/posts/#{post.id}/repost", headers: { "Cookie" => "access_token=#{token}" })
      status = session.response.status
      status == 200 ? "OK" : [ status, session.response.parsed_body["code"] ]
    end
  end

  it "1. 同じ人の同じリポスト4つは1件・通知1つ" do
    Repost.count
    5.times do
      author, actor = person, person
      post = create(:post, user: author)
      results = concurrently(*Array.new(4) { -> { RepostCreator.call(user: actor, post_id: post.id) } })
      expect(results).to contain_exactly(true, false, false, false)
      expect(Repost.where(post: post).pluck(:user_id)).to eq([ actor.id ])
      expect(Notification.where(post_id: post.id, notification_type: "post_reposted").count).to eq(1)
    end
  end

  it "2. リポストと承認制への変更は変更が成功し、中の行は0、作成は成功か409" do
    Repost.count
    5.times do
      owner, actor = person, person
      group = create(:group, owner: owner)
      create(:group_membership, group: group, user: actor)
      post = create(:post, user: owner, group: group)
      results = concurrently(create_repost(actor, post), close_group(group))
      expect(results.last).to eq("OK")
      expect(results.first).to be_in(%w[OK REPOST_NOT_ALLOWED])
      expect(group.reload.join_policy).to eq("approval")
      expect(Repost.where(post: post).count).to eq(0)
    end
  end

  it "3. 複数リポストの取り消しと承認制への変更はどちらも成功" do
    Repost.count
    5.times do
      owner, first, second = person, person, person
      group = create(:group, owner: owner)
      [ first, second ].each { |user| create(:group_membership, group: group, user: user) }
      post = create(:post, user: owner, group: group)
      [ first, second ].each { |user| create(:repost, user: user, post: post) }
      results = concurrently(remove_repost(first, post), remove_repost(second, post), close_group(group))
      expect(results).to eq(%w[OK OK OK])
      expect(Repost.where(post: post).count).to eq(0)
      expect(Post.exists?(post.id)).to be(true)
    end
  end

  it "4. リポスト・別人の取り消し・投稿削除は削除成功、ほかは成功か404" do
    Repost.count
    5.times do
      author, actor, remover = person, person, person
      post = create(:post, user: author)
      create(:repost, post: post, user: remover)
      results = concurrently(create_repost(actor, post), remove_repost(remover, post),
                             -> { PostDeletionService.call(user: author, post_id: post.id); "OK" })
      expect(results.last).to eq("OK")
      expect(results.first(2)).to all(be_in(%w[OK POST_NOT_FOUND]))
      expect(Post.exists?(post.id)).to be(false)
      expect(Repost.where(post: post).count).to eq(0)
      expect(Notification.where(post_id: post.id).count).to eq(0)
    end
  end

  %w[normal event].each do |type|
    it "5. 承認制への変更と #{type} 投稿の削除はどちらも成功" do
      Repost.count
      5.times do
        owner, actor = person, person
        group = create(:group, owner: owner)
        post = create(:post, user: owner, group: group, post_type: type)
        if type == "event"
          event = create(:event, post: post)
          create(:event_participation, event: event, user: actor)
        end
        create(:repost, post: post, user: actor)
        results = concurrently(close_group(group), -> { PostDeletionService.call(user: owner, post_id: post.id); "OK" })
        expect(results).to eq(%w[OK OK])
        expect(Post.exists?(post.id)).to be(false)
        expect(Repost.where(post: post).count).to eq(0)
        expect(group.reload.join_policy).to eq("approval")
      end
    end
  end

  it "6. 退会と本人の別タブのリポスト・取り消しは本人側だけ401・404可、行は残らない" do
    Repost.count
    5.times do
      leaver, author = person, person
      first, second = create_list(:post, 2, user: author)
      create(:repost, user: leaver, post: second)
      results = concurrently(-> { AccountDeletionService.call(user: leaver); "OK" },
                             api_repost(leaver, first, :put), api_repost(leaver, second, :delete))
      expect(results.first).to eq("OK")
      expect(results.drop(1)).to all(be_in([ "OK", [ 401, "UNAUTHENTICATED" ], [ 404, "POST_NOT_FOUND" ] ]))
      expect_user_gone(leaver.id)
      expect(Repost.where(user_id: leaver.id).count).to eq(0)
      expect(Post.where(id: [ first.id, second.id ]).count).to eq(2)
    end
  end

  it "7. 他人のグループの投稿をリポスト済みの人の退会と承認制への変更は両方成功" do
    Repost.count
    5.times do
      leaver, owner = person, person
      group = create(:group, owner: owner)
      post = create(:post, user: owner, group: group)
      create(:repost, user: leaver, post: post)
      results = concurrently(-> { AccountDeletionService.call(user: leaver); "OK" }, close_group(group))
      expect(results).to eq(%w[OK OK])
      expect_user_gone(leaver.id)
      expect(Repost.where(post: post).count).to eq(0)
      expect(Post.exists?(post.id)).to be(true)
      expect(group.reload.join_policy).to eq("approval")
    end
  end
end
