# ほんとも（Hontomo）

読書の記録を中心にした SNS アプリです。読んだ本を本棚に記録して感想を投稿し、グループを作って、読書会などの小さなイベントを募集できます。

RaiseTech の中級編と上級編の最終課題（2つで1つのアプリを作り続ける）として開発しています。講義の候補の **BookLog（読書記録）** と **MeetHub（勉強会・イベント掲示板）** を組み合わせました。

## 現在の状況（2026-12-31 時点）

**画面から使えるもの**

- 新規登録・ログイン・ログアウト
- 本を題名か ISBN で探し（なければ手で入れて）、本棚に状態・星・感想・表紙の画像を記録する。「自分だけ」の記録は、ほかの人に出ない
- 投稿を書く・読む・直す・消す。本と、画像4枚までか動画1本（MP4・100MB・2分20秒まで）を付けられる
- タイムラインの「すべて」「フォロー中」「グループ」タブ
- フォロー、投稿とコメントへのいいね、コメントと返信
- リポスト（投稿を自分のフォロワーに広める・取り消す）。一覧の「〇〇さんがリポスト」と、リポストした人の一覧
- 記事：見出し・段落・引用・箇条書き・画像を積み上げて書き、プレビューで確かめて公開する（自分のタイムラインかグループ）。公開した自分の記事を直す・消す。読む（一覧のカードと全文・画像の大きな表示）
- プロフィール（「投稿」「記事」「本棚」タブ、名前・自己紹介・アイコンの編集）
- ユーザー検索・ハッシュタグ
- イベント：開く・申し込む・取り消す・キャンセル待ちの自動の繰り上げ・変更・中止・参加者の一覧・複製（前に開いたイベントを写して、次の回を作る）。自分のイベントの画面と、本のページの「イベント」タブ
- グループ：作る・探す・参加する・参加の申請を承認する・グループをやめる（取り消しになる申し込みの数を先に確かめる）。グループのページの「投稿」「イベント」「メンバー」のタブ。ページの入力欄か「出す場所」を選んで、グループの中に投稿する・イベントを開く。管理者がほかの人の投稿を消す
- グループの管理：管理者が、名前・説明・参加方法を変える・メンバーを外す・グループを削除する
- 通知：ベルのマークの未読の数と、お知らせの一覧（いいね・コメント・フォロー・イベント・グループ）
- アカウントの退会：消えるグループ・中止になるイベント・取り消しになる申し込みを先に確かめてから、パスワードを入れて退会する

**サーバー（API）だけできているもの**（画面はこれから）

- 記事の下書き

**これから作るもの**

- 上の「サーバーだけ」の画面
- AWS へのデプロイ（AWS の構成は [`terraform/`](terraform/) にコードで書きました。`terraform plan`〔何が作られるかの予告〕まで確かめていて、AWS にはまだ何も作っていません）

| 工程 | 状況 | 成果物 |
|---|---|---|
| 要件定義 | 完了 | [要件定義書](docs/requirements.md) |
| 基本設計 | 完了 | [機能一覧・機能定義書](docs/features.md)・[画面設計書](docs/screen-design.md)・[DB 設計書](docs/database-design.md)・[技術スタック](docs/tech-stack.md)・[インフラ構成](docs/infrastructure.md) |
| 詳細設計 | 完了 | [詳細設計書](docs/detailed-design.md)（API の共通の決まりと一覧） |
| 環境構築 | 完了 | Docker の開発環境・CI・E2E テストの土台・API の仕様書を作るしくみ |
| 実装・テスト | **実装中**（下の「作る機能」の 1〜8 は画面まで。9 の記事は、書く・直す・読む・消すまで画面あり。下書きはサーバーだけ） | [API の仕様書](backend/doc/openapi.yaml) |
| AWS へのデプロイ | これから（構成のコードは書いた） | [Terraform のコード](terraform/) |

## 作る機能

だいたい上から順に作っています（順番が前後したものもあります）。

| 順 | 機能 | 主な内容 | 状況 |
|---|---|---|---|
| 1 | 認証 | 新規登録・ログイン・ログアウト | できた |
| 2 | 本・本棚 | 国立国会図書館サーチで本を探す／手で入れる。状態（読みたい・読書中・読了）・星・感想・表紙の画像。公開か自分だけかを選ぶ | できた |
| 3 | 投稿・タイムライン | 280文字＋画像4枚まで。本を付けられる。「すべて」のタブ | できた |
| 4 | つながり | コメントと返信・いいね・プロフィール・フォロー。「フォロー中」のタブ | できた |
| 5 | イベント | 定員・締め切り・キャンセル待ち・**自動の繰り上げ**・変更と中止 | できた |
| 6 | グループ | 誰でも入れる／承認制。「グループ」のタブ。イベントの複製 | できた |
| 7 | そのほか | 通知・ユーザー検索・ハッシュタグ・アカウントの退会 | できた |
| 8 | 広める・見せる | 動画の投稿・リポスト | できた |
| 9 | 記事 | 見出しや画像の入った長い文章・下書き | 書く・直す・読む・消すはできた。下書きは、サーバーだけできた |

画面のイメージは [`docs/mockups/`](docs/mockups/) の HTML の見本で見られます（手元に取得して `index.html` を開きます。色は仮です）。

### 設計で特に気をつけたところ

- **定員を超えない**：同時に申し込みがあっても超えないように、DB の行をロックします。ロックの前に普通の読み取りをすると超えることを、実際に MySQL で試して確かめました
- **見せてはいけないものはサーバーで守る**：承認制グループの投稿・オンラインの URL・「自分だけ」の本棚・下書きは、一覧・検索・通知のどこからも出しません。他人のものは「ない（404）」と同じ扱いにします
- **ログインの安全**：JWT を HttpOnly の Cookie に入れ、CSRF の対策をします。API だけの Rails では標準の CSRF 対策がそのままでは効かないことを、試して確かめてから設計しました

## 技術スタック

課題の条件で、前のアプリ（React＋Spring Boot＋PostgreSQL など）と違う技術を選んでいます。

| 分類 | 技術 |
|---|---|
| 画面 | Vue 3.5・TypeScript 6・Vite 8・Vuetify 4・Pinia・Vue Router・axios |
| サーバー | Ruby 4.0・Ruby on Rails 8.1（API だけ） |
| DB | MySQL 8.4 |
| テスト | RSpec・Vitest・Vue Test Utils・Playwright・axe（アクセシビリティ） |
| 開発環境 | Docker（MySQL・Rails・S3 の代わりの S3Mock・Swagger UI）・Node.js 26 |
| CI | GitHub Actions |
| 本番（予定） | AWS シドニー：CloudFront・S3・ALB・ECS Fargate・RDS（Terraform で作る） |

版の細かい番号と選んだ理由は [技術スタック](docs/tech-stack.md) にあります。

## 本番の構成（予定）

```mermaid
flowchart LR
  U[ブラウザ] -->|HTTPS| CF[CloudFront]
  CF -->|画面| WEB[(S3<br>Vue)]
  CF -->|/api/*| ALB[ALB]
  ALB --> RAILS[ECS Fargate<br>Rails]
  RAILS --> RDS[(RDS MySQL)]
  RAILS --> FILES[(S3<br>画像・動画)]
  RAILS --> NDL[国立国会図書館サーチ]
```

詳しくは [インフラ構成](docs/infrastructure.md) を見てください。

## 開発の進め方

- **テスト駆動開発（TDD）**：サーバーの API・モデル・サービスと画面のロジックは、先にテストを書いて失敗を確かめてから実装します
- **イシュー → ブランチ → PR**：`main` には直接 push せず、Squash and merge で取り込みます
- **CI が通らないとマージできない**：`main` の保護で、次の3つを必須にしています

| チェック | 中身 |
|---|---|
| `backend` | RuboCop（書き方）・Brakeman（セキュリティ）・bundler-audit（部品の弱点）・RSpec・API の仕様書の作り直し忘れの確認 |
| `frontend` | 本番の部品の弱点の検査・oxlint・ESLint・Prettier・型チェック・Vitest・ビルド |
| `e2e` | 本物のブラウザ（Chrome）で、登録・ログイン、本棚、投稿と画像、本を付けた投稿、フォロー、いいね、コメント、プロフィール、ユーザー検索、ハッシュタグ、イベント、グループなどの操作と、アクセシビリティ・320px の横幅を確かめる（Playwright） |

- **API の仕様書**：テストから自動で作り（rspec-openapi）、[`backend/doc/openapi.yaml`](backend/doc/openapi.yaml) に入れています。開発中は Swagger UI で見ます
- **E2E テスト**：ふだんは、手元でも CI でも Chrome で流します。6種類のブラウザは、公開（デプロイ）の前に流します
- 開発には AI（Claude Code と Codex）を使っています

## フォルダ構成

| 場所 | 中身 |
|---|---|
| `backend/` | Rails（API） |
| `frontend/` | Vue（画面） |
| `e2e/` | E2E テスト（Playwright） |
| `terraform/` | AWS の構成（Terraform） |
| `docs/` | 設計書と画面の見本 |
| `compose.yaml` | 開発用のコンテナ |
| `.github/workflows/` | CI |

## 手元で動かす

必要なもの：Docker Desktop・Node.js 26・Git。Ruby と MySQL は入れなくて大丈夫です（コンテナの中で動きます）。

### 1. DB のパスワードを環境変数に入れる

パスワードはファイルに書かず、環境変数 `HONTOMO_DATABASE_PASSWORD` から読みます。好きな値を決めて入れてください（PowerShell の例。そのターミナルの中だけ有効です）。

```powershell
$env:HONTOMO_DATABASE_PASSWORD = '好きなパスワード'
```

macOS・Linux は `export HONTOMO_DATABASE_PASSWORD='好きなパスワード'`。

- **2回目からも同じ値を入れてください。** MySQL のパスワードは、最初に起動したときの値で決まります
- `docker compose` のコマンドは（`stop` も含めて）、この変数を入れたターミナルで流します

### 2. サーバーを起動する

```bash
docker compose up -d
docker compose logs -f backend
```

初回はイメージの作成と部品（gem）の取り込みで数分かかります。ログに `Listening on` が出たら Ctrl+C でログの表示を抜けて、DB を作ります。

```bash
docker compose exec backend bin/rails db:prepare
```

`http://127.0.0.1:3001/up` が表示されれば起動しています。

### 3. 画面を起動する

```bash
cd frontend
npm ci
npm run dev
```

`http://localhost:5175` を開きます。

| ポート | 使うもの |
|---|---|
| 5175 | 画面（Vite） |
| 3001 | API（Rails） |
| 3310 | MySQL |
| 9091 | S3 の代わり（S3Mock） |
| 9092 | Swagger UI（API の仕様書） |

### テストを流す

| 対象 | コマンド |
|---|---|
| サーバー（書き方・セキュリティ・テストをまとめて） | `docker compose exec backend bin/ci` |
| 画面（型・書き方・テスト・ビルド） | `frontend/` で `npm run check` |
| E2E（Chrome） | `e2e/` で `npm ci` → `npx playwright install chromium` → `npm test`（先に `frontend/` で `npm ci`。開発の画面のサーバーは止める。E2E 用の Rails〈ポート 3011〉は自動で起動するので、`HONTOMO_DATABASE_PASSWORD` を入れたターミナルで流す） |
| E2E（6種類のブラウザ。公開の前） | `e2e/` で `npx playwright install` → `npm run test:all`（Edge は別に入っている必要があります） |

止めるときは `docker compose stop` です。

## AWS の構成（Terraform）を確かめる

[`terraform/`](terraform/) は AWS の部品を書いたコードです。ここに書くコマンドは、AWS に何も作りません（`apply` と `destroy` は含みません）。必要なもの：Terraform 1.17 以上・[Trivy](https://trivy.dev/)（設定の弱い所を調べる道具）・Node.js 26。リポジトリのいちばん上で流します。

```powershell
terraform -chdir=terraform init -input=false
terraform -chdir=terraform fmt -check -recursive
terraform -chdir=terraform validate
trivy config --exit-code 1 --skip-files "**/*.tfplan" --ignorefile terraform/.trivyignore terraform
node --test terraform/functions/spa-rewrite.test.mjs
```

`plan`（何が作られるかの予告）は AWS の設定を読むので、`aws configure` で AWS の鍵（リージョンはシドニー）を入れておく必要があります。サーバーのイメージを指定しない場合と指定する場合で、作るものが変わるため、2回流します（メールアドレスと digest は、確かめるための仮の値です）。

```powershell
terraform -chdir=terraform plan -input=false -lock=false -var "alert_email=alerts@example.com" -out=stage1.tfplan
$dummy = 'sha256:' + ('0' * 64)
terraform -chdir=terraform plan -input=false -lock=false -var "alert_email=alerts@example.com" -var "image_digest=$dummy" -out=stage2.tfplan
```

`plan` の表示には AWS のアカウント ID が出るので、そのまま人に見せたり貼ったりしないでください。`*.tfplan` は Git に入りません。
