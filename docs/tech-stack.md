# 技術スタック：ほんとも（Hontomo）

| 項目 | 内容 |
|---|---|
| 版 | 1.34 |
| 作成日 | 2026-12-20 |
| 状態 | **確定**（2026-12-20、ユーザーの確認済み。版1.1 はインフラ構成の反映、版1.2 は詳細設計の反映、版1.3 はサーバーの環境構築、版1.4 は画面の環境構築で分かったことの反映） |

---

## 1. 方針

- 課題の条件で、前のアプリと違う技術にする：画面は **Vue 3＋TypeScript**（SPA）、サーバーは **Ruby on Rails**（API だけ）、DB は **MySQL**（[requirements.md](requirements.md) 4章）
- バージョンは **2026-12-20 に調べた最新の安定版**にする。試験版（Ruby 4.1 の preview、Vue 3.6 の RC、TypeScript 7 用の tsgo）は使わない。画面の版は、環境構築（2026-12-26・#23）で `frontend/package-lock.json` に入った版に直した（oxlint・Prettier は create-vue が指定する版。3.1）
- 技術スタックについての講義のスクショはまだない。届いたら、その指定を優先してこの文書を直す
- 組み合わせて動くかは、使い捨てのひな形を実際に動かして確かめた（6章）

### 1.1 ユーザーが決めたこと（2026-12-20）

| 項目 | 決定 |
|---|---|
| Ruby・Rails を動かす場所 | **PC に入れず、Docker のコンテナで動かす** |
| 画面（Vue・TypeScript）を動かす場所 | **PC の Node.js**（fnm）。本番の画面はコンテナを使わず S3 に置くだけなので、開発もコンテナにしない。画面の再表示が速く、エディタの補完もそのまま効く |
| MySQL の版 | **AWS で使える版**。8.4.13・9.7.4 のどちらもシドニーの RDS で小さいサイズを作れると確かめた（6章 #5）。どちらにするかは Claude の案（8章 #1） |
| 部品集（UI ライブラリ） | **Vuetify 4**（Material Design。前の SNS アプリの Material UI に近い） |
| Rails のテスト | **RSpec**（日本の Rails の会社でいちばん使われている） |
| CSRF の対策の入れ方 | **Rails の仕組み**（`protect_from_forgery store: :cookie`。4.2） |

---

## 2. 開発環境の形

| 動かすもの | どこで | ポート（PC 側） |
|---|---|---|
| Vue（Vite の開発サーバー） | PC の Node.js 26 | **5175** |
| Rails（Puma） | Docker のコンテナ `backend` | **3001**（コンテナの中は 3000） |
| MySQL 8.4.13 | Docker のコンテナ `db` | **3310**（コンテナの中は 3306） |
| S3 の代わり（S3Mock） | Docker のコンテナ `s3` | **9091**（コンテナの中は 9090） |
| API の仕様書を見る（Swagger UI） | Docker のコンテナ `swagger`（`swaggerapi/swagger-ui:v5.36.0`） | **9092**（コンテナの中は 8080。詳細設計で足した。[detailed-design.md](detailed-design.md) 8.2） |
| E2E テスト（Playwright） | PC の Node.js 26 | 画面の 5175 を開く（本番用に作った画面を `vite preview` で出す。開発の Vite が動いていると止まる） |
| E2E 用の Rails | Docker のコンテナ `backend-e2e`（DB は `hontomo_e2e`。E2E を流すときだけ起動する） | **3011**（コンテナの中は 3000。#29 で足した） |

- コンテナのポートは `127.0.0.1` だけに開く（自分の PC からだけつなげる）
- **使わない番号**：3306（別のプロジェクトの MySQL）・3307・3308（レシピアプリ）・3399（DB 設計の確認用）、前のアプリの 5173・5174・8080・8081・5432・5433・9090・3000・8000。2026-12-20 に、PC で使用中の番号とほかのプロジェクトの `compose.yaml` を調べ、上の4つが空いていることを確かめた
- **画面から API へは同じオリジン（同じドメイン・ポート）で呼ぶ**：開発は Vite の proxy で `/api` を Rails（3001）へ渡す。本番も CloudFront が `/api/*` を ALB へ渡すので同じドメインになる。そのため CORS（別のドメインからの呼び出しを許す設定）は要らず、rack-cors は入れない。Cookie も SameSite=Lax のまま届く
- Rails のコマンドはコンテナの中で動かす（例：`docker compose exec backend bin/rails db:migrate`、テストは `docker compose exec backend bundle exec rspec`）
- Rails のイメージは、**開発用（`backend/Dockerfile.dev`。テストの道具も入る）と本番用（Rails が作る `backend/Dockerfile`）を分ける**
- Windows からコンテナに渡したフォルダでは、ファイルが変わった知らせがコンテナに届かない。Rails はファイルの更新日時を見て読み直す形（`ActiveSupport::FileUpdateChecker`）にする
- PC に Ruby を入れないので、エディタ（Cursor）の Ruby の補完は弱くなる。コードは Claude が書き、テストで確かめる。Vue・TypeScript の補完は、PC の `frontend/node_modules` で効く
- PC にすでにある Ruby 4.0.1（Windows 版）は使わない（消さなくてよい）

---

## 3. 一覧

### 3.1 画面（フロントエンド）

| もの | バージョン | 説明 |
|---|---|---|
| Vue | **3.5.48** | 画面を作るライブラリ。部品は `<script setup lang="ts">` で書く |
| TypeScript | **6.0.3** | 型（データの形）を確かめられる JavaScript。**7 は vue-tsc が動かないので使わない**（6章） |
| vue-tsc | **3.4.5** | `.vue` のファイルまで型を確かめる道具（`npm run type-check`） |
| Vite | **8.4.6** | 開発用のサーバーと、本番用のファイルを作る道具。Vue 用の部品は @vitejs/plugin-vue 6.1.2 |
| create-vue | 3.20261210.1 | Vue 公式のひな形を作る道具（TypeScript・Router・Pinia・Vitest・ESLint・Prettier を選ぶ） |
| Vue Router | **5.7.7** | URL ごとに画面を切り替える |
| Pinia | **4.1.1** | 状態管理（ログイン中のユーザー・通知の未読数など、いくつもの画面で使うデータを1か所に持つ） |
| Vuetify | **4.4.2** | 部品集（ボタン・入力欄・タブ・モーダル・メニュー・通知の帯・日付の入力など）。vite-plugin-vuetify 2.1.3 で、使った部品だけを読み込む。文言は Vuetify の日本語（`ja`） |
| @mdi/js | **7.4.47** | アイコン（Material Design Icons の SVG）。使ったアイコンだけが本番のファイルに入る |
| axios | **1.23.0** | サーバーとの通信（SNS アプリと同じ道具）。読める Cookie の CSRF トークンを、送信のときにヘッダーに自動で付ける（Cookie とヘッダーの名前は設定で Rails に合わせる。4.2） |
| Node.js | **26**（26.15.1） | Vite・npm を動かす。26 は 2026-10-28 から LTS（長く使える版）で、24 はすでに保守の段階。`frontend/.node-version`。fnm に 26.15.1 を入れた（#23） |
| Vitest | **5.1.2** | 画面のロジックのテスト。カバレッジは @vitest/coverage-v8 5.1.2（目標の数字は決めない）。Vuetify の部品をテストで描くには、`vitest.config.ts` に `server: { deps: { inline: ['vuetify'] } }` が要る（6章 #7） |
| Vue Test Utils | **2.6.0** | 部品を描いて、押す・打つ操作をして、画面に出たものを確かめる（Vue 公式） |
| jsdom | **31.3.0** | テストで使うブラウザの代わり（SNS アプリと同じ） |
| ESLint・oxlint | **10.17.0**・**1.97.0** | コードのチェック。create-vue の設定に、`v-html` の禁止（`vue/no-v-html`。N-27）と、直さずに調べるだけの `check:*` を足した（ESLint を選ぶと oxlint も入り、速い oxlint が先に見て、Vue の決まりは ESLint〈eslint-plugin-vue 10.13.0・@vue/eslint-config-typescript 14.9.0〉が見る）。oxlint は、ESLint とつなぐ eslint-plugin-oxlint と版をそろえる |
| Prettier | **3.10.2** | 書き方をそろえる（create-vue が指定する版） |
| Playwright（`@playwright/test`） | **1.66.1** | E2E テスト（講義・SNS アプリと同じ道具）。フォルダは `e2e/`（画面とは別の npm のまとまり。TypeScript は画面と同じ 6.0.3） |
| @axe-core/playwright | **4.14.1** | E2E テストの中で、アクセシビリティの違反を調べる |

### 3.2 サーバー（バックエンド）

| もの | バージョン | 説明 |
|---|---|---|
| Ruby | **4.0.10** | コンテナの土台は公式の `ruby:4.0.10-slim`（Debian 13 trixie）。開発開始時点の安定版 4.0 系を採用し、固定して運用する |
| Rails | **8.1.4.1** | API だけの形で作る（`rails new --api -d trilogy`） |
| Puma | **8.2.0** | Rails の Web サーバー（Rails が入れる） |
| trilogy | **2.13.3** | MySQL につなぐ部品（Rails 8.1 の `-d trilogy`）。C 言語の MySQL の部品が要らず、コンテナが軽い。MySQL 8.4 の初期のパスワードの方式でつながることを確かめた（6章） |
| bcrypt | **3.1.22** | パスワードのハッシュ（`has_secure_password`） |
| jwt（ruby-jwt） | **3.5.0** | JWT を作る・確かめる（4.1）。HS256 の鍵は32バイト以上にする（短い鍵は次の大きな版で断られると警告が出た。6章 #6） |
| Alba | **4.0.3** | JSON を作るクラス（シリアライザー）。返す項目をクラスに書き、DB の行をそのまま返さない（CLAUDE.md）。Rails の標準の Jbuilder（テンプレートで書く）より速く、テストもしやすい |
| Solid Cache | **1.0.10** | Rails のキャッシュを MySQL に置く。ログインの失敗の回数（N-23）を、Fargate のタスクが2つ以上でも同じ数で数える（4.3） |
| Solid Queue | **1.7.2** | 後回しの仕事と、決まった時刻の仕事（5章） |
| image_processing・ruby-vips | **2.3.1**・**2.3.0** | 画像の縮小・WebP への変換・写真の向きを直す・Exif（撮った場所など）を消す。中身は C の libvips（コンテナに入れる。**`--skip-active-storage` だと Rails の Dockerfile は libvips を入れないので、自分で足す**）。**image_processing 2.x は ruby-vips を連れてこないので、Gemfile に両方書く**。Rails の Active Storage は使わない（DB 設計の決定） |
| Marcel | Rails が決める（**1.2.1**） | ファイルの先頭のバイトから、画像の本当の種類（JPEG・PNG・WebP・GIF）を見分ける（N-29。Rails が入れる。最新は 2.1.0 だが Rails 8.1 は 1 系を使う）。版1.24：動画の MP4 には使わない（`video/mp4` とするのは `mp41`・`mp42`・`isom`・`M4V ` だけ。6章 #69） |
| ffprobe・ffmpeg（Debian の `ffmpeg`） | Debian 13 の版 | ffprobe で MP4 の種類の印（`major_brand`）・長さ（140秒まで）・映像の形式（H.264）を読む。版1.24：ffmpeg で映像と音を作り直さずに詰め直し、撮った場所などの付録を消す（N-29・[post.md](features/post.md)）。コンテナに入れる |
| aws-sdk-s3 | **1.249.0** | S3 への保存・期限付きの URL（画面から S3 へ直接送る URL も）。版1.24：直接送る URL は `whitelist_headers: [ "content-length" ]` で大きさも署名に入れる（6章 #70） |
| Faraday | **2.16.0** | 外部の API（NDL サーチ）を呼ぶ。待ち時間の上限を付ける |
| Nokogiri | **1.19.8** | NDL サーチの XML を読む（Rails が入れる）。**Gemfile に ruby-vips より前に書く**（libvips が先に読まれると、システムの古い libxml2 2.9.14 を拾って警告が出る。6章 #12） |
| rspec-rails | **8.1.0** | サーバーのテスト（ユーザーの決定） |
| factory_bot_rails | **6.5.1** | テストのデータを作る |
| WebMock | **5.1.1** | テストで外部の API を本当には呼ばず、決まった答えを返す |
| Prosopite | **2.6.1** | N+1 問題（一覧で1件ずつ SQL が走る）を見つけたらテストを失敗にする |
| SimpleCov | **1.4.0** | サーバーのカバレッジ（目標の数字は決めない） |
| rspec-openapi | **0.37.1** | API の仕様書（OpenAPI）を、API のテスト（request spec）から作る。SNS アプリの Swagger の代わり。開発の Swagger UI のコンテナで見る（[detailed-design.md](detailed-design.md) 8.2） |
| RuboCop（rubocop-rails-omakase） | **1.1.0** | コードのチェック（Rails が入れる設定のまま） |
| Brakeman | **8.1.1** | Rails のセキュリティの検査（Rails が入れる） |
| bundler-audit | **0.9.3** | 部品に知られた弱点がないかの検査（Rails が入れる） |
| Thruster | Rails が入れる | Puma の前に置く小さなサーバー。**本番でも使わない**（インフラ構成でユーザーが決定。圧縮・HTTPS は CloudFront が受け持つので、Puma が 3000 番で直接受ける。[infrastructure.md](infrastructure.md) 4章）。Gemfile から外した（#21） |

Rails が最初に入れる Solid Cable（リアルタイムの通信）は使わないので外す。

### 3.3 データベース

| もの | バージョン | 説明 |
|---|---|---|
| MySQL | **8.4.13**（LTS。標準のサポートは 2029年7月まで） | 開発は Docker の `mysql:8.4.13`、本番は RDS の MySQL 8.4.13。サーバーの文字コードは `utf8mb4`、照合順序は `utf8mb4_0900_bin`（[database-design.md](database-design.md) 1章。開発は `compose.yaml`、本番は RDS のパラメータグループで設定） |

本番の RDS の中には、DB を3つ作る（Rails 8 の初期の形）：

| DB | 中身 |
|---|---|
| `hontomo_production` | アプリの表（DB 設計の20テーブル）と、Rails が作る `schema_migrations`・`ar_internal_metadata` |
| `hontomo_production_cache` | Solid Cache の表（`solid_cache_entries`） |
| `hontomo_production_queue` | Solid Queue の表（`solid_queue_jobs`・`solid_queue_recurring_tasks` など十数個。版で変わるので、正は `backend/db/queue_schema.rb`） |

3つの DB は、本番のコンテナの起動時に Rails の `db:prepare` が作る（[infrastructure.md](infrastructure.md) 7.1。使い捨てのコンテナで確かめた）。

開発・テストの DB は `hontomo_development`・`hontomo_test`（Rails の初期の形で、Solid Cache・Solid Queue は使わない。4.3・5章）。これで database-design.md 10章 #26 の「Rails が作る表」をここに書いた。

### 3.4 インフラ・開発の道具

| もの | 説明 |
|---|---|
| AWS | シドニーリージョン（ap-southeast-2）。画面は S3＋CloudFront、API は CloudFront → ALB → ECS Fargate（Rails のコンテナ）→ RDS MySQL。画像・動画は S3（講義と同じ構成。細かくは infrastructure.md） |
| Terraform | **1.17.3**（aws プロバイダー **6.75.0**・random プロバイダー `~> 3.9`〈`.terraform.lock.hcl` で 3.9.1〉。random は DB のパスワード・JWT の鍵・`SECRET_KEY_BASE`・CloudFront の合言葉を作る）。AWS をコードで作る（講義と同じ）。構成は [infrastructure.md](infrastructure.md) |
| Trivy | **0.76.1**。Terraform の設定の弱い所を調べる。承知のうえで外す指摘は、理由と日付を書いて `terraform/.trivyignore` に入れる。流すコマンドは、同じファイルの初めのコメント |
| ECS Fargate・ECR | 本番の Rails のコンテナ（`ruby:4.0.10-slim` が土台。CPU は x86_64）。イメージは ECR に置く |
| Docker | **29**（29.9.2）。開発中の Rails・MySQL・S3Mock と、本番のイメージ作り |
| Adobe S3Mock | **5.2.3**（`adobe/s3mock:5.2.3`）。開発・テストで S3 の代わり（SNS アプリと同じ。MinIO は公式のイメージをやめ、LocalStack は起動にアカウントのトークンが要る） |
| Git・GitHub | ソース管理。PR と main への push で GitHub Actions がテストを流す（CI。**環境構築の最初に作る**。N-43） |
| GitHub Actions の部品 | `actions/checkout` v7・`actions/setup-node` v7・`ruby/setup-ruby` v1（1.349.0、コミット固定）・`dorny/paths-filter` v4（v4.0.3、コミット固定）・`actions/upload-artifact` v7。CI のサーバーのテストは、`ruby/setup-ruby` で Ruby を入れ、MySQL は CI の「サービスのコンテナ」（`mysql:8.4.13`）で動かす |

---

## 4. 認証のしくみ

### 4.1 JWT

- 決まり（アクセストークン15分＋リフレッシュトークン7日・HttpOnly の Cookie・SameSite=Lax）は [authentication.md](features/authentication.md) 7章のとおり
- JWT は ruby-jwt で作る。署名は HS256、鍵は32バイト以上で、環境変数 `HONTOMO_JWT_SECRET` で渡す（本番は Parameter Store。開発・テスト・CI は `secret_key_base` から自動で作るので、PC の設定はいらない）
- Rails の API だけの形には Cookie の仕組みが入っていないので、`ActionDispatch::Cookies` と `ActionController::Cookies` を足す

### 4.2 CSRF の対策（authentication.md 7.2。ユーザーの決定）

- **Rails の仕組み `protect_from_forgery` を、トークンを Cookie に置く形（`store: :cookie`）で使う**。Rails 8.1.4.1 のコード（`request_forgery_protection.rb`）で、セッションの代わりに暗号化した Cookie にトークンを置けることを確かめた（6章 #8）。API だけの形には入っていないので、`ActionController::RequestForgeryProtection` を足す。**ただし、足すだけでは動かない**：Rails は「セッションが無効なら確かめを省く」うえ、Cookie にトークンを保存する処理はセッションの仕組みからしか呼ばれない。詳細設計で、足りない2か所を `ApplicationController` で補う形を試して決めた（[detailed-design.md](detailed-design.md) 4.1・9章 #2）
- 流れ
  - サーバーは、画面の JavaScript から読める Cookie で、CSRF トークンを画面に渡す（SameSite=Lax。本番は Secure も）
  - axios は、POST・PUT・PATCH・DELETE のとき、その値をヘッダー `X-CSRF-Token`（Rails が見るヘッダー）に付ける
  - Rails はトークンを確かめ、合わなければ断る（403 の JSON にする）
- 自分で作らないので、トークンの見た目を毎回変える仕組み（盗み見への対策）や送り元の確認は Rails のものを使う。読める Cookie の名前（`XSRF-TOKEN`）・渡す時期・断るときの形・テストは [detailed-design.md](detailed-design.md) 4.2

### 4.3 ログインの失敗の回数（N-23）

- Rails 8 の `rate_limit` は、成功したログインも数えてしまう。N-23 は「失敗だけを数え、11回目からは正しいパスワードでも断る」なので、**Rails のキャッシュで失敗の回数を自分で数える**（`Rails.cache.increment`。15分で消える）
- キャッシュの置き場所：本番は Solid Cache（MySQL）なので、Fargate のタスクが2つ以上でも同じ数を見る。開発は Rails の初期の `:memory_store`（Rails のプロセスのメモリ。開発と E2E でも数える）。テストは Rails の初期の `:null_store`（何も覚えない）なので、回数のテストの例だけメモリのキャッシュに差し替えて確かめる
- **接続元の IP アドレスに注意**：CloudFront → ALB を通ると、Rails に届く接続元は CloudFront・ALB になる。何もしないと、全員が同じ IP として数えられる。インフラ構成で、CloudFront が付ける `CloudFront-Viewer-Address` を使い、ALB へ渡すと決めた（[infrastructure.md](infrastructure.md) 5章）。Rails では自分の部品 `ClientIp` で読む（[detailed-design.md](detailed-design.md) 4.4）
- 版1.29（#136）：数える単位は、IPv4 は住所ごと、**IPv6 は `/64` ごと**（1つの回線で `/64` の中の住所を自由に変えられるため）。`::ffff:198.51.100.7` の形は IPv4 に戻してから数える（戻さないと、この形の全員が同じ `/64` になる）。`/64` をいくつも持つ回線は、すり抜けがゼロにはならない

---

## 5. 決まった時刻の仕事

- **Solid Queue の「決まった時刻の仕事」**（`config/recurring.yml`）で行う：古い通知を消す・期限の切れたリフレッシュトークンを消す（何日で消すかは各機能定義書のとおり。時刻は毎日 3:00 と 3:10〈日本時間〉。[detailed-design.md](detailed-design.md) 6章）
- 動かす場所は、**Rails のコンテナの Puma の中**（環境変数 `SOLID_QUEUE_IN_PUMA`。インフラ構成でユーザーが決定。[infrastructure.md](infrastructure.md) 4章）。ECS のサービスは1つだけ。タスクが2つ以上でも、同じ時刻の仕事は Solid Queue が1回にまとめる
- 開発・テストでは Solid Queue を動かさず、仕事の中身（消す処理）を RSpec で直接確かめる

---

## 6. 実際に試して確かめたこと（2026-12-20）

PC には何も入れず、スクラッチパッド（使い捨ての作業場所）と Docker のコンテナで試した。

| # | 試したこと | 結果 |
|---|---|---|
| 1 | create-vue のひな形で、TypeScript を 7.1.2 にして `vue-tsc --build` | **動かない**（`ERR_PACKAGE_PATH_NOT_EXPORTED`。TypeScript 7 は Go で書き直され、vue-tsc が使う部分がない）。6.0.3 に戻すと動き、わざと入れた型の誤り（数の変数に文字）を見つけた。create-vue も初めから `~6.0.0` を入れる |
| 2 | create-vue（TypeScript・Router・Pinia・Vitest・ESLint・Prettier）＋ Vuetify 4.4.1・vite-plugin-vuetify 2.1.3・@mdi/js で、モーダル・日付の入力・数の印（バッジ）を置いた画面 | 型チェック・ビルド・コードのチェック（oxlint・ESLint）が**すべて通った** |
| 3 | コンテナ `ruby:4.0.10` の中で Rails 8.1.4.1 を入れ、`rails new --api -d trilogy` | **できた**。Gemfile には Solid Cache・Solid Queue・Solid Cable・Thruster・image_processing・Brakeman・bundler-audit・RuboCop が初めから入る。Dockerfile は `ruby:4.0.10-slim`＋libvips |
| 4 | 使い捨ての `mysql:8.4.13`（初期のパスワードの方式は caching_sha2_password）に、trilogy 2.13.3 でつなぐ | **ログインが通り、SQL まで届いた**。確かめたあと、コンテナは止めた |
| 5 | シドニーの RDS で、MySQL 8.4.13・9.7.4 を作れる大きさ（`aws rds describe-orderable-db-instance-options`） | **どちらも** db.t3・db.t4g の micro・small を作れる |
| 6 | #3 のひな形に 3.2 の部品（Alba・jwt・image_processing 2.3・ruby-vips・aws-sdk-s3・Faraday・rspec-rails・FactoryBot・WebMock・Prosopite・SimpleCov・rspec-openapi）を足して `bundle install`、`rails g rspec:install`、使い捨ての `mysql:8.4.13`（照合順序 `utf8mb4_0900_bin`）で RSpec | **6つのテストがすべて通った**（`/up` が 200・JWT を作って確かめる・Alba が指定した項目だけを返す・vips で WebP にして Marcel が `image/webp` と見分ける・`"本📚".length` が 2・DB の照合順序が `utf8mb4_0900_bin`）。Marcel は Rails が 1.2.1 に固定していた。ruby-jwt が短い鍵の警告を出した。確かめたあと、コンテナは止めた |
| 7 | #2 のひな形で、Vuetify のボタンと数の印を描いて押す Vitest のテスト | 初めは Vuetify の CSS を読めずに失敗。`server.deps.inline: ['vuetify']` を足すと**通った** |
| 8 | Rails 8.1.4.1 の `request_forgery_protection.rb`（GitHub の `v8.1.4.1` のタグ） | CSRF のトークンの置き場所に `:session`（初期）と `:cookie`（暗号化した Cookie）を選べる（→ 詳細設計で、API だけの形ではこれだけでは確かめが動かないと分かった。[detailed-design.md](detailed-design.md) 9章 #2） |

### サーバーの環境構築で確かめたこと（2026-12-21・#21）

`backend/` を実際に作り、開発用のコンテナ・本番用のイメージ・CI で確かめた。

| # | 試したこと | 結果 |
|---|---|---|
| 9 | `ruby:4.0.10-slim` に `bundle install`（Rails が作る Dockerfile の apt の一覧のまま） | **trilogy の組み立てが失敗**（`openssl/err.h: No such file`）。**`libssl-dev` を足す**と通る。開発用・本番用の両方に必要（#6 は slim でない `ruby:4.0.10` で試したので気づかなかった） |
| 10 | `--skip-active-storage` で作った Dockerfile | **libvips が入っていない**（Active Storage の分だった）。本番・開発のイメージに `libvips` を足し、libvips 8.16.1・ruby-vips 2.3.0 が動くことを確かめた |
| 11 | Gemfile に `image_processing ~> 2.3` だけ書いて `require "vips"` | **読めない**（`cannot load such file -- vips`）。image_processing 2.x は ruby-vips を連れてこない。Gemfile に `ruby-vips` を足すと動く |
| 12 | `require "vips"` のあとに `require "nokogiri"` | **警告**（`Nokogiri was built against libxml version 2.13.9, but has dynamically loaded 2.9.14`）。libvips がシステムの libxml2（Debian 13 の 2.9.14）を先に読むため。Nokogiri を先に読めば警告は出ず、XML も読めた。Gemfile の順に読み込まれるので、**nokogiri を ruby-vips より前に書く**（`rails runner` で警告が消えたことを確かめた） |
| 13 | 本番の Dockerfile に `ADD --chmod=0644 <URL> /rails/config/certs/…pem`（RDS の証明書） | **`rails` ユーザーが読めない**（`Permission denied`）。`--chmod` が、自動で作られた**フォルダ `certs` にも 0644** を付け、x の権限がなくて中へ入れなかった。`RUN mkdir -p /rails/config/certs` で先にフォルダを作ると読める（`head` で `-----BEGIN CERTIFICATE-----`）。`ls` だけでは分からない |
| 14 | 本番の `BUNDLE_WITHOUT` | Rails の初期の `development` だけだと、`development, test` の両方に属する gem（rspec-rails・FactoryBot）が本番のイメージに入る。**`development:test`** にして、RSpec などが入っていないことを確かめた |
| 15 | 開発の DB・テストの DB の照合順序 | `database.yml` の `collation` で、サーバーの設定（`--collation-server`）に関わらず `utf8mb4_0900_bin` で作られた。**CI の MySQL は初期の `utf8mb4_0900_ai_ci`** なので、`collation` の行を消すと CI が赤になる（`spec/db/collation_spec.rb`。「は」と「ば」が同じと判定された）。行を戻すと緑に戻った |
| 16 | ffprobe・Rails の本番の設定 | 本番のイメージで ffprobe 7.1.6 が動く。`RAILS_ENV=production` で Rails が読み込め、Alba はあり RSpec はない |

- `db/schema.rb` は、migration がまだないのでできていない（`db:test:prepare` は「schema.rb がない」と断るが、`db:prepare` は通る。CI は `db:prepare`）。最初のテーブルを作るときにできる
- `git push` が「workflow の権限がない」と断られることがある（Git の認証〈Git Credential Manager〉の権限に `workflow` がない）。`gh` の認証には `workflow` の権限があるので、`.github/workflows/` を変えるときは `git -c credential.helper= -c "credential.helper=!gh auth git-credential" push` で送る

### 画面の環境構築で確かめたこと（2026-12-26・#23）

`frontend/` を実際に作り、Windows の Node.js 26.15.1・Linux のコンテナ（`node:26-slim`）・CI で確かめた。

| # | 試したこと | 結果 |
|---|---|---|
| 17 | create-vue のひな形の `npm run lint` | `--fix` 付きで、**誤りを黙って直して合格にする**。CI には使えないので、直さずに調べるだけの `check:oxlint`・`check:eslint`・`check:format` を足した。手元でまとめて流すのは `npm run check`（型・`check:*`・テスト・ビルドを同時に流す） |
| 18 | わざと誤りを入れる | 型の誤りは type-check、`any` と `v-html` は ESLint、整形の乱れは Prettier が止めた。`v-html` を禁止するルールは、ひな形には入っていないので足した |
| 19 | `npm audit` | 中程度が5件。すべてテスト用の @vue/test-utils が連れてくる部品で、本番に入る部品は0件。`npm audit fix --force` は test-utils を古い版に下げるので流さない。CI は `npm audit --omit=dev`（本番に入る部品だけ。新しい弱点が公表されると、画面と関係ない PR でも赤になることがある） |
| 20 | Windows で作った `package-lock.json` を、Linux のコンテナで `npm ci` → `npm run check` | すべて通った（Linux 用の部品も `package-lock.json` に入っている） |
| 21 | Vite の proxy（`changeOrigin: false`）を通して `localhost:5175/api/no_such` を呼ぶ | **Rails の JSON の 404**（`No route matches`）が返った |
| 22 | 画面を遅れて読み込む形（`() => import(...)`）で、リンクを押したあとの移動を Vitest で確かめる | `flushPromises` だけでは移動が終わる前に確かめて失敗した。`vi.waitFor` で待つと通る |
| 23 | CI で、共通の API の関数から `xsrfHeaderName` の行をわざと消す | 画面の CI が「テスト（Vitest）」で赤になった。行を戻すと緑に戻った |

RDS に TLS でつなぐことは、本番で確かめた（版1.33。[infrastructure.md](infrastructure.md) 12.1）。

### E2E・API の仕様書の環境構築で確かめたこと（2026-12-26・#25）

| # | 試したこと | 結果 |
|---|---|---|
| 24 | 仕様書を毎回まっさらから作り（`bin/openapi`）、例の値を載せない（`enable_example = false`） | 乱数の id と今の時刻を返す使い捨ての API でも、2回作って同じ中身になった。`rspec-openapi` は前のファイルに書き足す作りなので、空の一時フォルダに書き出して比べる |
| 25 | 使い捨ての API を足し、仕様書を作らずに PR へ push する | CI の「API の仕様書の確認」で赤になり、マージが `BLOCKED` になった。仕様書を足すと緑（`CLEAN`）。確かめた分は `git revert` で戻した |
| 26 | Swagger UI で仕様書を開く（`SUPPORTED_SUBMIT_METHODS: "[]"`） | OpenAPI 3.2.0 の仕様書が表示され、「Try it out」のボタンは出ない |
| 27 | `spec/requests` だけを流す `bin/openapi` のあとのカバレッジ | 報告が request spec だけの数字で上書きされるので、仕様書を作るとき（`OPENAPI=1`）は SimpleCov を動かさない |
| 28 | `vite preview` で、開発サーバーの設定を引き継ぐか | `/api` の中継と `127.0.0.1` だけで待つことを引き継いだ |
| 29 | `localhost:5175/api/no_such` を `Accept` を付けずに呼ぶ | 開発中の Rails は HTML のエラー画面（404）を返す。`Accept: application/json` を付けると JSON の 404 |
| 30 | 手元の `bin/ci` は通るのに、CI の bundler-audit が失敗する | **手元の `bin/bundler-audit` は、弱点の一覧を更新しない。** `bin/bundler-audit check --update` で最新にする。2026-12-25 の一覧で bootsnap・rdoc・simplecov が引っかかり、1.27.1・8.2.0・1.4.0 に上げた |

### 認証の実装で確かめたこと（2026-12-26・#27）

| # | 試したこと | 結果 |
|---|---|---|
| 31 | 接続の照合順序が `utf8mb4_0900_bin` のまま、trilogy 2.13.3 で文字列を読む | **UTF-8 ではなくバイト列（ASCII-8BIT）になり、日本語を JSON にできず 500**。trilogy が知っている照合順序の番号は 255 までで、`0900_bin` は 309（最新版でも同じ）。`database.yml` に `variables: { character_set_results: utf8mb4 }` を足すと UTF-8 になり、接続と DB の照合順序は `0900_bin` のまま |
| 32 | Solid Cache の `increment` で数えた値を `read` で読む・期限（gem のコードを読んで確かめた） | 数として読め、期限は最初に書いたときのまま（増やしても延びない） |
| 33 | `rescue_from` で処理した例外が、ログにどう出るかを info 以上の全部で確かめる | **Rails 自身が `rescue_from handled 名前 (例外の文) - 場所` を info（本番でも出る）で書く。** DB のエラーの文にはメールアドレスが入りうる。`config/initializers/rescue_log.rb` で文を外した。壊れた JSON の本文を書く行は debug なので、本番では出ない |

### 認証の画面と E2E で確かめたこと（2026-12-26・#29）

| # | 試したこと | 結果 |
|---|---|---|
| 34 | `http://localhost` で、Secure を付けない Cookie を6ブラウザ（Chrome・Edge・Firefox・Safari・iPhone と Android の形）が受け取るか | すべて受け取り、ログインが続く（`npm run test:all` が成功） |
| 35 | Playwright の `webServer.env` で `API_TARGET` を渡し、`vite preview` の中継先を 3011 にする | 渡る（`vite preview` は `server.proxy` の設定を使う） |
| 36 | Windows で、Playwright の `globalSetup` から `docker compose` を呼んで E2E 用の Rails を起動する | 起動できる（`--force-recreate` で作り直すと、ログインの失敗の回数も 0 に戻る） |
| 37 | 2つのタブで、アクセストークンがない状態から同時に開き直す | Web Locks で更新を1つずつにすると、6回とも両方ログインが続く。**Web Locks を外すと6回とも失敗**（使い回しとみなされ、全部ログアウト） |
| 38 | Vuetify の初期の薄い文字（入力欄の項目名・`text-medium-emphasis`）を axe で調べる | 白の上でコントラスト 4.5:1 に届かない。テーマの `medium-emphasis-opacity` を 0.72 にすると通る |
| 39 | NDL サーチ（OpenSearch）に `mediatype=books&dpid=iss-ndl-opac` を付けて、コンテナの Rails から題名・著者で探す（2026-12-26） | **題名**「愚かな薔薇」：3件、9.6秒（別の回は20秒で返らず時間切れ）。**著者**「恩田 陸」：265件中20件、**58.4秒**。上下巻は `dcndl:volume` で区別でき、著者・ISBN も読めた |
| 40 | 上のすぐあと（30秒後）に ISBN で探す | 0.1秒で **429**（呼びすぎ）。`dpid` を付けた `isbn=` は、この回では確かめられなかった |
| 41 | faraday-net_http が Net::HTTP の「GET を1回やり直す」動きを切っているか | 切っている（`max_retries = 0`）。時間切れのあとに黙ってやり直さない |
| 42 | 同じ日に時間をおいて、ISBN と著者で測り直す（待ち時間はこの確かめだけ90秒） | **ISBN**（`dpid` 付き）：1件、**5.4秒**。**著者**「恩田 陸」（前と同じ言葉）：**0.1秒**（NDL 側が覚えていた答えとみられる）。**著者**「宮部 みゆき」（初めて）：503件中20件、**27.3秒** |
| 43 | #39〜#42 をふまえて、本の検索をどうするか（2026-12-26、ユーザーの決定） | **著者の検索をやめ、題名と ISBN だけにする**。著者の検索は、NDL が覚えていない言葉だと27〜58秒かかり、待つ上限の20秒を超える。題名の検索も一度は時間切れになったので、公開のあとに様子を見る |
| 44 | 星の入力に Vuetify の `v-rating` を使えるか（2026-12-27、コードを読んだ。#33） | 使わない。「星0」の隠し項目と、ラベルの中のボタンを作るため、キーボードと読み上げで扱いにくい。ふつうのラジオボタン5つで作った（`StarInput.vue`） |
| 45 | E2E の axe で、入力欄の項目名の色が薄い（4.26:1）と出る（2026-12-27。#33） | 画面写真では背景は白。直前に押したボタンの波紋が欄の項目名の位置まで広がっていて、axe がそれを背景と数えていた。波紋（`.v-ripple__animation`）が消えるのを待ってから調べると出なくなった |
| 46 | NDL の1件に ISBN が2つあるとき、先頭がセット（全巻）の番号にならないか（2026-12-27、公開の仕様書 DC-NDL(RDF) ver.3.0 を読んだ。API は呼んでいない） | セットの番号は `SetISBN` という別の種類で、ISBN は繰り返し可・並び順の決まりはない。サーバーは `dcndl:ISBN` だけを読むので直さない。**未確認**：検索の返事（RSS）でも同じ区別になるか、セットの番号がふつうの ISBN で登録された本があるか（どちらも仕様に書かれていない） |
| 47 | S3Mock（コンテナ）に、Rails から保存して、PC から期限付き URL で読む（2026-12-27。#35） | Rails からは `http://s3:9090`、ブラウザからは `http://127.0.0.1:9091` で、住所が違う。期限付き URL はブラウザ向けの住所で作る接続を別に持てば読める。aws-sdk-s3 1.249 の保存・写す・消すはそのまま通る（S3Mock は署名を確かめないので、期限切れは本物の AWS で確かめる） |
| 48 | 途中で切れた画像を libvips で断る（2026-12-27。#35。libvips 8.16） | `thumbnail_buffer(…, fail_on: :truncated)` は、JPEG では通ってしまう。読み込みの側の指定 `option_string: "fail_on=truncated"` で断れる。PNG・WebP はどちらでも断れる |
| 49 | 色の範囲が広い写真（iPhone の Display P3）を縮めて WebP にする（2026-12-27。#35。libvips 8.16） | `keep: :none` で色の情報を消すと、値がそのまま sRGB として読まれて色がくすむ（オレンジの赤が 200 → 188）。`thumbnail_buffer` に `export_profile: "srgb"` を付けると、消す前に sRGB の値へ直る（`output_profile` という名前は 8.16 にはない）。色の情報がない画像・グレー・CMYK・透過・16ビットは、付けても結果が変わらない |
| 50 | 投稿が1万件あるときのタイムラインの速さ（N-12。2026-12-27。#37。テストの DB で、トランザクションの中に利用者50人・本100冊・投稿1万件を入れて取り消した。JSON にする所まで。HTTP は含まない） | 5回ずつの最大で、1ページ目 104ms（最初の1回を含む）・5,000件目からの続き 7ms・新しい投稿の数 3ms 以下・本のページの投稿 16ms。索引は `(created_at, id)` と `(book_id, created_at, id)` を新しい順に読む（`Backward index scan`。1ページ目は21行だけ読む）。**入れた直後は統計が古く、1ページ目だけ全件を読んだ**（約3ms。30秒ほど待って統計が作り直されると索引を使った） |
| 51 | request spec の1つの例で、同じ API を何回も呼ぶ（2026-12-27。#37） | Prosopite が、呼ぶたびの同じ SQL を N+1 と数えて失敗にする。くり返す所だけ `Prosopite.pause` で囲む |
| 52 | 投稿が1万件あるときの「フォロー中」の速さ（N-12。2026-12-27。#44。利用者200人・投稿1万件を入れた使い捨ての DB で、`ANALYZE TABLE` のあと。JSON にする所まで。HTTP は含まない） | 5回ずつの最大で、20人フォローは1ページ目 16ms（最初の1回を含む）・続き 4ms、199人（全員）フォローは1ページ目 17ms・続き 10ms、新しい投稿の数はどちらも 2ms 以下。`follows` から始めて、投稿は索引 `(user_id, created_at, id)` で読む。全員フォローでは、1万件を読んで並べ替えるので SQL は約13ms |
| 53 | 投稿が1万件・いいねが20万件のときのタイムラインの速さ（N-12。2026-12-27。#47。利用者200人・本100冊を入れた使い捨ての DB で、`ANALYZE TABLE` のあと。JSON にする所まで。HTTP は含まない） | 5回ずつの最大で、「すべて」の1ページ目 16ms（最初の1回を含む）・続き 5ms。20件分の数をまとめる SQL は 0.4ms、「自分がしたか」は 0.3ms で、どちらも `(post_id, user_id)` の索引だけで読めた |
| 54 | 投稿の画像を縮める（2026-12-27。#43。libvips 8.16） | WebP は1辺 16,383px まで。横 1600px だけで縮めると、とても縦長の画像（1000×20000 など）を保存できないので、縦の上限も渡す。`thumbnail_buffer` は、指定しなければ動く GIF の1コマ目だけを読む。途中で切れた PNG・GIF・JPEG は `fail_on=truncated` で断れた |
| 55 | S3 の代わりの返事（`stub_responses`）で、2回目の `copy_object` だけ失敗させる（2026-12-27。#43。aws-sdk-s3 1.249） | `[ {}, "NoSuchKey" ]` のように空の `{}` を混ぜると、SDK が返事を組み立てられずに `NoMethodError` になる。`[ client.stub_data(:copy_object), "NoSuchKey" ]` にする |
| 56 | 投稿1万件・コメント約10万件（1つの投稿に2,000件）・コメントのいいね4万件のときの速さ（N-12。2026-12-27。#51。利用者200人を入れた使い捨ての DB で、`ANALYZE TABLE` のあと。JSON にする所まで。HTTP は含まない） | 5回ずつの最大で、コメントの1ページ目（50件）22ms（最初の1回を含む）・500件目からの続き 9ms・返信501件の1ページ目 11ms、「すべて」の1ページ目（コメントの数を含む）12ms |
| 57 | アイコンを正方形に切り取る・とても細長い画像（2026-12-27。libvips 8.16.0。メモリー 2GB に絞ったコンテナの Rails に、本当に送った） | `thumbnail_buffer` に `crop` を付けるときは、`size: :down` を外さない。外すと 60000×3 の画像を切る前に何万倍にも広げて、メモリーを使い切る。`:down` で切ってから、足りないときだけ広げる形なら、60000×3・1×65000・8000×7500 は 1秒以内。**別に、10,000,000×6（約 170KB・6,000万画素ちょうど）の PNG は、画素の数の確かめを通って Rails が止まった**（表紙と投稿の画像も同じ）。1辺の上限 65,535px を足した。上限ぎりぎりの 65535×915 の 16bit の PNG は、4コアの箱で最大約1.6〜1.8GB を使う（libvips の同時に使う数が1なら約600MB）。**1枚ずつなら足りても、同時や続けてでは足りなかった**（下の #59） |
| 58 | 1人が投稿1万件を持つときの、プロフィールの「投稿」の速さ（N-12。2026-12-27。利用者200人・投稿2万件を入れた使い捨ての DB で、`ANALYZE TABLE` のあと。HTTP を含む） | 5回ずつの最大で、1ページ目 56ms・5,000件目からの続き 68ms。索引は `(user_id, created_at, id)` を新しい順に読む。20人全員にアイコンがある「すべて」の1ページ目は 62ms |
| 59 | 上限ぎりぎりの画像（65535×915 の 16bit の PNG。約470KB）を、同時・続けて送る（2026-12-27。セキュリティの確認の指摘。本番に近い形＝jemalloc・1 CPU・2GB の Rails） | 直す前は、同時に2枚でも、1枚ずつ続けて送っても Rails が OOM で止まった。Ruby が GC するまで、libvips のメモリーが残るため。縮めるのをプロセス全体で1枚ずつにし（Mutex）、終わるたびに `GC.start`、`Vips.concurrency_set(1)` にすると、6枚同時×5回・1枚ずつ20回がすべて通り、最大約1.1GB・終わったあと約250MB。**jemalloc なしでは、同じ直しでも同時に送り続けると 2GB を超えた**（本番の Dockerfile の jemalloc を外さない。開発のコンテナには jemalloc がないが、メモリーの上限もない） |
| 60 | 利用者1万人・フォロー20万件のときのユーザー検索の速さ（N-12。2026-12-27。#60。一番多い人はフォロワー約8,500人。使い捨ての DB で `ANALYZE TABLE` のあと。JSON にする所まで。HTTP は含まない） | 5回ずつの最大で、全員に当たる言葉の1ページ目 31ms・5,000件目からの続き 31ms、2,000人に当たる言葉 10ms、1人に当たる言葉 4ms、当たらない言葉 3ms。索引は足していない。フォロワーの数は、当たった人の分だけその場で数える |
| 61 | 同じハッシュタグを同時に記録する（2026-12-27。#62 の計画の試験。MySQL 8.4.13・Rails 8.1.4.1） | `upsert_all`（あれば直す・なければ作る）は、8人が同時に1,200回投稿すると45回デッドロックした。`insert_all`（重なりは飛ばす）→ 名前の順に `FOR UPDATE` で読む → `update_all` にすると、2,400回のうち1回。やり直しの仕組みは入れない。ロックを外すと、ほかの人が同時に作った行が見えず、記録が1件になる（`hashtag_recorder_concurrency_spec.rb` が見つける） |
| 62 | ハッシュタグの決まりを Ruby と JavaScript でそろえる（2026-12-27。#62 の計画の試験。Ruby 4.0.10・Node.js 22） | どちらも Unicode 17 で、全部の文字の「使える文字か・そろえた形・名前になるか」が同じだった。`toLowerCase()` を言葉ごとにかけると、最後の `Σ` が `ς` になり Ruby と違うので、画面では1文字ずつかける |
| 63 | 投稿2万件・ハッシュタグ1万件・記録3万件のときの速さ（N-12。2026-12-27。#62。利用者200人を入れた使い捨ての DB で、`ANALYZE TABLE` のあと。一覧は JSON にする所まで。HTTP は含まない） | 5回ずつの最大で、1万件に付いたハッシュタグの1ページ目 29ms（最初の1回を含む）・5,000件目からの続き 8ms、3件だけのもの 31ms（同じく）、1万件に当たる言葉の検索 6ms・当たらない言葉 3ms。大きいハッシュタグは `(created_at, id)` を新しい順に、小さいものは `(hashtag_id, post_id)` から読む |
| 64 | 別々のイベントへの同時の申し込み（2026-12-27。#66。MySQL 8.4.13・Rails 8.1.4.1） | 初期の REPEATABLE READ では、申し込みがまだないイベントをロック付きで読むと行と行のすき間までロックし、別々のイベントへの同時の申し込みがデッドロックになる。`transaction(isolation: :read_committed)` にすると起きない。`isolation:` は、ほかのトランザクションの中からは指定できない（テストの共通のトランザクションの中なら呼べる） |
| 65 | 投稿1万件（うちイベント2,000件）・1つのイベントに30人の申し込み（計6万件）のときのタイムラインの速さ（N-12。2026-12-27。#66。利用者200人を入れた使い捨ての DB で、`ANALYZE TABLE` のあと。JSON にする所まで。HTTP は含まない） | 見る人がキャンセル待ちの最後にいる形で、5回ずつの最大で「すべて」の1ページ目 44ms（最初の1回を含む。2回目からは 8ms 以下）・5,000件目からの続き 10ms。人数とキャンセル待ちの順番の SQL は、どちらも 1ms 以下 |
| 66 | グループ1万件・メンバー10万行（うち1つのグループに5,000行）のときの速さ（N-12。2026-12-27。#70。使い捨ての DB で `ANALYZE TABLE` のあと。API を Rails の中で呼んで測った。ネットワークは含まない） | 5回ずつの最大で、「探す」52ms（言葉なしの1ページ目。最初の1回を含む。中央値 9ms）・言葉が当たらないとき 23ms・「参加中」14ms・4,000人のメンバーの一覧 13ms・承認待ち1,000人の一覧 44ms（中央値 16ms） |
| 67 | 同時に画像付きの投稿をする（2026-12-28。#81。MySQL 8.4.13） | `post_media` を `post_id` で消すと、行がなくても索引のすき間をロックし、そのあとの追加が互いを待つ。直す前のコード（`4041ffc`）では、別々の2人が同時に30回投稿して、60件中29件が `ActiveRecord::Deadlocked`（画像なしは0件）。直し方は、使い捨ての DB で表と処理を写した簡単な形で比べた（4スレッド・50回＝200件ずつのうちの失敗の数）。今のまま：作る（1枚・4枚）150・直す（画像なし→2枚）150・直す（隣どうしの投稿。2枚→2枚と1枚→4枚）0・直す2つ＋作る2つ100。**ロックなしで id を読み、あるときだけ id を指して消す：すべて0**。READ COMMITTED にする：すべて0（ふつうの投稿の編集は分離レベルを変えない決まりとぶつかるので、使わない）。`Deadlocked` を受けてやり直す形にもしない（原因が残り、画像の写しや消す予約と絡む） |
| 68 | ロックのあとの確かめ直しとクエリキャッシュ（2026-12-28。#86。Rails 8.1.4.1） | 要求の間は、同じ SELECT に前の結果が返る。別の接続の退会は見えないので、ロックのあとの確かめ直しは `uncached` で囲む（外すと `group_cache_recheck_concurrency_spec.rb` が落ちる） |
| 69 | Marcel 1.2.1 が MP4 をどう見分けるか（2026-12-30。#116。ファイルの頭の部分だけを作って調べた） | `major_brand` が `mp41`・`mp42`・`isom`・`M4V ` は `video/mp4`、`avc1`・`iso5`・`iso6`・`MSNV` は `video/quicktime`。正しい MP4 を断ってしまうので、動画は ffprobe の `major_brand` で見分ける（`qt`・`3g` で始まるものを断る） |
| 70 | 画面から S3 へ直接送る URL の署名（2026-12-30。#116。aws-sdk-s3 1.249.0） | 指定しないと署名に入るヘッダーは `content-type;host` だけ。`whitelist_headers: [ "content-length" ]` を付けると `content-length` も入る。S3Mock は確かめないが、本物の S3 は、違う大きさ・種類と期限切れをどれも 403 で断った（版1.33。[infrastructure.md](infrastructure.md) 12.1） |
| 71 | 約100MB の動画を、開発の S3Mock へ送ってから `PostVideo.store` を流す（2026-12-30。#116。102,911,816 バイト・1920×1080・30fps・130秒・H.264＋AAC・位置情報と題名つき。開発の PC〈コンテナの CPU は16〉。DB は使わない） | PC の `curl` の PUT は 1.6秒。`store` は3回で 1.97秒・1.41秒・1.27秒（1回目の内訳：S3 から落とす 0.81・ffprobe 0.10・ffmpeg 0.32・S3 へ置く 0.70秒）。置いたファイルに位置情報と題名はなく、映像・音・長さは同じ。本番の 1 vCPU・2GB と本物の S3 では、約100.4MB の動画の `POST /api/posts` の全体が 3,051ms（1回。`store` だけの時間は測っていない。版1.33。[infrastructure.md](infrastructure.md) 12.1） |
| 72 | 画面（`http://localhost:5175`）から S3Mock 5.2.3 へ直接送るときの CORS（2026-12-30。#116。`curl` で `Origin` を付けた） | 事前の問い合わせ（`OPTIONS`）は 200 で、`Access-Control-Allow-Origin: http://localhost:5175`・`PUT`・`content-type` を許可。`PUT` の返事は `Access-Control-Allow-Origin: *`。設定は足していない。本物の S3 は CORS の設定を Terraform で入れ、ブラウザからの動画の送信が通った（版1.33） |
| 73 | 記事の画像を、開発の S3Mock で本当に写す（2026-12-30。#120。`rails runner`。DB は使わない） | 一時置き場に置いた画像2枚が `articles/{年}/{月}/` へ写り、バイト列は同じ。ない元を写すと、`NoSuchKey` がその欄の 422「画像・動画が見つかりません。選び直してください」になる。置いた4件はすべて消した。本物の S3 でも、タスクロールで `articles/` に写す・消すができた（小さなテスト用のファイル。版1.33）。**未確認**：本番で記事の画像を公開すること |
| 74 | 投稿1万200件（うち記事200件。どれも本文10,000文字・画像11枚、`blocks` の JSON は約33KB）のときの速さ（N-12。2026-12-30。#120。利用者50人。テストの DB に入れて `ANALYZE TABLE` のあと測り、消した。API を Rails の中で呼んだ。ネットワークは含まない） | 読み込みの1回を除いた5回で、プロフィールの「記事」20件は中央値 37ms・最大 66ms（SQL 12本）、「すべて」の1ページ目（20件とも記事）は 41ms・58ms（13本）、記事の詳細は 29ms・52ms（14本。返事は約38KB）。一覧は `articles` の必要な列だけを `post_id` の索引で20行読み、`blocks` は読まない。詳細は1行を索引で読む |
| 75 | 結合する記号を長くつなげた言葉の NFKC（2026-12-30。#120。Ruby 4.0.10） | `a`＋結合する記号9,990個で 9〜40ms、280文字なら 1ms 未満。試した3通りの並びでは、心配したほど遅くならなかった。長すぎる言葉をそろえない守り（[hashtag.md](features/hashtag.md) 3章）は残す（テストは「そろえる処理を呼ばない」ことで確かめる） |
| 76 | 記事の返事を仕様書に載せる（2026-12-30。#120。rspec-openapi） | 仕様書の形は、テストの返事の例から作る。記事の `article` の中身が載るのは、記事の公開・編集・詳細・プロフィールの「記事」で、記事の例がない返事（タイムラインなどの一覧、ふつうの投稿の作成・編集）の `article` は `null` の型になる。形が混ざる `blocks` があっても、2回続けて同じ YAML ができた |
| 77 | 下書きの20件の上限と分離レベル（2026-12-31。#124。19件のときに2つ同時に作るテスト） | `ArticleDraftSaver` の `READ COMMITTED` を外すと赤になる（2つとも作成が通り、21件目ができる）。グループありは5回中5回で、ロックの前にメンバーかを読んだ時点の古い写しで数えるため。グループなしは5回中1回（2回流して、どちらも1回目だけ）で、**その理由は未確認**（`users` のロックが先なので、古い写しにはならない見込みだった）。分離レベルを変えるのは必要 |
| 78 | 下書きからの公開で、下書きを先にロックする形にしたときの、本人の退会との重なり（2026-12-31。#124） | 同時のテストを3回（合わせて15回）流しても赤にならなかった。公開が下書きのロックのすぐあとに投稿を足し終えるためと考えられる（未確認）。**このテストは、ロックの順の誤りを必ず見つけるものではない**。順は [database-design.md](database-design.md) 6.1 の12 に書いて守る |
| 79 | 下書きや記事の公開の途中で、本人の退会が終わる（2026-12-31。#124。使い捨てのテスト） | 投稿を足すときに `ActiveRecord::InvalidForeignKey` になる。`ArticleCreator` が本人がいないことを確かめて 401 `UNAUTHENTICATED` にする。投稿は残らない |
| 80 | 下書きの API の速さ（N-12。2026-12-31。#124。テストの DB。本人の下書き20件と、ほかの利用者200人の下書き4,000件。API を Rails の中で呼んだ。ネットワークと S3 の写しは含まない。約10,000文字・ブロック100個・画像11枚の下書き） | 読み込みの1回を除いた10回で、一覧20件は中央値 23ms・最大 40ms（SQL 2本。返事は約14KB）、保存は 39ms・55ms（7本）、下書きからの公開は 72ms・130ms（25本。トランザクションの文を含めて27本）。`EXPLAIN` は、一覧・20件の数・退会のロックが `(user_id, updated_at)`、保存・公開のロックが主キー、グループで探すときが `group_id` の索引を使う |
| 81 | 下書きと記事の画像の写しを、開発の S3Mock で本当に行う（2026-12-31。#124。`rails runner`。DB は使わない） | 一時置き場 → `drafts/{利用者 ID}/` → `articles/{年}/{月}/` の順に写り、3つとも別のキーで残った。置いた3件はすべて消した。本物の S3 でも、タスクロールで `drafts/` に写す・消すができた（小さなテスト用のファイル。版1.33）。**未確認**：本番で下書きの画像を保存すること |
| 83 | 画面（`http://localhost:5175`）からブラウザで、S3Mock 5.2.3 へ動画を直接 `PUT` し、投稿して再生する（2026-12-31。#129。Chrome 159・E2E 用の Rails） | 事前の問い合わせも含めて通り、投稿した動画は再生・早送り・全画面ができた（H.264＋AAC）。VP9 の動画を `.mp4` に入れたものは、画面の確かめ（種類・大きさ・長さ）を通り、サーバーが 422「MP4 の動画を選んでください」で断る。本番でも、本物の S3 への送信（CORS）が通り、CSP の違反は0件だった（版1.33）。**未確認**：本番での再生・早送り、iPhone の Safari |
| 84 | 約100MB の動画を、画面から送って投稿する（2026-12-31。#129。102,913,837 バイト・1920×1080・30fps・130秒・H.264＋AAC。開発の PC・Chrome 159・S3Mock。通信は絞らない。1回） | 選んでから「動画の準備ができました」まで 3.7秒（うち `PUT` は 2.7秒。％は 0 → 100 と途中の値が出た）。「投稿する」（`POST /api/posts`。サーバーの確かめと詰め直しを含む）は 2.1秒。本番では、ブラウザの操作全体で10秒ちょっと（手で計った目安）、うち `POST /api/posts` は 3,051ms（版1.33。[infrastructure.md](infrastructure.md) 12.1）。**未計測**：回線の遅い人 |

### AWS の構成（Terraform）で確かめたこと（2026-12-31・#130）

| # | 試したこと | 結果 |
|---|---|---|
| 82 | 手元の MySQL のコンテナに、trilogy の TLS の指定を変えてつなぐ（#130 の計画のとき） | ①何も書かないと**暗号化されない** ②暗号化を必須にすると **TLSv1.3** ③知らない証明書は**断る**。本番に書く指定は [infrastructure.md](infrastructure.md) 7.3（`ssl_mode` は文字で受け取れる）。正しい証明書は通ること・名前が違う相手は断ることは、下の #85 で確かめた。本物の RDS にも TLSv1.3 でつながった（版1.33） |

### 本番の公開前の準備で確かめたこと（2026-12-31・#136）

| # | 試したこと | 結果 |
|---|---|---|
| 85 | 本番のイメージ（`backend/Dockerfile`）を、TLS 必須（`--require-secure-transport=ON`）の使い捨ての `mysql:8.4.13` につなぐ。自作の CA と、SAN が MySQL のコンテナの名前だけのサーバー証明書。CA は `rds-global-bundle.pem` の場所に重ねた | `db:prepare` が通り DB が3つでき、`primary`・`cache`・`queue` の3接続とも `ssl_mode: verify_identity`・**TLSv1.3**。CA を重ねない（本物の RDS 用の束のまま）と `certificate verify failed` で断る。別の名前（ネットワークの別名）でも同じ文で断る（同じ相手でも `verify_ca` ならつながり、`openssl s_client` の理由は `hostname mismatch`。名前が理由）。暗号化なし（`SSL_DISABLED`）は MySQL がエラー 3159 で断る。`TRUST_CLOUDFRONT=1` のログに `CloudFront-Viewer-Address` の IPv4・IPv6 の住所が付く。本物の RDS にもつながり、AWS の上のログに IPv6 の接続元が付いた（版1.33。[infrastructure.md](infrastructure.md) 12.1）。**未確認**：AWS の上での IPv4 |

### 重い処理の順番待ちとハッシュタグの上限で確かめたこと（2026-12-31・#138）

| # | 試したこと | 結果 |
|---|---|---|
| 86 | 画像・動画の順番待ちに、時間の上限を付ける（Ruby 4.0.10） | `Thread::Mutex#lock` は時間を指定して待てない（引数がない）。`Thread::SizedQueue.new(1)` の `push(true, timeout: 秒)` は、時間切れで `nil` を返すので、これで鍵を作った（`HeavyMedia::Lock`。[detailed-design.md](detailed-design.md) 2.8）。`wait: 0` はすぐ、0.2秒の指定は0.2秒で 429 になり、鍵を持つスレッドを強制終了したあとも、例外のあとも、鍵は残らない |
| 87 | `HashtagRecorder.call` だけの時間（テストの DB。開発の PC。違う1文字の名前。毎回トランザクションを戻す。SQL のログは止める。各5回の**最大**。確定の時間は含まない） | 93個：全部新しい名前 133.0ms（1回目だけ。あとの4回は13〜17ms）・全部もうある名前 28.4ms。100個：17.8ms・11.9ms。3,333個（10,000文字。上限を付ける前の最大）：635.2ms（あとの4回は378〜414ms）・268.3ms。記事は100個までにした（[hashtag.md](features/hashtag.md) 3章）。**未計測**：本番の 1 vCPU・2GB と RDS |

### お知らせの時計で確かめたこと（2026-12-31・#143）

| # | 試したこと | 結果 |
|---|---|---|
| 88 | 画面の下のお知らせ（`v-snackbar`。Vuetify 4.4.2）を、出ている間に次の文に替える | 5秒の時計は、表示の「出た・消えた」が変わったときだけ始まる。文だけ替えると、前の時計のまま早く消える。出した回数を `:key` にして部品を作り直すと、出すたびに5秒になる（偽の時計を使う部品ごとのテストで確かめた。文を `:key` にすると、同じ文が続いたときに変わらない） |

### 6つのブラウザの E2E で確かめたこと（2027-01-01・#145）

流し方と飛ばす決まりは [detailed-design.md](detailed-design.md) 8.3。Playwright 1.66・この PC（Windows 11）で、やり直し（retries）は0。

| # | 試したこと | 結果 |
|---|---|---|
| 89 | Windows の試験用 WebKit（`webkit`・`mobile-safari`）で動画を読む | HTTP の動画は読めるが、**手元の `blob:`・`data:` の動画は読めない**。`canPlayType` は `probably` を返すので当てにできない。実際に `<video>` で読ませて調べる `canPlayVideo` で飛ばす。`chromium`・`msedge`・`mobile-chrome`・`firefox` は H.264 を読めた。**未確認**：本物の iPhone の Safari |
| 90 | Safari の形で、ボタンをマウスで押したあとのフォーカス | ボタンに移らない（押す前の所のまま）。フォーカスの戻り先を確かめるテストは、キーボード（`press('Enter')`）で開く。Vuetify のダイアログをキーボードで操作するときは、先に `.v-overlay__content` にフォーカスが入るのを待つ（開き終わる前に矢印を押すと、「閉じる」へ移る） |
| 91 | Firefox の Playwright で、キャッシュの再確認の返事を読む | 304 のまま見せる（Chrome と WebKit は 200 に見せる）。返事の状態が 200 かを見るテストが落ちるので、`firefox` だけ試験用ブラウザの HTTP キャッシュを切る |
| 92 | Firefox で、マウスでフォーカスしたボタンにキーを押す | `:focus-visible` が付かない。キーボードの枠を確かめるテストは、Firefox だけ Shift+Tab → Tab で入り直す |
| 93 | スマホの幅で、引き出しのメニューがある画面 | メニューを開くだけで API を読む。閉じた（画面の外の）引き出しには、前に開いたときのアイコンが残る。要求の数やアイコンの枚数を確かめるテストは、開いて読み終わってから数える |
| 94 | 確認の「投稿する」の誤タップ防止（約0.4秒。[screen-design.md](screen-design.md) 5.28）を、`mobile-safari` の形で実際に押す | 押せない間にボタンの位置を押しても、当たるのはカードの余白で、送信は0件・確認は開いたまま。時間を止めて調べるとき、`page.clock.pauseAt` は `requestAnimationFrame` も止めるので、Vue の開く動きが終わらない（`clock.runFor` で少しずつ進める） |
| 95 | Windows の試験用 WebKit が、テストの途中で落ちる | `Page crashed` が2件出た（Windows のイベントログに `WebKitWebProcess.exe` のヒープの破損が1件）。流し直すと7件とも成功。**原因は特定していない**。起きたらイベントログでアプリが原因かを切り分ける |
| 96 | 6つのブラウザの件数と時間（`scenarios` 104件＋`quality` 168件。成功・失敗・飛ばし） | `chromium` 272・0・0（約59分）／`msedge` 270・0・2（約61分）／`mobile-chrome` 270・0・2（約57分）／`firefox` 269・0・3（約66分。テストを直したあとの `scenarios`）／`webkit` 249・2・21（約68分）／`mobile-safari` 249・2・21（約68分）。`webkit`・`mobile-safari` の失敗は直して、対象だけを流し直して成功（全件は流し直していない）。`webkit`・`mobile-safari`・`firefox` は、#94 の誤タップ防止を入れる前の数で、入れたあとは `group-posts`・`event-copy` の7件だけを流した |

### 本番の AWS で確かめたこと（2027-01-01・#155）

結果の数字は [infrastructure.md](infrastructure.md) 12.1 にまとめた。ここには、次に役立つ気づきだけを書く。

| # | 試したこと | 結果 |
|---|---|---|
| 97 | 本番のログを `Error\|FATAL` で探す | 想定どおりのエラー（401・422）も `rescue_from handled ApiError` などの行で当たるので、0件にはならない。**`rescue_from handled` を丸ごと除くのは誤り**：このアプリは `StandardError` も `rescue_from` で受けるので、本物の不具合（500）も同じ形の行になる。想定したクラスの名前だけを除く（[デプロイの手順](deployment.md) 4章） |
| 98 | `.` の付いた、ないファイルの URL を CloudFront で開く | S3 の `AccessDenied`（403）になる。`.` があると画面の URL とみなさず、`/index.html` に書き換えないため。404 ではないのは、画面用の S3 の一覧を見る権限を CloudFront に渡していないためで、不具合ではない |

---

## 7. 環境構築でやること（この文書から出る作業）

環境構築は3つのイシュー・PR に分けて進める（ユーザーの決定。CI はそれぞれに付ける）：**① サーバー（手順 1・3・4・6 のサーバーの分。#21・済み）** → **② 画面（手順 2・5・6 の画面の分。#23・済み）** → **③ E2E・仕様書の差分の CI・Swagger UI・main の保護に必須のチェック・スキル（手順 6・7 の残り。#25・済み）**。

1. **（済み・#21）いちばん先に** ルートに `.gitattributes`（`* text=auto eol=lf`）を置く。この PC の Git は改行を CRLF に変える設定なので、置かないと `backend/bin/rails` などが CRLF になり、Linux のコンテナで動かなくなる（コミットのときに「LF will be replaced by CRLF」と出た）
2. **（済み・#23）** fnm に Node.js 26 を入れる
3. **（済み・#21）** ルートに `compose.yaml`（`db`：MySQL 8.4.13・`s3`：S3Mock 5.2.3・`backend`：Rails）を作る。DB のパスワードは Windows のユーザー環境変数 `HONTOMO_DATABASE_PASSWORD`（本番の `database.yml` が読む名前と同じ）から読む。Swagger UI（9092）は ③（#25）で足した
4. **（済み・#21）** `backend/` をコンテナの中で `rails new backend --name hontomo --api -d trilogy --skip-active-storage --skip-action-cable --skip-kamal` で作り（Active Storage は DB 設計で使わないと決めた。Action Cable を外すと Solid Cable も入らない）、`Dockerfile.dev` を足す。RSpec などの部品を入れる
   - **`--name hontomo`** を付ける。付けないとアプリの名前がフォルダの名前 `backend` になり、DB の名前が `backend_production`・パスワードの環境変数が `BACKEND_DATABASE_PASSWORD` になる（[infrastructure.md](infrastructure.md) 7.1・12章 #9）
   - **`--skip-bundle` は付けない**。付けると Solid Cache・Solid Queue の準備が作られない（infrastructure.md 12章 #8）
   - 本番用の `Dockerfile` を直す：Thruster をやめて最後の行を引数なしの `./bin/rails server` に、`EXPOSE 3000`、`ffmpeg`（ffprobe）と RDS の CA 証明書を足す（infrastructure.md 4章）。**実際には、`libssl-dev`・`libvips` も要り、証明書のフォルダは先に `RUN mkdir` で作る**（6章 #9・#10・#13）
   - **作り方の工夫（#21）**：`rails new` は中で `git init` をするので、スクラッチパッドで作ってから `backend/` に写した（`.git`・`.github`・`test/`・`bin/thrust`・`config/master.key`・`config/credentials.yml.enc` は写さない。秘密は環境変数で渡し、credentials は使わない）。この PC の Git は実行の権限（x）を覚えないので、`git update-index --chmod=+x backend/bin/*` で 100755 にした
   - `bin/ci`（RuboCop・bundler-audit・Brakeman・テスト）のテストは、minitest の `bin/rails test` から `bundle exec rspec` に替えた。開発では `docker compose exec backend bin/ci` でまとめて流せる
5. **（済み・#23）** `frontend/` を create-vue で作り、Vuetify・axios を足す。Vite のポートを 5175 に、proxy を Rails の 3001 にする
   - **作り方の工夫（#23）**：スクラッチパッドで作ってから `frontend/` に写した（ひな形の `.gitattributes`・`README.md`・`favicon.ico`・見本の `stores/`・`__tests__/` は写さない）。TypeScript は `~6.0.3` に固定
6. **（済み・#21・#23・#25・#29）CI（GitHub Actions）を作り、main の保護に必須のチェックを足す**（最初の機能〈認証〉の前。N-43）。**サーバーの CI は済み（#21。`.github/workflows/ci-backend.yml`。ジョブの名前は `backend`）**。**画面の CI も済み（#23。`.github/workflows/ci-frontend.yml`。ジョブの名前は `frontend`）**。**必須のチェック（`backend`・`frontend`）と仕様書の作り直し忘れの確認は ③（#25）で足し、E2E の CI（`.github/workflows/ci-e2e.yml`。ジョブの名前は `e2e`）と必須のチェック `e2e` は #29 で追加済み**（必須チェックは `backend`・`frontend`・`e2e` の3つ）
7. **（済み・#25・#29）** `e2e/` に Playwright を入れ（#25）、認証の画面〈A-01〜A-04〉の実装時に E2E の CI（`.github/workflows/ci-e2e.yml`）を追加済み（#29。[detailed-design.md](detailed-design.md) 8.3）

---

## 8. この文書で新しく決めたこと（Claude の案。2026-12-20 にユーザーが確認し、すべて確定）

1. **MySQL は 8.4.13**（ユーザーの「AWS で使える版」は 8.4.13・9.7.4 のどちらも満たす。DB 設計の動きを確かめたのが 8.4.13 で、情報も多いので 8.4.13 を案にする。9.7.4 にするなら、DB 設計の確認をやり直す）
2. 版は 2026-12-20 の最新の安定版。試験版（Ruby 4.1 preview・Vue 3.6 RC・tsgo）は使わない
3. **TypeScript は 6.0.3**（7 は vue-tsc が動かない。6章 #1）。vue-tsc が 7 に対応したら上げるかを考える
4. **Node.js は 26**（今の LTS）。SNS アプリの 24 ではなく新しい LTS にする
5. ポート：画面 **5175**・Rails **3001**・MySQL **3310**・S3Mock **9091**（2章）
6. 画面と API は同じオリジンで呼ぶ（開発は Vite の proxy、本番は CloudFront）。CORS の設定は入れない
7. Rails のイメージは開発用（`Dockerfile.dev`）と本番用（Rails が作る `Dockerfile`）を分ける
8. 状態管理は **Pinia**、ルーターは **Vue Router**（どちらも Vue 公式）
9. 通信は **axios**（CSRF のヘッダーを自動で付けられる）
10. アイコンは **@mdi/js**（使うものだけ入る SVG）
11. 画面のコードのチェックは create-vue の設定のまま（ESLint＋oxlint＋Prettier）。環境構築で、`v-html` の禁止（`vue/no-v-html`）と、直さずに調べる `check:*` を足した（版1.4）
12. MySQL につなぐ部品は **trilogy**（Rails 8.1 の選択肢。C の部品が要らない）
13. JSON を作るのは **Alba**（返す項目をクラスに書く）
14. JWT は **ruby-jwt**（HS256。鍵は32バイト以上）
15. ログインの失敗の回数は **Rails のキャッシュで自分で数える**（`rate_limit` は成功も数えるので使わない。本番は Solid Cache。4.3）
16. 決まった時刻の仕事は **Solid Queue**。動かす場所はインフラ構成で決める（5章）→ Puma の中に決定（版1.1）
17. 本番の RDS の中に DB を3つ（アプリ・キャッシュ・仕事の列）。Solid Cable は使わない（3.3）
18. 画像は **image_processing＋ruby-vips（libvips）**、種類の見分けは **Marcel**、動画の長さ・形式は **ffprobe**
19. 外部の API は **Faraday**、XML は **Nokogiri**、テストのにせものの答えは **WebMock**
20. サーバーのテストの道具：**RSpec＋FactoryBot**、N+1 を見つける **Prosopite**、カバレッジは **SimpleCov**（目標の数字は決めない）
21. API の仕様書は **rspec-openapi**（テストから作る）。見せ方は詳細設計で決める（→ 開発の Swagger UI のコンテナ。[detailed-design.md](detailed-design.md) 8.2）
22. サーバーのコードとセキュリティのチェックは Rails が入れるもののまま（RuboCop omakase・Brakeman・bundler-audit）
23. 開発の S3 の代わりは **S3Mock 5.2.3**（SNS アプリと同じ）
24. CI のサーバーのテストは、`ruby/setup-ruby` ＋ MySQL のサービスのコンテナで流す（Docker の compose は使わない）
25. 日時は、API は UTC（ISO 8601）で返し、画面で日本時間にして見せる（ブラウザの `Intl.DateTimeFormat`。日付の道具は入れない）
26. 文字数は、画面は `[...本文].length`、Rails は `String#length`（どちらもコードポイントで数える。MySQL の `varchar` と同じ。[post.md](features/post.md) 3.1）

---

## 9. 確認元（すべて 2026-12-20）

| もの | 確認したところ |
|---|---|
| Ruby | ruby-lang.org の元データ（GitHub `ruby/www.ruby-lang.org` の `_data/releases.yml`・`branches.yml`。4.0.10・4.1 は preview）、Docker Hub の `ruby` のタグ（`4.0.10-slim`） |
| Rails・gem | RubyGems の API（`/api/v1/versions/<gem>/latest.json`）。Rails 8.1.4.1 は Ruby 3.2 以上 |
| Rails の CSRF の仕組み | GitHub `rails/rails` の `v8.1.4.1` のタグの `actionpack/lib/action_controller/metal/request_forgery_protection.rb` |
| Solid Queue・Solid Cache の表 | GitHub `rails/solid_queue`・`rails/solid_cache` のインストールのひな形（`queue_schema.rb`・`cache_schema.rb`） |
| Node.js | nodejs.org の `dist/index.json`（26.15.1 が LTS「Lithium」）と、GitHub `nodejs/Release` の `schedule.json`（26 の LTS は 2026-10-28 から） |
| 画面のライブラリ | `npm view <パッケージ> version`・`peerDependencies`（対応する版の範囲） |
| MySQL | `aws rds describe-db-engine-versions`・`describe-orderable-db-instance-options`（ap-southeast-2）、Docker Hub の `mysql` のタグ、AWS の発表（9.7 の LTS は 2026年11月に RDS で使えるようになった） |
| S3Mock | Docker Hub の `adobe/s3mock` のタグ |
| GitHub Actions の部品 | `gh api repos/<部品>/releases/latest` |
| Rails の Windows での勧め | Rails の公式ガイド（Windows では WSL を勧めている。このアプリはコンテナで動かすので WSL も PC の Ruby も使わない） |

実際に使っている版の正は、`backend/Gemfile.lock`・`frontend/package.json`・`e2e/package.json` と各 `package-lock.json`・`compose.yaml`・`.github/workflows/*.yml`。この表は人が読むための一覧なので、版を上げたらここも直す。

## 10. 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| 0.1 | 2026-12-20 | たたき台を作成。ユーザーの決定：Ruby・Rails はコンテナ・画面は PC の Node・MySQL は AWS で使える版・Vuetify 4・RSpec。組み合わせを使い捨てのひな形で確かめ、TypeScript 7 では vue-tsc が動かないので 6.0.3 にした（#13） |
| 0.2 | 2026-12-20 | サーバーの部品もコンテナで入れて RSpec を流し、Vitest で Vuetify を描いて確かめた（6章 #6〜#8）。CSRF は Rails の仕組み（`store: :cookie`。ユーザーの決定）にした。MySQL 8.4.13 を Claude の案として 8章に移した。Marcel は Rails が決める 1.2.1、JWT の鍵は32バイト以上、開発・テストのキャッシュ（4.3）、`.gitattributes` を最初に置く手順・`rails new` の指定（7章）を足した（#13） |
| 1.0 | 2026-12-20 | ユーザーの確認を受けて確定。8章の26項目はすべて案のとおり（MySQL は 8.4.13）。要件定義書・authentication.md・screen-design.md・database-design.md もこの文書に合わせた（#13） |
| 1.1 | 2026-12-20 | インフラ構成（infrastructure.md）で決まったことを反映：Thruster は本番でも使わない・Solid Queue は Puma の中（どちらもユーザーの決定）・Terraform 1.17.3／aws プロバイダー 6.75.0・接続元の IP は `CloudFront-Viewer-Address`・DB 3つは `db:prepare` で作る。7章の手順 4 に `--name hontomo`・`--skip-bundle` を付けないこと・本番の Dockerfile の直しを足した（#15） |
| 1.2 | 2026-12-20 | 詳細設計（[detailed-design.md](detailed-design.md)）の反映。4.2 に「`store: :cookie` だけでは API だけの形で確かめが動かない」ことと補う形を、4.3・5章・7章・8章 #21 の持ち越しに決まった所を書いた。openBD をやめた（#17） |
| 1.3 | 2026-12-21 | サーバーの環境構築（#21）で分かったことを反映：6章に #9〜#16（`libssl-dev`・libvips・ruby-vips は自分で足す・Nokogiri を先に読む・RDS の証明書の権限・`BUNDLE_WITHOUT`・CI の赤と緑）、3.2 の注意（image_processing・Nokogiri）、Prosopite 2.6.1、7章に環境構築を3つに分けることと済んだ手順 |
| 1.4 | 2026-12-26 | 画面の環境構築（#23）で分かったことを反映：3.1 の版を入った版に直す（vue-tsc 3.4.5・Vite 8.4.6・Vue Router 5.7.7・Vuetify 4.4.2・axios 1.23.0・oxlint 1.97.0・Prettier 3.10.2）、6章に #17〜#23、7章の済んだ手順、`vue/no-v-html` と `check:*`（8章 #11） |
| 1.5 | 2026-12-26 | E2E・仕様書の環境構築（#25）で分かったことを反映：6章に #24〜#30、SimpleCov 1.4.0、`e2e/` の TypeScript 6.0.3、E2E は `vite preview`、7章の手順を済みにした |
| 1.6 | 2026-12-26 | 認証の実装（#27）の反映：JWT の鍵の環境変数 `HONTOMO_JWT_SECRET`（4.1）、6章に #31〜#33（trilogy の文字コード・Solid Cache の回数・`rescue_from` のログ） |
| 1.7 | 2026-12-26 | 認証の画面と E2E（#29）の反映：E2E 用の Rails（ポート 3011・DB `hontomo_e2e`）、6章に #34〜#38 |
| 1.8 | 2026-12-26 | 本の検索の実装（#31）で NDL サーチを実際に呼んだ結果を反映：6章に #39〜#43（#43：著者の検索をやめる決定） |
| 1.9 | 2026-12-27 | 本・本棚の画面（#33）で分かったことを反映：6章に #44〜#46 |
| 1.10 | 2026-12-27 | 本の表紙の実装（#35）で分かったことを反映：6章に #47〜#49 |
| 1.11 | 2026-12-27 | 投稿・タイムラインのサーバーの実装（#37）で分かったことを反映：6章に #50・#51 |
| 1.12 | 2026-12-27 | フォローのサーバーの実装（#44）：6章に #52 |
| 1.13 | 2026-12-27 | 投稿へのいいねのサーバーの実装（#47）：6章に #53 |
| 1.14 | 2026-12-27 | 投稿の画像の実装（#43）で分かったことを反映：6章に #54・#55 |
| 1.15 | 2026-12-27 | コメントのサーバーの実装（#51）：6章に #56 |
| 1.16 | 2026-12-27 | プロフィールの編集・アイコン・投稿の一覧のサーバーの実装：6章に #57〜#59 |
| 1.17 | 2026-12-27 | ユーザー検索のサーバーの実装（#60）：6章に #60 |
| 1.18 | 2026-12-27 | ハッシュタグのサーバーの実装（#62）：6章に #61〜#63 |
| 1.19 | 2026-12-27 | イベントを開く・申し込むサーバーの実装（#66）：6章に #64・#65 |
| 1.20 | 2026-12-27 | グループのサーバーの実装（#70）：6章に #66 |
| 1.21 | 2026-12-28 | 同時の画像付きの投稿がデッドロックする直し（#81）：6章に #67 |
| 1.22 | 2026-12-28 | グループの中に投稿するサーバーの実装（#86）：6章に #68（クエリキャッシュ） |
| 1.23 | 2026-12-28 | 弱点の対応（#100）：Nokogiri を 1.19.7 → **1.19.8**（GHSA-6hw9-9f4r-6qjx・GHSA-m2m9-x8hc-cr69・GHSA-gqcm-cgjr-rj43。中の libxml2 は 2.13.9 のまま） |
| 1.24 | 2026-12-30 | 動画のサーバー（#116）の反映：3章に動画の見分けと付録の消去（Marcel は画像だけ）・直接送る URL の署名、6章に #69〜#72 |
| 1.25 | 2026-12-30 | 記事のサーバー（#120）の反映：6章に #73〜#76（S3Mock の写し・記事の速さ・長い言葉の NFKC・仕様書の `article` の型） |
| 1.26 | 2026-12-31 | 記事の下書き（#124）の反映：6章に #77〜#81（分離レベル・ロックの順の守り・公開中の退会・下書きの速さ・S3Mock の写し） |
| 1.27 | 2026-12-31 | AWS の構成の Terraform（#130）の反映：3.4 に random プロバイダーと Trivy 0.76.1、6章に #82（trilogy の TLS の3つの結果） |
| 1.28 | 2026-12-31 | 投稿の動画の画面（#129）の反映：6章に #83〜#84（ブラウザから S3Mock への直接の送信と再生・約100MB の時間） |
| 1.29 | 2026-12-31 | 本番の公開前の準備（#136）の反映：4.3 にログインの失敗の回数の IPv6 の数え方（`/64`）、6章の #82 の未確認を直し、#85（本番のイメージと使い捨ての TLS の MySQL）を足した |
| 1.30 | 2026-12-31 | 公開前のサーバー安全仕上げ（#138）：6章に #86（`SizedQueue` の鍵）・#87（ハッシュタグの記録の速さ） |
| 1.31 | 2026-12-31 | 公開前の細かい修正（#143）：6章に #88（お知らせの時計） |
| 1.32 | 2027-01-01 | 6つのブラウザの E2E（#145）：6章に #89〜#96（試験用 WebKit の動画・Safari と Firefox のフォーカス・Firefox のキャッシュ・スマホの引き出し・誤タップ防止・件数と時間） |
| 1.33 | 2027-01-01 | 本番デプロイの結果（#155）：6章の #70〜#73・#81〜#85 などの「未確認・未計測」を結果に直し、#97・#98（ログのエラーの数え方・ないファイルの 403）を足した |
| 1.34 | 2027-01-02 | 総点検の反映（#162）：Ruby 4.0.10 の古い予定日記述を整理（3.2）、GitHub Actions の部品に `dorny/paths-filter` v4（v4.0.3、コミット固定）を追記（3.4）、CI 必須チェック3つ（`backend`・`frontend`・`e2e`）と E2E の CI 追加済み（#29）を反映（7章 #6・#7） |
