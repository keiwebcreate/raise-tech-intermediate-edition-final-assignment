# リポストを取り消す（repost.md 4.1・7章）。リポストしていなくても何もしないで終わる
class RepostRemover
  # 見られなくなった投稿のリポストは取り消せない（いいねと同じ）
  def self.call(user:, post_id:)
    post = Post.visible_to(user).find_by(id: post_id) or raise ApiError.post_not_found

    Repost.uncached do
      Repost.transaction(isolation: :read_committed) do
        # 退会・投稿の削除の連鎖削除（投稿 → リポスト）と、ロックの順をそろえるため、投稿を先にロックする
        Post.lock("FOR SHARE").find_by(id: post.id) or raise ApiError.post_not_found
        # ない行を条件で消すと余分なロックがかかるので、読んでから id で消す
        id = Repost.where(post_id: post.id, user_id: user.id).pick(:id)
        Repost.where(id: id).delete_all if id
      end
    end
  end
end
