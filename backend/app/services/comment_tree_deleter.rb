# コメントと、その下の返信を消す（database-design.md 7.3）。
# MySQL の連鎖削除は15段までなので、下の返信から先に消えるように、id の大きい順に消す（返信の id は返信先より必ず大きい）。
# 呼ぶ側が、先に投稿の行をロックしておくこと（消している間に返信が増えないように。database-design.md 7.2）
module CommentTreeDeleter
  # このコメントと、下の返信すべて
  def self.delete(comment)
    delete_in_order(Comment.where(id: tree_ids(comment)))
  end

  # この投稿たちのコメントすべて
  def self.delete_all_of(post_ids)
    delete_in_order(Comment.where(post_id: post_ids))
  end

  # その人のコメントすべてと、下の返信すべて（退会）。コメントが何件でも、SQL の本数は同じ
  def self.delete_all_by(user)
    mine = Comment.where(user_id: user.id).pluck(:id, :root_comment_id)
    return if mine.empty?

    root_ids = mine.map { |id, root_id| root_id || id }.uniq
    delete_in_order(Comment.where(id: with_replies(mine.map(&:first), root_ids)))
  end

  # DELETE … ORDER BY id DESC を1回で流す
  def self.delete_in_order(scope)
    scope.order(id: :desc).delete_all
  end

  # このコメントと、下の返信の id
  def self.tree_ids(comment)
    with_replies([ comment.id ], comment.root_comment_id || comment.id)
  end

  # ids と、その下の返信すべての id。root_ids は ids が入っている並びの先頭。
  # 返信の深さに上限がないので、SQL の WITH RECURSIVE（初めの設定は1,000段まで）は使わず、
  # 並びの返信の id と返信先だけを1回で読み、返信先が消えるものを前から順に集める
  def self.with_replies(ids, root_ids)
    found = ids.to_set
    Comment.where(root_comment_id: root_ids)
           .order(:id)
           .pluck(:id, :parent_comment_id)
           .each { |id, parent_id| found << id if found.include?(parent_id) }
    found.to_a
  end
  private_class_method :delete_in_order, :tree_ids, :with_replies
end
