# API の仕様書（OpenAPI）を request spec から作る設定（rspec-openapi。detailed-design.md 8.2）
# 作る・確かめるのは bin/openapi（環境変数 OPENAPI=1 と書き出し先の OPENAPI_PATH を付けて request spec を流す）
# できた backend/doc/openapi.yaml は Git に入れ、CI で作り直して違えば失敗にする（仕様書の作り直し忘れを防ぐ）
RSpec::OpenAPI.path = ENV.fetch("OPENAPI_PATH", "doc/openapi.yaml")
RSpec::OpenAPI.title = "ほんとも API"
# 例の値は載せない。テストの id や時刻が入り、流すたびに仕様書が変わってしまうため（形だけ載せる）
RSpec::OpenAPI.enable_example = false
