require "rails_helper"

# コメント・返信を書く（comment.md 4.1・4.5・7章）
RSpec.describe CommentCreator do
  let(:user) { create(:user) }
  let(:target) { create(:post) }

  def write(post_id: target.id, content: "本文", **rest)
    described_class.call(user: user, post_id: post_id, attributes: { content: content, **rest })
  end

  describe "コメント" do
    it "投稿に付ける。返信先も一番上のコメントもない" do
      comment = write

      expect(comment).to have_attributes(post_id: target.id, user_id: user.id, content: "本文",
                                         parent_comment_id: nil, root_comment_id: nil)
      expect(Comment.count).to eq(1)
    end

    it "parentCommentId が null なら、投稿へのコメント" do
      expect(write(parent_comment_id: nil).parent_comment_id).to be_nil
    end

    it "前後の空白は取って保存する" do
      expect(write(content: "　 本文 \n").content).to eq("本文")
    end

    it "自分の投稿にも書ける" do
      expect(write(post_id: create(:post, user: user).id)).to be_persisted
    end
  end

  describe "返信" do
    let!(:top) { create(:comment, post: target) }

    it "コメントへの返信は、返信先が一番上のコメント" do
      reply = write(parent_comment_id: top.id)

      expect(reply).to have_attributes(parent_comment_id: top.id, root_comment_id: top.id)
    end

    it "返信への返信は、一番上のコメントを引き継ぐ" do
      reply = create(:comment, parent_comment: top)

      expect(write(parent_comment_id: reply.id))
        .to have_attributes(parent_comment_id: reply.id, root_comment_id: top.id)
    end

    it "別の投稿のコメント・ないコメントは PARENT_COMMENT_NOT_FOUND" do
      other = create(:comment)

      [ other.id, 0, -1, 10**30 ].each do |id|
        expect(post_error { write(parent_comment_id: id) }).to eq("PARENT_COMMENT_NOT_FOUND"), "id: #{id}"
      end
      expect(Comment.count).to eq(2)
    end

    it "整数でない parentCommentId は PARENT_COMMENT_NOT_FOUND" do
      [ top.id.to_s, "#{top.id}abc", "", [ top.id ], { "id" => top.id }, 1.5, true, false ].each do |value|
        expect(post_error { write(parent_comment_id: value) })
          .to eq("PARENT_COMMENT_NOT_FOUND"), "value: #{value.inspect}"
      end
      expect(Comment.count).to eq(1)
    end
  end

  describe "確かめる順は、投稿 404 → 返信先 404 → 入力 422" do
    it "ない投稿は POST_NOT_FOUND（返信先や本文がおかしくても）" do
      expect(post_error { write(post_id: 0, content: "", parent_comment_id: "x") }).to eq("POST_NOT_FOUND")
    end

    it "返信先がなければ、本文がおかしくても PARENT_COMMENT_NOT_FOUND" do
      expect(post_error { write(content: "", parent_comment_id: 0) }).to eq("PARENT_COMMENT_NOT_FOUND")
    end

    it "本文の誤り" do
      expect(post_error { write(content: "　") }).to eq(content: [ "コメントを入力してください" ])
      expect(post_error { write(content: "あ" * 281) }).to eq(content: [ "280文字以内で入力してください" ])
      expect(Comment.count).to eq(0)
    end

    it "文字でない本文は、入力してください（数を文字に変えない）" do
      [ nil, 123, [ "a" ], { "a" => "b" }, true ].each do |content|
        expect(post_error { write(content: content) })
          .to eq(content: [ "コメントを入力してください" ]), "content: #{content.inspect}"
      end
    end
  end

  it "見せる相手（Post.visible_to）を通して投稿を探す" do
    expect(Post).to receive(:visible_to).with(user).and_call_original

    write
  end
end
