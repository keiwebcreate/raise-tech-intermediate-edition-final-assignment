require "rails_helper"

RSpec.describe "通知の API：見せる相手", type: :request, openapi: false do
  include NotificationHelpers
  before do
    notification_people
    sign_in(@recipient)
  end

  def reply_to(parent, content: "極秘の返信の言葉")
    CommentCreator.call(user: @actor, post_id: parent.post_id,
                        attributes: { content: content, parent_comment_id: parent.id })
  end

  [ "承認制から退会", "誰でも入れるから承認制へ変更" ].each do |scenario|
    context scenario do
      let(:group) { create(:group, owner: @other, join_policy: scenario == "承認制から退会" ? "approval" : "open") }
      let(:post) { create(:post, id: 202_001, user: @other, group: group) }
      let(:parent) { notification_comment(post: post) }

      before do
        create(:group_membership, group: group, user: @actor)
        create(:group_membership, group: group, user: @recipient) if scenario == "承認制から退会"
      end

      def hide_post(scenario, group)
        if scenario == "承認制から退会"
          GroupMembershipService.leave(group_id: group.id, user: @recipient)
        else
          GroupEditor.call(owner: @other, group_id: group.id, attributes: { join_policy: "approval" })
        end
      end

      it "見られなくなったあとの返信は届かない" do
        target = parent
        hide_post(scenario, group)
        reply_to(target)
        expect(Notification.where(recipient: @recipient)).to be_empty
        expect(Comment.where(parent_comment: target).count).to eq(1)
      end

      it "見られなくなったあとのコメントへのいいねは届かない" do
        target = parent
        hide_post(scenario, group)
        expect(CommentLikeCreator.call(user: @actor, comment_id: target.id)).to be(true)
        expect(Notification.where(recipient: @recipient)).to be_empty
        expect(CommentLike.where(comment: target, user: @actor).count).to eq(1)
      end

      it "前に届いた書き出しは null で返し、本文の言葉はレスポンスに含めず、題名は残す" do
        reply = reply_to(parent)
        CommentLikeCreator.call(user: @actor, comment_id: parent.id)
        snapshot = notice(actor: nil, notification_type: "event_time_changed", post_id: post.id,
                          subject_text: "保存した題名", excerpt: "極秘の返信の言葉")
        expected_ids = Notification.where(recipient: @recipient).ids
        expect(expected_ids.size).to eq(3)
        hide_post(scenario, group)

        get "/api/notifications"

        items = notification_items
        expect(items.pluck("id")).to match_array(expected_ids)
        expect(items.pluck("excerpt")).to eq([ nil, nil, nil ])
        expect(items.pluck("postId")).to eq([ post.id ] * 3)
        expect(items.pluck("isArticle")).to eq([ false ] * 3)
        expect(items.find { |item| item["id"] == snapshot.id }["subjectText"]).to eq("保存した題名")
        expect(response.body).not_to include("極秘の返信の言葉", parent.content)
        expect(items.find { |item| item["commentId"] == reply.id }["type"]).to eq("comment_replied")
      end

      it "もう一度メンバーになると、同じ通知の書き出しがまた出る" do
        reply = reply_to(parent)
        hide_post(scenario, group)
        Prosopite.pause do
          get "/api/notifications"
          hidden = notification_items.sole
          expect(hidden["excerpt"]).to be_nil
          GroupMembershipService.join(group_id: group.id, user: @recipient)
          GroupMembershipService.approve(owner: @other, group_id: group.id, username: @recipient.username)
          get "/api/notifications"
          visible = notification_items.sole
          expect(visible["id"]).to eq(hidden["id"])
          expect(visible["commentId"]).to eq(reply.id)
          expect(visible["excerpt"]).to eq("極秘の返信の言葉")
        end
      end

      it "抜けても自分の投稿へのコメントは届き、書き出しが読める" do
        own_post = create(:post, id: 202_002, user: @recipient, group: group)
        hide_post(scenario, group)
        comment = CommentCreator.call(user: @actor, post_id: own_post.id, attributes: { content: "自分の投稿の返事" })
        get "/api/notifications"
        expect(notification_items.sole).to include(
          "type" => "post_commented", "postId" => own_post.id, "commentId" => comment.id,
          "excerpt" => "自分の投稿の返事"
        )
      end
    end
  end

  it "見られない記事の isArticle は false、postId はそのまま" do
    group = create(:group, :approval, owner: @other)
    post = notification_article(id: 202_001, user: @other, group: group)
    row = notice(post_id: post.id, excerpt: "見せない書き出し")
    get "/api/notifications"
    expect(notification_items.sole).to include("id" => row.id, "postId" => post.id, "excerpt" => nil, "isArticle" => false)
    expect(response.body).not_to include("見せない書き出し")
  end
end
