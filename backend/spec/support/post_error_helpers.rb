# 投稿のサービスのテストで、返るエラーの中身を取り出す補助
module PostErrorHelpers
  # ApiError なら code、入力の誤り（422）なら { 項目 => 文言の並び }。エラーがなければ nil
  def post_error
    yield
    nil
  rescue ApiError => error
    error.code
  rescue ActiveRecord::RecordInvalid => error
    error.record.errors.to_hash
  end
end

RSpec.configure do |config|
  config.include PostErrorHelpers
end
