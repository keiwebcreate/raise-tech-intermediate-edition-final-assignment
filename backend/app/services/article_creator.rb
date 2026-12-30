# 記事を公開する（article.md 7.2）。
# 確かめる順は 番号の形 400 → 同じ番号の投稿 → 下書き 404 → 本 404 → グループ 409 → 入力 422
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
  end

  def self.create(user, attributes, request_key)
    # 下書きはまだないので、どの番号も「見つからない」（黙って捨てない）
    raise ApiError.draft_not_found unless attributes[:draft_id].nil?

    book = PostInput.find_book(attributes[:book_id])
    group = PostInput.find_group(attributes[:group_id], user)
    input = ArticleInput.new(user: user, attributes: attributes.slice(:title, :header_image_key, :blocks), required: true)
    input.validate!

    post = Post.new(user: user, book: book, group: group, post_type: "article", request_key: request_key)
    # ★ファイルを写すのは、ほかの項目をすべて確かめたあと
    ArticleImages.new(directory: ArticleImages.published_directory).copying(input) { |map| save(post, input, map) }
  end

  def self.save(post, input, map)
    Post.transaction do
      PostInput.recheck_group!(post) # ★いちばん先（ロックの順は グループ → 投稿）
      post.save!
      article = Article.new(post: post, created_at: post.created_at)
      input.apply(article, map)
      article.save!
      HashtagRecorder.call(post: post, text: ArticleBlocks.hashtag_text(article.blocks)) # 行をつかむ時間を短くするため、最後
      # 返事のカードは、確定の前に読んでおく（確定のあとだと、待っていた削除が先に終わることがある）
      post.reload_article_card
      post
    end
  end
  private_class_method :create, :save
end
