# Rails は rescue_from で例外を処理するたびに、例外の文を info（本番でも出る）のログに書く。
# DB のエラーの文には SQL の値（メールアドレスなど）が入ることがあるので、名前と場所だけにする（N-42）
# 元の形は actionpack の lib/action_controller/log_subscriber.rb（Rails の版を上げたら見直す。
# spec/controllers/application_controller_spec.rb が見張る）
module RescueLogWithoutMessage
  def rescue_from_callback(event)
    exception = event.payload[:exception]
    place = exception.backtrace&.first&.delete_prefix("#{Rails.root}/")
    info { "rescue_from handled #{exception.class} - #{place}" }
  end
end

ActiveSupport.on_load(:action_controller) do
  require "action_controller/log_subscriber"
  ActionController::LogSubscriber.prepend(RescueLogWithoutMessage)
end
