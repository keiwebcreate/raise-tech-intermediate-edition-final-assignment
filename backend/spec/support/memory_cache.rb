# テストのキャッシュは何も覚えない（:null_store）。キャッシュを使う spec は、:memory_cache を付けてメモリに替える
# （本の検索と取り込み。detailed-design.md 8.1）
RSpec.configure do |config|
  config.around(:each, :memory_cache) do |example|
    original = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new
    example.run
  ensure
    Rails.cache = original
  end
end
