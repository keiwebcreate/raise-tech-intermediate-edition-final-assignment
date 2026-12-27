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
end
