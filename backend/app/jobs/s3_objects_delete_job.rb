# DB の確定のあとに S3 のファイルを消す（detailed-design.md 5.5・database-design.md 7.4）
# 消すのに失敗しても DB は戻さない。3回までやり直し、だめならキーをログに残して、手で消す
class S3ObjectsDeleteJob < ApplicationJob
  # 仕事の表の arguments は text（64KB まで）なので、キーはこの数ずつに分けて予約する
  KEYS_PER_JOB = 500

  retry_on StandardError, attempts: 3, wait: :polynomially_longer do |job, error|
    keys = error.is_a?(MediaStorage::DeleteFailed) ? error.keys : job.arguments.first
    Rails.logger.error("S3 のファイルを消せませんでした（手で消す）: #{keys.join(', ')}")
  end

  # 予約する。開いているトランザクションがあれば、確定したあとに予約する（戻したのにファイルだけ消える、を防ぐ）
  def self.schedule(keys)
    ActiveRecord.after_all_transactions_commit do
      keys.each_slice(KEYS_PER_JOB) { |batch| schedule_batch(batch) }
    end
  end

  def self.schedule_batch(keys)
    perform_later(keys)
  rescue StandardError => error
    # 予約の失敗で、できた保存を失敗にしない（もとのエラーも隠さない）。残りのまとまりは予約する
    Rails.logger.error("S3 のファイルを消す予約に失敗しました（#{error.class.name}。手で消す）: #{keys.join(', ')}")
  end
  private_class_method :schedule_batch

  def perform(keys)
    MediaStorage.delete(keys)
  end
end
