require "rails_helper"

# リフレッシュトークン（authentication.md 7.1・database-design.md 3.2）
RSpec.describe RefreshToken do
  let(:user) { create(:user) }

  def record_of(raw)
    described_class.find_by!(token_hash: Digest::SHA256.hexdigest(raw))
  end

  describe ".issue_for" do
    it "ランダムな文字列を返し、DB には SHA-256 のハッシュだけを持つ（期限は7日）" do
      freeze_time do
        raw = described_class.issue_for(user)
        record = record_of(raw)

        expect(raw.length).to be >= 43
        expect(record.token_hash).not_to include(raw)
        expect(record.user).to eq(user)
        expect(record.expires_at).to eq(7.days.from_now)
        expect(record.revoked_at).to be_nil
      end
    end

    it "毎回違う文字列になる" do
      expect(described_class.issue_for(user)).not_to eq(described_class.issue_for(user))
    end
  end

  describe ".rotate" do
    it "有効なトークンは取り消して、新しいものを返す" do
      raw = described_class.issue_for(user)

      rotated_user, new_raw = described_class.rotate(raw)

      expect(rotated_user).to eq(user)
      expect(new_raw).not_to eq(raw)
      expect(record_of(raw).revoked_at).to be_present
      expect(record_of(new_raw).revoked_at).to be_nil
    end

    it "ないトークン・nil は nil" do
      expect(described_class.rotate("no-such-token")).to be_nil
      expect(described_class.rotate(nil)).to be_nil
    end

    it "期限切れは nil で、ほかのトークンは無事" do
      freeze_time
      expired = described_class.issue_for(user)
      travel 7.days
      other = described_class.issue_for(user)

      expect(described_class.rotate(expired)).to be_nil
      expect(record_of(other).revoked_at).to be_nil
    end

    it "使用済みのトークンがもう一度来たら、その人のトークンをすべて取り消す（ほかの人は無事）" do
      stolen = described_class.issue_for(user)
      _, newer = described_class.rotate(stolen)
      another_device = described_class.issue_for(user)
      other_persons = described_class.issue_for(create(:user))

      expect(described_class.rotate(stolen)).to be_nil

      # 例外で巻き戻らず、取り消されたままになっていること
      expect(described_class.where(user: user, revoked_at: nil)).to be_empty
      expect(described_class.rotate(newer)).to be_nil
      expect(described_class.rotate(another_device)).to be_nil
      expect(record_of(other_persons).revoked_at).to be_nil
    end
  end

  describe ".revoke" do
    it "そのトークンだけを取り消す" do
      raw = described_class.issue_for(user)
      other = described_class.issue_for(user)

      described_class.revoke(raw)

      expect(record_of(raw).revoked_at).to be_present
      expect(record_of(other).revoked_at).to be_nil
    end

    it "取り消し済みでも、使い回しとはみなさない（取り消した時刻も変えない）" do
      raw = described_class.issue_for(user)
      other = described_class.issue_for(user)
      described_class.revoke(raw)
      revoked_at = record_of(raw).revoked_at

      travel 1.minute
      described_class.revoke(raw)

      expect(record_of(raw).revoked_at).to eq(revoked_at)
      expect(record_of(other).revoked_at).to be_nil
    end

    it "ないトークン・nil でも失敗しない" do
      expect { described_class.revoke("no-such-token") }.not_to raise_error
      expect { described_class.revoke(nil) }.not_to raise_error
    end
  end
end
