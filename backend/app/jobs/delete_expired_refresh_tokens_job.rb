# 期限の切れたリフレッシュトークンを消す（detailed-design.md 6章。時刻は config/recurring.yml）
# 取り消した行も期限までは残す（使い回しを見つけるのに使う。authentication.md 7.1）
class DeleteExpiredRefreshTokensJob < ApplicationJob
  def perform
    # 一度に全部消さず、1,000件ずつ消す（DB を長くロックしないため）
    RefreshToken.where(expires_at: ...Time.current).in_batches(of: 1000).delete_all
  end
end
