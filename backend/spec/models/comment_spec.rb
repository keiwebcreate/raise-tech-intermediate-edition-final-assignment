require "rails_helper"

# コメント（comment.md 3章）。本文の数え方は投稿と同じ
RSpec.describe Comment do
  def content_errors(content)
    comment = build(:comment, content: content)
    comment.validate
    comment.errors[:content]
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

    it "前後の空白と改行は取ってから数える。途中の改行は残る" do
      comment = build(:comment, content: "　\n  1行目\n\n3行目  \n　")

      expect(comment).to be_valid
      expect(comment.content).to eq("1行目\n\n3行目")
    end

    it "空・空白だけ（全角も）は入力してください" do
      [ nil, "", "   ", "　　", " \n　\n " ].each do |content|
        expect(content_errors(content)).to eq([ "コメントを入力してください" ]), "content: #{content.inspect}"
      end
    end
  end

  describe ".visible_to" do
    it "見てよい投稿のコメントだけ（Post.visible_to を通る）" do
      seen = create(:comment)
      hidden = create(:comment)
      viewer = create(:user)
      allow(Post).to receive(:visible_to).with(viewer).and_return(Post.where(id: seen.post_id))

      expect(Comment.visible_to(viewer)).to contain_exactly(seen)
      expect(Comment.visible_to(viewer)).not_to include(hidden)
    end
  end
end
