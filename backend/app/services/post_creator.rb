# 投稿する（post.md 4.1・7.2、event.md 4.1）。
# 確かめる順は 番号の形 400 → 同じ番号の投稿 → 本 404 → グループ 409 → 入力 422（detailed-design.md 2.5）
class PostCreator
  # 作れる種類。記事は、記事の機能で足す
  TYPES = %w[normal event].freeze

  # attributes は type・content・media・book_id・group_id・event・request_key（送られたものだけ）
  def self.call(user:, attributes:)
    request_key = PostInput.request_key(attributes[:request_key])
    # 送り直しなら、ほかの確かめも画像の写しもせずに、前の投稿を返す
    PostInput.find_sent(user, request_key) || create(user, attributes, request_key)
  rescue ActiveRecord::RecordNotUnique
    # 同じ番号の投稿が、同時に保存された。こちらで写した画像は、copying が消す予約にしている。
    # 見つからなければ別の一意の索引なので、そのまま投げる
    PostInput.find_sent(user, request_key) || raise
  rescue ActiveRecord::RecordInvalid => error
    # 同じ番号の送り直しが重なると、先の投稿が確定したあとで、一時置き場の動画がないと断られることがある。
    # そのときだけ番号を探し直す。クエリキャッシュには、はじめの「ない」が残っているので使わない
    sent = request_key && media_gone?(error) && Post.uncached { PostInput.find_sent(user, request_key) }
    sent || raise
  end

  def self.create(user, attributes, request_key)
    book = PostInput.find_book(attributes[:book_id])
    group = PostInput.find_group(attributes[:group_id], user)

    type = attributes[:type]
    post = Post.new(user: user, book: book, group: group, post_type: type == "event" ? "event" : "normal",
                    content: PostInput.content(attributes[:content]), request_key: request_key)
    media = PostMediaChange.new(user: user, value: attributes[:media])
    post.validate
    # イベントの項目は、イベントの投稿だけが送れる
    event = EventInput.build(attributes[:event]) if type == "event"
    add_type_errors(post, type, attributes[:event])
    if event
      event.post = post
      EventInput.add_errors(post, event)
    end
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

  def self.save(post, event, keys)
    Post.transaction do
      PostInput.recheck_group!(post) # ★いちばん先（ロックの順は グループ → 投稿 → イベント → 申し込み）
      post.save!
      event&.save! # has_one の自動の保存は、失敗しても気づけないので、ここで保存する
      PostMediaChange.replace(post, keys) if keys.present?
      HashtagRecorder.call(post: post, text: post.content) # 行をつかむ時間を短くするため、最後
    end
  end

  # 一時置き場の画像・動画がもうないという失敗か
  def self.media_gone?(error)
    error.record.errors[:media].include?(PostMediaChange::NOT_FOUND_MESSAGE)
  end
  private_class_method :create, :add_type_errors, :save, :media_gone?
end
