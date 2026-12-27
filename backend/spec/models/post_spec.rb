require "rails_helper"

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
end
