# 退会の本体（A-05。authentication.md 4.5、database-design.md 6.1・7.2）。本人のものをすべて消し、
# 開いたイベントと管理するグループにかかわる人に知らせ、空いた席は繰り上げる。途中で失敗したら、何も消えない。
#
# ロックの順は グループ → 投稿 → イベント → トークン → users → 下書き（どれも id の小さい順）。
# ★users は、自分の行が指すものの中では最後にする。通知やいいねを足すと、外部キーのために users の行に共有ロックがかかる。
# ほかの処理は グループ・投稿・イベントを先につかんでから users を待つので、退会が先に users をつかむと待ち合う。
# そのため、users より前に、自分の行が指しているものを全部つかむ。
# 下書きは users のあと（下書きからの公開が、投稿を足して users に共有ロックをかけてから、下書きをロックするため）
class AccountDeletionService
  # ロックを取り直すのは、合わせて3回まで
  MAX_ATTEMPTS = 3
  # 1回のロックの SQL に入れる id の数
  BATCH_SIZE = 1000

  # users より前にロックするもの（ロックする順）と、その id を集めるメソッド。
  # ★users や posts を指す表を足したら、ここで指す先を足し、delete_account で消す
  REFERENCED = {
    Group => :referenced_group_ids,
    Post => :referenced_post_ids,
    Event => :referenced_event_ids,
    RefreshToken => :referenced_token_ids
  }.freeze

  # ロックを取っている間に、自分の行が指すものが増えた（本人の別のタブの操作など）
  class RowsAdded < StandardError; end

  def self.call(user:)
    new(user.id).call
  end

  def initialize(user_id)
    @user_id = user_id
  end

  def call
    attempts = 1
    begin
      # リクエストの中では同じ SELECT に前の結果が返るので、クエリキャッシュを使わない（ロックのあとの見直しが効かなくなる）
      User.uncached { User.transaction(isolation: :read_committed) { lock_and_delete } }
    rescue RowsAdded, ActiveRecord::Deadlocked
      raise if attempts >= MAX_ATTEMPTS

      attempts += 1
      retry
    end
  end

  private

  def lock_and_delete
    locked = lock_referenced_rows
    account = User.lock.find_by(id: @user_id) or raise ApiError.unauthenticated
    # 足りない分をあとから足してロックすると順が崩れるので、全部戻して最初からやり直す
    check_nothing_added!(locked)
    delete_account(account, locked[Event])
  end

  # { モデル => ロックした id }
  def lock_referenced_rows
    REFERENCED.to_h do |model, ids_method|
      ids = send(ids_method).sort
      ids.each_slice(BATCH_SIZE) { |batch| model.where(id: batch).order(:id).lock.pluck(:id) }
      [ model, ids ]
    end
  end

  # users をロックしたあとは、自分を指す行が増えない（外部キーの共有ロックが取れないため）
  def check_nothing_added!(locked)
    raise RowsAdded if REFERENCED.any? { |model, ids_method| (send(ids_method) - locked[model]).any? }
  end

  # リポストした投稿のグループもロックする（参加方法の変更が、中のリポストを消すのと順番にする）。
  # 下書きが指すグループは、抜けたグループもある（グループの削除が、消す途中の下書きを書き換えないように）
  def referenced_group_ids
    owned_group_ids | GroupMembership.where(user_id: @user_id).pluck(:group_id) | notified_ids(:group_id) |
      Post.where(id: reposted_post_ids).where.not(group_id: nil).distinct.pluck(:group_id) |
      ArticleDraft.where(user_id: @user_id).where.not(group_id: nil).distinct.pluck(:group_id)
  end

  # いいねしただけの投稿もロックする（投稿の削除は 通知 → コメント → いいね の順に消すので、待ち合わないように）
  def referenced_post_ids
    Post.where(user_id: @user_id).pluck(:id) |
      Post.where(group_id: owned_group_ids).pluck(:id) |
      Comment.where(user_id: @user_id).distinct.pluck(:post_id) |
      PostLike.where(user_id: @user_id).pluck(:post_id) |
      reposted_post_ids |
      Comment.where(id: CommentLike.where(user_id: @user_id).select(:comment_id)).distinct.pluck(:post_id) |
      Event.where(id: applied_event_ids).pluck(:post_id) |
      notified_ids(:post_id)
  end

  def reposted_post_ids
    Repost.where(user_id: @user_id).pluck(:post_id)
  end

  # 中止しておらず終わっていないもののうち、自分が開いた・管理するグループの中の・自分が申し込んだイベント
  def referenced_event_ids
    now = Time.current
    scopes = [ Event.joins(:post).where(posts: { user_id: @user_id }),
               Event.joins(:post).where(posts: { group_id: owned_group_ids }),
               Event.where(id: applied_event_ids) ]
    scopes.flat_map { |scope| scope.active(now).pluck(:id) }.uniq
  end

  def referenced_token_ids
    RefreshToken.where(user_id: @user_id).pluck(:id)
  end

  def owned_group_ids
    Group.where(owner_id: @user_id).pluck(:id)
  end

  def applied_event_ids
    EventParticipation.where(user_id: @user_id).select(:event_id)
  end

  # 自分あての通知と、自分がしたことの通知が指すもの
  def notified_ids(column)
    %i[recipient_id actor_id].flat_map do |side|
      Notification.where(side => @user_id).where.not(column => nil).distinct.pluck(column)
    end
  end

  # 消す順は database-design.md 7.2。全部の行をロックしたあとに呼ぶ
  def delete_account(account, locked_event_ids)
    groups = Group.where(owner_id: account.id).order(:id).to_a
    post_ids = Post.where(user_id: account.id).pluck(:id) | Post.where(group_id: groups.map(&:id)).pluck(:id)

    notify_removed(account, groups, post_ids, locked_event_ids)
    keys = delete_groups_and_posts(account, groups, post_ids)
    # ★投稿とグループを消したあとに呼ぶ（先に呼ぶと、もうすぐ消えるイベントで繰り上げの知らせを出してしまう）。
    # ここで作る取り消しの知らせは、した人が本人なので、下の users の削除で消える
    EventParticipationService.withdraw_all(user: account, events: Event.all)
    CommentTreeDeleter.delete_all_by(account) # ほかの人の投稿に書いたコメント。下の返信も消える
    keys += lock_cover_keys(account) + lock_draft_keys(account) + [ account.icon_image_key ].compact

    # いいね・リポスト・本棚・下書き・フォロー・終わったイベントの申し込み・メンバーの行・トークン・通知は、DB の連鎖削除で消える
    User.where(id: account.id).delete_all
    S3ObjectsDeleteJob.schedule(keys) if keys.any? # 確定したあとに予約される
  end

  # 中止の知らせ（#12）と、グループの削除の知らせ（#16）。消すものを読めるうちに作る
  def notify_removed(account, groups, post_ids, locked_event_ids)
    now = Time.current
    # 自分のイベントと、消えるグループの中のイベントを合わせて1回で作る（同じ人に同じ知らせが2つ届かない）
    events = Event.where(id: locked_event_ids, post_id: post_ids).order(:id).to_a.select { |event| event.active?(now) }
    NotificationCreator.events_removed(events: events, actor: account)
    groups.each { |group| NotificationCreator.group_deleted(group: group) }
  end

  # 消した投稿の画像・動画と、記事の画像のキーを返す
  def delete_groups_and_posts(account, groups, post_ids)
    Notification.delete_for_posts(post_ids)
    # 深い返信があると連鎖削除（15段まで）で消せないので、コメントは先に消す
    CommentTreeDeleter.delete_all_of(post_ids)
    keys = PostFileKeys.for(post_ids)
    Group.where(id: groups.map(&:id)).delete_all
    Post.where(user_id: account.id).delete_all
    keys
  end

  # 本棚の記録を全部ロックしてから表紙のキーを読む（同時の差し替えで、新しいファイルが残らないように）
  def lock_cover_keys(account)
    BookshelfEntry.where(user_id: account.id).order(:id).lock.pluck(:cover_image_key).compact
  end

  # 下書きも全部ロックしてから画像のキーを読む（保存や公開と同時でも、ファイルを残さない）
  def lock_draft_keys(account)
    ArticleDraft.where(user_id: account.id).order(:id).lock.to_a.flat_map(&:image_keys)
  end
end
