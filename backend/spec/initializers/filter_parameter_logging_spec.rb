require "rails_helper"

# ログに残したくない値（filter_parameters）
RSpec.describe "ログに出さない項目" do
  context "検索の言葉のとき" do
    let(:params) { { "q" => "秘密の検索語", "tab" => "users", "cursor" => "next", "sequence" => 3 } }

    it "ちょうど q という名前だけを隠す" do
      expect(filtered).to eq("q" => "[FILTERED]", "tab" => "users", "cursor" => "next", "sequence" => 3)
    end
  end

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

  # あとで承認制のグループの投稿も同じ項目を通るので、投稿の本文は残さない
  context "投稿で送られた値のとき" do
    let(:params) { { "type" => "normal", "content" => "人に見せない本文", "contentType" => "application/json" } }

    it "本文だけを隠す（名前に content を含む別の項目は隠さない）" do
      expect(filtered).to eq("type" => "normal", "content" => "[FILTERED]", "contentType" => "application/json")
    end
  end

  context "コメントで送られた値のとき" do
    let(:params) { { "content" => "人に見せないコメント", "parentCommentId" => 1 } }

    it "本文だけを隠す" do
      expect(filtered).to eq("content" => "[FILTERED]", "parentCommentId" => 1)
    end
  end

  # オンラインの URL は参加者だけに見せるので、ログにも残さない
  context "イベントを開くときに送られた値のとき" do
    let(:params) { { "type" => "event", "event" => { "title" => "読書会", "onlineUrl" => "https://example.com/room" } } }

    it "入れ子の URL を隠す" do
      expect(filtered["event"]).to eq("title" => "読書会", "onlineUrl" => "[FILTERED]")
    end
  end

  context "モデルの属性のとき（SQL のログや inspect）" do
    let(:params) { { "online_url" => "https://example.com/room", "venue" => "会場" } }

    it "URL を隠す" do
      expect(filtered).to eq("online_url" => "[FILTERED]", "venue" => "会場")
    end
  end
end
