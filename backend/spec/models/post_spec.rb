require "rails_helper"

RSpec.describe "記事の Post（#120）" do
  it "記事は本文なしで正しく article? が true" do
    post = build(:post, post_type: "article", content: nil)
    expect(post).to be_valid
    expect(post.article?).to be(true)
  end

  %w[normal event].each do |type|
    it "#{type} は引き続き本文が必須で280文字まで" do
      expect(build(:post, post_type: type, content: nil)).not_to be_valid
      expect(build(:post, post_type: type, content: "a" * 281)).not_to be_valid
    end
  end
end

# 投稿（post.md 3章・3.1）
RSpec.describe Post do
  def build_post(**attributes)
    build(:post, **attributes)
  end

  def content_errors(content)
    post = build_post(content: content)
    post.validate
    post.errors[:content]
  end

  describe "本文" do
    it "280文字まで" do
      expect(content_errors("あ" * 280)).to be_empty
      expect(content_errors("あ" * 281)).to eq([ "280文字以内で入力してください" ])
    end

    it "絵文字も1文字と数える" do
      expect(content_errors("📚" * 280)).to be_empty
      expect(content_errors("📚" * 281)).to eq([ "280文字以内で入力してください" ])
    end

    it "前後の空白と改行は取ってから数える" do
      post = build_post(content: "　\n  #{"あ" * 280}  \n　")

      expect(post).to be_valid
      expect(post.content).to eq("あ" * 280)
    end

    it "途中の改行は残る" do
      expect(build_post(content: "1行目\n\n3行目\n").content).to eq("1行目\n\n3行目")
    end

    it "空・空白だけ（全角も）は入力してください" do
      [ nil, "", "   ", "　　", " \n　\n " ].each do |content|
        expect(content_errors(content)).to eq([ "本文を入力してください" ]), "content: #{content.inspect}"
      end
    end
  end

  describe ".visible_to" do
    it "今はすべての投稿が見える" do
      posts = create_list(:post, 2)

      expect(Post.visible_to(create(:user))).to match_array(posts)
    end
  end

  describe "#repostable?" do
    it "グループの外の投稿は true" do
      expect(build_post(group: nil).repostable?).to be(true)
    end

    it "誰でも入れるグループの投稿は true" do
      expect(create(:post, group: create(:group)).repostable?).to be(true)
    end

    it "承認制グループの投稿は false" do
      expect(create(:post, group: create(:group, :approval)).repostable?).to be(false)
    end

    it "group_id があるのにグループの行が消えていたら、例外にならず false" do
      group = create(:group)
      post = Post.find(create(:post, group: group).id)
      Group.where(id: group.id).delete_all

      expect(post.group_id).to eq(group.id)
      expect(post.repostable?).to be(false)
    end
  end
end

RSpec.describe Post, "グループごとの公開範囲" do
  let(:author) { create(:user) }
  let(:approval) { create(:group, :approval) }
  let(:open_group) { create(:group) }
  let!(:outside) { create(:post, user: author) }
  let!(:public_post) { create(:post, group: open_group, user: author) }
  let!(:private_post) { create(:post, group: approval, user: author) }

  %w[author owner member pending stranger other_group_member].each do |role|
    it "#{role}：外と open は見え、approval は本人・管理者・メンバーだけ" do
      viewer = case role
      when "author" then author
      when "owner" then approval.owner
      else create(:user)
      end
      create(:group_membership, group: approval, user: viewer) if role == "member"
      create(:group_membership, :pending, group: approval, user: viewer) if role == "pending"
      create(:group_membership, group: create(:group, :approval), user: viewer) if role == "other_group_member"
      expected = [ outside, public_post ]
      expected << private_post if %w[author owner member].include?(role)

      expect(Post.visible_to(viewer)).to match_array(expected)
    end
  end

  it "参加後に見え、退会直後に他人の投稿は見えなくなる" do
    viewer = create(:user)
    membership = create(:group_membership, group: approval, user: viewer)
    expect(Post.visible_to(viewer)).to include(private_post)
    membership.destroy!
    expect(Post.visible_to(viewer)).not_to include(private_post)
  end
end
