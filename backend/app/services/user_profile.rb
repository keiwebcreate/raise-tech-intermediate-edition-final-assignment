# プロフィールに出す数字と、見ている人とのフォローの状態（profile.md 3.1・4.4）。
# UserProfileResource に渡す params を作る
class UserProfile
  def self.call(user:, viewer:)
    {
      viewer: viewer,
      follow_status: FollowStatus.for(viewer: viewer, user_ids: [ user.id ]),
      following_count: Follow.where(follower_id: user.id).count,
      follower_count: Follow.where(following_id: user.id).count,
      # 読了の冊数は公開の記録だけで数える（本人が見ても同じ。database-design.md 5.3）
      read_count: BookshelfEntry.where(user_id: user.id, status: "read", is_public: true).count,
      # 下書きは本人だけが見るので、件数もほかの人には出さない（nil。article.md 4.2）
      draft_count: (ArticleDraft.where(user_id: user.id).count if viewer.id == user.id)
    }
  end
end
