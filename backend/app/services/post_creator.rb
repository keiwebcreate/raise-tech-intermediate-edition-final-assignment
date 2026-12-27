# 投稿する（post.md 4.1・7.2）。確かめる順は 本 404 → グループ 409 → 入力 422（detailed-design.md 2.5）
class PostCreator
  # attributes は type・content・media・book_id・group_id（送られたものだけ）
  def self.call(user:, attributes:)
    book = PostInput.find_book(attributes[:book_id])
    # グループはまだ作っていない。黙って全体に公開せず断る
    raise ApiError.not_group_member unless attributes[:group_id].nil?

    post = Post.new(user: user, book: book, post_type: "normal", content: PostInput.content(attributes[:content]))
    media = PostMediaChange.new(user: user, value: attributes[:media])
    post.validate
    post.errors.add(:type, "投稿の種類を選び直してください") unless attributes[:type] == "normal"
    media.check(post, []) # validate は errors を消すので、あとに呼ぶ
    raise ActiveRecord::RecordInvalid, post if post.errors.any?

    # ★ファイルを写すのは、ほかの項目をすべて確かめたあと
    media.copying(post, []) do |keys|
      Post.transaction do
        post.save!
        PostMediaChange.replace(post, keys) if keys.present?
        HashtagRecorder.call(post: post, text: post.content) # 行をつかむ時間を短くするため、最後
      end
    end
    post
  end
end
