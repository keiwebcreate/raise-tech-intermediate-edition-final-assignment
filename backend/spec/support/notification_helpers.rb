# #100 の例でだけ include する。別の表の ID を取り違えても通らないようにする。
module NotificationHelpers
  include GroupPostsHelpers

  def notification_people
    @recipient = create(:user, id: 101_001)
    @actor = create(:user, id: 101_002)
    @other = create(:user, id: 101_003)
  end

  def notification_post(**attributes)
    create(:post, id: 202_001, user: @recipient, **attributes)
  end

  def notification_comment(post:, **attributes)
    create(:comment, id: 303_001, post: post, user: @recipient, **attributes)
  end

  # 記事の作成機能はまだない。DB の記事の制約（content は NULL）に合う行を用意する。
  def notification_article(**attributes)
    build(:post, post_type: "article", content: nil, **attributes).tap { |post| post.save!(validate: false) }
  end

  def notice(**attributes)
    create(:notification, recipient: @recipient, actor: @actor, **attributes)
  end

  def notification_items
    expect(response).to have_http_status(:ok)
    response.parsed_body.fetch("items")
  end

  def notification_state
    Notification.order(:id).pluck(:id, :read_at)
  end
end
