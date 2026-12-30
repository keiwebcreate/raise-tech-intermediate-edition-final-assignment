# 下書きを作る・保存する（article.md 4.2・7.2）。本人だけ。送られた項目だけ入れる。
# ロックの順は グループ → users（作る）／グループ → 下書き（直す）。database-design.md 6.1
class ArticleDraftSaver
  # attributes は title・header_image_key・blocks・group_id・book_id（送られたものだけ）
  def self.create(user:, attributes:)
    new(user, attributes).create
  end

  def self.update(user:, draft_id:, attributes:)
    new(user, attributes).update(draft_id)
  end

  def initialize(user, attributes)
    @user = user
    @attributes = attributes
  end

  # 確かめる順は 本 404 → グループ 409 → 入力 422 → 件数 409。★画像を写すのは、全部確かめたあと
  def create
    book = PostInput.find_book(@attributes[:book_id])
    group = PostInput.find_group(@attributes[:group_id], @user)
    input = validated_input
    ensure_room! # S3 へ写す前の軽い確かめ。ロックのあとにもう一度確かめる
    article_images.copying(input) { |map| insert(book, group, input, map) }
  end

  def update(draft_id)
    current = find(ArticleDraft, draft_id) # 本や入力の確かめより先に 404
    book = PostInput.find_book(@attributes[:book_id]) if @attributes.key?(:book_id)
    # 出す場所は、今と違うときだけメンバーかを見る（抜けたグループのままの下書きも保存できる）
    PostInput.find_group(@attributes[:group_id], @user) if group_changed?(current)
    input = validated_input(current)
    images = article_images(keep: current.image_keys)
    images.copying(input) { |map| save(draft_id, book, input, map, images) }
  end

  private

  def validated_input(current = nil)
    ArticleInput.new(user: @user, attributes: @attributes.slice(:title, :header_image_key, :blocks),
                     required: false, current: current).tap(&:validate!)
  end

  def article_images(keep: [])
    ArticleImages.new(directory: "drafts/#{@user.id}", keep: keep)
  end

  def insert(book, group, input, map)
    in_transaction do
      # 空で作れるように、送られない項目にも値を入れておく（apply は送られた項目だけを入れる）
      draft = ArticleDraft.new(user: @user, book: book, group: group, title: "", blocks: [])
      PostInput.recheck_group!(draft) # ★いちばん先。グループを共有ロックして、メンバーかをもう一度確かめる
      # ★同じ利用者の作成を順番にして、そのあとで件数を数える（21件目を作らない）。退会していれば 401
      User.lock.find_by(id: @user.id) or raise ApiError.unauthenticated
      ensure_room!
      input.apply(draft, map)
      draft.save!
      draft
    end
  end

  def save(draft_id, book, input, map, images)
    in_transaction do
      # ★グループ → 下書きの順。値が同じでも、送られたグループは先にロックする
      group = Group.lock("FOR SHARE").find_by(id: @attributes[:group_id]) if @attributes[:group_id]
      draft = find(ArticleDraft.lock, draft_id)
      move(draft, group) if group_changed?(draft)

      current = draft.image_keys
      images.recheck!(input, current)
      input.apply(draft, map)
      draft.book = book if @attributes.key?(:book_id)
      draft.updated_at = Time.current # 中身が同じでも「最後に保存した時刻」は新しくする
      draft.save!
      removed = current - draft.image_keys
      S3ObjectsDeleteJob.schedule(removed) if removed.any? # 確定したあとに予約される
      draft
    end
  end

  # ロックした下書きの出す場所を変える。グループが消えていた（group が nil）ときも 409
  def move(draft, group)
    raise ApiError.not_group_member unless @attributes[:group_id].nil? || group&.member?(@user)

    draft.group = group
  end

  def group_changed?(draft)
    @attributes.key?(:group_id) && !@attributes[:group_id].eql?(draft.group_id)
  end

  def find(scope, draft_id)
    scope.find_by(id: draft_id, user_id: @user.id) or raise ApiError.draft_not_found
  end

  def ensure_room!
    return if ArticleDraft.where(user_id: @user.id).count < ArticleDraft::MAX_PER_USER

    raise ApiError.draft_limit_reached
  end

  # READ COMMITTED で、クエリキャッシュを使わない（ロックの前に読んだ古い写しで、数えたり確かめたりしない）
  def in_transaction(&block)
    ArticleDraft.uncached { ArticleDraft.transaction(isolation: :read_committed, &block) }
  end
end
