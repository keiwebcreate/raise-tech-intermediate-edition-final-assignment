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

  # DELETE … ORDER BY id DESC を1回で流す
  def self.delete_in_order(scope)
    scope.order(id: :desc).delete_all
  end

  # 消すコメントの id。返信の深さに上限がないので、SQL の WITH RECURSIVE（初めの設定は1,000段まで）は使わず、
  # 同じ並びの返信の id と返信先だけを読み、返信先が消えるものを前から順に集める
  def self.tree_ids(comment)
    ids = Set[comment.id]
    Comment.where(root_comment_id: comment.root_comment_id || comment.id)
           .order(:id)
           .pluck(:id, :parent_comment_id)
           .each { |id, parent_id| ids << id if ids.include?(parent_id) }
    ids.to_a
  end
  private_class_method :delete_in_order, :tree_ids
end
