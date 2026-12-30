# Be sure to restart your server when you modify this file.

# Configure parameters to be partially matched (e.g. passw matches password) and filtered from the log file.
# Use this to limit dissemination of sensitive information.
# See the ActiveSupport::ParameterFilter documentation for supported notations and behaviors.
Rails.application.config.filter_parameters += [
  :passw, :email, :secret, :token, :_key, :crypt, :salt, :certificate, :otp, :ssn, :cvv, :cvc,
  :review, # 本棚の感想。「自分だけ」の感想をログに残さない
  # 投稿の本文（承認制のグループの投稿も通る）。:content だと contentType なども隠れるので、名前が同じものだけ
  /\Acontent\z/,
  # イベントのオンラインの URL（参加者だけに見せる。送られるのは onlineUrl）
  /\Aonline_?url\z/i,
  # イベントの題名と会場（承認制のグループのイベントも通る。ログに書く時点ではどのグループか分からないので、全部隠す）。
  # event の中でない venue は残る
  /\Aevent\.(title|venue)\z/,
  # 記事の題名と本文（下書きや、承認制のグループの記事がログに残らないように）。
  # 手入力の本の題名も隠れるが、ログでは使わない。subtitle などは残る
  /\Atitle\z/,
  /\Ablocks\z/,
  # 検索の言葉。:q だと q を含む名前がすべて隠れるので、名前がちょうど q のものだけ
  /\Aq\z/
]
