RSpec.shared_examples "リポストの連鎖削除と原子性" do |operation|
  include AccountDeletionHelpers
  let(:leaver) { create(:user) }
  let(:other) { create(:user) }
  let(:group) { create(:group, owner: leaver) }

  def deletion_fixture(operation)
    @target = create(:post, user: leaver, group: group)
    @other_post = create(:post, user: other)
    @gone = create(:repost, post: @target, user: other)
    @own_repost = create(:repost, post: @other_post, user: leaver)
    @kept = create(:repost, post: @other_post, user: other)
    @gone_notice = create(:notification, notification_type: "post_reposted", recipient: leaver,
                                        actor: other, post_id: @target.id)
    @kept_notice = create(:notification, notification_type: "post_reposted", recipient: other,
                                        actor: other, post_id: @other_post.id)
    @operation = operation
  end

  def delete_repost_target
    case @operation
    when :post then PostDeletionService.call(user: leaver, post_id: @target.id)
    when :group then GroupDeletionService.call(owner: leaver, group_id: group.id)
    when :account then AccountDeletionService.call(user: leaver)
    end
  end

  it "#{operation} を消すと対象だけ消え、無関係な投稿・人・リポスト・通知は残る" do
    deletion_fixture(operation)
    delete_repost_target
    expect(Post.exists?(@target.id)).to be(false)
    expect(Post.exists?(@other_post.id)).to be(true)
    expect(User.exists?(other.id)).to be(true)
    expect(Repost.ids).to match_array(operation == :account ? [ @kept.id ] : [ @own_repost.id, @kept.id ])
    expect(Notification.exists?(@gone_notice.id)).to be(false)
    expect(Notification.exists?(@kept_notice.id)).to be(true)
  end

  it "#{operation} の削除後に失敗したら行も通知もすべて戻り、予約も増えない" do
    deletion_fixture(operation)
    before = [ table_counts, Repost.order(:id).map(&:attributes), Notification.order(:id).map(&:attributes) ]
    table = { post: "posts", group: "groups", account: "users" }.fetch(operation)
    hook = sql_hook(/\ADELETE FROM `#{table}`/, on: :finish) { raise "削除の失敗" }
    ActiveJob::Base.queue_adapter.enqueued_jobs.clear
    expect { with_sql_hook(hook) { delete_repost_target } }.to raise_error(RuntimeError, "削除の失敗")
    expect(hook.count).to eq(1)
    expect([ table_counts, Repost.order(:id).map(&:attributes), Notification.order(:id).map(&:attributes) ]).to eq(before)
    expect(scheduled_s3_keys).to eq([])
  end
end
