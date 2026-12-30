# 記事を公開する（article.md 7.2）。
# 確かめる順は 番号の形 400 → 同じ番号の投稿 → 下書き 404 → 本 404 → グループ 409 → 入力 422。
# 下書きから公開するときは、記事を作るのと同じトランザクションで下書きを消す
class ArticleCreator
  # attributes は title・header_image_key・blocks・group_id・book_id・draft_id・request_key（送られたものだけ）
  def self.call(user:, attributes:)
    request_key = PostInput.request_key(attributes[:request_key])
    # 送り直しなら、ほかの確かめも画像の写しもせずに、前の投稿を返す
    PostInput.find_sent(user, request_key) || create(user, attributes, request_key)
  rescue ActiveRecord::RecordNotUnique
    # 同じ番号の投稿が、同時に保存された。こちらで写した画像は、copying が消す予約にしている。
    # 見つからなければ別の一意の索引なので、そのまま投げる
    PostInput.find_sent(user, request_key) || raise
  rescue ActiveRecord::InvalidForeignKey
    # 確かめたあとに本人が退会した（投稿を足すときに、本人の行を指せない）。それ以外は、そのまま投げる
    raise ApiError.unauthenticated unless User.uncached { User.exists?(user.id) }

    raise
  rescue ApiError => error
    # 同じ番号の送り直しが重なると、先の公開が終わったあとで、下書きや画像がないと断られることがある。
    # そのときだけ番号を探し直す。クエリキャッシュには、はじめの「ない」が残っているので使わない
    sent = request_key && gone?(error) && Post.uncached { PostInput.find_sent(user, request_key) }
    sent || raise
  end

  def self.create(user, attributes, request_key)
    draft = find_draft(user, attributes[:draft_id])
    book = PostInput.find_book(attributes[:book_id])
    group = PostInput.find_group(attributes[:group_id], user)
    input = ArticleInput.new(user: user, attributes: attributes.slice(:title, :header_image_key, :blocks),
                             required: true, extra_keys: draft&.image_keys || [])
    input.validate!

    post = Post.new(user: user, book: book, group: group, post_type: "article", request_key: request_key)
    # ★ファイルを写すのは、ほかの項目をすべて確かめたあと。下書きの画像も、全部正式な場所へ写す
    ArticleImages.new(directory: ArticleImages.published_directory)
                 .copying(input) { |map| save(post, input, map, draft) }
  end

  # null は「下書きを使わない」。整数で、本人の下書きだけを受ける
  def self.find_draft(user, draft_id)
    return nil if draft_id.nil?

    (draft_id.is_a?(Integer) && ArticleDraft.find_by(id: draft_id, user_id: user.id)) or raise ApiError.draft_not_found
  end

  def self.save(post, input, map, draft)
    Post.transaction do
      PostInput.recheck_group!(post) # ★いちばん先（ロックの順は グループ → 投稿・記事 → 下書き）
      post.save!
      article = Article.new(post: post, created_at: post.created_at)
      input.apply(article, map)
      article.save!
      # ★下書きのロックは、投稿を足したあと（退会は users → 下書き の順なので、先にすると待ち合う）。
      # 別のタブで足した画像も消すように、ロックして読み直した下書きのキーを使う
      ArticleDraftRemover.remove(user: post.user, draft_id: draft.id) if draft
      HashtagRecorder.call(post: post, text: ArticleBlocks.hashtag_text(article.blocks)) # 行をつかむ時間を短くするため、最後
      # 返事のカードは、確定の前に読んでおく（確定のあとだと、待っていた削除が先に終わることがある）
      post.reload_article_card
      post
    end
  end

  # 下書きや画像がもうないという失敗か（先の公開が終わったときに起きる）
  def self.gone?(error)
    error.code == "DRAFT_NOT_FOUND" ||
      error.errors.any? { |item| item[:message] == ArticleBlocks::MISSING_IMAGE_MESSAGE }
  end
  private_class_method :create, :find_draft, :save, :gone?
end
