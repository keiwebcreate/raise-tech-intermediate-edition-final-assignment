# 投稿する（post.md 4.1・7.2）。確かめる順は 本 404 → グループ 409 → 入力 422（detailed-design.md 2.5）
class PostCreator
  # attributes は type・content・media・book_id・group_id（送られたものだけ）
  def self.call(user:, attributes:)
    book = PostInput.find_book(attributes[:book_id])
    # グループはまだ作っていない。黙って全体に公開せず断る
    raise ApiError.not_group_member unless attributes[:group_id].nil?

    post = Post.new(user: user, book: book, post_type: "normal", content: PostInput.content(attributes[:content]))
    post.validate
    post.errors.add(:type, "投稿の種類を選び直してください") unless attributes[:type] == "normal"
    PostInput.check_media(post, attributes[:media])
    raise ActiveRecord::RecordInvalid, post if post.errors.any?

    post.save!
    post
  end
end
