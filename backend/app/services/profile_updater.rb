# プロフィールを直す（profile.md 3.2・7.1）。自分の行だけ。送られた項目だけ変える
# アイコン（icon_key）は、送らなければそのまま・null で外す・一時置き場のキーで付ける（差し替える）
class ProfileUpdater
  BIO_MESSAGE = "自己紹介は#{User::BIO_MAX_LENGTH}文字以内で入力してください"
  ICON_MESSAGE = "画像・動画が見つかりません。選び直してください"

  # attributes は display_name・bio・icon_key（送られたものだけ）。直した User を返す。
  # 入力の誤りは ActiveRecord::RecordInvalid か ApiError（どちらも 422 になる）
  def self.call(user:, attributes:)
    new(user, attributes).call
  end

  def initialize(user, attributes)
    @user = user
    @attributes = attributes
  end

  # ★ファイルを写すのは、ほかの項目をすべて確かめたあと。S3 を待つ間は、行をロックしない
  def call
    validate!
    save(icon_to_save)
  end

  private

  # ログイン中の人のオブジェクトは書き換えないように、読み直したもので確かめる
  def validate!
    user = User.find_by(id: @user.id) or raise ApiError.unauthenticated
    assign(user)
    user.validate
    # validate は errors を消すので、あとに足す
    user.errors.add(:bio, BIO_MESSAGE) unless bio_readable?
    user.errors.add(:icon_key, ICON_MESSAGE) unless icon_readable?
    raise ActiveRecord::RecordInvalid, user if user.errors.any?
  end

  # 型の違う値は、黙って落とさずに誤りにする。文字でない表示名は nil にして、モデルに「入力してください」と言わせる
  def assign(user)
    if @attributes.key?(:display_name)
      name = @attributes[:display_name]
      user.display_name = (name if name.is_a?(String))
    end
    user.bio = @attributes[:bio] if @attributes.key?(:bio) && bio_readable?
  end

  def bio_readable?
    @attributes[:bio].nil? || @attributes[:bio].is_a?(String)
  end

  def icon_readable?
    @attributes[:icon_key].nil? || TemporaryImage.own_key?(@attributes[:icon_key], user: @user)
  end

  # :keep（そのまま）・nil（外す）・写した先のキー（付ける）
  def icon_to_save
    return :keep unless @attributes.key?(:icon_key)
    return nil if @attributes[:icon_key].nil?

    TemporaryImage.copy(@attributes[:icon_key], directory: "icons")
  rescue MediaStorage::NotFound
    raise ApiError.validation(field: "iconKey", message: ICON_MESSAGE)
  end

  # 保存する。保存できなかったら、写したファイルは使われないので消す
  def save(icon)
    saved = false
    user = nil
    old_key = nil
    User.transaction do
      # 行をロックして読み直す（同時の差し替えで、前のファイルが残らないように）
      user = User.lock.find_by(id: @user.id) or raise ApiError.unauthenticated
      old_key = user.icon_image_key
      assign(user)
      user.icon_image_key = icon unless icon == :keep
      user.save!
    end
    saved = true
    S3ObjectsDeleteJob.schedule([ old_key ]) if old_key && old_key != user.icon_image_key
    user
  ensure
    S3ObjectsDeleteJob.schedule([ icon ]) if !saved && icon.is_a?(String)
  end
end
