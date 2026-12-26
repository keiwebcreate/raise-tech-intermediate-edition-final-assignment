require "rails_helper"
require "fugit" # Solid Queue が recurring.yml の時刻の書き方を読むのに使う部品

# 期限の切れたリフレッシュトークンを消す仕事（detailed-design.md 6章）
RSpec.describe DeleteExpiredRefreshTokensJob do
  let(:user) { create(:user) }

  def token(expires_at:, revoked_at: nil)
    RefreshToken.create!(user: user, token_hash: SecureRandom.hex(32), expires_at: expires_at, revoked_at: revoked_at)
  end

  it "期限の切れた行だけを消す（取り消した行も、期限までは残す）" do
    expired = token(expires_at: 1.second.ago)
    expired_and_revoked = token(expires_at: 1.day.ago, revoked_at: 2.days.ago)
    active = token(expires_at: 1.day.from_now)
    revoked = token(expires_at: 1.day.from_now, revoked_at: Time.current)

    described_class.perform_now

    expect(RefreshToken.all).to contain_exactly(active, revoked)
    expect(RefreshToken.where(id: [ expired.id, expired_and_revoked.id ])).to be_empty
  end

  it "毎日 3:10（日本時間）に流す設定になっている" do
    settings = ActiveSupport::ConfigurationFile.parse(Rails.root.join("config/recurring.yml"))
    task = settings.dig("production", "delete_expired_refresh_tokens")
    expect(task["class"]).to eq(described_class.name)

    cron = Fugit.parse(task["schedule"], multi: :fail)

    # 日本時間の 3:10 は、UTC の 18:10
    expect(cron.next_time(Time.utc(2026, 12, 26, 0, 0)).to_t.utc).to eq(Time.utc(2026, 12, 26, 18, 10))
  end
end
