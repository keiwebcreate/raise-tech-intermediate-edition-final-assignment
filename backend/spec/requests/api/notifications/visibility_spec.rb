require "rails_helper"

RSpec.describe "承認制グループのイベント通知の情報制限", type: :request, openapi: false do
  include EventNotificationHelpers
  before { event_notification_fixture }

  %w[メンバー 退会済み 除外済み].product(%w[online venue]).each do |role, location|
    it "#{role}・#{location}でも、日時と場所の通知には題名だけを残し、URL・会場・説明は返さない" do
      @group.update!(join_policy: "approval")
      @people.first(2).each do |user|
        create(:group_membership, group: @group, user: user)
        seat(user)
      end
      secrets = [ "https://example.com/private-before", "https://example.com/private-after",
                  "通知に出ない変更前会場", "通知に出ない変更後会場", "通知に出ないイベント説明" ]
      @event.post.update!(content: secrets[4])
      if location == "online"
        @event.update!(location_type: "online", venue: nil, online_url: secrets[0])
        place = { "online_url" => secrets[1] }
      else
        @event.update!(venue: secrets[2])
        place = { "venue" => secrets[3] }
      end
      edit_event(place.merge("ends_at" => (@event.ends_at + 1.hour).iso8601))
      original_ids = Notification.where(recipient: @people[0]).ids
      expect(original_ids.size).to eq(2)
      if role == "退会済み"
        GroupMembershipService.leave(group_id: @group.id, user: @people[0])
      elsif role == "除外済み"
        GroupMembershipService.remove(owner: @host, group_id: @group.id, username: @people[0].username)
      end
      expect(Post.visible_to(@people[0]).exists?(id: @event.post_id)).to eq(role == "メンバー")
      sign_in(@people[0])

      get "/api/notifications"

      expect(response).to have_http_status(:ok)
      items = response.parsed_body.fetch("items")
      expect(items.pluck("id")).to match_array(original_ids)
      expect(items.pluck("type")).to contain_exactly("event_time_changed", "event_place_changed")
      items.each do |item|
        expect(item.keys).to contain_exactly("id", "type", "actor", "subjectText", "excerpt", "postId",
                                             "commentId", "groupId", "isArticle", "readAt", "createdAt")
        expect(item).to include("subjectText" => @event.title, "postId" => @event.post_id,
                               "excerpt" => nil, "actor" => nil, "groupId" => nil, "commentId" => nil)
      end
      expect(response.body).not_to include(*secrets)
    end
  end
end

RSpec.describe "イベントとグループの通知の情報制限（②）", type: :request, openapi: false do
  include EventNotificationHelpers
  before { event_notification_fixture }

  %w[event_applied event_waitlisted event_participation_canceled event_promoted event_time_changed
     event_place_changed event_canceled event_application_revoked group_join_requested group_join_approved
     group_deleted].each do |type|
    it "#{type} の返事にオンラインURL・会場・説明を入れない" do
      secrets = [ "https://example.com/private-notification-room", "通知に載せない会場", "通知に載せない説明" ]
      @event.update!(location_type: "online", venue: nil, online_url: secrets[0])
      @event.post.update!(content: secrets[2])
      @group.update!(description: secrets[2])
      recipient = @people[0]
      case type
      when "event_applied", "event_waitlisted"
        @people[1..2].each { |user| seat(user) } if type == "event_waitlisted"
        EventParticipationService.apply(event_id: @event.id, user: @people[0])
        recipient = @host
      when "event_participation_canceled"
        seat(@people[0])
        EventParticipationService.cancel(event_id: @event.id, user: @people[0])
        recipient = @host
      when "event_promoted"
        seat(@people[0], status: "waiting")
        edit_event({ "capacity" => 3 })
      when "event_time_changed"
        seat(@people[0])
        edit_event({ "ends_at" => (@event.ends_at + 1.hour).iso8601 })
      when "event_place_changed"
        seat(@people[0])
        edit_event({ "location_type" => "venue", "venue" => secrets[1] })
      when "event_canceled"
        seat(@people[0])
        EventParticipationService.call_off(event_id: @event.id, host: @host)
      when "event_application_revoked"
        seat(@people[0])
        edit_group(join_policy: "approval")
      when "group_join_requested"
        @group.update!(join_policy: "approval")
        GroupMembershipService.join(group_id: @group.id, user: @people[0])
        recipient = @host
      when "group_join_approved"
        create(:group_membership, :pending, group: @group, user: @people[0])
        GroupMembershipService.approve(owner: @host, group_id: @group.id, username: @people[0].username)
      when "group_deleted"
        create(:group_membership, group: @group, user: @people[0])
        GroupDeletionService.call(owner: @host, group_id: @group.id)
      end
      # 通知が0件のままで「漏れていない」と通るのを防ぐ。
      row = Notification.where(recipient: recipient, notification_type: type).sole
      sign_in(recipient)
      get "/api/notifications"
      expect(response).to have_http_status(:ok)
      items = response.parsed_body.fetch("items")
      expect(items.pluck("id")).to include(row.id)
      items.each do |item|
        expect(item.keys).to contain_exactly("id", "type", "actor", "subjectText", "excerpt", "postId",
                                             "commentId", "groupId", "isArticle", "readAt", "createdAt")
      end
      expect(response.body).not_to include(*secrets)
    end
  end
end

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
          visible = notification_items.select { |item| item["id"] == hidden["id"] }.sole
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
