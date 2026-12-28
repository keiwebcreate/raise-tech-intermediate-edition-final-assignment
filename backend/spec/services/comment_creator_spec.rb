require "rails_helper"

# コメント・返信を書く（comment.md 4.1・4.5・7章）
RSpec.describe CommentCreator do
  let(:user) { create(:user) }
  let(:target) { create(:post) }

  describe "送り直し" do
    let(:request_key) { "a" * 32 }

    it "同じ番号は返信先や本文を確かめず前のものを返す" do
      first = write(request_key: request_key)
      expect(write(request_key: request_key, parent_comment_id: 0, content: "").id).to eq(first.id)
      expect(Comment.count).to eq(1)
    end

    it "ほかの人・ほかの投稿の同じ番号は別のコメント" do
      first = write(request_key: request_key)
      other = described_class.call(user: create(:user), post_id: target.id,
                                   attributes: { content: "本文", request_key: request_key })
      another = write(post_id: create(:post).id, request_key: request_key)
      expect([ first.id, other.id, another.id ].uniq.size).to eq(3)
      expect(Comment.count).to eq(3)
    end

    it "消したあとの同じ番号は新しく作る" do
      first = write(request_key: request_key)
      CommentRemover.call(user: user, comment_id: first.id)
      expect(write(request_key: request_key).id).not_to eq(first.id)
      expect(Comment.count).to eq(1)
    end
  end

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

RSpec.describe "コメントと返信から通知を作る" do
  include NotificationHelpers
  before { notification_people }
  let(:post) { notification_post }

  def notify_comment(by: @actor, **attributes)
    CommentCreator.call(user: by, post_id: post.id, attributes: { content: "通知の本文", **attributes })
  end

  it "投稿へのコメントは、投稿した人に #3 を1件作る" do
    comment = notify_comment
    expect(Notification.sole).to have_attributes(
      recipient_id: @recipient.id, actor_id: @actor.id, notification_type: "post_commented",
      post_id: post.id, comment_id: comment.id, group_id: nil, subject_text: nil,
      excerpt: "通知の本文", dedupe_key: nil, read_at: nil
    )
  end

  it "返信は、直接の返信先を書いた人に #4 だけを作り、投稿者に #3 を作らない" do
    top = create(:comment, id: 303_001, post: post, user: @recipient)
    parent = create(:comment, id: 303_002, parent_comment: top, user: @other)
    reply = notify_comment(parent_comment_id: parent.id)
    expect(Notification.sole).to have_attributes(
      recipient_id: @other.id, actor_id: @actor.id, notification_type: "comment_replied",
      post_id: post.id, comment_id: reply.id, excerpt: "通知の本文", dedupe_key: nil
    )
  end

  it "自分の投稿へのコメントは通知しない" do
    expect(notify_comment(by: @recipient)).to be_persisted
    expect(Notification.count).to eq(0)
  end

  it "自分のコメントへの返信は、投稿した別の人にも通知しない" do
    parent = create(:comment, id: 303_001, post: post, user: @actor)
    notify_comment(parent_comment_id: parent.id)
    expect(Notification.count).to eq(0)
  end

  [ false, true ].each do |reply|
    it "送り直し reply=#{reply} は通知を増やさず、番号が違えば別の通知" do
      attributes = { request_key: "a" * 32 }
      if reply
        attributes[:parent_comment_id] = create(:comment, id: 303_001, post: post, user: @other).id
      end
      first = notify_comment(**attributes)
      expect(notify_comment(**attributes).id).to eq(first.id)
      expect(Notification.pluck(:comment_id)).to eq([ first.id ])
      second = notify_comment(**attributes.merge(request_key: "b" * 32))
      expect(Notification.pluck(:comment_id)).to contain_exactly(first.id, second.id)
    end
  end

  { "30文字" => [ "あ" * 30, "あ" * 30 ], "31文字" => [ "あ" * 31, "あ" * 30 + "…" ],
    "絵文字" => [ "😀" * 31, "😀" * 30 + "…" ], "途中の改行" => [ "前半\n後半", "前半\n後半" ] }.each do |label, values|
    it "書き出し：#{label}" do
      notify_comment(content: values.first)
      expect(Notification.sole.excerpt).to eq(values.last)
    end

    it "返信の書き出し：#{label}" do
      parent = create(:comment, id: 303_001, post: post, user: @other)
      notify_comment(content: values.first, parent_comment_id: parent.id)
      expect(Notification.sole).to have_attributes(notification_type: "comment_replied", excerpt: values.last)
    end
  end

  it "NotificationCreator.commented の失敗で、コメントも戻る" do
    target = post
    expect(NotificationCreator).to receive(:commented)
      .with(comment: have_attributes(post_id: target.id, user_id: @actor.id)).and_raise("通知の失敗")
    expect { notify_comment }.to raise_error(RuntimeError, "通知の失敗")
    expect(Comment.count).to eq(0)
    expect(Notification.count).to eq(0)
  end

  it "グループ外の返信は、通知相手の visible_to を追加で読まない" do
    parent = create(:comment, id: 303_001, post: post, user: @other)
    allow(Post).to receive(:visible_to).and_call_original
    expect(Post).not_to receive(:visible_to).with(@other)
    notify_comment(parent_comment_id: parent.id)
    expect(Notification.sole.recipient_id).to eq(@other.id)
  end
end
