require "rails_helper"

RSpec.describe "RepostRemover（#112 受け渡し3）" do
  include GroupPostsHelpers
  let(:actor) { create(:user) }
  let(:target) { create(:post) }

  it "自分の対象の行だけ消し、他人・別の投稿・通知は残す" do
    RepostCreator.call(user: actor, post_id: target.id)
    notice = Notification.sole.attributes
    kept = [ create(:repost, post: target), create(:repost, user: actor) ]
    RepostRemover.call(user: actor, post_id: target.id)
    expect(Repost.ids).to match_array(kept.map(&:id))
    expect(Notification.sole.attributes).to eq(notice)
  end

  it "行がなくても何も変えず成功する" do
    kept = create(:repost)
    expect { RepostRemover.call(user: actor, post_id: target.id) }.not_to raise_error
    expect(Repost.ids).to eq([ kept.id ])
  end

  it "ない投稿は404" do
    expect_api_error("POST_NOT_FOUND") { RepostRemover.call(user: actor, post_id: 0) }
  end

  it "見えることを確かめたあとに投稿が消えたら404で、ほかの行と通知は変わらない" do
    create(:repost, post: target, user: actor)
    kept = create(:repost, user: actor)
    notice = create(:notification, recipient: actor)
    allow(Post).to receive(:visible_to).with(actor).and_wrap_original do |original, *args|
      scope = original.call(*args)
      allow(scope).to receive(:find_by).and_wrap_original do |find, **attributes|
        found = find.call(**attributes)
        Post.where(id: target.id).delete_all
        found
      end
      scope
    end

    expect_api_error("POST_NOT_FOUND") { RepostRemover.call(user: actor, post_id: target.id) }
    expect(Repost.ids).to eq([ kept.id ])
    expect(Notification.ids).to eq([ notice.id ])
  end

  %w[outside open].product(%w[author member stranger]).each do |place, role|
    it "#{place} の #{role} は自分の行だけを消せる" do
      author = create(:user)
      group = create(:group) if place == "open"
      by = role == "author" ? author : actor
      create(:group_membership, group: group, user: by) if group && role == "member"
      post = create(:post, user: author, group: group)
      create(:repost, post: post, user: by)
      kept = create(:repost, post: post)
      RepostRemover.call(user: by, post_id: post.id)
      expect(Repost.ids).to eq([ kept.id ])
    end
  end

  %w[author member stranger].each do |role|
    it "承認制の #{role} は、見えれば消せて見えなければ404で残る" do
      group = create(:group, :approval)
      author = create(:user)
      by = role == "author" ? author : actor
      create(:group_membership, group: group, user: by) if role == "member"
      post = create(:post, user: author, group: group)
      row = create(:repost, post: post, user: by)
      if role == "stranger"
        expect_api_error("POST_NOT_FOUND") { RepostRemover.call(user: by, post_id: post.id) }
        expect(Repost.ids).to eq([ row.id ])
      else
        RepostRemover.call(user: by, post_id: post.id)
        expect(Repost.count).to eq(0)
      end
    end
  end

  it "投稿を先に共有ロックし、リポストはロックなしで読み、id で消す" do
    target
    actor
    distinct_id = [ Post.maximum(:id), User.maximum(:id), Repost.maximum(:id) ].compact.max + 1000
    row = create(:repost, id: distinct_id, post: target, user: actor)
    queries = recorded_sql { RepostRemover.call(user: actor, post_id: target.id) }
    lock = queries.index { |sql| sql.match?(/FROM `posts`.*FOR SHARE/) }
    read = queries.index { |sql| sql.match?(/SELECT .*FROM `reposts`/) }
    deletion = queries.find { |sql| sql.start_with?("DELETE FROM `reposts`") }
    expect([ lock, read, deletion ]).to all(be_present)
    expect(lock).to be < read
    expect(queries[read]).not_to match(/FOR UPDATE|FOR SHARE/)
    expect(deletion).to include("`reposts`.`id` = #{row.id}")
    expect(deletion).not_to include("`post_id`", "`user_id`")
  end
end
