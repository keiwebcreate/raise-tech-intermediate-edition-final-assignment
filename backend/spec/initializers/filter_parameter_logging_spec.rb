require "rails_helper"

# ログに残したくない値（filter_parameters）
RSpec.describe "ログに出さない項目" do
  subject(:filtered) do
    ActiveSupport::ParameterFilter.new(Rails.application.config.filter_parameters).filter(params)
  end

  # 「自分だけ」の感想がログ（本番は CloudWatch）に残らないようにする
  context "本棚の保存で送られた値のとき" do
    let(:params) { { "status" => "read", "review" => "人に見せない感想", "isPublic" => false } }

    it "感想の本文だけを隠す" do
      expect(filtered).to eq("status" => "read", "review" => "[FILTERED]", "isPublic" => false)
    end
  end
end
