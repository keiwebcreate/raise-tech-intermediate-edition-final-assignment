# 投稿をリポストする（repost.md 4.1・7章）。何回呼んでも、同時に呼んでも1件
class RepostCreator
  # 新しく作ったら true、もうリポストしていたら false
  def self.call(user:, post_id:)
    post = Post.visible_to(user).find_by(id: post_id) or raise ApiError.post_not_found

    # クエリキャッシュは使わない（ロックの前に読んだ古い参加方法が返らないように）
    Repost.uncached do
      Repost.transaction(isolation: :read_committed) do
        lock_repostable!(post)
        next false if Repost.exists?(post_id: post.id, user_id: user.id) # 日時は変えない

        Repost.insert!({ post_id: post.id, user_id: user.id, created_at: Time.current })
        NotificationCreator.post_reposted(post: post, actor: user)
        true
      end
    end
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じリポストが入った
    false
  end

  # 承認制への変更・投稿の削除・退会と順番にするため、グループ → 投稿の順に共有ロックしてから確かめる。
  # 自分の投稿でも、承認制のグループのものはリポストできない
  def self.lock_repostable!(post)
    if post.group_id
      group = Group.lock("FOR SHARE").find_by(id: post.group_id) or raise ApiError.post_not_found
      raise ApiError.repost_not_allowed if group.approval?
    end
    Post.lock("FOR SHARE").find_by(id: post.id) or raise ApiError.post_not_found
  end
  private_class_method :lock_repostable!
end
