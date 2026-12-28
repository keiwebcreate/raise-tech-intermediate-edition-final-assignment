require "rails_helper"

# きっかけの行の保存後、通知の外部キーの確かめで失敗しても、以前と同じ404を返す。
RSpec.describe "通知保存時の外部キーエラーときっかけの巻き戻し" do
  include NotificationHelpers
  before { notification_people }

  it "投稿のいいねは POST_NOT_FOUND で、いいねを残さない" do
    post = notification_post
    expect(Notification).to receive(:insert!) do
      expect(PostLike.where(post: post, user: @actor).count).to eq(1)
      raise ActiveRecord::InvalidForeignKey, "通知の外部キーが見つからない"
    end

    expect { PostLikeCreator.call(user: @actor, post_id: post.id) }
      .to raise_error(ApiError) { |error| expect([ error.status, error.code ]).to eq([ :not_found, "POST_NOT_FOUND" ]) }
    expect(PostLike.count).to eq(0)
    expect(Notification.count).to eq(0)
  end

  it "コメントのいいねは COMMENT_NOT_FOUND で、いいねを残さない" do
    post = create(:post, id: 202_001, user: @other)
    comment = notification_comment(post: post)
    expect(Notification).to receive(:insert!) do
      expect(CommentLike.where(comment: comment, user: @actor).count).to eq(1)
      raise ActiveRecord::InvalidForeignKey, "通知の外部キーが見つからない"
    end

    expect { CommentLikeCreator.call(user: @actor, comment_id: comment.id) }
      .to raise_error(ApiError) { |error| expect([ error.status, error.code ]).to eq([ :not_found, "COMMENT_NOT_FOUND" ]) }
    expect(CommentLike.count).to eq(0)
    expect(Notification.count).to eq(0)
  end

  it "フォローは USER_NOT_FOUND で、フォローを残さない" do
    expect(Notification).to receive(:insert!) do
      expect(Follow.where(follower: @actor, following: @recipient).count).to eq(1)
      raise ActiveRecord::InvalidForeignKey, "通知の外部キーが見つからない"
    end

    expect { FollowCreator.call(user: @actor, target: @recipient) }
      .to raise_error(ApiError) { |error| expect([ error.status, error.code ]).to eq([ :not_found, "USER_NOT_FOUND" ]) }
    expect(Follow.count).to eq(0)
    expect(Notification.count).to eq(0)
  end
end
