# API の仕様書（OpenAPI）を request spec から作る設定（rspec-openapi。detailed-design.md 8.2）
# 作るのは環境変数 OPENAPI=1 を付けたときだけ：OPENAPI=1 bundle exec rspec spec/requests
# できた backend/doc/openapi.yaml は Git に入れ、CI で作り直して差分があれば失敗にする（仕様書の作り直し忘れを防ぐ）
RSpec::OpenAPI.path = "doc/openapi.yaml"
RSpec::OpenAPI.title = "ほんとも API"
