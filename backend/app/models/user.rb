# ユーザー（authentication.md 3.1・5章、database-design.md 3.1）
class User < ApplicationRecord
  # 半角の英数字と記号（空白は含まない）
  PASSWORD_FORMAT = /\A[!-~]{8,64}\z/
  USERNAME_FORMAT = /\A[a-z0-9_]{3,15}\z/
  # 半角だけの「名前@ドメイン.xx」。小文字にそろえた後の値を確かめる
  EMAIL_FORMAT = /\A[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\z/
  EMAIL_MAX_LENGTH = 254
  DISPLAY_NAME_MAX_LENGTH = 50
  BIO_MAX_LENGTH = 160
  # 改行や NUL などの目に見えない文字（制御文字と、行・段落の区切り）。
  # 絵文字をつなぐ文字（U+200D）は含まない
  DISPLAY_NAME_FORBIDDEN = /[\p{Cc}\u2028\u2029]/
  NORMALIZED_MAX_LENGTH = 200

  # Ruby の strip は全角の空白を取らないので [[:space:]] で取る。
  # 後ろの空白は「直前が空白でない所」からだけ探す（長い空白の並びで時間がかからないように）
  def self.trim(text)
    text.sub(/\A[[:space:]]+/, "").sub(/(?<![[:space:]])[[:space:]]+\z/, "")
  end

  # 初期の検証は英語の文言が混ざるので使わず、下に自分で書く
  has_secure_password validations: false
  has_many :refresh_tokens

  # 代入したときと、find_by などで探すときの両方でそろえる
  normalizes :email, with: ->(value) { trim(value).downcase }
  normalizes :username, with: ->(value) { value.downcase }
  normalizes :display_name, with: ->(value) { trim(value) }
  # 前後の空白と改行を取る（途中の改行は残る）。空になったら「書いていない」
  normalizes :bio, with: ->(value) { trim(value).presence }

  before_save :set_display_name_normalized

  # パスワードは、新しく登録するときと、代入したときだけ確かめる（名前だけ変えるときに失敗しないように）
  validates :password,
            format: { with: PASSWORD_FORMAT, message: "パスワードは8〜64文字の半角英数字・記号で入力してください" },
            if: -> { new_record? || !password.nil? }

  validates :email,
            format: { with: EMAIL_FORMAT, message: "メールアドレスの形式で入力してください" }
  validates :email,
            length: { maximum: EMAIL_MAX_LENGTH, message: "メールアドレスの形式で入力してください" }
  validates :email,
            uniqueness: { message: "このメールアドレスは登録済みです" }

  validates :username,
            format: { with: USERNAME_FORMAT, message: "ユーザー名は3〜15文字の半角英数字と _ で入力してください" }
  validates :username,
            uniqueness: { message: "このユーザー名は使われています" }

  # 空だけでなく、見えない文字だけの名前も「入力していない」（誤りが2つにならないように、presence は使わない）
  validate :display_name_must_be_visible
  validates :display_name,
            length: { maximum: DISPLAY_NAME_MAX_LENGTH, message: "表示名は50文字以内で入力してください" }
  validates :display_name,
            format: { without: DISPLAY_NAME_FORBIDDEN, message: "表示名に使えない文字が含まれています" }

  validates :bio,
            length: { maximum: BIO_MAX_LENGTH, message: "自己紹介は160文字以内で入力してください" }

  # bcrypt は NUL 文字があると例外を出す（代入した時点でハッシュ化するため）。
  # ハッシュ化せずに値だけ持ち、上の形の確かめで断る
  def password=(value)
    return super unless value.to_s.include?("\0")

    self.password_digest = nil
    @password = value
  end

  private

  def display_name_must_be_visible
    errors.add(:display_name, "表示名を入力してください") unless VisibleText.any?(display_name)
  end

  # NFKC で文字が増える（「ﷺ」は18文字になる）ので、列の長さに切る
  def set_display_name_normalized
    self.display_name_normalized = TextNormalizer.call(display_name)[0, NORMALIZED_MAX_LENGTH]
  end
end
