# ほんとも（Hontomo）

読書の記録を中心にした SNS アプリです。読んだ本を本棚に記録して感想を投稿し、グループを作って、読書会などの小さなイベントを募集できます。

RaiseTech の中級編と上級編の最終課題（2つで1つのアプリを作り続ける）として開発しています。講義の候補の **BookLog（読書記録）** と **MeetHub（勉強会・イベント掲示板）** を組み合わせました。

要件定義から設計・実装・テスト・AWS へのデプロイまで、すべて一から AI と相談しながら作りました。AI に任せきりにはせず、何を作るか・どう進めるかは自分で判断し、PR のマージもすべて自分で行っています（[AI との進め方](#ai-との進め方)）。

**目次**

- [アプリの狙い](#アプリの狙い)
- [できること](#できること)
- [操作のようす](#操作のようす)
- [画面の一覧](#画面の一覧)
- [技術スタックと選んだ理由](#技術スタックと選んだ理由)
- [設計とセキュリティの工夫](#設計とセキュリティの工夫)
- [テストと CI の結果](#テストと-ci-の結果)
- [AWS の構成と費用](#aws-の構成と費用)
- [設計書](#設計書)
- [開発の進め方](#開発の進め方)
- [手元で動かす](#手元で動かす)
- [AWS の構成（Terraform）を確かめる](#aws-の構成terraformを確かめる)
- [フォルダ構成](#フォルダ構成)

## アプリの狙い

本を読む人が、読んだ記録を残し、感想を読書仲間と話し、読書会で会うまでを、1つの場所でできるようにするアプリです。

**読む → 記録する → 話す → 会う**

- BookLog（読書記録）に投稿・フォロー・グループを加えて、記録した本の話を人とできるようにしました
- MeetHub（勉強会・イベント掲示板）を組み合わせて、本の話から読書会の募集と参加までを続けられるようにしました。参加の申し込み・定員・キャンセル待ちは、システムが管理します

## できること

2027-01-01 時点で、次の機能を画面から使えます。だいたい上から順に作りました（順番が前後したものもあります）。

| 順 | 機能 | 画面からできること |
|---|---|---|
| 1 | 認証・退会 | 新規登録・ログイン・ログアウト。退会は、消えるグループ・中止になるイベント・取り消しになる申し込みを先に確かめてから、パスワードを入れて行う |
| 2 | 本・本棚 | 本を題名か ISBN で国立国会図書館サーチから探し（なければ手で入れて）、状態（読みたい・読書中・読了）・星・感想・表紙の画像を記録する。公開か自分だけかを選ぶ（「自分だけ」の記録は、ほかの人に出ない） |
| 3 | 投稿・タイムライン | 280文字までの投稿を書く・読む・直す・消す。本と、画像4枚までか動画1本（MP4・100MB・2分20秒まで）を付けられる。タイムラインの「すべて」タブ |
| 4 | つながり | コメントと返信、投稿とコメントへのいいね、プロフィール（「投稿」「記事」「本棚」タブ、名前・自己紹介・アイコンの編集）、フォロー、「フォロー中」タブ |
| 5 | イベント | 開く・申し込む・取り消す・キャンセル待ちの自動の繰り上げ・変更・中止・参加者の一覧。定員と締め切りがある。自分のイベントの画面と、本のページの「イベント」タブ |
| 6 | グループ | 作る・探す・参加する（誰でも入れる／承認制）・申請の承認・やめる（取り消しになる申し込みの数を先に確かめる）。「投稿」「イベント」「メンバー」のタブ、グループの中への投稿とイベント。管理者は、名前・説明・参加方法の変更、メンバーを外す、ほかの人の投稿を消す、グループの削除ができる。タイムラインの「グループ」タブ。前に開いたイベントの複製 |
| 7 | 通知・探す | ベルのマークの未読の数と、お知らせの一覧（いいね・コメント・フォロー・リポスト・イベント・グループ）。ユーザー検索・ハッシュタグ |
| 8 | 広める・見せる | 動画の投稿。リポスト（投稿を自分のフォロワーに広める・取り消す）と、「〇〇さんがリポスト」の表示、リポストした人の一覧 |
| 9 | 記事 | 見出し・段落・引用・箇条書き・画像を積み上げて書き、プレビューで確かめて公開する（自分のタイムラインかグループ）。下書きの保存（1人20件まで）と一覧。公開した自分の記事を直す・消す。一覧のカードと全文で読む（画像は大きく表示できる） |

実際の動きと画面は、次の [操作のようす](#操作のようす) と [画面の一覧](#画面の一覧) で見られます。

AWS には 2027-01-01 に公開して動きを確かめ、そのあと費用を抑えるために消しました。**今は公開していません**（[本番デプロイの結果](#本番デプロイの結果)）。

## 操作のようす

画面に出てくる人物と投稿は、すべて架空の見本です。本の検索結果は、撮影用に差し替えた見本のデータです。

**本を記録して感想を投稿する**（約20秒）：タイムライン → 本のページ → 「読了」・星5・感想を保存 → 感想を投稿 → ホーム

<a href="docs/screenshots/demo-1-bookshelf.gif"><img src="docs/screenshots/demo-1-bookshelf.gif" width="800" alt="本のページで読了と星5と感想を保存し、感想を投稿するまでの操作"></a>

**読書会に参加する**（約13秒）：タイムライン → 『羅生門』の会 → 「参加する」 → 参加者の一覧

<a href="docs/screenshots/demo-2-event.gif"><img src="docs/screenshots/demo-2-event.gif" width="800" alt="読書会のイベントに参加して、参加者の一覧を開くまでの操作"></a>

**記事を読んで、グループのイベントを見る**（約17秒）：記事を読む → いいね → グループ → 「週末よみよみ会」の「イベント」タブ

<a href="docs/screenshots/demo-3-article-group.gif"><img src="docs/screenshots/demo-3-article-group.gif" width="800" alt="記事を読んでいいねを押し、グループのイベントのタブを開くまでの操作"></a>

## 画面の一覧

全19画面（29枚）と、主なモーダル8枚です。PC の幅（1280×800）で撮りました。画像を押すと大きく表示します。

<details>
<summary><b>画面の写真37枚を見る（押すと開きます）</b></summary>

### ログイン

| 画面 | 画像 |
|---|---|
| **S-01 ログイン** | <a href="docs/screenshots/s01-login.png"><img src="docs/screenshots/s01-login.png" width="640" alt="ログイン画面。メールアドレスとパスワードの欄がある"></a> |
| **S-02 新規登録** | <a href="docs/screenshots/s02-signup.png"><img src="docs/screenshots/s02-signup.png" width="640" alt="新規登録の画面"></a> |

### 読む・書く

| 画面 | 画像 |
|---|---|
| **S-03 タイムライン（すべて）** | <a href="docs/screenshots/s03-timeline-all.png"><img src="docs/screenshots/s03-timeline-all.png" width="640" alt="すべてのタブ。リポスト、本の付いた投稿、画像の付いた投稿が並ぶ"></a> |
| **S-03 タイムライン（フォロー中）** | <a href="docs/screenshots/s03-timeline-following.png"><img src="docs/screenshots/s03-timeline-following.png" width="640" alt="フォロー中のタブ。記事のカードとイベントのカードが並ぶ"></a> |
| **S-03 タイムライン（グループ）** | <a href="docs/screenshots/s03-timeline-groups.png"><img src="docs/screenshots/s03-timeline-groups.png" width="640" alt="グループのタブ。2つのグループの投稿が並ぶ"></a> |
| **S-04 投稿の詳細** | <a href="docs/screenshots/s04-post.png"><img src="docs/screenshots/s04-post.png" width="640" alt="本の付いた投稿と、コメントと返信"></a> |
| **S-10 ハッシュタグの投稿一覧** | <a href="docs/screenshots/s10-hashtag.png"><img src="docs/screenshots/s10-hashtag.png" width="640" alt="ハッシュタグ「よみよみ日記」の投稿一覧"></a> |
| **M-01 投稿** | <a href="docs/screenshots/m01-compose.png"><img src="docs/screenshots/m01-compose.png" width="640" alt="投稿のモーダル。本文と画像2枚と本を付けた状態"></a> |
| **M-07 本を選ぶ** | <a href="docs/screenshots/m07-book-picker.png"><img src="docs/screenshots/m07-book-picker.png" width="640" alt="本を選ぶモーダル。検索結果が1件出ている"></a> |

### 本

| 画面 | 画像 |
|---|---|
| **S-08 検索（本）** | <a href="docs/screenshots/s08-search-books.png"><img src="docs/screenshots/s08-search-books.png" width="640" alt="本の検索。「銀河」の結果に銀河鉄道の夜が出ている"></a> |
| **S-09 本のページ** | <a href="docs/screenshots/s09-book.png"><img src="docs/screenshots/s09-book.png" width="640" alt="本のページ。星の平均と感想3件"></a> |
| **S-05 プロフィール（本棚）** | <a href="docs/screenshots/s05-profile-bookshelf.png"><img src="docs/screenshots/s05-profile-bookshelf.png" width="640" alt="本棚のタブ。本ごとに表紙、状態、星、感想が並ぶ"></a> |
| **M-03 確認** | <a href="docs/screenshots/m03-read-suggestion.png"><img src="docs/screenshots/m03-read-suggestion.png" width="640" alt="読み終えた感想を投稿しますか、という確認"></a> |
| **M-04 本棚の記録** | <a href="docs/screenshots/m04-bookshelf-entry.png"><img src="docs/screenshots/m04-bookshelf-entry.png" width="640" alt="本棚の記録のモーダル。表紙、状態、星、感想、公開の設定"></a> |

### つながり

| 画面 | 画像 |
|---|---|
| **S-05 プロフィール（投稿）** | <a href="docs/screenshots/s05-profile-posts.png"><img src="docs/screenshots/s05-profile-posts.png" width="640" alt="プロフィール。自己紹介、フォロー数、読了の数、投稿"></a> |
| **S-07 フォロー・フォロワーの一覧** | <a href="docs/screenshots/s07-follow-list.png"><img src="docs/screenshots/s07-follow-list.png" width="640" alt="フォロワー4人の一覧"></a> |
| **S-08 検索（ユーザー）** | <a href="docs/screenshots/s08-search-users.png"><img src="docs/screenshots/s08-search-users.png" width="640" alt="ユーザーの検索結果"></a> |
| **S-08 検索（ハッシュタグ）** | <a href="docs/screenshots/s08-search-hashtags.png"><img src="docs/screenshots/s08-search-hashtags.png" width="640" alt="ハッシュタグの検索結果2件"></a> |
| **S-14 通知** | <a href="docs/screenshots/s14-notifications.png"><img src="docs/screenshots/s14-notifications.png" width="640" alt="通知の一覧。未読のお知らせに色が付いている"></a> |
| **M-02 いいねしたユーザー** | <a href="docs/screenshots/m02-liked-users.png"><img src="docs/screenshots/m02-liked-users.png" width="640" alt="いいねしたユーザー3人の一覧"></a> |

### グループ・イベント

| 画面 | 画像 |
|---|---|
| **S-11 グループの一覧（参加中）** | <a href="docs/screenshots/s11-groups-joined.png"><img src="docs/screenshots/s11-groups-joined.png" width="640" alt="参加中のグループ2つ"></a> |
| **S-11 グループの一覧（探す）** | <a href="docs/screenshots/s11-groups-explore.png"><img src="docs/screenshots/s11-groups-explore.png" width="640" alt="グループを探すタブ。青空文学カフェが出ている"></a> |
| **S-12 グループのページ** | <a href="docs/screenshots/s12-group.png"><img src="docs/screenshots/s12-group.png" width="640" alt="週末よみよみ会のグループのページ"></a> |
| **S-13 グループの設定** | <a href="docs/screenshots/s13-group-settings.png"><img src="docs/screenshots/s13-group-settings.png" width="640" alt="グループの設定。承認待ちが1人いる"></a> |
| **S-04 投稿の詳細（イベント）** | <a href="docs/screenshots/s04-event.png"><img src="docs/screenshots/s04-event.png" width="640" alt="満席のイベントに参加中の詳細。課題本、参加者、架空のオンラインの URL"></a> |
| **S-15 自分のイベント** | <a href="docs/screenshots/s15-events.png"><img src="docs/screenshots/s15-events.png" width="640" alt="開いたイベント2件と複製のボタン"></a> |
| **M-01 投稿（イベント）** | <a href="docs/screenshots/m01-event.png"><img src="docs/screenshots/m01-event.png" width="640" alt="イベントを開くモーダル。題名、日時、会場、定員、締め切り"></a> |
| **M-05 イベントの参加者** | <a href="docs/screenshots/m05-participants.png"><img src="docs/screenshots/m05-participants.png" width="640" alt="開催者、参加者3人、キャンセル待ち1人の一覧"></a> |
| **M-06 グループを作る** | <a href="docs/screenshots/m06-create-group.png"><img src="docs/screenshots/m06-create-group.png" width="640" alt="グループを作るモーダル。名前、説明、参加方法"></a> |

### 記事

| 画面 | 画像 |
|---|---|
| **S-05 プロフィール（記事）** | <a href="docs/screenshots/s05-profile-articles.png"><img src="docs/screenshots/s05-profile-articles.png" width="640" alt="記事のタブ。下書き2件へのリンクと記事のカード"></a> |
| **S-04 投稿の詳細（記事）** | <a href="docs/screenshots/s04-article.png"><img src="docs/screenshots/s04-article.png" width="640" alt="記事の全文。見出しの画像、題名、見出し、引用"></a> |
| **S-17 記事を書く** | <a href="docs/screenshots/s17-article-editor.png"><img src="docs/screenshots/s17-article-editor.png" width="640" alt="記事を書く画面。見出し、段落、引用のブロック"></a> |
| **S-17 記事を書く（プレビュー）** | <a href="docs/screenshots/s17-article-preview.png"><img src="docs/screenshots/s17-article-preview.png" width="640" alt="記事のプレビュー"></a> |
| **S-18 記事の下書き一覧** | <a href="docs/screenshots/s18-article-drafts.png"><img src="docs/screenshots/s18-article-drafts.png" width="640" alt="記事の下書き2件の一覧"></a> |

### 設定・そのほか

| 画面 | 画像 |
|---|---|
| **S-06 プロフィールの編集** | <a href="docs/screenshots/s06-profile-edit.png"><img src="docs/screenshots/s06-profile-edit.png" width="640" alt="プロフィールの編集画面"></a> |
| **S-16 退会** | <a href="docs/screenshots/s16-account-deletion.png"><img src="docs/screenshots/s16-account-deletion.png" width="640" alt="退会の確認。消えるグループと中止になるイベント"></a> |
| **S-19 見つからない** | <a href="docs/screenshots/s19-not-found.png"><img src="docs/screenshots/s19-not-found.png" width="640" alt="ページが見つからないときの画面"></a> |

M-08（メニューの引き出し）はスマホの幅だけの部品で、PC の幅では出ないため、載せていません。

</details>

## 技術スタックと選んだ理由

課題の条件で、前のアプリ（React＋Spring Boot＋PostgreSQL など）と違う技術を選んでいます。

| 分類 | 技術 |
|---|---|
| 画面 | Vue 3.5・TypeScript 6.0・Vite 8.4・Vuetify 4.4・Pinia 4.1・Vue Router 5.7・axios 1.23 |
| サーバー | Ruby 4.0・Ruby on Rails 8.1（API だけ） |
| DB | MySQL 8.4 |
| 開発環境 | Docker（MySQL・Rails・S3 の代わりの S3Mock 5.2・Swagger UI 5.36）・Node.js 26.15 |
| CI | GitHub Actions |
| 本番 | AWS シドニー：CloudFront・S3・ALB・ECS Fargate・RDS（Terraform 1.17・AWS プロバイダー 6.75 で作る） |

テストと品質チェックの道具：

| 対象 | テスト | 書き方・型・安全の検査 |
|---|---|---|
| サーバー | RSpec 3.13（rspec-rails 8.1）・factory_bot_rails 6.5（テストのデータ）・WebMock 5.1（外部の API の代わり）・Prosopite 2.6（N+1 問題）・SimpleCov 1.4（カバレッジ）・rspec-openapi 0.37（API の仕様書） | RuboCop 1.93（rubocop-rails-omakase 1.1）・Brakeman 8.1・bundler-audit 0.9 |
| 画面 | Vitest 5.1・Vue Test Utils 2.6・jsdom 31.3（ブラウザの代わり） | oxlint 1.97・ESLint 10.17・Prettier 3.10・vue-tsc 3.4（型） |
| E2E | Playwright 1.66・`@axe-core/playwright` 4.14（アクセシビリティ） | Prettier 3.10・TypeScript 6.0（型） |
| AWS の構成（手元で流す） | `terraform test`（Terraform 1.17） | Trivy 0.76（設定の弱い所） |

版は 2027-01-01 時点のもので、マイナーバージョン（2つ目の数字）まで書いています。Docker・GitHub Actions・AWS のサービスは、番号を書いていません。

前のアプリとの比較：

| 分類 | 前のアプリ | 今回 | 選んだ理由 |
|---|---|---|---|
| 画面 | React | Vue 3.5＋TypeScript 6.0 | 課題の条件（前と違う技術）。同じ SPA なので、違いを比べて学べる |
| 部品集 | Material UI | Vuetify 4.4 | Material Design で、前のアプリの Material UI に近い |
| サーバー | Spring Boot | Ruby on Rails 8.1（API だけ） | 課題の条件。画面は Vue が受け持つ |
| DB | PostgreSQL | MySQL 8.4 | 課題の条件。8.4 は長期サポート版で、AWS の RDS で使える |
| サーバーのテスト | JUnit・Mockito | RSpec 3.13 | 日本の Rails の会社でいちばん使われている |

3つ目の数字までの細かい版と選んだ理由は [技術スタック](docs/tech-stack.md) にあります。

## 設計とセキュリティの工夫

1. **定員を超えない・繰り上げがもれなく1回**：同時に申し込みがあっても超えないように、DB の行をロックしてから数えます。10人が同時に申し込む試験で、ロックなしや、ロックの前に普通の読み取りをする形では、全員が参加できてしまうことも確かめました（[DB 設計書 6章](docs/database-design.md#6-定員とキャンセル待ちを守る要件-n-15n-16)）
2. **見せてはいけないものはサーバーで守る**：承認制グループの投稿・オンラインの URL・「自分だけ」の本棚・下書きは、一覧・検索・通知・リポストのどこからも出しません。他人のものは「ない（404）」と同じ扱いにします（[機能一覧 2.1](docs/features.md#21-見せる相手要件-n-25)）
3. **ログインの安全**：JWT を HttpOnly の Cookie に入れ、CSRF の対策をします。API だけの Rails では標準の CSRF 対策が素通りすることを試して見つけ、直しました（[詳細設計書 4章](docs/detailed-design.md#4-ログインと安全のしくみ)）
4. **送られたファイルを信じない**：ファイルの中身で種類を確かめ（画像は Marcel、動画は ffprobe）、撮影場所などの情報を消してから保存します（[詳細設計書 2.8](docs/detailed-design.md#28-画像動画を送る)）
5. **日本語を正しく扱う**：MySQL の初期の設定だと「は」と「ば」が同じ文字とみなされるので、照合順序（文字の比べ方の決まり）を変えました（[DB 設計書 1.1](docs/database-design.md#11-mysql-で気をつけることpostgresql-の-sns-アプリとの違い)）
6. **N+1 問題を見張る**：一覧で1件ずつ SQL が走ったら、Prosopite でテストを失敗にします（[詳細設計書 8.1](docs/detailed-design.md#81-サーバーのテストrspec)）

## テストと CI の結果

2027-01-01 時点の値です。

| 種類 | 件数と結果 | どこで流したか |
|---|---|---|
| サーバー（RSpec） | 3,250件・失敗0（229ファイル） | `main` の CI（PR #144 のマージ後。2027-01-01 時点までの PR #150 での `backend/` 内の変更は `backend/.dockerignore` のみで、サーバーのコードとテストは変わっていない） |
| 画面（Vitest） | 3,529件・失敗0（129ファイル） | `main` の CI（PR #146 のマージ後） |
| E2E（Chrome） | 272件（26ファイル） | PR #146 の CI では272件が成功。マージ後の `main` の CI では271件が成功し、残る1件（アクセシビリティ）は1回目に失敗して、自動の再実行で成功 |

公開の前の確認として、6つのブラウザでも E2E（各272件）を手元で流しました。

| ブラウザ | 成功 | 飛ばした | 全件を流したときの失敗 |
|---|---|---|---|
| Chrome | 272 | 0 | 0 |
| Edge | 270 | 2 | 0 |
| スマホの Chrome（試験用） | 270 | 2 | 0 |
| Firefox | 269 | 3 | 0（テストを直したあとの全件。1回目は4件失敗） |
| Safari 系（WebKit） | 249 | 21 | 2（直して、その2件だけ流し直して成功） |
| スマホの Safari 系（試験用） | 249 | 21 | 2（同上） |

- 飛ばしたのは、動画を再生できない試験用ブラウザでの動画のテスト、日本語の変換のテスト、パスワード違いのテストです
- Firefox と Safari 系の全件の結果は、確認ボタンの誤タップ防止を入れる前のものです。入れたあとは、この3つのブラウザでは関係する7件だけを流しました（WebKit は1回目にブラウザが落ちて2件失敗し、流し直して7件とも成功）
- 本物の iPhone では、まだ確かめていません

ほかに、機能は82個（機能 ID）・機能定義書は14本・DB のテーブルは20個・画面は19個です。

## AWS の構成と費用

構成は [`terraform/`](terraform/) にコードで書いています。2027-01-01 に実際に作って動きを確かめ、`terraform destroy` で全部消しました。**今は AWS で動いていません。**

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

- 費用の見積もり：約 0.136 USD／時・約 3.3 USD／日（2026-12-20 の料金。税別）
- 使うときだけ作り、終わったら `terraform destroy` で消します。NAT Gateway は使いません
- 料金を知らせる予算（AWS Budgets）は、初めは作らない設定にしています

### 本番デプロイの結果

2027-01-01 に、作る → 確かめる → 消すまでを1回行いました。

| 項目 | 結果 |
|---|---|
| 作る | AWS の部品65個。始めてから画面が開けるまで約14分 |
| 自動の点検 | 9項目すべて合格（HTTPS への転送、API をキャッシュしないこと、ロードバランサーを直接開けないこと、DB の暗号化、S3 の期限切れの拒否など） |
| 約100MB の動画の投稿 | ブラウザの操作全体で10秒ちょっと（手で計った目安）。うちサーバーの処理は約3.1秒。1回だけの値 |
| 長すぎる動画・大きすぎる動画 | どちらも画面で断られた |
| サーバーの負荷（最大） | メモリー 20.07%・CPU 31.70% |
| 消す | 5分33秒。消し忘れの見回りは24項目すべて「なし」 |
| 動いていた時間と費用 | 40分20秒。計算で約 0.09 USD（税別。請求額ではない） |

**本番ではまだ確かめていないこと**（主なもの。全部は [インフラ構成 12.1](docs/infrastructure.md#121-本番デプロイの結果)）：画像・記事・下書き・本棚の表紙・アイコン・イベント・グループの書き込み、動画の処理中にほかの人が画像を送ること、約60分の画像の URL の期限、iPhone での動き。これらは開発環境のテストでは確かめていますが、iPhone の実機と、本物の S3 での約60分の期限は、開発環境でも確かめていません。

詳しい結果は [インフラ構成 12.1](docs/infrastructure.md#121-本番デプロイの結果)、図と費用は [インフラ構成の図](docs/infrastructure.md#2-アーキテクチャ図) と [費用](docs/infrastructure.md#8-費用) を見てください。AWS に作る → 確かめる → 消す手順は [デプロイの手順](docs/deployment.md) にあります。

## 設計書

| 見たいもの | 文書 |
|---|---|
| 何を作るか・非機能の要件 | [要件定義書](docs/requirements.md) |
| 機能ごとの決まりと API | [機能一覧](docs/features.md)・[機能定義書](docs/features/) |
| 画面と画面遷移 | [画面設計書](docs/screen-design.md#2-画面の移り変わり画面遷移)・[HTML の見本](docs/mockups/)（手元に取得して `index.html` を開きます。色は仮です） |
| テーブルと ER 図 | [DB 設計書の ER 図](docs/database-design.md#2-er-図) |
| API の共通の決まりと一覧 | [詳細設計書](docs/detailed-design.md)・[API の仕様書（OpenAPI）](backend/doc/openapi.yaml) |
| 使う技術と版 | [技術スタック](docs/tech-stack.md) |
| AWS の構成 | [インフラ構成](docs/infrastructure.md)・[Terraform のコード](terraform/) |
| デプロイの手順 | [デプロイの手順](docs/deployment.md)・[デプロイ用のスクリプト](deploy/) |

要件定義・基本設計・詳細設計・環境構築・実装とテスト・AWS へのデプロイまで、一通り終えました（本番で確かめていないことは [本番デプロイの結果](#本番デプロイの結果) にあります）。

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
- **E2E テスト**：ふだんは、手元でも CI でも Chrome で流します。公開の前の確認として、6つのブラウザでも 2027-01-01 までに流しました（結果は [テストと CI の結果](#テストと-ci-の結果)）

### AI との進め方

要件定義からデプロイまでの各工程を、AI と相談しながら進めました。Claude Code を中心に、途中から Codex と Gemini も加えて分担しています。最後に決めるのは、いつも自分です。

- **決める**：作る機能・仕様・技術の選び方は、AI の案を聞いたうえで自分で決めます
- **承認する**：機能づくりなどの大きな変更は、実装の前に AI に計画を出してもらい、確かめて承認してから進めます
- **マージする**：AI にはマージさせません。テスト・CI・セキュリティチェックの結果を確かめて、自分でマージします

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
terraform -chdir=terraform test
trivy config --exit-code 1 --skip-files "**/*.tfplan" --ignorefile terraform/.trivyignore terraform
node --test terraform/functions/spa-rewrite.test.mjs
```

`plan`（何が作られるかの予告）は AWS の設定を読むので、`aws configure` で AWS の鍵（リージョンはシドニー）を入れておく必要があります。サーバーのイメージを指定しない場合と指定する場合で、作るものが変わるため、2回流します（digest は、確かめるための仮の値です）。

```powershell
terraform -chdir=terraform plan -input=false -lock=false "-out=stage1.tfplan"
$dummy = 'sha256:' + ('0' * 64)
terraform -chdir=terraform plan -input=false -lock=false -var "image_digest=$dummy" "-out=stage2.tfplan"
```

`plan` の表示には AWS のアカウント ID が出るので、そのまま人に見せたり貼ったりしないでください。`*.tfplan` は Git に入りません。

## フォルダ構成

| 場所 | 中身 |
|---|---|
| `backend/` | Rails（API） |
| `frontend/` | Vue（画面） |
| `e2e/` | E2E テスト（Playwright） |
| `terraform/` | AWS の構成（Terraform） |
| `deploy/` | デプロイ用の PowerShell スクリプトと、そのテスト |
| `docs/` | 設計書・画面の見本・画面の画像 |
| `compose.yaml` | 開発用のコンテナ |
| `.github/workflows/` | CI |
