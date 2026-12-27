require "rails_helper"

# DB の確定のあとに S3 のファイルを消す（detailed-design.md 5.5）
RSpec.describe S3ObjectsDeleteJob, type: :job do
  let(:keys) { [ "covers/a.webp", "covers/b.webp" ] }

  def deletes
    MediaStorage.client.api_requests.select { |request| request[:operation_name] == :delete_objects }
  end

  it "渡されたキーを S3 から消す" do
    described_class.perform_now(keys)

    expect(deletes.sole[:params][:delete][:objects]).to eq(keys.map { |key| { key: key } })
  end

  it "失敗したら3回までやり直し、だめなら消せなかったキーをログに残す" do
    MediaStorage.client.stub_responses(:delete_objects, "InternalError")
    allow(Rails.logger).to receive(:error)

    perform_enqueued_jobs { described_class.perform_later(keys) }

    expect(deletes.size).to eq(3)
    expect(Rails.logger).to have_received(:error).with(a_string_including("covers/a.webp", "covers/b.webp")).once
  end

  it "一部だけ消せないときは、消せなかったキーを残す" do
    MediaStorage.client.stub_responses(:delete_objects, { errors: [ { key: "covers/b.webp", code: "InternalError" } ] })
    logged = []
    allow(Rails.logger).to receive(:error) { |message = nil| logged << message.to_s }

    perform_enqueued_jobs { described_class.perform_later(keys) }

    # ActiveJob 自身もログを出すので、このジョブの行だけを見る
    line = logged.grep(/手で消す/).sole
    expect(line).to include("covers/b.webp")
    expect(line).not_to include("covers/a.webp")
  end

  # 仕事の表の arguments は text（64KB まで）なので、キーを500個ずつに分けて予約する
  describe ".schedule の分け方" do
    def keys_of(count)
      Array.new(count) { |n| "posts/2026/12/#{n.to_s.rjust(32, '0')}.webp" }
    end

    # 予約した仕事ごとのキー
    def scheduled
      enqueued_jobs.select { |job| job[:job] == described_class }.map { |job| job[:args].first }
    end

    it "500個は1つの仕事" do
      keys = keys_of(500)

      described_class.schedule(keys)

      expect(scheduled).to eq([ keys ])
    end

    it "501個は2つの仕事に分けて、全部のキーが1回ずつ入る" do
      keys = keys_of(501)

      described_class.schedule(keys)

      expect(scheduled.map(&:size)).to contain_exactly(500, 1)
      expect(scheduled.flatten).to match_array(keys)
    end

    it "1つ目の予約が失敗しても、残りは予約し、失敗した分のキーをログに残す" do
      keys = keys_of(501)
      failed = nil
      allow(described_class).to receive(:perform_later).and_wrap_original do |original, batch|
        if failed.nil?
          failed = batch
          raise "予約失敗"
        end
        original.call(batch)
      end
      logged = []
      allow(Rails.logger).to receive(:error) { |message = nil| logged << message.to_s }

      expect { described_class.schedule(keys) }.not_to raise_error

      expect(scheduled.size).to eq(1)
      expect(scheduled.flatten + failed).to match_array(keys)
      expect(logged.join).to include(failed.first, failed.last)
    end
  end
end
