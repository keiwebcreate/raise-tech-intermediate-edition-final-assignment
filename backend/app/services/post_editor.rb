# 投稿を直す（post.md 4.4・7.2）。本人だけ。送られた項目だけ変える（type と出す場所は変えられないので読まない）
class PostEditor
  # attributes は content・media・book_id・event（送られたものだけ。book_id: nil は本を外す）
  def self.call(user:, post_id:, attributes:)
    new(user, post_id, attributes).call
  end

  def initialize(user, post_id, attributes)
    @user = user
    @post_id = post_id
    @attributes = attributes
    @media = PostMediaChange.new(user: user, value: attributes[:media])
    @event = EventChange.new(attributes[:event])
  end

  # ★ファイルを写すのは、ほかの項目をすべて確かめたあと。S3 を待つ間は、行をロックしない
  def call
    post = find(Post)
    # 記事は記事の API で直す（ここで本文を受けると DB の決まりに当たり、画像や動画も付けられてしまう）
    raise ApiError.validation(field: "type", message: "投稿の種類を選び直してください") if post.article?

    assign(post)
    existing = post.media.map(&:s3_key)
    post.validate
    @event.check(post) # validate は errors を消すので、あとに呼ぶ
    @media.check(post, existing)
    raise ActiveRecord::RecordInvalid, post if post.errors.any?

    # イベントの投稿は、定員を守るために READ COMMITTED にする（database-design.md 6.1 の6）
    isolation = (:read_committed if post.post_type == "event")
    @media.copying(post, existing) { |keys| save(keys, isolation) }
  end

  private

  def find(scope)
    scope.where(user_id: @user.id).find_by(id: @post_id) or raise ApiError.post_not_found
  end

  def assign(post)
    post.book = PostInput.find_book(@attributes[:book_id]) if @attributes.key?(:book_id)
    post.content = PostInput.content(@attributes[:content]) if @attributes.key?(:content)
  end

  # keys は付けたい順のキー。nil は画像を変えない
  def save(keys, isolation)
    Post.transaction(isolation: isolation) do
      # 行をロックして読み直す（同時に消されたのに「保存できた」と返さないように・画像の行を同時に変えないように）
      post = find(Post.lock)
      assign(post)
      post.validate!
      current = post.media.reload.map(&:s3_key)
      @media.recheck(post, keys, current) if keys
      event_changed = @event.save!(post)

      # 中身が変わったときだけ「編集済み」にする（画像の並びが変わったときも）
      media_changed = !keys.nil? && keys != current
      post.edited_at = Time.current if post.has_changes_to_save? || media_changed || event_changed
      post.save!
      replace_media(post, keys, current) if media_changed
      HashtagRecorder.call(post: post, text: post.content) if post.saved_change_to_content? # 最後
      post
    end
  end

  def replace_media(post, keys, current)
    PostMediaChange.replace(post, keys)
    removed = current - keys
    S3ObjectsDeleteJob.schedule(removed) if removed.any? # 確定したあとに予約される
  end
end
