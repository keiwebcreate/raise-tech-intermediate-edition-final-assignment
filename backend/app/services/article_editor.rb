# 公開した記事を直す（article.md 4.4・7.2）。本人だけ。送られた項目だけ変える（出す場所は変えられないので読まない）
class ArticleEditor
  # attributes は title・header_image_key・blocks・book_id（送られたものだけ。book_id: nil は本を外す）
  def self.call(user:, post_id:, attributes:)
    new(user, post_id, attributes).call
  end

  def initialize(user, post_id, attributes)
    @user = user
    @post_id = post_id
    @attributes = attributes
  end

  # ★ファイルを写すのは、ほかの項目をすべて確かめたあと。S3 を待つ間は、行をロックしない
  def call
    post = find(Post)
    article = post.article or raise ApiError.post_not_found
    book = PostInput.find_book(@attributes[:book_id]) if @attributes.key?(:book_id)
    input = ArticleInput.new(user: @user, attributes: @attributes.slice(:title, :header_image_key, :blocks),
                             required: true, current: article)
    input.validate!

    images = ArticleImages.new(directory: ArticleImages.published_directory, keep: article.image_keys)
    images.copying(input) { |map| save(post.group_id, images, input, map, book) }
  end

  private

  def find(scope)
    scope.where(user_id: @user.id, post_type: "article").find_by(id: @post_id) or raise ApiError.post_not_found
  end

  def save(group_id, images, input, map, book)
    # 初めに読んだ古い記事がクエリキャッシュから返らないように、全体でキャッシュを使わない
    Post.uncached do
      Post.transaction do
        # ★ロックの順は グループ → 投稿。投稿のロックより前に、ふつうの読み取りをしない。
        # メンバーかは見ない（抜けた人も、自分の記事は直せる）
        group = Group.lock("FOR SHARE").find_by(id: group_id) if group_id
        post = find(Post.lock)
        post.group = group if group # ハッシュタグの記録が、ロックの前の古い参加方法を見ないように
        update(post, images, input, map, book)
      end
    end
  end

  # 投稿の行をロックしたあとに呼ぶ
  def update(post, images, input, map, book)
    article = post.article
    current = article.image_keys
    images.recheck!(input, current)
    input.apply(article, map)
    post.book = book if @attributes.key?(:book_id)

    # 中身が変わったときだけ「編集済み」にする
    post.edited_at = Time.current if post.has_changes_to_save? || article.has_changes_to_save?
    post.save!
    article.save!
    removed = current - article.image_keys
    S3ObjectsDeleteJob.schedule(removed) if removed.any? # 確定したあとに予約される
    if article.saved_change_to_blocks? # 最後
      HashtagRecorder.call(post: post, text: ArticleBlocks.hashtag_text(article.blocks))
    end
    post.reload_article_card
    post
  end
end
