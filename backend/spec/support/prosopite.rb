# N+1 問題（一覧で1件ずつ SQL が走ること）を、request spec で見つけたら失敗にする（Prosopite。detailed-design.md 8.1）
# 失敗にする設定（Prosopite.raise = true）は config/environments/test.rb にある。
# 例：投稿の一覧を返す API が、投稿の数だけユーザーを1件ずつ読んでいたら、finish のところで例外になる。
RSpec.configure do |config|
  config.around(:each, type: :request) do |example|
    Prosopite.scan
    begin
      example.run
    ensure
      # 例外があっても必ず終わらせる（次のテストに持ち越さない）
      Prosopite.finish
    end
  end
end
