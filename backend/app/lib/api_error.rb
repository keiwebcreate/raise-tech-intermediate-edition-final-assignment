# API がエラーを返すときの例外（detailed-design.md 2.5・11.4）
# 名前ごとにクラスを作らず、この1つに状態コード・code・文言を渡す。ApplicationController がまとめて JSON にする
class ApiError < StandardError
  attr_reader :status, :code, :errors

  # errors は項目ごとの誤り [ { field:, message: } ]。field は画面と同じ camelCase の名前
  def initialize(status:, code:, message:, errors: [])
    super(message)
    @status = status
    @code = code
    @errors = errors
  end

  def self.unauthenticated
    new(status: :unauthorized, code: "UNAUTHENTICATED",
        message: "ログインの有効期限が切れました。もう一度ログインしてください")
  end

  def self.user_changed
    new(status: :conflict, code: "USER_CHANGED",
        message: "別のアカウントに切り替わっています。ページを読み込み直してください")
  end

  def self.invalid_credentials
    new(status: :unauthorized, code: "INVALID_CREDENTIALS",
        message: "メールアドレスまたはパスワードが正しくありません")
  end

  def self.too_many_login_attempts
    new(status: :too_many_requests, code: "TOO_MANY_LOGIN_ATTEMPTS",
        message: "しばらくしてから再度お試しください")
  end

  def self.bad_request
    new(status: :bad_request, code: "BAD_REQUEST", message: "リクエストが正しくありません")
  end

  # 1つの項目の入力の誤り。モデルの確かめ（validates）にできないものに使う
  def self.validation(field:, message:)
    validation_errors([ { field: field, message: message } ])
  end

  # いくつもの項目の入力の誤りを、まとめて返す。list は [ { field:, message: } ]
  def self.validation_errors(list)
    new(status: :unprocessable_content, code: "VALIDATION_ERROR", message: "入力内容を確認してください", errors: list)
  end

  def self.not_found(code: "NOT_FOUND", message: "ページが見つかりません")
    new(status: :not_found, code: code, message: message)
  end

  def self.book_not_found
    not_found(code: "BOOK_NOT_FOUND", message: "この本は見つかりません")
  end

  def self.post_not_found
    not_found(code: "POST_NOT_FOUND", message: "この投稿は見つかりません")
  end

  def self.draft_not_found
    not_found(code: "DRAFT_NOT_FOUND", message: "この下書きは見つかりません")
  end

  def self.draft_limit_reached
    new(status: :conflict, code: "DRAFT_LIMIT_REACHED",
        message: "下書きは20件までです。いらない下書きを削除してください")
  end

  def self.comment_not_found
    not_found(code: "COMMENT_NOT_FOUND", message: "このコメントは見つかりません")
  end

  def self.parent_comment_not_found
    not_found(code: "PARENT_COMMENT_NOT_FOUND", message: "返信先のコメントは削除されました")
  end

  # 参加方法が「誰でも入れる」に戻れば通るので 409
  def self.repost_not_allowed
    new(status: :conflict, code: "REPOST_NOT_ALLOWED", message: "メンバー限定の投稿はリポストできません")
  end

  def self.not_group_member
    new(status: :conflict, code: "NOT_GROUP_MEMBER", message: "このグループには投稿できません")
  end

  def self.group_not_found
    not_found(code: "GROUP_NOT_FOUND", message: "このグループは見つかりません")
  end

  def self.join_request_not_found
    not_found(code: "JOIN_REQUEST_NOT_FOUND", message: "この申請は取り下げられました")
  end

  # 承認制のグループの中身は、参加すれば見られるので 409
  def self.group_members_only
    new(status: :conflict, code: "GROUP_MEMBERS_ONLY", message: "このグループの投稿はメンバーだけが見られます")
  end

  def self.owner_cannot_leave
    new(status: :unprocessable_content, code: "OWNER_CANNOT_LEAVE", message: "管理者は退会できません")
  end

  def self.cannot_remove_owner
    new(status: :unprocessable_content, code: "CANNOT_REMOVE_OWNER", message: "管理者は外せません")
  end

  def self.event_closed
    new(status: :conflict, code: "EVENT_CLOSED", message: "申し込みは締め切りました")
  end

  def self.event_canceled
    new(status: :conflict, code: "EVENT_CANCELED", message: "このイベントは中止されました")
  end

  def self.event_started
    new(status: :conflict, code: "EVENT_STARTED", message: "開始したイベントは取り消し・変更できません")
  end

  def self.event_ended
    new(status: :conflict, code: "EVENT_ENDED", message: "終了したイベントは中止できません")
  end

  # 409 で errors を使うのはここだけ（画面が定員の欄の下に出せるように。detailed-design.md 2.5）
  def self.capacity_below_participants(count)
    message = "定員は今の参加者の数（#{count}人）より少なくできません"
    new(status: :conflict, code: "CAPACITY_BELOW_PARTICIPANTS", message: message,
        errors: [ { field: "event.capacity", message: message } ])
  end

  def self.host_cannot_apply
    new(status: :unprocessable_content, code: "HOST_CANNOT_APPLY", message: "開催者は申し込みできません")
  end

  def self.bookshelf_entry_not_found
    not_found(code: "BOOKSHELF_ENTRY_NOT_FOUND", message: "この記録は見つかりません")
  end

  def self.user_not_found
    not_found(code: "USER_NOT_FOUND", message: "このアカウントは存在しません")
  end

  def self.cannot_follow_self
    new(status: :unprocessable_content, code: "CANNOT_FOLLOW_SELF", message: "自分自身はフォローできません")
  end

  def self.book_candidate_expired
    new(status: :conflict, code: "BOOK_CANDIDATE_EXPIRED",
        message: "本の情報の期限が切れました。もう一度検索してください")
  end

  # 画像・動画の重い処理が重なっている。errors は必ず空（media を入れると、画面が動画を「断られた」にして選び直させる）
  def self.media_busy
    new(status: :too_many_requests, code: "MEDIA_BUSY",
        message: "ただいま混み合っています。少し待ってから、もう一度お試しください")
  end

  def self.book_search_unavailable
    new(status: :service_unavailable, code: "BOOK_SEARCH_UNAVAILABLE",
        message: "今は本を探せません。時間をおいて再度お試しください")
  end
end
