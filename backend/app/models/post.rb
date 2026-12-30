# 投稿（post.md、database-design.md 3.6）
class Post < ApplicationRecord
  include TimelineOrder

  # タイムラインの目印の種類（k）。同じ日時ならリポストが先
  TIMELINE_KIND = 0
  CONTENT_MAX_LENGTH = 280
  TYPES = %w[normal event article].freeze
  # Post の形（PostResource）を返すときに読む関連。投稿を読む一覧は、まとめて読んでおく（N+1 を起こさない）
  # 記事は article_card（blocks を読まない）。全部の列を読む article は、ここに足さない
  CARD_ASSOCIATIONS = %i[user book media event group article_card].freeze

  belongs_to :user
  belongs_to :book, optional: true
  # ないのは「グループの外（自分のタイムライン）」の投稿。作ったあとは変えられない
  belongs_to :group, optional: true
  # 行は、投稿を消すと DB の連鎖削除で消える。S3 のファイルは PostDeletionService・GroupDeletionService が消す
  has_many :media, -> { order(:position) }, class_name: "PostMedium", inverse_of: :post
  # イベントの投稿だけが持つ。行は、投稿を消すと DB の連鎖削除で消える
  has_one :event, inverse_of: :post
  # 記事の投稿だけが持つ。行は、投稿を消すと DB の連鎖削除で消える
  has_one :article, inverse_of: :post
  # 一覧の記事のカード用。10,000文字ある blocks は読まない
  has_one :article_card, -> { select(:id, :post_id, :title, :header_image_key, :excerpt, :char_count).readonly },
          class_name: "Article"

  # normal などの名前がほかの名前とぶつからないように、scope とメソッドは作らない
  enum :post_type, TYPES.index_with(&:itself), scopes: false, instance_methods: false, validate: true

  # 前後の空白と改行を取ってから数える（途中の改行は残る）
  normalizes :content, with: ->(value) { User.trim(value) }

  # 記事は本文を持たない（題名と本文は articles の行。確かめは ArticleInput）
  validates :content, presence: { message: "本文を入力してください" }, unless: :article?
  validates :content, length: { maximum: CONTENT_MAX_LENGTH, message: "280文字以内で入力してください" }, unless: :article?

  # グループの外か、誰でも入れるグループ（repost.md 3章）。リポストできる投稿の条件
  # ★LEFT JOIN でなく EXISTS にする。visible_to(…).lock（コメントを書く）で、groups の行までロックしないように
  OUTSIDE_OR_OPEN = <<~SQL.squish.freeze
    posts.group_id IS NULL
    OR EXISTS (SELECT 1 FROM `groups` g WHERE g.id = posts.group_id AND g.join_policy = 'open')
  SQL
  # 上のもの・自分の投稿・自分が参加中のグループ（features.md 2.1）
  VISIBLE = <<~SQL.squish.freeze
    #{OUTSIDE_OR_OPEN} OR posts.user_id = :me
    OR EXISTS (SELECT 1 FROM group_memberships gm
               WHERE gm.group_id = posts.group_id AND gm.user_id = :me AND gm.status = 'member')
  SQL

  # 見せる相手（N-25）。投稿を読む所は、必ずここを通す（detailed-design.md 5.3）
  def self.visible_to(user)
    where(VISIBLE, me: user.id)
  end

  # リポストの元の投稿として出してよいもの。visible_to はメンバーと投稿した本人に承認制の投稿も見せるので、
  # リポストを出す所では、これも足す
  def self.repostable
    where(OUTSIDE_OR_OPEN)
  end

  # repostable と同じ決まりを、読み込んだ投稿で見る（返事の canRepost）
  # 投稿とグループは別の SQL で読むので、間にグループが消えることがある（そのときは false）
  def repostable?
    group_id.nil? || group&.join_policy == "open"
  end

  # 消せる人：本人と、グループの中の投稿ならそのグループの管理者（post.md 4.5）。直せるのは本人だけ
  def deletable_by?(user)
    user_id == user.id || group&.owner_id == user.id
  end

  def article?
    post_type == "article"
  end

  # この投稿の位置を指す目印（タイムラインの headCursor と同じ形）
  def cursor
    PageCursor.encode(t: created_at, i: id)
  end
end
