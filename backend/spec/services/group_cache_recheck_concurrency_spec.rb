require "rails_helper"

# 別の接続で退会しても、この接続の「参加中」のキャッシュは消えない。
# 実際のサービスが、保存・申し込みの直前にはキャッシュを使わず確認することを見る。
RSpec.describe "退会後のクエリキャッシュの再確認" do
  include GroupPostsHelpers
  self.use_transactional_tests = false

  let!(:owner) { create(:user) }
  let!(:user) { create(:user) }
  let!(:group) { create(:group, :approval, owner: owner) }

  before { create(:group_membership, group: group, user: user) }

  after do
    Post.where(user_id: [ owner.id, user.id ]).delete_all
    Group.where(owner_id: owner.id).delete_all
    User.where(id: [ owner.id, user.id ]).delete_all
  end

  def leave_on_another_connection
    main_connection = ActiveRecord::Base.connection.object_id
    result = Thread.new do
      ActiveRecord::Base.connection_pool.with_connection do |connection|
        GroupMembershipService.leave(group_id: group.id, user: user)
        [ connection.object_id, GroupMembership.exists?(group_id: group.id, user_id: user.id) ]
      end
    end.value
    expect(result.first).not_to eq(main_connection)
    expect(result.last).to be(false) # 退会の確定まで待ってから、元の接続へ戻る
  end

  it "投稿は古い参加中のキャッシュがあっても 409 で、投稿を残さない" do
    ActiveRecord::Base.cache do
      expect(PostInput.find_group(group.id, user)).to eq(group)
      leave_on_another_connection
      expect(group.member?(user)).to be(true) # 古い結果を実際に再利用できる状態にする

      expect_api_error("NOT_GROUP_MEMBER") do
        PostCreator.call(user: user, attributes: { type: "normal", content: "本文", group_id: group.id })
      end
    end

    expect(Post.where(user: user)).to be_empty
    expect(Event.count).to eq(0)
    expect(PostMedium.count).to eq(0)
  end

  it "申し込みは古い公開範囲のキャッシュがあっても 404 で、申し込みを残さない" do
    event = group_event(group: group)
    ActiveRecord::Base.cache do
      expect(Post.visible_to(user).exists?(id: event.post_id)).to be(true)
      leave_on_another_connection
      expect(Post.visible_to(user).exists?(id: event.post_id)).to be(true)

      expect_api_error("POST_NOT_FOUND") { EventParticipationService.apply(event_id: event.id, user: user) }
    end

    expect(EventParticipation.where(event: event, user: user)).to be_empty
    expect(Post.exists?(event.post_id)).to be(true)
  end
end
