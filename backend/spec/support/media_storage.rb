# S3 の代わりの返事（stub_responses）は接続ごとに覚えているので、テストごとに接続を作り直す
RSpec.configure do |config|
  config.before { MediaStorage.reset! }
end
