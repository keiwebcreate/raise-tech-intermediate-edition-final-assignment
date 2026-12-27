# 投稿を直す（post.md 4.4・7.2）。本人だけ。送られた項目だけ変える（type と出す場所は変えられないので読まない）
class PostEditor
  # attributes は content・media・book_id（送られたものだけ。book_id: nil は本を外す）
  def self.call(user:, post_id:, attributes:)
    Post.transaction do
      # 行をロックする（同時に消されたのに「保存できた」と返さないように）
      post = Post.where(user_id: user.id).lock.find_by(id: post_id) or raise ApiError.post_not_found

      post.book = PostInput.find_book(attributes[:book_id]) if attributes.key?(:book_id)
      post.content = PostInput.content(attributes[:content]) if attributes.key?(:content)
      post.validate
      PostInput.check_media(post, attributes[:media])
      raise ActiveRecord::RecordInvalid, post if post.errors.any?

      # 中身が変わったときだけ「編集済み」にする
      post.edited_at = Time.current if post.has_changes_to_save?
      post.save!
      post
    end
  end
end
