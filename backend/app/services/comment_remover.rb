# コメントを消す（comment.md 4.4・7章）。書いた本人だけ（投稿した人でも、他人のコメントは消せない）
class CommentRemover
  def self.call(user:, comment_id:)
    own = Comment.where(user_id: user.id)
    # ロックする投稿を知るための読み取り。トランザクションの外で読む（中で読むと、ロックの前の古い写しになる）
    post_id = own.where(id: comment_id).pick(:post_id) or raise ApiError.comment_not_found

    Comment.transaction do
      # 投稿を読む所は visible_to を通すが、ここは例外。投稿が見られなくなっても、自分のコメントは消せる
      # （comment.md 7.1 の5）。投稿の中身は読まず、行をロックするだけ
      Post.where(id: post_id).lock.pick(:id)
      # ロックを待っている間に消えていたら 404
      comment = own.find_by(id: comment_id) or raise ApiError.comment_not_found
      CommentTreeDeleter.delete(comment)
    end
  end
end
