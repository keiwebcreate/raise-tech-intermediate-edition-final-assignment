# 投稿する（post.md 4.1・7.2、event.md 4.1）。確かめる順は 本 404 → グループ 409 → 入力 422（detailed-design.md 2.5）
class PostCreator
  # 作れる種類。記事は、記事の機能で足す
  TYPES = %w[normal event].freeze

  # attributes は type・content・media・book_id・group_id・event（送られたものだけ）
  def self.call(user:, attributes:)
    book = PostInput.find_book(attributes[:book_id])
    # グループはまだ作っていない。黙って全体に公開せず断る
    raise ApiError.not_group_member unless attributes[:group_id].nil?

    type = attributes[:type]
    post = Post.new(user: user, book: book, post_type: type == "event" ? "event" : "normal",
                    content: PostInput.content(attributes[:content]))
    media = PostMediaChange.new(user: user, value: attributes[:media])
    post.validate
    # イベントの項目は、イベントの投稿だけが送れる
    event = EventInput.build(attributes[:event]) if type == "event"
    add_type_errors(post, type, attributes[:event])
    add_event_errors(post, event) if event
    media.check(post, []) # validate は errors を消すので、あとに呼ぶ
    raise ActiveRecord::RecordInvalid, post if post.errors.any?

    # ★ファイルを写すのは、ほかの項目をすべて確かめたあと
    media.copying(post, []) { |keys| save(post, event, keys) }
    post
  end

  def self.add_type_errors(post, type, event_value)
    return if TYPES.include?(type) && (type == "event" || event_value.nil?)

    post.errors.add(:type, "投稿の種類を選び直してください")
  end

  # 本文の誤りと一緒に1回で返せるように、event.starts_at のような名前で写す
  def self.add_event_errors(post, event)
    event.post = post
    event.validate
    event.errors.each { |error| post.errors.add(:"event.#{error.attribute}", error.message) }
  end

  def self.save(post, event, keys)
    Post.transaction do
      post.save!
      event&.save! # has_one の自動の保存は、失敗しても気づけないので、ここで保存する
      PostMediaChange.replace(post, keys) if keys.present?
      HashtagRecorder.call(post: post, text: post.content) # 行をつかむ時間を短くするため、最後
    end
  end
  private_class_method :add_type_errors, :add_event_errors, :save
end
