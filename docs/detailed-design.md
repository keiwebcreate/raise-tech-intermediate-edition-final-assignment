# 詳細設計書：ほんとも（Hontomo）

| 項目 | 内容 |
|---|---|
| 版 | 1.42 |
| 状態 | 版1.0 は**確定**（2026-12-20、ユーザーの確認済み）。版1.1（機能ごとの API に合わせた直し・11章・12章）も**確定**（2026-12-21、ユーザーの確認済み）。版1.2 は画面の CI の反映、版1.3 は仕様書の確認と必須のチェックの反映、版1.4 は認証のサーバーの実装の反映、版1.8 は投稿・タイムラインのサーバーの実装の反映、版1.9 はフォローのサーバーの実装の反映、版1.10 は投稿へのいいねのサーバーの実装の反映、版1.11 は投稿の画像の実装の反映、版1.12 はコメントのサーバーの実装の反映、版1.13 はプロフィールの編集・アイコン・投稿の一覧のサーバーの実装の反映、版1.14 はユーザー検索のサーバーの実装の反映、版1.15 はハッシュタグのサーバーの実装の反映、版1.16 はイベントの申し込みのサーバーの実装の反映、版1.17 はグループのサーバーの実装の反映 |
| もとにした文書 | [requirements.md](requirements.md) 1.6・[features.md](features.md) 1.3・[screen-design.md](screen-design.md) 1.2・[database-design.md](database-design.md) 1.1・[tech-stack.md](tech-stack.md) 1.1・[infrastructure.md](infrastructure.md) 1.0（この詳細設計に合わせて、それぞれ 1.7・1.4・1.3・1.2・1.2・1.1 に直した） |
| イシュー | #17（版1.0）・#19（版1.1）・#23（版1.2）・#25（版1.3）・#27（版1.4） |

## 1. はじめに

### 1.1 この文書の役目

基本設計（要件・機能・画面・DB・技術・インフラ）を、**実装に入れる細かさ**まで決める。開発は TDD（テストを先に書く）なので、API のテスト（request spec）を先に書けるように、API の共通の決まりと、返す JSON の形をここで決める。

| 書く場所 | 中身 |
|---|---|
| この文書 | どの機能にも共通する決まり（URL・エラー・一覧の続き・認証と CSRF・共通の JSON の形）、難しい所のサーバーのクラス、決まった時刻の仕事、本の API、テストと CI、基本設計から持ち越した点の答え、コンテナで試して確かめたこと |
| 各機能定義書の「API」の章（#19 で足した） | その機能の URL・送るもの・返事・エラーの一覧。形はこの文書の 3章を指す。全部の一覧と、機能・画面との対応は 11章 |

### 1.2 どれを正とするか

- **テストを書くまで**は、この文書と機能定義書の API の章を正とする
- **request spec を書いたあと**は、そこから rspec-openapi が作る `backend/doc/openapi.yaml`（API の仕様書）を、**URL と JSON の形の正**とする（8.2）。理由・画面の文言・決まりは、これまでどおり文書を正とする（SNS アプリで「細かい形は Swagger を正とする」としたのと同じ考え方）
- 文書と仕様書が食い違ったら、どちらが正しいかを決めてから、もう一方を直す

---

## 2. API の共通の決まり

### 2.1 URL

| 決まり | 例 |
|---|---|
| すべて `/api/` から始める（画面と同じオリジン。開発は Vite の proxy、本番は CloudFront の振り分け） | `/api/posts` |
| ものの名前は英語の複数形。親子は入れ子にする | `/api/posts/{id}/comments` |
| ユーザーは画面の URL と同じく**ユーザー名**で指す。自分は `me` | `/api/users/{username}`・`/api/users/me` |
| そのほかのものは数の **id** で指す（JavaScript で安全に扱える範囲） | `/api/groups/12` |
| 問い合わせ（`?` のあと）の名前は**1語の小文字**にする（2.2 の変換がいらないように） | `?tab=all&cursor=…&q=…` |

### 2.2 JSON のキーの形

- 画面とのやりとりは **camelCase**（`displayName`）。TypeScript の決まりに合わせる（SNS アプリと同じ）
- Rails の中は **snake_case**（`display_name`）。変える場所は2か所だけにする
  - **返すとき**：Alba のクラスに `transform_keys :lower_camel`
  - **受けるとき**：`ApplicationController` の `before_action` で、`params` のキーだけを snake_case にする（4.1 のコード）。受け取り口（パーサー）で変えると、rspec-openapi が作る仕様書の「送るもの」まで snake_case になってしまう（9章 #3 で確かめた）
  - **注意（版1.1）**：この変換は**配列の中のハッシュのキーまで**変える（9章 #7）。記事の `blocks`（DB に JSON のまま持ち、中のキーは `imageKey`）は、記事のサービスが受けたあとで lowerCamel に戻す（[article.md](features/article.md) の API の章）。JSON のまま DB に持つ入れ子のものは、今は `blocks` だけ
- JSON は Rails の書き方で作る（`Alba.backend = :active_support`）。こうしないと日時が `"2026-12-20 05:00:00 UTC"` という形になる（9章 #3）

### 2.3 日時

- API は **UTC の ISO 8601・ミリ秒まで**で返す：`"2026-12-20T05:00:00.123Z"`（画面に出すための形。一覧の目印の中の日時だけはマイクロ秒まで持つ。2.6）
- 画面は日本時間にして出す（[features.md](features.md) 2.3）。画面から送る日時（イベントの開始など）も ISO 8601（`+09:00` 付きでも `Z` でもよい。Rails が UTC にして保存する）

### 2.4 成功のときの返事

| 操作 | メソッド | 状態コード | 返事 |
|---|---|---|---|
| 読む | GET | 200 | もの、または一覧（2.6） |
| 作る | POST | **201** | 作ったもの |
| 変える | PATCH | 200 | 変えたあとのもの |
| 消す | DELETE | **204** | なし |
| 付ける・外す（いいね・フォロー・リポスト） | **PUT で付け、DELETE で外す** | 200 | 新しい状態と数（例：`{ liked: true, likeCount: 5 }`） |

- 「付ける・外す」は、**何回呼んでも同じ結果**にする（もう付いていれば PUT は何もしないで 200、付いていなければ DELETE は何もしないで 200）。ボタンを2回押した・通信をやり直した、で数がずれないようにするため
- 変えるときは PATCH（送った項目だけ変える）

### 2.5 エラーのときの返事

**形**（SNS アプリと同じ形）

```json
{
  "code": "VALIDATION_ERROR",
  "message": "入力内容を確認してください",
  "errors": [
    { "field": "content", "message": "本文は280文字以内で入力してください" }
  ]
}
```

- `code`：画面が分かれ道に使う名前（英大文字と `_`）
- `message`：画面にそのまま出せる日本語。文言は各機能定義書の「エラーのとき」のとおり
- `errors`：入力の項目ごとの誤り。`field` は**画面と同じ camelCase の名前**。項目の誤りでなければ空の並び `[]`。版1.18：409 でも `CAPACITY_BELOW_PARTICIPANTS` だけは `errors` に `event.capacity` を入れる（画面が定員の欄の下に出せるように）
- エラーの詳細（SQL・例外の名前・スタックトレース）・パスワード・トークン・メールアドレスは返事にもログにも出さない（CLAUDE.md）

**状態コードの使い分け**

| 状態コード | `code` | いつ |
|---|---|---|
| 400 | `BAD_REQUEST` | URL の値・問い合わせの形がおかしい（読めない `cursor`、知らない `tab` など）。版1.20：送り直しの番号 `requestKey` の形の誤りもここ。版1.25：通知を既読にする `untilId` の形の誤りもここ（[notification.md](features/notification.md) 7章） |
| 401 | `UNAUTHENTICATED`・`INVALID_CREDENTIALS` | ログインしていない・アクセストークンの期限切れ（4.3）。ログインのメールアドレスかパスワードが違うときは `INVALID_CREDENTIALS`（画面はこの 401 では refresh しない。4.3） |
| 403 | `CSRF_TOKEN_INVALID` | CSRF のトークンがない・合わない・送り元（Origin）が違う（4.2）。**403 はこれだけに使う** |
| 404 | `POST_NOT_FOUND`・`USER_NOT_FOUND`・`BOOK_NOT_FOUND`・`BOOKSHELF_ENTRY_NOT_FOUND`・`GROUP_NOT_FOUND`・`COMMENT_NOT_FOUND`・`DRAFT_NOT_FOUND`・`NOT_FOUND`（URL がない）など（すべての名前と文言は 11.4） | ないもの・**見てはいけないもの**（N-25）・**他人のものの編集と削除**（N-24）。どれも同じ 404 にして、あるかどうかを分からせない |
| 409 | 機能ごとの名前（例：`USER_CHANGED`・`EVENT_CLOSED`・`CAPACITY_BELOW_PARTICIPANTS`・`DRAFT_LIMIT_REACHED`） | 入力の形は正しいが、**今の状態のせいで**できない（画面とログイン中の人が違う・締め切りのあと・定員を参加者の数より減らす・下書きが20件ある など）。アカウントの切り替えは 4.3、機能ごとの名前と文言は各機能定義書の API の章に書き、11.4 にまとめた |
| 422 | `VALIDATION_ERROR` など | 入力の形が決まりに合わない（文字数・必須・形式）。`errors` に項目を入れる。項目に結び付かない入力の誤り（自分をフォローする など）は、それぞれの名前（`CANNOT_FOLLOW_SELF` など。11.4）にし、`errors` は `[]` |
| 429 | `TOO_MANY_LOGIN_ATTEMPTS`・`MEDIA_BUSY` | **回数が多すぎる・混み合っている**。`TOO_MANY_LOGIN_ATTEMPTS` はログインの失敗が15分に10回を超えた（N-23）。文言は「しばらくしてから再度お試しください」。`MEDIA_BUSY`（版1.38。#138）は画像・動画の重い処理が重なっている（2.8）。文言は「ただいま混み合っています。少し待ってから、もう一度お試しください」、`errors` は必ず `[]`。503 にしないのは、画面が500台の `message` を出さず、5xx のアラームも鳴るため |
| 503 | `BOOK_SEARCH_UNAVAILABLE` | NDL サーチが止まっている・遅い・断られた（7章）。文言は「今は本を探せません。時間をおいて再度お試しください」（[book.md](features/book.md) 6章） |
| 500 | `INTERNAL_ERROR` | 思っていなかった失敗。画面は `message` を使わず、その操作の文言（「保存に失敗しました。時間をおいて再度お試しください」など。各機能定義書の「エラーのとき」）を出す。返事が届かないとき（通信の失敗）は「通信に失敗しました。時間をおいて再度お試しください」（[screen-design.md](screen-design.md)） |

- いくつもの条件に当てはまるときは、**次の順番**で確かめ、最初に当てはまったものを返す。① 403（CSRF）・401（ログイン）→ ② 409 `USER_CHANGED`（4.3）→ ③ 400（URL・問い合わせの形）→ ④ 404（ない・見てはいけない・他人のもの）→ ⑤ 何回呼んでも同じ操作で「もうそうなっている」なら何もせず 200（もう申し込んでいる・もうメンバー など）→ ⑥ 残りの 409（今の状態のせいでできない）→ ⑦ 422（入力の誤り）。request spec はこの順で期待する状態コードを決める（例：もう申し込んでいる人が締め切りのあとに申し込んだら 200、締め切りのあとに開催者が申し込んだら 409）。ただし例外として、記事の下書きの作成（POST `/api/articles/drafts`）だけは、入力の誤り 422 のあとに件数上限 409（`DRAFT_LIMIT_REACHED`）を返す（[article.md](features/article.md) 7.1）
- 版1.20：投稿・コメントを作る `requestKey`（[post.md](features/post.md) 7.2・[comment.md](features/comment.md) 7章）の形の誤りは ③ の 400。同じ番号のものがあるときの 201 は、投稿では ③ のすぐあと、コメントでは投稿がない 404（④）のあとに返す（返信先の 404・422 より先）
- 版1.20：**検索の言葉はログに残さない**。`config.filter_parameters` で、名前がちょうど `q` の項目だけを隠す（URL の問い合わせにも効く。`:q` と書くと `sequence` など q を含む名前がすべて隠れるので、`/\Aq\z/`）。SQL の行は `debug` のときだけ出るので、対象にしない
- 版1.21（版1.42 で記事の項目を反映）：**イベントの題名と会場、記事の題名と本文はリクエストパラメータのログに残さない**。`config/initializers/filter_parameter_logging.rb` の `filter_parameters` で、`/\Aevent\.(title|venue)\z/` に加え、パラメータ名が `title`・`blocks` と完全一致する項目（`/\Atitle\z/`・`/\Ablocks\z/`。承認制のグループのイベントや記事・下書きがログに残らないようにするため。手入力の本作成の `title` も含まれるが、`subtitle` などの類似名や SQL ログは対象外）をリクエストパラメータのログから伏せる
- **入力の誤りは 422**（Rails の決まり `:unprocessable_content` に合わせる）。SNS アプリ（Spring Boot）は 400 だったので、ここが前と違う
- 409 と 422 の分け方：**同じ入力を送り直したら通ることがあるか**で分ける。文字数の誤りは何度送ってもだめなので 422、締め切りは状態のせいなので 409
- Rails の例外は `ApplicationController` の `rescue_from` で、この形にそろえる（`ActiveRecord::RecordNotFound` → 404、`ActionController::ParameterMissing` → 400、自分で作るエラーのクラス → 409 など）

### 2.6 一覧と、続きの読み込み

**1つの形にそろえる**（SNS アプリでは、タイムラインは `before`／`after`、ユーザー検索は `offset` と、ばらばらだった）。

```json
{ "items": [ … ], "nextCursor": "eyJ0IjoiMjAyNi0xMi0yMFQwNTowMDowMC4xMjNaIiwiayI6MCwiaSI6MTIzfQ" }
```

| 決まり | 内容 |
|---|---|
| 件数 | **20件ずつ**（N-13）。画面からは変えられない |
| 続き | 続きを読むときは `?cursor={nextCursor}` を付けて同じ URL を呼ぶ。`nextCursor` が `null` なら終わり |
| 目印（カーソル） | サーバーが作る**中身を見せない文字列**（JSON を Base64url にしたもの）。画面は中身を読まない・作らない。読めない目印は 400 |
| 目印の日時 | **マイクロ秒（6けた）まで**入れる（`iso8601(6)`）。DB は `datetime(6)` なので、画面に出すミリ秒（2.3）で切ると、同じミリ秒の中でマイクロ秒が大きい行が次のページで抜ける。版1.20：実在しない日時（60秒・24時・2月30日など）の目印は 400（読んだ日時を同じ形に直して、元の文字と違えば断る） |
| 新しい順の一覧 | 目印は「日時＋id」。**タイムラインは「日時・種類（投稿かリポストか）・id」**（5.4。9章 #6 で抜け・重なりがないことを確かめた）。版1.29（#112）：投稿の行の目印は種類（k）を入れず「日時＋id」のまま、リポストの行だけ「日時・種類・id」。k のない目印は投稿（0）とみなす。k が 0・1 の整数でなければ 400。リポストした人の一覧は「id」だけ。グループのページの「投稿」も「日時＋id」（版1.21）。フォローの一覧といいねした人の一覧は、並びが id の新しい順なので「id」だけ（版1.10）。通知の一覧も id の新しい順なので「id」だけ（版1.25） |
| 並び順が複雑な一覧 | ユーザー検索（完全一致 → 前方一致 → 部分一致）・NDL の本の検索は、目印の中に「何件目から」を持つ |
| 目印をいじられたら | 目印に署名はしない。いじっても、見てよいものの中で読む場所が変わるだけ（見せる相手は SQL で毎回絞るため。5.3） |
| 2つの区切りがある一覧（版1.1） | 本のページとグループのページの「イベント」タブ（これから〈開始が近い順〉→ 終わった・中止〈開始の新しい順〉）・グループの「参加中」（メンバー〈参加した新しい順〉→ 承認待ち）は、目印の中に**どちらの区切りか**（`section`）も持つ。1つ目の区切りを読み終えたら、同じページの残りを2つ目の区切りの最初から埋める。版1.17：「参加中」の目印は、メンバーの区切りが `{ s: 1, t: 参加した日時, i: メンバーの行の id }`、承認待ちの区切りが `{ s: 2, i: 行の id }`。版1.18：「イベント」タブは `{ s: 1（これから）か 2（終わった）, t: 開始日時, i: イベントの id }`、自分のイベント（GET `/api/events`。区切りは1つ）は `{ t: 開始日時, i: イベントの id }` |

**例外（版1.1。#19 で各機能の API を決めたときに分かったもの）**

| 一覧 | 件数・続き | 理由 |
|---|---|---|
| コメント・返信 | **50件ずつ**。古い順なので、目印は「日時＋id」で**それより後**を読む | [comment.md](features/comment.md) 4.2（SNS アプリと同じ）。N-13 の20件はタイムラインの要件 |
| 参加中のグループ（投稿の「出す場所」。GET `/api/groups/postable`） | **ページ分けなしで全部**（`{ items }`。`nextCursor` を付けない） | M-01 の選ぶ欄に全部出すため。参加中のグループは多くならない |
| 記事の下書き（S-18） | ページ分けなしで全部（20件まで） | 1人20件までなので（[article.md](features/article.md) 4.2） |
| ハッシュタグを探す（S-08） | 20件まで。続きはない | [hashtag.md](features/hashtag.md) 4.3 |
| イベントの参加者（M-05） | ページ分けなし（定員は100人まで） | [event.md](features/event.md) 4.9 |

### 2.7 60秒ごとに聞く API

画面が60秒ごとに呼ぶ軽い API（ブラウザのタブが隠れている間は呼ばない。[timeline.md](features/timeline.md) 3.2・[notification.md](features/notification.md) 4.1）。

| URL | 返事 |
|---|---|
| GET `/api/timeline/new_count?tab={all\|following\|groups}&since={一覧の一番上の目印（2.6 の形。日時はマイクロ秒まで）}` | `{ count }`（自分の投稿は数えない。100 まで数えて止める。画面は 100 なら「100件以上」）。`since` には、タイムラインの一覧の返事に付く `headCursor`（一番上の1件の目印）を使う（版1.1。[timeline.md](features/timeline.md) の API の章） |
| GET `/api/notifications/unread_count` | `{ count }`（版1.25：90日以内の未読を **100 まで数えて止める**。画面は 100 なら「99+」） |

### 2.8 画像・動画を送る

[post.md](features/post.md) 3.2・[article.md](features/article.md) 3.3 の流れのとおり。

| もの | 送り方 | 置き場 |
|---|---|---|
| 投稿・記事・下書きの画像、アイコン、**本の表紙**（7.4） | 選んだときに、画面 → Rails（multipart）。Rails が中身を確かめ（Marcel）、縮小して WebP にし、S3 の一時置き場 `tmp/{利用者 ID}/…` に置く。返事は `{ key, url }` | 投稿や記録を保存するときに、一時置き場のキーを送る。サーバーは「自分の一時置き場のキーか」を確かめてから正式な場所へ移す |
| 動画 | Rails が署名付き URL（期限15分）を作り、画面から S3 の一時置き場へ直接 PUT。返事は `{ key, uploadUrl }` | 投稿を保存するときに、一時置き場のキーを送る。サーバーは自分のキーか確かめたあと、手元へ1回だけ落とし、ffprobe で確かめ、ffmpeg で付録（撮った場所など）を消して詰め直し、正式な場所へ置く（`copy_object` は使わない） |

- 見るための URL は、Rails が作る**期限付きの URL（1時間）**。DB にはキーだけを持つ（[database-design.md](database-design.md) 8章）
- 版1.11：画像を受ける所は `TemporaryImage`（確かめる・縮める・置く）にまとめ、`PostImage`・`CoverImage` が種類・大きさ・文言を持つ。投稿への付け外しは `PostMediaChange`（キーを確かめる → 正式な場所へ写す → 行をロックして保存 → 確定のあとに古いファイルを消す。保存できなければ写した分を消す）。写すのはほかの項目をすべて確かめたあとで、S3 を待つ間は行をロックしない
- 版1.13：アイコン（`IconImage`）は、真ん中を正方形に切ってから 400×400 にそろえる（小さい画像は切ったあとに広げる）。`TemporaryImage` は、1辺が 65,535px を超える画像も断り、縮めるのはプロセス全体で1つずつにする（終わるたびに `GC.start`。libvips のスレッドは1つ。版1.37：動画の ffprobe・ffmpeg と同じ鍵 `HeavyMedia::LOCK`。下）。一時置き場のキーの確かめと写しは `TemporaryImage.own_key?`・`copy`（表紙とアイコンで使う）
- 版1.30：動画の送る URL（`MediaStorage.upload_url`）は、大きさ（`content-length`）・種類・キー・期限を署名に入れる。**`whitelist_headers: [ "content-length" ]` を外さない**（SDK の初めの設定は大きさを署名に入れないので、外すと申告より大きいファイルを送れてしまう）。動画のキーは `tmp/{利用者 ID}/{16進32文字}.mp4` で、`PostVideo.own_key?` が確かめる（`TemporaryImage.own_key?` は広げない。アイコンと表紙に動画が通ってしまうため）。投稿への付け外しは、画像と同じ `PostMediaChange`
- 版1.36（画面）：送り先の URL は共通の `api`（Cookie・CSRF・`X-User-Id` が付く）でもらう。**S3 へは共通の `api` を使わず**、別の axios インスタンス（`withCredentials: false`・`withXSRFToken: false`）で `PUT` し、付けるヘッダーは `Content-Type: video/mp4` だけにする（Cookie・CSRF のトークン・利用者の ID を、よその場所へ送らない）。`uploadUrl` は、状態・ログ・`localStorage`・エラーの文に残さない。外す・投稿の画面を閉じる・使う人が替わると `AbortController` で中断し、番号で古い返事と進み具合を捨てる。自動では送り直さない（「もう一度送る」は送り先をもらい直す）
- 版1.37（#136）：メモリーを多く使う処理（画像の縮小・ffprobe・ffmpeg）は、**共通の鍵 `HeavyMedia::LOCK` で、画像と動画を通してプロセス全体で1つずつ**にする（どれも約1GB 使いうるので、重なると本番のコンテナ〈2GB〉が止まる）。S3 とのやりとりは鍵の外で行う。鍵を持ったまま取り直さない（`ThreadError` になる）。画像は、動画の確かめの終わりを待つことがある（版1.38：待つのは5秒まで。下）
- 版1.38（#138）：`HeavyMedia::LOCK` の順番待ちは**5秒まで**（`HeavyMedia::WAIT_SECONDS`）。空かなければ 429 `MEDIA_BUSY`。`Mutex` は時間を決めて待てないので、`Thread::SizedQueue` を使った鍵 `HeavyMedia::Lock` にした（[tech-stack.md](tech-stack.md) 6章）。動画は、その外側の席 `HeavyMedia::VIDEO` を `PostVideo.store` の始めから終わりまで持ち、**アプリ全体で1本ずつ**にする（S3 との出し入れの間も、Puma の3スレッドを2本以上使わせない）。席がふさがっていれば待たずに 429（S3 に触らない）。**順番は `VIDEO` → `LOCK`**。逆に取らない。どちらも DB のトランザクションの中で取らない
- 版1.38（#138）：投稿・編集が確定したら、使った動画の一時置き場のファイルを消す予約にする（`S3ObjectsDeleteJob`。同じ動画で重い処理をくり返させない）。混雑・保存の失敗・S3 の障害では消さない。画像の一時ファイルは対象にしない。同じ番号の投稿が重なって、あとのほうが「一時置き場にない」で失敗したら、`PostCreator` が同じ番号の投稿を探し直して返す（[post.md](features/post.md) 7.2）

---

## 3. 共通の JSON の形

いくつもの API が返す形を、ここで1回だけ決める。各機能定義書の API の章は、この名前を指す。**ここにない項目は返さない**（DB の行をそのまま返さない。CLAUDE.md）。`?` の付いた項目は「場合によって `null`」、**（出さない）** は「見てはいけない人への返事にはキーごと入れない」。

### 3.1 人

**UserSummary**（投稿した人・通知の人など、小さく出すとき）

| 項目 | 型 | 内容 |
|---|---|---|
| `id` | number | |
| `username` | string | `@` なし |
| `displayName` | string | |
| `iconUrl` | string? | アイコンの期限付き URL。未設定なら `null`（画面が初期のアイコンを出す） |

**UserListItem**（フォローのボタンを出す場所：ユーザー検索・フォロー一覧・いいねした人・参加者・メンバー・投稿の詳細の投稿者・コメントの人）＝ UserSummary に次を足す

| 項目 | 型 | 内容 |
|---|---|---|
| `isMe` | boolean | 自分か（自分にはフォローのボタンを出さない） |
| `following` | boolean | 自分がこの人をフォローしているか |
| `followedBy` | boolean | この人が自分をフォローしているか（「フォローされています」「フォローバック」。FL-02） |
| `bio` | string? | 自己紹介（一覧では画面が1行に切って出す。版1.1 で足した：いいねした人・フォローの一覧・ユーザー検索・承認待ちで出すため） |

**UserProfile**（プロフィール S-05・メニューの自分の数 M-08）＝ UserListItem に次を足す

（版1.6：作る順 4〈プロフィール・フォロー〉までは、`id`・`username`・`displayName`・`iconUrl`・`isMe`・`bio`・`joinedAt`・`readCount` だけを返す。フォローの項目と `draftCount` は、その機能を作るときに足す。版1.9：UserListItem と、UserProfile の `followingCount`・`followerCount` を返すようになった。まだないのは `draftCount` だけ。版1.14：ユーザー検索の API も UserListItem を返す。#60。版1.33：`draftCount` も返すようになった。自分を見るときだけ件数で、ほかの人は `null`。キーはいつも出す。#124）

| 項目 | 型 | 内容 |
|---|---|---|
| `joinedAt` | string | 登録した日時（「2026年12月から利用しています」） |
| `followingCount`・`followerCount` | number | |
| `readCount` | number | 読了した冊数（**公開の記録だけ**で数える。本人が見ても同じ。[database-design.md](database-design.md) 5.3） |
| `draftCount` | number? | 記事の下書きの数。**本人にだけ**入る（ほかの人には `null`） |

**Me**（GET `/api/auth/me`。ログインしている自分）＝ UserSummary に `email` を足す。メールアドレスを返すのはここだけ

### 3.2 本・本棚

**Book**

| 項目 | 型 | 内容 |
|---|---|---|
| `id` | number | |
| `title` | string | |
| `authors` | string? | 「、」でつないだ著者 |
| `publisher` | string? | |
| `publishedYear` | number? | |
| `isbn13` | string? | |
| `source` | string | `ndl`（NDL サーチから取り込んだ）・`manual`（手で入れた）（7.3） |

- **表紙の画像は持たない**（7.4。画面は題名入りの色カードを出す）

**BookCandidate**（NDL サーチの検索の結果。まだ取り込んでいない本）：`ndlId`・`isbn13?`・`title`・`authors?`・`publisher?`・`publishedYear?`・`bookId?`（もう取り込み済みなら、その本の id）・`myStatus?`（取り込み済みで自分の本棚にあれば、その状態。版1.1）

- 本の検索の返事は `{ items: BookCandidate[], nextCursor }`。手入力の本は NDL にないので、検索の結果には出ない（本のページ・本棚から開く）

**BookDetail**（本のページ S-09）＝ Book に次を足す：`ratingAverage?`（公開の記録の星の平均。小数1けた。0人なら `null`）・`ratingCount`・`statusCounts`（`{ read, reading, wantToRead }`。公開の記録だけ）・`myEntry?`（自分の BookshelfEntry。なければ `null`）

**BookshelfEntry**（本棚の記録）

| 項目 | 型 | 内容 |
|---|---|---|
| `id` | number | |
| `book` | Book | |
| `status` | string | `want_to_read`・`reading`・`read`（値は DB と同じ snake_case の文字。キーだけ camelCase にする） |
| `rating` | number? | 1〜5。読了のときだけ |
| `review` | string? | 感想 |
| `isPublic` | boolean | |
| `coverUrl` | string? | **自分でアップロードした表紙**の期限付き URL（7.4）。なければ `null` |
| `finishedAt` | string? | |
| `createdAt`・`updatedAt` | string | |

- 「自分だけ」の記録は本人にしか返さない（[database-design.md](database-design.md) 5.3）。本人以外への一覧には、そもそも入らない

**Review**（本のページの「感想」タブ）：`user`（UserSummary）・`rating?`・`review`・`updatedAt`

### 3.3 投稿

**Post**（タイムライン・プロフィール・本のページ・ハッシュタグ・グループのページで1件を出す形）

（版1.8：返事の項目は、機能ができた分だけ返す。#37 の時点の Post は `id`・`type`・`content`・`author`・`book`・`createdAt`・`editedAt`・`mine`・`canDelete`。PostDetail は `author` が UserListItem（版1.9）で、ほかは同じ形（POST・PATCH の返事は Post）、TimelineItem は `kind`（いつも `post`）と `post`。版1.10：Post に `likeCount`・`liked` を足した。#47。版1.11：Post に `media` を足した。#43。版1.12：Post に `commentCount`（投稿に直接付いたコメントの数）を足した。#51。版1.16：Post に `event`（EventSummary。イベントでなければ `null`）を足し、PostDetail では EventDetail にした。#66。版1.21：Post に `group`（グループの中なら `{ id, name, joinPolicy }`、外は `null`。GroupOption と同じ形）を足した。#86。版1.31：Post に `article`（ArticleCard。記事でなければ `null`。記事の `content` は `null`）を足し、PostDetail では ArticleDetail にした。#120。ほかの項目は、その機能を作るときに足す）

| 項目 | 型 | 内容 |
|---|---|---|
| `id` | number | |
| `type` | string | `normal`・`event`・`article` |
| `content` | string? | 本文（記事は `null`） |
| `author` | UserSummary | |
| `group` | `{ id, name, joinPolicy }`? | グループの中の投稿なら入る（「👥 グループ名」） |
| `book` | Book? | 付けた本・課題本 |
| `media` | Media[] | 画像・動画（なければ `[]`） |
| `event` | EventSummary? | イベント投稿のとき |
| `article` | ArticleCard? | 記事のとき |
| `createdAt` | string | 投稿した日時（記事は公開した日時）。並び順 |
| `editedAt` | string? | 編集した日時（「編集済み」） |
| `likeCount`・`commentCount`・`repostCount` | number | 見てよいものの中で数える |
| `liked`・`reposted` | boolean | 自分がしたか |
| `canRepost` | boolean | リポストできるか（承認制のグループの投稿は `false`。ボタンを薄く出す） |
| `mine` | boolean | 自分の投稿か（「…」の編集・削除） |
| `canDelete` | boolean | 消せるか（自分の投稿、または自分が管理するグループの投稿。版1.22：グループの管理者の分も `true` を返すようになった。`Post#deletable_by?`） |

- 本文の `#言葉` は、画面がサーバーと同じ決まり（[hashtag.md](features/hashtag.md) 3章）でリンクにする。ハッシュタグの一覧は返さない

**PostDetail**（投稿の詳細 S-04）＝ Post の `author` を **UserListItem** にし、次を足す：記事なら `article` を **ArticleDetail** に、イベントなら `event` を **EventDetail** にする

**TimelineItem**（タイムライン・プロフィールの「投稿」タブの1件）

| 項目 | 型 | 内容 |
|---|---|---|
| `kind` | string | `post`・`repost` |
| `repostedBy` | UserSummary? | リポストなら、リポストした人（版1.29：投稿の行には、キーもない） |
| `repostedAt` | string? | リポストした日時（並び順。版1.29：投稿の行には、キーもない） |
| `post` | Post | 元の投稿 |

**Media**：`{ type, key, url }`（`type` は `image`・`video`。`url` は期限付き URL）

### 3.4 イベント

**EventSummary**（カード）

| 項目 | 型 | 内容 |
|---|---|---|
| `title` | string | |
| `startsAt`・`endsAt`・`deadlineAt` | string | |
| `locationType` | string | `venue`・`online` |
| `venue` | string? | 会場 |
| `onlineUrl` | string | **（出さない）** 開催者と参加者への返事にだけ入る（N-25。[database-design.md](database-design.md) 5.3）。一覧・検索・通知・本のページ・リポストの返事には、相手がだれでも入れない |
| `capacity` | number | 定員（開催者は数えない） |
| `participantCount`・`waitingCount` | number | |
| `status` | string | `open`（募集中）・`full`（満席）・`closed`（締め切り）・`ongoing`（開催中）・`ended`（終了）・`canceled`（中止）。**サーバーが、返すときの時刻で決める**（[event.md](features/event.md) 3.1 の順） |
| `myRole` | string? | `host`（開催者）・`participating`（参加予定）・`waiting`（キャンセル待ち）。申し込んでいなければ `null` |
| `myWaitingNumber` | number? | キャンセル待ちの何番目か |

**EventDetail**（投稿の詳細と、申し込み・取り消し・中止〈POST `/api/posts/{id}/event_cancellation`〉の返事）＝ EventSummary に、`onlineUrl`（オンラインのイベントの開催者・参加者だけ）と `participantsPreview`（参加者のアイコン用。UserSummary を5人まで）を足す

- `onlineUrl` があるのは **EventDetail だけ**。一覧と Post の中の EventSummary には、開催者が見ても入れない（POST・PATCH の返事も EventSummary）。見せない人への返事は、値を `null` にするのではなく、キーごと出さない
- `participantsPreview` は**参加者だけ**を申し込んだ順に5人まで（開催者とキャンセル待ちの人は入れない）

### 3.5 記事

**ArticleCard**：`title`・`headerImageUrl?`（なければ `null`）・`excerpt`（書き出し。100文字を超えたら100文字＋「…」）・`readingMinutes`（読む時間の目安。文字の合計 ÷ 500 の切り上げで、最小1。版1.31）

**ArticleDetail** ＝ ArticleCard に `blocks` と `headerImageKey?`（編集の画面で見出し画像を残すため。版1.1）を足す。`blocks` の形は [database-design.md](database-design.md) 3.10 と同じで、画像のブロックだけ `imageKey` に加えて `imageUrl`（期限付き URL）を入れる（版1.31：`imageUrl` は返事にだけ付けて DB に入れない。送り返すと 422）

**ArticleDraft**：`id`・`title`・`headerImage?`（`{ key, url }`）・`blocks`・`group?`（`{ id, name, joinPolicy }`。版1.31：投稿の `group` と同じ GroupOption の形）・`book?`（Book）・`createdAt`・`updatedAt`

**ArticleDraftSummary**（下書きの一覧 S-18。版1.1）：`id`・`title`・`excerpt`（書き出し100文字。サーバーが `blocks` から作る）・`updatedAt`

版1.33（#124）：ArticleDraft の `headerImage`・`group`・`book` は、なければ `null`。`blocks` の画像のブロックは ArticleDetail と同じで `imageUrl` を付ける（DB には入れない）。一覧の返事は `{ items }` だけで、`nextCursor` を付けない（2.6）

### 3.6 コメント・グループ・通知・ハッシュタグ

**Comment**：`id`・`postId`・`parentCommentId?`・`rootCommentId?`・`replyTo?`（返信先のコメントを書いた人の UserSummary。返信のときだけ。「返信先：@ユーザー名」）・`content`・`author`（UserListItem）・`createdAt`・`likeCount`・`liked`・`replyCount`（そのコメントに**直接**付いた返信の数。「↩ 返信 N」）・`threadReplyCount`（一番上のコメントだけ。その下に並ぶ返信**すべて**の数。「返信を表示（N件）」。返信は `0`）・`mine`・`canDelete`（版1.1 で `replyTo`・`threadReplyCount` を足し、`replyCount` の意味を [comment.md](features/comment.md) 4.3 に合わせた）

**Group**

| 項目 | 型 | 内容 |
|---|---|---|
| `id`・`name` | | |
| `description` | string? | |
| `joinPolicy` | string | `open`・`approval` |
| `memberCount` | number | |
| `owner` | UserSummary | 管理者 |
| `myStatus` | string? | `owner`・`member`・`pending`（承認待ち）。どれでもなければ `null` |
| `createdAt` | string | |
| `applicationsToCancel` | number | 版1.21：**1件の返事にだけ**入る（一覧にはキーがない）。いま退会すると取り消しになる申し込みの数。承認制のグループのメンバーだけが1以上になる（[group.md](features/group.md) 7章） |

- 承認制のグループでも、ここに書いた項目は誰にでも返す（[features.md](features.md) 2.1）

**GroupMember**：`user`（UserListItem）・`joinedAt`・`isOwner`

**Notification**

| 項目 | 型 | 内容 |
|---|---|---|
| `id` | number | |
| `type` | string | [database-design.md](database-design.md) 3.20 の17種類 |
| `actor` | UserSummary? | した人（見るときの名前とアイコン。人のしたことでなければ `null`） |
| `subjectText` | string? | イベントの題名・グループ名（作ったときのもの） |
| `excerpt` | string? | コメント・返信の先頭 |
| `postId`・`commentId`・`groupId` | number? | 押したときの行き先 |
| `isArticle` | boolean | もとの投稿が記事か（文言の「投稿」を「記事」にする。[notification.md](features/notification.md) 3.3） |
| `readAt` | string? | 既読にした日時。未読なら `null`（版1.1 で `read` から変えた。画面は「`null` か、通知の画面を開いたときに既読にした日時と同じもの」に色を付ける。[notification.md](features/notification.md) の API の章） |
| `createdAt` | string | |

- 文言は**画面が `type` から作る**（文言の表は [notification.md](features/notification.md) 3.1 の1か所だけ。名前は見るときのもの）
- 版1.25（#100）：返すのは上の11項目だけ（`dedupeKey`・`recipientId` は出さない）。`excerpt` は、`postId` の投稿を今も見てよいときだけ（見られなければ `null`。`postId` はそのまま返す）。`isArticle` は、見られる投稿が記事のときだけ `true`。`readAt` はミリ秒まで（DB にはマイクロ秒まで入れる）

**Hashtag**：`name`（そろえた形。`#` なし）（版1.15 で `lastUsedAt` を外した。[hashtag.md](features/hashtag.md) 7章）

### 3.7 そのほかの形（版1.1 で足した）

**GroupOption**（投稿の「出す場所」の選ぶ欄と、Post の `group`。版1.21：`GroupOptionResource`）：`id`・`name`・`joinPolicy`

**GroupJoinRequest**（グループの設定 S-13 の「承認待ち」）：`user`（UserListItem）・`requestedAt`

**EventParticipants**（イベントの参加者 M-05）

| 項目 | 型 | 内容 |
|---|---|---|
| `host` | UserListItem | 開催者 |
| `participants` | UserListItem[] | 参加者（申し込んだ順） |
| `waitingCount` | number | キャンセル待ちの人数 |
| `waiting` | `{ number, user: UserListItem }[]` | **（出さない）** キャンセル待ちの人を順番どおりに。**開催者への返事にだけ**、先頭の100人まで入る（版1.18。ほかの人への返事には、キーごと出さない。[event.md](features/event.md) 4.9） |

**EventCopy**（イベントの複製 EV-10 の元。**開催者本人にだけ**返す）

| 項目 | 型 | 内容 |
|---|---|---|
| `title`・`content` | string | 題名・説明（投稿の本文） |
| `locationType` | string | `venue`・`online` |
| `venue` | string? | |
| `onlineUrl` | string? | 開催者本人のものなので入れる |
| `capacity` | number | |
| `book` | Book? | 課題本 |
| `group` | GroupOption? | 元の出す場所。グループの外は `null`。退会したあとも入れる（版1.23） |
| `groupPostable` | boolean | 元のグループに今も投稿できるか。グループの外は `true`（版1.23）。`false` なら画面は「自分のタイムライン」にして案内を出す（[event.md](features/event.md) 4.11） |

- 開始・終了・締め切り・画像・動画は入れない（入れ直してもらう。要件 6.1 #20）
- 上の表の項目だけを、いつも全部入れる（ないものは `null`。版1.23）

**AccountDeletionPreview**（退会 S-16 の「退会すると起きること」）

| 項目 | 型 | 内容 |
|---|---|---|
| `groups` | `{ id, name, memberCount }[]` | 消えるグループ（自分が管理者） |
| `hostedEvents` | `{ postId, title, startsAt, endsAt, participantCount, waitingCount }[]` | 中止になるイベント（自分が開いた、まだ終わっていない・中止していないもの） |
| `applications` | `{ postId, title, startsAt, myRole }[]` | 取り消しになる申し込み（`myRole` は `participating`・`waiting`） |

- ページ分けはしない（1人が持つ数は多くならない）
- 版1.28（#107）：`groups` は id の小さい順。`memberCount` はグループの画面と同じ数（`GroupStats`。承認待ちは入らない）。`hostedEvents` と `applications` は開始の早い順、同じなら id の小さい順（イベントの id）。ないものは空の配列
- 版1.28：自分のグループの中の、**ほかの人が開いた**イベントは `hostedEvents` に入らない（画面の文で「グループの中の投稿とイベントも消えます」と補う）。オンラインの URL・会場・説明・申し込んだ人は返さない（N-25）

---

## 4. ログインと安全のしくみ

### 4.1 ApplicationController（試して確かめた形）

**Rails の `protect_from_forgery store: :cookie` は、API だけの形ではそのままでは何もしない**ことが分かった（9章 #2）。理由は2つ。

1. Rails は「**セッションが無効なら CSRF の確かめを省く**」（`protect_against_forgery?` が `session.enabled?` を見る）。API だけの形にはセッションがないので、トークンなしの POST が通ってしまう
2. 本物のトークンを Cookie に保存する処理（`commit_csrf_token`）は、**セッションの仕組みからしか呼ばれない**。呼ばれないと毎回トークンが作り直され、正しいトークンでも断られる

そこで、Rails の仕組み（トークンの作り方・見た目を毎回変える仕組み・送り元の確かめ）はそのまま使い、足りない2か所を `ApplicationController` で補う。セッション（Rails がログイン状態を覚える仕組み）は JWT と役目が重なるので入れない。

```ruby
class ApplicationController < ActionController::API
  include ActionController::Cookies
  include ActionController::RequestForgeryProtection

  protect_from_forgery with: :exception, store: :cookie   # 本物のトークンは暗号化した HttpOnly の Cookie「csrf_token」
  self.forgery_protection_origin_check = true             # 送り元（Origin）も確かめる。モジュールを足すと false に戻るのでここで有効に
  self.allow_forgery_protection =                         # モジュールを足すと true に戻るので、環境の設定（test.rb は false）を効かせる
    Rails.configuration.action_controller.allow_forgery_protection != false
  before_action :underscore_params_keys                   # camelCase → snake_case（2.2）
  after_action :write_csrf_cookies

  rescue_from ActionController::InvalidAuthenticityToken do
    write_csrf_cookies                                    # 断るときも新しいトークンを渡す（画面は1回だけやり直せる）
    render json: { code: "CSRF_TOKEN_INVALID", message: "画面を再読み込みしてから、もう一度お試しください", errors: [] },
           status: :forbidden
  end

  private

  # Rails は「セッションが無効なら確かめを省く」。セッションがなくても必ず確かめる
  def protect_against_forgery?
    allow_forgery_protection
  end

  def underscore_params_keys
    self.params = params.deep_transform_keys { |key| key.to_s.underscore }
  end

  def write_csrf_cookies
    cookies["XSRF-TOKEN"] = { value: form_authenticity_token, same_site: :lax, secure: request.ssl? } # 画面が読める
    commit_csrf_token(request) # 本物のトークンを Cookie に保存（ふつうはセッションの仕組みが呼ぶ）
  end
end
```

- `config/application.rb` に `config.middleware.use ActionDispatch::Cookies` を足す（API だけの形には Cookie の仕組みがない。[tech-stack.md](tech-stack.md) 4.1）
- `config/initializers/alba.rb` に `Alba.inflector = :active_support`・`Alba.backend = :active_support`（2.2）

### 4.2 CSRF の決まり（[authentication.md](features/authentication.md) 7.2・[tech-stack.md](tech-stack.md) 4.2 の細かいところ）

| 項目 | 決まり |
|---|---|
| 本物のトークン | Rails が作り、暗号化した Cookie `csrf_token`（HttpOnly・SameSite=Lax・本番は Secure）に置く |
| 画面が読む Cookie | **`XSRF-TOKEN`**（HttpOnly にしない・SameSite=Lax・本番は Secure）。中身は本物のトークンを毎回違う見た目にしたもの（盗み見への対策。前の見た目のものも使える） |
| 画面が送るヘッダー | **`X-CSRF-Token`**（Rails が見る名前） |
| axios の設定 | `xsrfCookieName: 'XSRF-TOKEN'`（axios の初期値のまま）・**`xsrfHeaderName: 'X-CSRF-Token'`**（axios の初期値は `X-XSRF-TOKEN` なので変える）。同じオリジンなので、axios が POST・PUT・PATCH・DELETE に自動で付ける |
| 渡す時期 | すべての返事の `after_action` で新しい値にする。ただし **401 で止まった返事には付かない**（`before_action` で止まると `after_action` が動かない。9章 #2）。そこで、**ログインの要らない GET `/api/auth/csrf`（204）**を作り、画面は**起動したとき**に1回呼ぶ（新規登録・ログインの最初の POST のため） |
| 断られたとき | 403 `CSRF_TOKEN_INVALID` の返事にも新しい `XSRF-TOKEN` が付く。axios は**1回だけ**そのまま送り直す。2回目も 403 なら、画面に `message` を出す |
| 取り替える時期 | **ログイン・新規登録・ログアウト・退会（POST `/api/auth/withdraw`）**のときに `reset_csrf_token(request)` で取り替える（ログインの前に盗まれたトークンや退会前のトークンを使えなくする）。前のトークンは 403 になる |
| 送り元の確かめ | `Origin` ヘッダーがあれば、`https://{Host}` と同じでなければ 403。**本番は `assume_ssl` が要る**（HTTP として扱うと `http://` と比べて 403 になる。9章 #2）。**開発の Vite の proxy は `changeOrigin: false`** にする（`true` だと Host が Rails の住所に変わり、`http://localhost:5175` の Origin と合わずに 403。9章 #2）。本番は CloudFront が利用者の Host を ALB へ渡すこと（オリジンリクエストポリシー `Managed-AllViewerAndCloudFrontHeaders-2022-06`）が前提。版1.41：本番で、ブラウザからの投稿の POST が 201 で通った（[infrastructure.md](infrastructure.md) 12.1） |
| GET・HEAD | 確かめない（GET でものを変える API を作らない） |
| テスト | `config/environments/test.rb` は初期のまま `allow_forgery_protection = false`（ふつうの request spec ではトークンを付けない）。CSRF の spec だけ `ApplicationController.allow_forgery_protection = true` にして確かめる（9章 #2 の16の例） |

### 4.3 ログインの状態（[authentication.md](features/authentication.md) 7章の細かいところ）

| 項目 | 決まり |
|---|---|
| Cookie の名前 | アクセストークン **`access_token`**（Path `/api`）・リフレッシュトークン **`refresh_token`**（Path **`/api/auth`**。ログイン関係の API にだけ送る）。どちらも HttpOnly・SameSite=Lax・本番は Secure |
| 認証の API | POST `/api/auth/signup`・POST `/api/auth/login`・POST `/api/auth/logout`・POST `/api/auth/refresh`・GET `/api/auth/me`・GET `/api/auth/csrf`・GET `/api/auth/withdrawal_preview`・POST `/api/auth/withdraw`。細かい形は [authentication.md](features/authentication.md) の API の章 |
| 401 のとき | 画面は POST `/api/auth/refresh` を**1回だけ**呼んで、元の API をやり直す。同時にいくつも 401 になっても、refresh は**1本にまとめる**（待っている要求は、その結果を使う）。refresh も 401 なら、ログイン画面へ移して「ログインの有効期限が切れました。もう一度ログインしてください」 |
| refresh しない 401（版1.1） | **POST `/api/auth/login`・`/signup`・`/refresh`・`/logout` の 401 では refresh しない**（ログインの失敗 `INVALID_CREDENTIALS` を refresh でやり直さない・refresh が自分を呼び続けない）。GET `/api/auth/me` の 401 は、ほかの API と同じく refresh する（起動したときにアクセストークンだけ切れていることがあるため） |
| タブどうしの順番（版1.5） | refresh と logout は、ブラウザの **Web Locks**（名前 `hontomo-auth`）でタブどうしでも1つずつにする。2つのタブが同じリフレッシュトークンを同時に送ると、使い回しとみなされて全部ログアウトするため（[tech-stack.md](tech-stack.md) 6章 #37）。サーバーの使い回しの検知はゆるめない |
| 起動のとき（版1.5） | 画面は **GET `/api/auth/csrf` → GET `/api/auth/me`** の順に呼び（refresh の POST に CSRF トークンが要る）、済むまで画面を出さない。通信の失敗や 500 のときは、ログイン画面へ移さず「読み込みに失敗しました」と「もう一度読み込む」を出す |
| 書き込みを送る人（版1.19） | 画面は認証 API を除く書き込みに、送信を始めた人の ID が分かれば `X-User-Id` として付ける。送り直すときも同じ ID を送る。サーバーは Cookie で認証したあと、ヘッダーが送られ、その値が認証した人の ID と違うときは `409 USER_CHANGED` を返す。ヘッダーがなければ、Cookie で認証した人として処理する。版1.32（#122）：**退会（POST `/api/auth/withdraw`）は認証 API だが例外で付ける**（別のタブで B に切り替わったあと、A の退会の画面で押して B が消えないように）。 |
| 読み込みを送る人（版1.39。#143） | 画面は、ログイン中の **GET 全部**にも `X-User-Id` を付ける（`/auth/` は、退会の下見 GET `/api/auth/withdrawal_preview` と退会だけ）。版1.38 までは、通知の2つ・退会の下見・複製の元・グループのページの一覧などにだけ付けていた。理由：Cookie はタブで共通なので、別のタブで別の人に替わると、ヘッダーのない読み込みは新しい人として返り、古いタブに新しい人の中身が混ざる。サーバーは変えない（ヘッダーがあれば GET でも確かめる） |
| 読み込みが断られたとき（版1.39。#143） | 409 `USER_CHANGED` で断られた GET は、画面の上に理由と「もう一度読み込む」（ページごと読み込み直す）を出す（[screen-design.md](screen-design.md) 3.4。画面の中の「もう一度読み込む」は、何度押してもまた断られるため）。利用者の ID が変わったら消す。`verifyUser` を付けた読み込み（通知・退会の下見・複製の元・記事の下書き・記事を書く画面のグループ・グループの投稿とイベントの一覧・退会の前後のグループの確かめ直し）には出さない。通知・複製・退会は、同じ文を画面が自分で出す。**弱い所**：記事の下書き（一覧・開く）・記事を書く画面のグループの読み込み・グループの投稿とイベントの一覧は、理由を出さず「読み込みに失敗しました」のままになる（同じ画面のほかの読み込みも断られれば、上の知らせが出る） |
| 返事を受け取る人（版1.19） | 認証 API を除き、送信を始めた人が今の画面の人と違えば、成功・失敗の返事を画面に渡さない。認証の更新を待っている間に人が替わったときも送り直さない。同じ人で入り直していれば、返事は届く。版1.32（#122）：**退会の下見と退会は認証 API だが例外で**、人が替わったら成功・失敗の返事を画面に渡さない。 |
| 期限切れの文言（版1.5） | 「ログインの有効期限が切れました…」は、**この画面でログイン中だった人にだけ**出す。開いたばかりの人は、だまってログイン画面へ移す。refresh が 401 以外（通信の失敗・500）で失敗したときは、ログアウトの扱いにしない |
| ログインの失敗の回数（N-23） | `Rails.cache.increment("login_failures:#{数える単位}", 1, expires_in: 15.minutes)` で**失敗だけ**を数える。10回を超えたら、正しいパスワードでも 429 `TOO_MANY_LOGIN_ATTEMPTS`（[tech-stack.md](tech-stack.md) 4.3）。接続元の IP は 4.4 の `ClientIp`。版1.37：数える単位は `LoginAttemptLimiter.bucket(ip)`。IPv4 は住所ごと、**IPv6 は `/64` ごと**、`::ffff:` の形は IPv4 に戻してから数える。読めない値はそのまま |

### 4.4 接続元の IP（[infrastructure.md](infrastructure.md) 5章の持ち越し）

**決定：自分の小さな部品 `ClientIp` で、`CloudFront-Viewer-Address` を読む**（Rails の「信頼する中継」の設定は使わない）。

- Rails の初期の `request.remote_ip` は、`X-Forwarded-For` を右から見て「信頼する中継でない最初の住所」を使う。CloudFront → ALB を通ると、それは **CloudFront の拠点の住所**になり、全員が同じ IP に見える（9章 #1 で確かめた）。CloudFront の拠点の住所は数が多く、変わるので、信頼する中継の設定に並べるのは向かない
- `CloudFront-Viewer-Address` は CloudFront が付けるヘッダーで、ALB は自分の CloudFront からしか受けない（秘密のヘッダー `X-Origin-Verify`。[infrastructure.md](infrastructure.md) 6章）ので、利用者は偽れない
- 読むのは**本番だけ**（環境変数 **`TRUST_CLOUDFRONT=1`**。Fargate のタスクの環境変数に足す）。開発・テストは `request.remote_ip`
- 版1.37（#136）：本番のログの各行にも、この `ClientIp.from(request)` を付ける（`production.rb` の `config.log_tags`。`/64` にまとめる前の住所）。返事には出さない

```ruby
# app/lib/client_ip.rb
require "ipaddr"

module ClientIp
  HEADER = "HTTP_CLOUDFRONT_VIEWER_ADDRESS".freeze

  def self.from(request, trust_cloudfront: Rails.configuration.x.trust_cloudfront_viewer_address)
    if trust_cloudfront
      ip = parse(request.get_header(HEADER))
      return ip if ip
    end
    request.remote_ip
  end

  # IPv4 は "203.0.113.7:51234"、IPv6 は "2001:db8::1:51234"（角かっこなし。念のため "[…]:port" も読む）
  def self.parse(raw)
    return nil if raw.blank?

    value = raw.strip
    host = value.start_with?("[") ? value[/\A\[([^\]]+)\]/, 1] : value.rpartition(":").first
    return nil if host.blank?

    IPAddr.new(host).to_s
  rescue IPAddr::InvalidAddressError
    nil
  end
end
# config/application.rb： config.x.trust_cloudfront_viewer_address = ENV["TRUST_CLOUDFRONT"] == "1"
```

### 4.5 セキュリティのヘッダー（[infrastructure.md](infrastructure.md) 5章の持ち越し）

**決定：画面（S3 から配るもの）には CloudFront のレスポンスヘッダーポリシー、API（`/api/*`）には Rails が付ける。同じヘッダーを2か所で付けない。**

| ヘッダー | 画面（CloudFront の S3 への振り分け＝既定と `/assets/*`） | API（`/api`・`/api/*` の振り分け＝ALB → Rails） |
|---|---|---|
| `Strict-Transport-Security` | CloudFront：`max-age=63072000; includeSubDomains` | Rails の `force_ssl`（同じ値。[infrastructure.md](infrastructure.md) 4章） |
| `X-Content-Type-Options: nosniff` | CloudFront | Rails の初期のヘッダー |
| `X-Frame-Options` | CloudFront：`DENY` | Rails の初期のヘッダー（`SAMEORIGIN`） |
| `Referrer-Policy` | CloudFront：`strict-origin-when-cross-origin` | Rails の初期のヘッダー（同じ値） |
| `Content-Security-Policy` | CloudFront（下の内容） | 付けない（JSON しか返さない） |
| `Permissions-Policy` | CloudFront：`camera=(), microphone=(), geolocation=()` | 付けない |

- CloudFront のレスポンスヘッダーポリシーは、**S3 への2つの振り分け（既定と `/assets/*`）**に付け、`/api`・`/api/*` の振り分けには付けない（`nosniff` は JS・CSS にこそ要るため）
- CSP（`terraform/cloudfront.tf`）：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://{画像用バケット}.s3.ap-southeast-2.amazonaws.com; media-src 'self' blob: https://{同じ}; connect-src 'self' https://{同じ}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`。画像・動画は署名付き URL で S3 から直接読み、動画は直接送るので、そのバケットを許す。`'unsafe-inline'` はスタイルだけ（Vuetify のため）で、JavaScript には付けない。**Vuetify が `<style>` を足すかなど、細かい値はデプロイのときにブラウザのエラーを見て確かめて決める** → 版1.41：今の値のまま、本番で動画の投稿までの操作をして、違反は0件だった。画像の投稿（`img-src` の S3）は本番で試していない（[infrastructure.md](infrastructure.md) 12.1）

---

## 5. サーバーのクラス（難しい所だけ。ユーザーの決定）

テストが大事な所だけ、クラスの名前と役目を先に決める。ほかのクラス（ふつうのモデル・コントローラー・Alba のクラス）は実装のときの計画で決める。

### 5.1 一覧

| クラス | 置き場所 | 役目 | 呼ぶ所 | 必ず書くテスト |
|---|---|---|---|---|
| `EventParticipationService` | `app/services/` | 申し込み・取り消し・繰り上げ・中止（5.2）。版1.18：中止まで作った。定員と締め切りの変更は `EventChange`。版1.21：グループの投稿は、申し込む前にメンバーかを確かめ直す。退会でまとめて取り消す `withdraw_all(user:, events:)`（`Event.applied_by` が対象）。版1.22：承認制に変えるときの `withdraw_non_members(group:)`（版1.29：`locked_posts:` に、呼ぶ側がロックした投稿を渡せる）。版1.26：通知（#7〜#9・#12・#13）を作る。投稿の行を共有ロックしてから、イベントをロックする（5.2） | イベントの API・ほかのサービス | **同時の申し込み**（9章 #5 の形）・繰り上げが1回だけ・締め切りのあとは繰り上げない・定員を参加者の数より減らせない |
| `PostDeletionService` | `app/services/` | 投稿の削除（[database-design.md](database-design.md) 7.2 の「投稿」の①〜⑥）。版1.8：今は本人の投稿の行をロックして消すだけ。版1.10：いいねは DB の連鎖削除で消える。版1.11：画像のキーを集めて消し、確定のあとに S3 のファイルを消す（④〜⑥の画像の分）。版1.12：投稿の行をロックしたあと、`CommentTreeDeleter` でコメントを先に消す。版1.22：本人か、グループの管理者が消せる（id だけでロックしてから確かめる）。版1.25：READ COMMITTED にして、投稿の行のロックのあと、中止の通知以外を消す（`Notification.delete_for_posts`）。版1.26：終わっていないイベントの投稿なら、先にイベントをロックして中止の通知（#12。`post_id` なし）を作る。版1.31：S3 のキーは `PostFileKeys`（投稿の画像・動画と記事の画像。グループの削除・退会も同じ） | 投稿の削除の API（グループの削除は `GroupDeletionService`、退会は `AccountDeletionService` がそれぞれ自分で順番をまとめて消す） | イベントの中止の通知が残る・ほかの通知は消える・16段の返信も消せる・S3 のキーを集める |
| `GroupDeletionService` | `app/services/` | グループの削除（7.2 の「グループ」。版1.22：投稿の行を id の順にロックし、コメントを消し、画像のキーを集めて、グループを消す。版1.25：中の投稿の通知のうち中止の通知以外を、コメントより先に1回で消す。版1.26：中の終わっていないイベントを id の順にロックして中止の通知（#12）を作り、メンバーに削除の通知（#16）を作る。版1.31：中の記事の画像も消す。版1.33：そのグループに出す予定の下書きは、DB の `SET NULL` で自分のタイムラインに戻る。下書きの中身と画像は変えない） | グループの削除の API（退会は `AccountDeletionService` が自分で順番をまとめて消す） | 管理者だけ・深い返信も消える・画像のキーが漏れない・途中の失敗で何も消えない。中のイベントの申し込み者に中止の通知・メンバーに削除の通知（版1.26）。下書きは自分のタイムラインに戻る（版1.33） |
| `AccountDeletionService` | `app/services/` | 退会（7.2 の「退会」）。版1.28（#107）：READ COMMITTED の、いちばん外側のトランザクション。全体をクエリキャッシュなしにする。[database-design.md](database-design.md) 6.1 の10 の順でロックし、増えていたら・`Deadlocked` なら最初からやり直す（合わせて3回まで）。消すあとで `withdraw_all` を呼ぶ（5.2）。版1.29：ロックするグループと投稿に、自分がリポストしたものも入れる。版1.33：ロックするグループに下書きが指すグループを足し、`users` のあとで下書きを id の順にロックして画像のキーを集める | 退会の API | パスワード違いで何も消えない・途中の失敗で何も消えない・**本人のコメントに付いた他人の返信も消える**（要件 6.1 #22）・申し込んでいたイベントで繰り上げが起きる・`users` を指す表が増えたら落ちる・同時の操作（12通り） |
| `AccountDeletionPreview` | `app/services/` | 退会の下見（消えるグループ・中止になるイベント・取り消しになる申し込みを読むだけ。版1.28。3.7） | 退会の下見の API | ほかの人のものが入らない・SQL の本数がグループやイベントの数によらない |
| `WithdrawalPassword` | `app/services/` | 退会のパスワードの確かめ。失敗は `LoginAttemptLimiter` でログインと一緒に数える。bcrypt はトランザクションの外（版1.28） | 退会の API | 429 のときは bcrypt をしない・文字でない値・NUL 文字 |
| `ApiErrors` | `app/controllers/concerns/` | 例外を決まった形の JSON にする（2.5）。版1.28：`ActiveRecord::InvalidForeignKey` は、ログインしていた人がもういなければ 401（退会した人の別のタブからの保存）。いれば 500。本人の確かめはクエリキャッシュを使わない。サービスの中で 404 にしている所（いいね・フォローなど）は変えない | すべての API | いない → 401／いる → 500／ログインの要らない API → 500 |
| `GroupMembershipService` | `app/services/` | 参加・申請・退会・取り下げ・承認・お断り（版1.17）。どれも最初に `groups` の行をロックする（[database-design.md](database-design.md) 6.1 の7）。版1.21：承認制の退会で、中のイベントの申し込みを取り消す（READ COMMITTED）。版1.22：メンバーを外す `remove`（退会と同じ取り消し）。版1.26：申請（#14）と承認（#15）の通知 | グループの API | 同時の参加・承認と取り下げ・外すのと申し込み |
| `GroupLock` | `app/services/` | グループの行を排他ロックして、ブロックを呼ぶ（版1.22）。`owner` を渡すと管理者のグループだけ（違えば 404）。READ COMMITTED の、いちばん外側のトランザクション | `GroupMembershipService`・`GroupEditor`・`GroupDeletionService` | 使う側のテストで確かめる |
| `GroupEditor` | `app/services/` | 名前・説明・参加方法の変更（版1.22）。承認制 → 誰でも入れるは承認待ちを全員メンバーに、逆は `withdraw_non_members`。版1.29：逆の向きでは、先に、リポストのある投稿とイベントの投稿を id の順に共有ロックし、`withdraw_non_members` のあとにリポストを1,000件ずつ消す。版1.26：全員承認の #15 と、`withdraw_non_members` の中の #13 | グループの変更の API | 誤りがあれば何も変えない・型の違う値・同時の申し込みと申請 |
| `GroupCreator` | `app/services/` | グループと管理者の `member` の行を、1つのトランザクションで作る（版1.17） | グループの API | どちらかが作れなければ、何も残らない |
| `GroupSearch`・`JoinedGroups`・`GroupMemberList`・`GroupJoinRequestList` | `app/services/` | グループの一覧（探す・参加中・メンバー・承認待ち。版1.17） | グループの API | ページと区切りの境目・承認制のメンバーがメンバーでない人に出ない・承認待ちは管理者だけ |
| `GroupStats` | `app/queries/` | 並んだグループのメンバー数と自分の立場を、SQL 2回で読む（版1.17） | グループの API | グループの数によらず SQL は2回 |
| `PostableGroups`・`ReadableGroup` | `app/services/` | 投稿を出せるグループ（参加中の全部。名前の順）／中身を読むグループ（ない → 404、承認制でメンバーでない → 409。版1.21） | グループの API | 承認待ちは入らない・目印の 400 が 404・409 より先 |
| `CommentTreeDeleter` | `app/services/` | コメントと下の返信を id の大きい順に消す（7.3）。呼ぶ側が投稿の行をロックしておく。版1.28：`delete_all_by(user)`（その人のコメントすべてと下の返信。同じ並びの id と返信先をまとめて1回で読むので、コメントの数によらず SQL の本数は同じ） | コメントの削除・投稿の削除・上の2つ・退会 | 16段以上の返信 |
| `CommentCreator`・`CommentRemover` | `app/services/` | コメント・返信を書く・消す。最初に投稿の行をロックする（版1.12） | コメントの API | 同時の返信・削除・投稿の削除でデッドロックしない・他人のものは 404 |
| `CommentList` | `app/services/` | コメントと返信の一覧（版1.12） | コメントの API | 古い順・50件のページの境目 |
| `CommentStats` | `app/queries/` | 並んだコメントのいいね・返信の数と「自分がしたか」を、SQL 4回で読む（版1.12） | コメントの API | コメントの数によらず SQL は4回 |
| `CommentLikeCreator`・`CommentLikeRemover`・`CommentLikeList` | `app/services/` | コメントのいいね・取り消し・いいねした人の一覧（版1.12）。版1.25：`CommentLikeCreator` は、いいねを足す前に投稿の行を `FOR SHARE` でロックする（[database-design.md](database-design.md) 6.1 の9） | いいねの API | 同時に呼んでも1件・見られない投稿のコメントは 404 |
| `Post.visible_to(user)`（scope） | `app/models/post.rb` | 見せる相手の絞り込み（5.3） | **投稿を読むすべての所**（一覧・詳細・数・検索・通知の行き先・リポスト） | 承認制のグループの投稿が、メンバーでない人の一覧・詳細・ハッシュタグ・本のページ・数に出ない |
| `PostInput.find_group`・`recheck_group!` | `app/services/post_input.rb` | グループへの投稿の確かめ（版1.21）。`recheck_group!` は保存のトランザクションのいちばん先で、グループの行を共有ロックして確かめ直す。版1.22：読んだグループを `post.group` に入れ直す（ハッシュタグの記録が、ロックの前の古い参加方法を見ないように） | 投稿の作成 | メンバーでなければ 409・確かめたあとの退会は 409 で何も残らない・確かめる前に承認制に変わったら、ハッシュタグの日時を変えない |
| `TimelineQuery` | `app/queries/` | タイムラインの SQL（5.4）。版1.21：`tab=groups` と、グループのページの `by_group`。版1.29：投稿とリポストを混ぜる（返すのは `TimelineEntry` の並び）。並びと目印の前後は `TimelineOrder`（`Post`・`Repost` で共通） | タイムライン・プロフィールの「投稿」タブ・新しい投稿の数 | 抜け・重なりがない（**同じミリ秒でマイクロ秒だけ違う2行がページの境目をまたぐ場合も、作った目印の文字列を通して確かめる**）・リポストの元が見てはいけない投稿なら出ない・SQL の回数（N+1 なし） |
| `NotificationCreator` | `app/services/` | 通知を作る（[notification.md](features/notification.md) 3章の17種類を1か所で）。版1.25（#100）：`post_liked`・`comment_liked`・`commented`・`followed`。きっかけと同じトランザクションの中で呼ぶ。投稿を見られない人には作らない。`dedupe_key` の一意の違反は中で受ける。版1.26（#104）：`event_applied`・`participation_canceled`・`event_promoted`・`event_changed`・`event_called_off`・`events_removed`・`applications_revoked`・`join_requested`・`join_approved`・`group_deleted`。何人にもなるので `insert_all!`（1,000件ずつ）で作る | いいね・コメント・イベント・グループのサービス | 自分には知らせない・同じいいねの2回目は作らない（`dedupe_key`）・消した人本人に中止を知らせない・オンラインの URL を入れない |
| `NotificationList`・`NotificationReader` | `app/services/` | 通知の一覧（id の新しい順・90日以内）と、`untilId` までの未読を既読にする（版1.25。READ COMMITTED・`FOR UPDATE SKIP LOCKED`） | 通知の API | 自分あてだけ・90日の境目・ほかの処理が触っている行を待たずに飛ばす |
| `FollowCreator`・`FollowRemover` | `app/services/` | フォローする・やめる（版1.9）。版1.28（#107）：`FollowRemover` は、相手の退会と重なって `Deadlocked` になったら1回だけやり直す | フォローの API | 自分は 422・同時に呼んでも1件 |
| `FollowList`・`UserProfile` | `app/services/` | フォローの一覧／プロフィールの数と状態（版1.9） | ユーザーの API | 新しくフォローした順・ページの境目 |
| `ProfileUpdater` | `app/services/` | プロフィールを直す・アイコンを付ける・外す（版1.13） | ユーザーの API | 自分の一時置き場のキーだけ受ける・前のアイコンを消す・保存できなければ写した分を消す |
| `FollowStatus` | `app/queries/` | 見ている人と並んだ人の間のフォローを、SQL 2回で読む（版1.9） | フォローの一覧・プロフィール・投稿の詳細・ユーザー検索 | 見ている自分から見た値 |
| `UserSearch` | `app/services/` | ユーザー検索（版1.14） | ユーザーの API | 並び（完全一致 → 前方一致 → そのほか・フォロワーの多い順）・`%` と `_` はただの文字・ページの境目 |
| `RepostCreator`・`RepostRemover`・`RepostList` | `app/services/` | リポストする・取り消す・リポストした人の一覧（版1.29。[database-design.md](database-design.md) 6.1 の11） | リポストの API | 同時に呼んでも1件・承認制の投稿は 409・承認制への変更や投稿の削除・退会と重なっても 500 にしない |
| `PostLikeCreator`・`PostLikeRemover` | `app/services/` | 投稿にいいねする・取り消す（版1.10） | いいねの API | 同時に呼んでも1件・見られない投稿は 404 |
| `PostLikeList` | `app/services/` | いいねした人の一覧（版1.10） | いいねの API | 新しくいいねした順・ページの境目 |
| `HashtagText` | `app/lib/` | 本文からハッシュタグを取り出す・言葉をそろえる（版1.15） | ハッシュタグの記録・一覧・検索 | 画面と同じ表（`hashtag_cases.json`）・長い記号の並びでも遅くならない。版1.31：そろえる前に280文字を超える言葉は飛ばす |
| `HashtagRecorder` | `app/services/` | 投稿のハッシュタグを本文に合わせて記録し直す。投稿を保存したのと同じトランザクションの最後に呼ぶ（版1.15） | 投稿の作成・編集 | 同時に同じ新しいハッシュタグを使っても全員が成功・記録に失敗したら投稿も残らない |
| `HashtagPosts`・`HashtagSearch` | `app/services/` | ハッシュタグの投稿一覧・名前の検索（版1.15） | ハッシュタグの API | 見てよい投稿がないハッシュタグは出ない・`%` と `_` はただの文字・ページの境目 |
| `EventInput` | `app/services/` | 送られたイベントの項目の型を確かめて `Event` に入れる。日時は時差の付いた ISO 8601 だけ（版1.16。版1.18 で変更にも使う） | 投稿の作成・編集 | 時差なし・ない日は断る・決めた項目だけ読む・送ったキーだけ変える |
| `EventChange` | `app/services/` | イベントの変更。`PostEditor` がロックの外で確かめ、ロックの中でもう一度確かめて保存し、繰り上げる（版1.18）。版1.26：日時・場所が本当に変わったら、繰り上げの前に #10・#11 | 投稿の編集 | 定員を参加者の数より減らせない（ロックの中でも）・開始のあとと中止は断る・同時の申し込み |
| `EventParticipantList` | `app/services/` | イベントの参加者の一覧（版1.18） | イベントの API | 開催者でない人にはキャンセル待ちの名前を返さない・100人まで |
| `EventCopy` | `app/services/` | イベントの複製の元を読む。本人の id を SQL の条件にして探し、`groupPostable` を決める（版1.23）。グループの外かは投稿の `group_id` で決め、`group_id` があるのにグループがなければ（読む間に消えた）404 `POST_NOT_FOUND`（版1.24） | イベントの API | 他人のイベントは、ない投稿と同じ 404 で URL が漏れない・退会したグループは `false` |
| `EventPage` | `app/queries/` | イベントの投稿をイベントの順に読む。これから → 終わったの2つの区切り（版1.18。グループのタブでも使う） | 自分のイベント・本のイベント | ページと区切りの境目・終了のちょうど |
| `MyEvents`・`BookEvents` | `app/services/` | 自分のイベントの3つのタブ・本のイベント（版1.18） | イベントと本の API | タブごとに出るもの・出ないもの・URL を返さない |
| `EventStats` | `app/queries/` | 並んだイベントの人数と「見ている人の立場」を、SQL 3回までで読む（版1.16） | Post を返すすべての API | イベントの数によらず SQL は3回まで |
| `PostStats` | `app/queries/` | 並んだ投稿のいいねの数と「自分がしたか」・コメントの数を、SQL 3回で読む（版1.12）。版1.29：リポストの数と「自分がしたか」を足して5回 | Post を返すすべての API | 投稿の数によらず SQL は5回 |
| `TextNormalizer` | `app/lib/` | NFKC＋小文字にそろえる（[database-design.md](database-design.md) 1.2） | ユーザー・グループ・ハッシュタグの保存と検索 | 全角英数・半角カナ・ひらがなとカタカナは別のまま |
| `ArticleBlocks` | `app/lib/` | 記事のブロックの決まり（種類・キー・数・文字数・空を取り除く・書き出し・ハッシュタグに使う文字）。DB も S3 も触らない（版1.31） | `ArticleInput`・`Article`・`ArticleEditor`・`ArticleCreator` | 境目（100／101 など）・知らないキー・違う型・誤りの番号は送られたときのまま |
| `ArticleInput` | `app/services/` | 題名・見出し画像・ブロックをまとめて確かめて、422 を全部返す。使ってよい画像のキーは、自分の一時置き場か、今の記事にあるものだけ（版1.31）。版1.33：下書きでも使い（題名と本文は空でもよい）、下書きからの公開では `extra_keys` にその下書きのキーを渡す。版1.38：公開と編集（`required`）では、違うハッシュタグが101個以上なら `blocks` の誤りにする（`MAX_HASHTAGS = 100`。数え方は `HashtagText.names`） | 記事の公開・編集・下書き | 他人やほかの記事の画像を使えない・同じキー2回・順番・ハッシュタグ100／101個・ブロックをまたいで数える・下書きは断らない |
| `ArticleImages` | `app/services/` | 記事の画像を `articles/{年}/{月}` へ写す。保存できなければ写した分を消す予約。ロックの中で、そのまま使うキーが今もあるかを確かめ直す（版1.31）。版1.33：下書きは `drafts/{利用者 ID}` へ写す | 記事の公開・編集・下書き | 途中の失敗で写した分だけ消す・元がなければその欄の 422 |
| `ArticleCreator`・`ArticleEditor` | `app/services/` | 記事の公開・編集（版1.31。[article.md](features/article.md) 7.2）。編集は `Post.uncached` で、グループ（`FOR SHARE`）→ 投稿（`FOR UPDATE`）の順にロックしてから記事を読み直す。版1.33：下書きからの公開は `ArticleDraftRemover.remove` を同じトランザクションで呼ぶ（グループ → 投稿・記事 → 下書き）。送り直しが重なって下書きや画像がないと断られたら、`requestKey` の投稿を `Post.uncached` で探し直す。公開中に本人の退会が終わったら 401 | 記事の API | 同じ `requestKey` は1つ・同じ下書きから2つ作れない・編集と削除・退会・グループの退会と重なっても、使わないファイルが残らない |
| `ArticleDraftSaver` | `app/services/` | 下書きを作る・保存する（版1.33。[article.md](features/article.md) 7.1）。READ COMMITTED・クエリキャッシュなしで、作るときは グループ → `users` → 件数を数えて足す、直すときは グループ → 下書き（`FOR UPDATE`）の順にロックする | 下書きの API | 21件目を作らない（同時の2作成も）・抜けたグループのままの下書きを保存できる・保存と退会・グループの削除が重なってもデッドロックしない |
| `ArticleDraftRemover` | `app/services/` | 下書きを消す（版1.33）。本人の行を `FOR UPDATE` してキーを集め、行を消し、確定のあとに画像を消す予約。公開も同じ `remove` を使う | 下書きの削除の API・記事の公開 | 他人のものは 404・画像が全部予約に入る・失敗したら行もファイルも残る |
| `PostFileKeys` | `app/queries/` | 投稿と一緒に消える S3 のキー（投稿の画像・動画と記事の画像）を読む（版1.31） | 投稿・グループの削除、退会 | 見出し画像と文中の画像が1回ずつ消す予約に入る・残る記事の画像は入らない |
| `UserArticles` | `app/services/` | プロフィールの「記事」の一覧（版1.31） | ユーザーの API | 記事だけ・新しい順・20件・承認制の記事はメンバーと本人だけ |
| `ClientIp` | `app/lib/` | 接続元の IP（4.4） | ログイン | IPv4・IPv6・おかしな値 |
| `LoginAttemptLimiter` | `app/services/` | ログインの失敗の回数（4.3）。`bucket(ip)` で数える単位にそろえる（IPv6 は `/64`・`::ffff:` は IPv4）（版1.37） | `Login`・`WithdrawalPassword` | 同じ `/64` は合算・隣の `/64` は別・IPv4 の数え方は変わらない・空や読めない値で例外を出さない |
| `HeavyMedia` | `app/lib/` | 画像の縮小と ffprobe・ffmpeg の共通の鍵 `LOCK`（版1.37。2.8）と、動画の席 `VIDEO`。版1.38：どちらも待ち時間に上限のある `HeavyMedia::Lock`（`synchronize(wait:)`。取れなければ `ApiError.media_busy`） | `TemporaryImage`・`VideoCommand`・`PostVideo` | 画像と動画を同時に流しても、処理の中は1つ・例外のあとも鍵が残らない・上限の時間で 429・断られた側が他人の鍵を外さない |
| `NdlSearchClient` | `app/clients/` | NDL サーチを呼ぶ（7.2） | 本の検索の API | WebMock で：ISBN・言葉・続き・遅い・429・壊れた XML |
| `S3ObjectsDeleteJob` | `app/jobs/` | DB の確定のあとに S3 のファイルを消す（5.5）。版1.22：予約はキーを500個ずつに分ける | 削除のサービス | 失敗したらやり直し、3回だめならログに残す・500個を超えると仕事が分かれる |
| `PostVideo` | `app/services/` | 動画の決まり（大きさ・種類・長さ・文言）。`start_upload`（送る URL を返す）・`own_key?`・`store`（大きさを見る → 手元へ1回だけ落とす → 確かめる → 付録を消す → 正式な場所へ `put`）（版1.30）。版1.38：`store` の全体を `HeavyMedia::VIDEO.synchronize(wait: 0)` で1本ずつにする | POST `/api/media/videos`・`PostMediaChange` | 大きさと長さの境目・大きすぎれば落とさない・落とすのは1回だけ・`copy_object` を呼ばない・途中で失敗しても一時ファイルが残らない・2本目はすぐ断り、S3 に触らない |
| `VideoInspector` | `app/lib/` | ffprobe で `major_brand`・映像の形式・長さを読む。合否は決めない（版1.30） | `PostVideo` | 本物の ffprobe で見本の値・壊れたファイルで例外を出さない・`-f mov` と `-protocol_whitelist file` |
| `VideoCleaner` | `app/lib/` | ffmpeg で映像と音を作り直さずに詰め直し、付録を消す（`-c copy -map_metadata -1`）（版1.30） | `PostVideo` | **本物の ffmpeg で、位置情報と題名が消える**（`-map_metadata -1` を外すと赤になる）・映像と音は変わらない |
| `VideoCommand` | `app/lib/` | ffprobe・ffmpeg を流す共通の所。配列で渡す・`timeout`（ffprobe 10秒・ffmpeg 15秒）・環境変数は `PATH` だけ・メモリーの上限 1GB・同時に1つ（版1.37：画像の縮小と共通の鍵 `HeavyMedia::LOCK`）・道具がなければ `Unavailable`（500）（版1.30） | `VideoInspector`・`VideoCleaner` | 終了コードの扱い・秘密の環境変数を渡さない |
| `PostMediaChange` | `app/services/` | 投稿の画像・動画の付け外し（2.8）。版1.38：投稿・編集が確定したら、使った動画の一時置き場のキーを消す予約にする | `PostCreator`・`PostEditor` | 成功で一時キーを消す予約（確定のあと）・混雑と保存の失敗では残す |
| `PostCreator` | `app/services/` | 投稿する。同じ番号の送り直しには前の投稿を返す。版1.38：「一時置き場にない」で失敗したときも、同じ番号の本人の投稿を探し直す（`Post.uncached`） | POST `/api/posts` | 一時動画が消えたあとの重なりで2件にならない・クエリキャッシュがあっても返る・番号なしと別の人の番号は 422 のまま |

### 5.2 定員とキャンセル待ち（[database-design.md](database-design.md) 6章の書き方）

9章 #5 で、10人が同時に定員3人のイベントへ申し込む試験をした。**ロックなし**と、**ロックの前にふつうの読み取りをしてしまう形**は、どちらも10人とも参加になった（定員を超えた）。イベントの行をロックしてから数える形だけが、参加3人・キャンセル待ち1〜7番を5回とも守った。

版1.16：実装（#66）では、下のとおり**トランザクションを READ COMMITTED にする**。版1.26（#104）：**イベントの行より先に、投稿の行を `FOR SHARE` でロックする**。通知の行は投稿を指すので、足すと投稿の行にも共有ロックがかかる。投稿の編集・削除は 投稿 → イベントの順なので、先にロックしないと申し込みと待ち合ってデッドロックになる（このロックを外すと、同時のテストで `ActiveRecord::Deadlocked` が出た）。MySQL の初期の分離レベル（REPEATABLE READ）で、申し込みがまだないイベントの申し込みをロック付きで読むと、「行と行のすき間」までロックする。このすき間は別のイベントと共通なので、**別々のイベントへの同時の申し込み**が互いの追加を待ち合ってデッドロックになる（9章 #9。9章 #5 の試験はイベントが1つだけだったので見つからなかった）。READ COMMITTED はすき間をロックしない。

```ruby
# 申し込み・取り消し・繰り上げ・中止（event.md 4.3〜4.5・4.7、database-design.md 6章、detailed-design.md 5.2）。
# 確かめる順は 404 → もうそうなっていれば何もしない → 409 → 422（detailed-design.md 2.5）。
# 行のロックの順番は グループ → 投稿 → イベント → 申し込み。投稿の行は共有ロックする（通知の行が投稿を指すので、
# イベントを先にロックすると、投稿の編集・削除〈投稿 → イベント〉と待ち合う。database-design.md 6.1 の9）
class EventParticipationService
  def self.apply(event_id:, user:)
    with_locked_event(event_id, first: -> { check_group!(event_id, user) }) do |event, participations|
      next if participations.find_by(user_id: user.id) # もう申し込んでいる

      # 時刻はロックを取ったあとに読む（待っている間に締め切りを過ぎた人を入れない）
      raise ApiError.event_canceled if event.canceled_at
      raise ApiError.event_closed if event.closed?(Time.current)
      raise ApiError.host_cannot_apply if event.post.user_id == user.id

      seated = participations.where(status: "participating").count
      status = seated < event.capacity ? "participating" : "waiting"
      participations.create!(user: user, status: status)
      NotificationCreator.event_applied(event: event, user: user, status: status)
    end
  end

  def self.cancel(event_id:, user:)
    with_locked_event(event_id) do |event, participations|
      mine = participations.find_by(user_id: user.id) or next # 申し込んでいない
      raise ApiError.event_canceled if event.canceled_at
      raise ApiError.event_started if event.started?(Time.current)

      mine.destroy!
      if mine.status == "participating"
        NotificationCreator.participation_canceled(events: [ event ], user: user)
        promote!(event)
      end
    end
  end

  # 中止（event.md 4.7）。開催者だけ。もう中止なら何もしない。
  # 申し込みの行は消さない（「終わったイベント」に出すため）
  def self.call_off(event_id:, host:)
    with_locked_event(event_id) do |event, _participations|
      raise ApiError.post_not_found unless event.post.user_id == host.id
      next if event.canceled_at

      now = Time.current
      raise ApiError.event_ended if event.ended?(now)

      event.update!(canceled_at: now)
      NotificationCreator.event_called_off(event: event)
    end
  end

  # 繰り上げ（event.md 4.5）。必ず、イベントの行をロックしたトランザクションの中から呼ぶ
  def self.promote!(event)
    return if event.canceled_at
    return if event.closed?(Time.current) # 締め切りのあとは繰り上げない（要件 6.1 #3）

    participations = event.event_participations.lock
    free = event.capacity - participations.where(status: "participating").count
    return if free <= 0

    promoted = participations.where(status: "waiting").applied_order.limit(free).to_a
    promoted.each { |participation| participation.update!(status: "participating") }
    NotificationCreator.event_promoted(event: event, user_ids: promoted.map(&:user_id))
  end

  # いくつものイベントは、id の小さい順にまとめてロックする（別の取り消しと待ち合わないように。database-design.md 6.1）。
  # 先に、そのイベントの投稿を id の小さい順に共有ロックする。JOIN したままロックしない（行の順番が決まらないため）
  # 投稿をもうロックしてあるときは posts に渡す
  def self.lock_events(ids, posts: nil)
    posts ||= Post.where(id: Event.where(id: ids).pluck(:post_id)).order(:id).lock("FOR SHARE").index_by(&:id)
    Event.where(id: ids).order(:id).lock.to_a.each { |event| event.association(:post).target = posts[event.post_id] }
  end

  # イベントの行をロックして、申し込みは「いつも」ロック付きで読む。
  # first は、イベントの行をロックする前に、同じトランザクションの中で行うこと（ロックの順番のため）。
  # ★いちばん外側で呼ぶ（ほかのトランザクションの中から呼ぶと TransactionIsolationError）。
  # MySQL の初期の REPEATABLE READ だと、申し込みがまだない別々のイベントへ同時に申し込むと、
  # 行と行のすき間のロックを待ち合ってデッドロックになる
  def self.with_locked_event(event_id, first: nil)
    EventParticipation.transaction(isolation: :read_committed) do
      first&.call
      post = lock_post(event_id)
      event = Event.lock.find_by(id: event_id) or raise ApiError.post_not_found
      event.association(:post).target = post # あとで読み直さない
      yield event, event.event_participations.lock
    end
  end

  # イベントの行より先に、投稿の行を共有ロックする。中身は本人の確認に使うだけで、見せる相手の確かめは
  # 呼ぶ側（コントローラーと check_group!）が済ませているので、ここは visible_to を通さない
  def self.lock_post(event_id)
    post_id = Event.where(id: event_id).pick(:post_id)
    Post.lock("FOR SHARE").find_by(id: post_id) or raise ApiError.post_not_found
  end

  # グループの投稿のイベントは、グループの行を共有ロックしてから、見てよいかを確かめ直す。
  # コントローラーの確かめのあとに退会した人を申し込ませない（退会は同じ行を排他ロックする）。
  # 誰でも入れるグループでもロックする（参加方法の変更と順番にするため）。クエリキャッシュは使わない
  def self.check_group!(event_id, user)
    Post.uncached do
      post_id, group_id = Post.joins(:event).where(events: { id: event_id }).pick(:id, :group_id)
      raise ApiError.post_not_found unless post_id
      next unless group_id

      Group.lock("FOR SHARE").find_by(id: group_id)
      raise ApiError.post_not_found unless Post.visible_to(user).exists?(id: post_id)
    end
  end
  private_class_method :lock_events, :with_locked_event, :lock_post, :check_group!
end
```

- 版1.21（#86）：**グループのメンバーを確かめ直すときは、グループの行を `FOR SHARE` でロックしたあと、クエリキャッシュを使わずに読む**（`Post.uncached`）。ロック付きの読み取りはキャッシュを使わないが、キャッシュを消すこともしない。同じリクエストの中で先に確かめた「参加中」が残り、そのあとの退会を見落とす（`PostInput.recheck_group!` で実測）
- 版1.21：申し込みの共有ロックがないと、退会と申し込みを同時に行ったとき、抜けた人の申し込みが20回中19回残った。ロックありは0回（MySQL 8.4.13）
- 版1.21：`withdraw_all` は、**いちばん外側が READ COMMITTED のトランザクション**の中から呼ぶ。対象のイベント（`Event.applied_by`。中止しておらず、終了の前で、自分の申し込みがある）の id を集め、id の小さい順にまとめてロックし、自分の申し込みもまとめてロックして読む。消した人が参加者なら `promote!`。繰り上げは、イベントごとに `promote!` を呼ぶ（1件ごとに数え直すため。SQL はイベントの数だけ増える。本数はテストで見張る）。版1.26：`lock_events` は、対象のイベントの投稿も id の小さい順に共有ロックする。参加者だったイベントの #8 をまとめて1回で作ってから、繰り上げる。版1.28（#107）：退会も、`events: Event.all` で呼ぶ（投稿とグループを消した**あと**）。退会では投稿とイベントを先に排他ロックしてあるので、`lock_events` は待たない。ここで作る #8 は、した人が退会した人なので、`users` の行の削除で一緒に消える
- 版1.22（#90）：`withdraw_non_members(group:)` は、**グループの行を排他ロックした READ COMMITTED の中**から呼ぶ。中止しておらず終了の前で、`member` の行がない人の申し込みがあるイベントの id を集め、id の小さい順にまとめてロックし、その申し込みをロックして読んで**1回で消してから**、「参加」を消したイベントだけ `promote!` する（先に繰り上げると、メンバーでないキャンセル待ちの人が参加者になる）。`withdraw_all`（1件ずつ消す。今のまま）と共通なのは、id の順にまとめたロック（`lock_events`）と、中止・終了の判定（`Event#active?`。scope の `Event.active` と同じ決まり）。申し込みは `FOR SHARE` でグループを読むので、この間にメンバーでない人の行は増えない。版1.26：消した申し込みの人に #13 を作ってから、繰り上げる

- **決まり（9章 #5 の落とし穴）**：**人数・キャンセル待ちの先頭・自分の行は、どこで読むときも `.lock` を付ける**（READ COMMITTED でも、ロックなしの読み取りは、ほかの人が確定する前の人数を数えてしまう）
- **分離レベルは、いちばん外側のトランザクションでしか指定できない**（中から指定すると `ActiveRecord::TransactionIsolationError`）。いくつものイベントを触るとき（退会・グループの削除・グループの退会）は、外側を `isolation: :read_committed` にして、`Event.where(id: ids).order(:id).lock.to_a` で**先に id の小さい順にまとめてロック**する（[database-design.md](database-design.md) 6.1 の5）
- 版1.18：定員と締め切りの変更は `EventChange` で行う。`PostEditor` がイベントの投稿を直すときだけトランザクションを `isolation: :read_committed` にし、投稿の行 → イベントの行の順にロックしてから確かめ直して保存し、`promote!` を呼ぶ。版1.26：保存のあと、日時か場所が変わっていれば #10・#11 を作ってから `promote!` する
- **ロックの外では、ロック付きの読み取りをしない**（版1.18。画像を写す前の確かめで参加者を `.lock` で数えると、ほかの申し込み・取り消しと待ち合ってデッドロックになった。MySQL 8.4.13 の同時のテストで確かめた）。ロックの外の確かめはふつうの読み取りにして、ロックの中でもう一度確かめる

### 5.3 見せる相手（[database-design.md](database-design.md) 5章の書き方）

```ruby
class Post < ApplicationRecord
  VISIBLE = <<~SQL.squish.freeze
    posts.group_id IS NULL OR posts.user_id = :me
    OR EXISTS (SELECT 1 FROM `groups` g WHERE g.id = posts.group_id AND g.join_policy = 'open')
    OR EXISTS (SELECT 1 FROM group_memberships gm
               WHERE gm.group_id = posts.group_id AND gm.user_id = :me AND gm.status = 'member')
  SQL

  def self.visible_to(user)
    where(VISIBLE, me: user.id)
  end
end
```

- 版1.21（#86）：`LEFT JOIN` でなく `EXISTS` にした（`visible_to(…).lock` で `groups` の行まで排他ロックがかからないように。[database-design.md](database-design.md) 5.1）。投稿を読む所は必ずここを通す。通らないのは、本人の投稿だけを読む所（送り直し・編集）、グループの管理者による削除も含む投稿の削除（`PostDeletionService`：id ロック後に本人または管理者を確認）、イベントの複製（`EventCopy`：本人のイベントのみ SQL 条件で取得）、行のロックだけの所（コメントの削除）であり、いずれも権限確認を行うため公開範囲の漏れはない
- 値は必ず `:me` のように**名前で渡す**（N-26。文字のはめ込みで SQL を作らない）
- 詳細・コメント・いいね・申し込みなど、**1件を触る API はすべて `Post.visible_to(current_user).find_by(id:)` で探す**。見てはいけなければ `RecordNotFound` → 404（2.5）
- 本棚は `BookshelfEntry.visible_to(user)`（`is_public = TRUE OR user_id = :uid`）。オンラインの URL は Alba のクラスの中で、開催者・参加者のときだけキーを足す（3.4）

### 5.4 タイムラインの SQL（[database-design.md](database-design.md) 5.2 の持ち越し）

版1.29（#112）で、リポストを混ぜる形を作った（下は作った形。版1.0 の `UNION ALL` の SQL は使わない。結果は同じで、SQL の文字列を組み立てずに済み、`Post.visible_to` をそのまま使えるため）。

1. **候補を読む**：投稿とリポストを、**別々に21件ずつ**、日時と id（リポストは中の投稿の id も）だけ読む。どちらも `Post.visible_to` を通す。目印があれば、その前（新しい数は、その後ろ）だけ
2. **アプリで混ぜる**：並び順は**日時↓ → 種類↓（リポストが先。投稿0・リポスト1）→ id↓**（同じ日時の投稿とリポストがあっても、順番が1つに決まる）。上から21件を取り、20件を出す。目印は、20件目の「日時・種類・id」（投稿の行は種類を入れない）
3. **中身をまとめて読む**：出す行の投稿（`Post.visible_to` と `Post::CARD_ASSOCIATIONS`）と、リポストと人（`includes(:user)`）。リポストは、もう一度 `Post.repostable` で絞る（間に承認制へ変わることがある）。1 と 3 の間に消えた投稿・人の行は捨てる（目印は、捨てる前の20件目から作る）

| 一覧 | 投稿 | リポスト |
|---|---|---|
| 「すべて」 | グループの外 | 全員の |
| 「フォロー中」 | グループの外の、自分とフォローしている人 | 自分とフォローしている人の |
| 「グループ」・グループのページ | 参加中のグループ・そのグループ | 出さない |
| プロフィールの「投稿」 | その人の | その人の |

- **リポストの元の投稿**は、`Post.visible_to` に加えて `Post.repostable`（グループの外か、誰でも入れるグループ）で絞る
- **「フォロー中」タブは `follows` から始める**：`JOIN (SELECT following_id AS uid FROM follows WHERE follower_id = :me UNION ALL SELECT :me) f ON f.uid = posts.user_id`（リポストは `reposts.user_id`）。こうすると、フォローした人ごとに索引 `(user_id, created_at, id)` を使う（9章 #6）。`IN (サブクエリ)` の形は、公開の投稿を全部たどってしまった
- 値は `:me` のように**名前で渡す**（`Post.sanitize_sql_array`）
- 「グループ」タブは、`posts` だけを、自分が `member` のグループ（`JOIN group_memberships`）で読む。グループのページは `TimelineQuery.by_group(viewer:, group:, position:)`。プロフィールは `TimelineQuery.by_author(viewer:, author:, position:)`
- 新しい数は、投稿とリポストをそれぞれ100件で止めて数え、足して100で止める
- **実装した形の速さ**（版1.29。テスト用の DB。投稿10,000件・リポスト32,000件・400人・フォロー200件、7回の中央値）：「すべて」「フォロー中」とも、1ページ目も真ん中も、JSON を作るまで約7ms（20件）。新しい数は1ms 未満。EXPLAIN は、「すべて」が投稿 `(group_id, created_at, id)`・リポスト `(created_at, id)`。「フォロー中」は `follows` から始まり、リポストは `(user_id, created_at, id)`、投稿は `(user_id, request_key)` を `user_id` で使って並べ直した（1人25件ずつの件数では、この形が選ばれた）

### 5.5 消すときと S3 のファイル（[database-design.md](database-design.md) 7章の持ち越し）

- 7.2 の順番は、5.1 の削除のサービスにそのまま書く。消す前に S3 のキーを集めておき、**DB の確定のあと**に `S3ObjectsDeleteJob` を予約する（Rails の `ActiveRecord.after_all_transactions_commit { … }` の中で `perform_later`）
- 版1.22：予約は `S3ObjectsDeleteJob.schedule(keys)` が、**キーを500個ずつ**の仕事に分ける（仕事の表の `arguments` は 64KB まで）。1つの予約が失敗しても残りは予約し、失敗した分のキーをログに残す
- `S3ObjectsDeleteJob`：S3 の `DeleteObjects`（1回に1,000個まで）で消す。失敗したら Solid Queue が**間をあけて3回まで**やり直す（`retry_on … attempts: 3`）。それでもだめなら、消せなかったキーをログ（CloudWatch Logs）に残して終わる。DB は戻さない（[database-design.md](database-design.md) 7.4）
- 残ったファイルの片付けは、ログを見て手で消す（このアプリの大きさでは、自動の片付けの仕組みは作らない）。一時置き場 `tmp/` は S3 のライフサイクルの決まりで1日で消える（[infrastructure.md](infrastructure.md) 3章）

---

## 6. 決まった時刻の仕事（[tech-stack.md](tech-stack.md) 5章・[notification.md](features/notification.md) 4.4 の持ち越し）

| 仕事 | クラス・コマンド | いつ | 消すもの |
|---|---|---|---|
| 古い通知を消す（NT-05） | `DeleteOldNotificationsJob`（アプリ独自） | **毎日 3:00（日本時間）** | `created_at` が90日より前の通知 |
| 期限の切れたリフレッシュトークンを消す | `DeleteExpiredRefreshTokensJob`（アプリ独自） | **毎日 3:10（日本時間）** | `expires_at` が今より前の行（取り消した行も、期限までは残す。使い回しの検知に使うため。[authentication.md](features/authentication.md) 7.1） |
| Solid Queue 自身の完了ジョブ記録を掃除する | `SolidQueue::Job.clear_finished_in_batches(sleep_between_batches: 0.3)`（Solid Queue 標準コマンド） | **毎時 12分**（`every hour at minute 12`） | 完了した Solid Queue のジョブ記録 |

```yaml
# config/recurring.yml（本番だけ。開発・テストは Solid Queue を動かさない）
production:
  clear_solid_queue_finished_jobs:
    command: "SolidQueue::Job.clear_finished_in_batches(sleep_between_batches: 0.3)"
    schedule: every hour at minute 12
  delete_expired_refresh_tokens:
    class: DeleteExpiredRefreshTokensJob
    schedule: "10 3 * * * Asia/Tokyo"
  delete_old_notifications:
    class: DeleteOldNotificationsJob
    schedule: "0 3 * * * Asia/Tokyo"
```

- 一度に全部消さず、**1,000件ずつ**消す（`in_batches(of: 1000).delete_all`）。DB を長くロックしないため
- 仕事の中身は RSpec で直接確かめる。`recurring.yml` の時刻の書き方が正しく読めるか（タイムゾーン付きの書き方）は、テストで確かめる（版1.25：`delete_old_notifications` の次の実行が日本時間の 3:00 になることを確かめた）
- 通知の一覧と未読の数も、念のため90日より古いものは出さない（消すのが遅れても見えないように）。境目は、ちょうど90日前は出て消えない、1秒でも古ければ出ず消える

---

## 7. 本の API（[book.md](features/book.md) の持ち越しと、表紙の変更）

### 7.1 何が変わったか（2026-12-20。調べて分かり、ユーザーが決めた）

基本設計では「本の情報は NDL サーチ、表紙は openBD の画像の URL」だった。詳細設計で調べたところ、**openBD の表紙はほぼ使えない**と分かった。

| 調べたこと | 結果 |
|---|---|
| openBD の書誌 API で7冊（「こころ」「吾輩は猫である」などの有名な本を含む） | 6冊は書誌があったが、**表紙の URL（`summary.cover`）は全部空**。表紙の URL は 404 |
| openBD のお知らせ | 2023年に元のデータの配信が止まり、国立国会図書館のデータに切り替え。「書影の収録範囲は大幅に低下」と告知されていた |
| NDL サーチの書影の URL | 403 で断られた |
| Open Library の表紙 | 7冊とも 404（日本の本はほぼない） |
| Google Books | API の鍵が要り、規約で長い保存・キャッシュが制限される（以前に外した理由と同じ） |
| 版元ドットコムの書影 | 7冊中6冊が取れたが、本のページに「書影利用可否不明」と出ており、利用条件のページは読めなかった |

**ユーザーの決定**
1. **表紙は「題名入りの色カード」が基本**。外部の表紙は使わない（openBD をやめる）
2. **表紙は、必要なら利用者が自分の本棚の記録にアップロードできる**（7.4）
3. **本の情報は「NDL サーチ＋手入力」の両方**（7.3）

### 7.2 NDL サーチ（`NdlSearchClient`）

**決定：OpenSearch を使う**（SRU は続けて呼ぶと 429 で断られ、試せなかった。OpenSearch は実際に呼んで、使える項目を確かめた）。

| 項目 | 決まり |
|---|---|
| URL | `https://ndlsearch.ndl.go.jp/api/opensearch` |
| ISBN で探す | 検索の言葉が ISBN の形（ハイフンありなしの10けた・13けた）なら、13けたにして `isbn={ISBN}`（確かめた：1件ちょうど返る） |
| 言葉で探す | **題名（`title=`）だけ**。著者（`creator=`）では探さない（NDL の返事に30〜60秒かかることがあり、20秒で打ち切ると失敗が多い。2026-12-26、ユーザーの決定。[tech-stack.md](tech-stack.md) 6章）。`any=`（どこかに含む）は論文・記事まで混ざるので使わない |
| 本だけに絞る | いつも `mediatype=books&dpid=iss-ndl-opac` を付ける（2026-12-26 に呼んで、図書だけになることを確かめた。`dpid` は「国立国会図書館の書誌だけ」の指定で、CC BY と互換の条件を守るためにも必ず付ける） |
| 件数・続き | `cnt=20`・`idx={何件目から。1から数える}`（確かめた）。総件数は `openSearch:totalResults`。続きの目印（2.6）に `idx` を入れる。続きは500件目まで（501件目からは取れない）。読めずに捨てる行があるので、続きがあるかは返した件数ではなく総件数で決める |
| 取る項目 | 題名 `dc:title`・著者 `dc:creator`（いくつも出る）・出版社 `dc:publisher`・出版年 `dc:date`・ISBN `dc:identifier[@xsi:type="dcndl:ISBN"]`（ハイフンありもなしもある → 正しい最初の1つを13けたに）・NDL の ID `dc:identifier[@xsi:type="dcndl:NDLBibID"]`（なければ `guid` の URL の最後の部分）・巻 `dcndl:volume` |
| 整え方 | 上下巻は `dc:title` が同じなので、**題名のうしろに巻を付ける**。著者は生没年を取り、姓に漢字かひらがながあれば「姓 名」、ほかは「姓, 名」にして「、」でつなぐ。列より長い値は切る。出版年は `dc:date` の4けた（1000〜来年でなければ空）。題名か NDL の ID のない行は捨てる |
| 待つ時間 | つなぐまで3秒・答えまで**20秒**で打ち切る（1回の読み取りを待つ長さ。合わせておおむね23秒。[book.md](features/book.md) 3.2）。自動のやり直しはしない |
| 同時に待つ数 | 1つのプロセスで2つまで（`Concurrent::Semaphore` の `try_acquire`。Puma のスレッドは3本）。3つ目は待たせずに 503 |
| 取り込み済みの印 | 結果の本に、`ndl_id` **か** `isbn13` が同じ本があれば `bookId`、自分の本棚にあれば `myStatus` を付ける（手で先に入った本も見つける）。まとめて引く |
| 呼ぶ回数を減らす | **同じ検索（そろえた言葉＋`idx`）の答えは Rails のキャッシュに1時間置く**。NDL は短い間隔で続けて呼ぶと 429 で断る（試験の間に何度も断られた）。`User-Agent` は `Hontomo/1.0` |
| 取り込み（版1.1） | 検索の答えの1件ずつを、**NDL の ID ごとにも**キャッシュに1時間置く（`ndl:item:{ndlId}`）。取り込みの API（POST `/api/books/import { ndlId }`）は、**画面から本の情報を受け取らず**、このキャッシュから読んで保存する（画面がいじった題名で本を作らせない）。**検索の返事を返すたびに**（検索の答えをキャッシュから出したときも）、1件ずつのキャッシュを書き直して期限を1時間に延ばす（検索した直後に期限が切れないように）。キャッシュにないとき（検索から1時間たった）は 409 `BOOK_CANDIDATE_EXPIRED`「本の情報の期限が切れました。もう一度検索してください」（NDL をもう一度呼ばない）。ISBN が同じ本・NDL の ID が同じ本がもうあれば、新しく作らず 200 でその本（[book.md](features/book.md) 5.2） |
| 失敗 | 待ち時間切れ・429・5xx・XML が読めない → 503 `BOOK_SEARCH_UNAVAILABLE`。取り込み済みの本・本棚・本のページは自分の DB から出すので使える（N-18） |
| テスト | WebMock で本当には呼ばない。答えの XML は、確かめたときの形を短くしたものを `spec/fixtures/ndl/` に置く |
| 出典の表示 | 「出典：国立国会図書館書誌データ（国立国会図書館サーチの API を利用）」（[book.md](features/book.md) 3.2）。「書影：openBD」は**なくす** |

- 継続して使うときは、NDL の利用申請フォームから連絡するよう求められている（申請は非営利なら不要）。公開（デプロイ）の前に連絡するかを決める（[book.md](features/book.md) 3.3。変わらず）

### 7.3 手入力の本（新しく足す）

| 項目 | 決まり |
|---|---|
| どこから | 本を選ぶ（M-07）・検索（S-08 の本のタブ）の結果の下に「見つからないときは手で入れる」。NDL が止まっているとき（503）も出す |
| 入れるもの | 題名（必須。1〜500文字）・著者（500文字まで）・出版社（255文字まで）・出版年（1000〜来年）・ISBN（10けたか13けた。**チェックディジットで確かめる**） |
| ISBN が同じ本があるとき | 新しく作らず、**ある本を使う**（ISBN が同じ本は1冊。要件 6.1 #15）。返事は 200 でその本 |
| ISBN がないとき | 同じ題名の本が**重なってもよい**（見分けようがないため。要件 6.1 #15 の例外） |
| 直す・消す | **誰も直せない・消せない**（全員で共有する本なので。NDL から取り込んだ本と同じ） |
| DB | `books.source = 'manual'`・`ndl_id` は NULL（[database-design.md](database-design.md) 3.4 も直した） |
| API | POST `/api/books`（201 で Book。ISBN が同じ本があれば 200 でその本） |

### 7.4 表紙のアップロード（新しく足す）

| 項目 | 決まり |
|---|---|
| どこに付けるか | **自分の本棚の記録**（`bookshelf_entries`）に1枚。本そのものには付けない（全員で共有する本なので、誰の画像を出すかで迷わない） |
| どこに出すか | **その記録が出る所だけ**：プロフィールの「本棚」タブ（S-05）・本棚の記録のモーダル（M-04）。タイムラインの本のカード・本のページ（S-09）・課題本・本を選ぶ（M-07）は、**いつも色カード** |
| なぜそこだけか | 投稿のカードなどにも出すと、「自分だけ」の記録の表紙が、ほかの人に見える道ができる（N-25） |
| 見られる人 | 記録が見られる人と同じ（公開なら全員、自分だけなら本人） |
| 画像 | JPEG・PNG・WebP、5MB まで。中身を確かめ（Marcel）、長い辺を600px にして WebP にする。S3 のキーは `covers/{ランダムな文字列}.webp` |
| 送り方 | POST `/api/media/covers`（multipart）→ 一時置き場のキー。PUT `/api/bookshelf/{本ID}` の `coverKey` で付ける・差し替える、`null` で外す（2.8。版1.1 で仮の PATCH を PUT に決めた。[book.md](features/book.md) の API の章） |
| 消えるとき | 本棚から外す・表紙を外す・差し替える・退会で、S3 のファイルも消す（5.5） |
| DB | `bookshelf_entries.cover_image_key`（varchar(255)・NULL 可）を足す（[database-design.md](database-design.md) 3.5 も直した） |

**作り（版1.7・#35）**

| クラス | 役目 |
|---|---|
| `MediaStorage`（`app/lib/`） | S3 とのやりとりはここだけ（保存・写す・消す・期限付き URL）。S3 の代わりを使うときは、Rails から呼ぶ住所とブラウザに渡す住所が違うので、接続を2つ持つ |
| `CoverImage`（`app/services/`） | 送られた画像を確かめて縮め、`tmp/{利用者 ID}/{32文字}.webp` に置く。libvips は `block_untrusted`（安全と確かめていない読み込み方を使わせない） |
| `BookshelfRecorder` | ほかの項目を確かめる → `covers/` へ写す → もうある記録は行をロックして保存 → 前のファイルを消す予約。保存できなかったら、写したファイルを消す。まだない行はロックしない（同時に作るとデッドロックになるので、一意制約に任せる） |
| `BookshelfRemover`（`app/services/`） | 本棚から外す。行をロックして消し、表紙を消す予約 |
| `S3ObjectsDeleteJob` | 5.5 のとおり。予約は DB の確定のあと。予約に失敗しても、保存は失敗にしない（キーをログに残す） |

- テストは S3 を呼ばない（`stub_responses`。環境変数も読まない）。仕事は `:test` のアダプターで、予約されたかを確かめる

---

## 8. テストと CI

### 8.1 サーバーのテスト（RSpec）

| 種類 | 書くもの |
|---|---|
| request spec（`spec/requests/`） | **API ごとに1つ以上**。成功・入力の誤り（422）・ログインなし（401）・他人のもの／見てはいけないもの（404）・状態のせいでできない（409）。rspec-openapi の仕様書のもとにもなる |
| model・service の spec | 5.1 の「必ず書くテスト」 |
| 同時の申し込みの spec | 9章 #5 の形：`self.use_transactional_tests = false`（スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない）・`Queue` で全員そろえてから始める・`ActiveRecord::Base.connection_pool.with_connection`・終わったら `delete_all` で片付ける。DB の接続の数（`RAILS_MAX_THREADS`）をスレッドの数より多くする |
| CSRF の spec | 4.2 のとおり、この spec だけ守りを有効にする |
| 外部の API | WebMock（NDL サーチ） |
| キャッシュを使う spec（版1.1） | テストの初期は `:null_store`（9章 #8）なので、**キャッシュに頼る所の spec だけ** `Rails.cache` を `ActiveSupport::Cache::MemoryStore.new` に替える（`around` で替えて、終わったら戻す）。当てはまるのは、ログインの失敗の数え方（4.3）・NDL の検索のキャッシュと本の取り込み（7.2） |
| N+1 | Prosopite（一覧の request spec で、1件ずつ SQL が走ったら失敗にする） |

- Ruby 4.0 では `benchmark` が標準の部品から外れた（`require "benchmark"` が失敗する。9章 #6）。時間を測るテストを書くなら Gemfile に足すか、`Process.clock_gettime` を使う

### 8.2 API の仕様書（rspec-openapi。[tech-stack.md](tech-stack.md) 21 の持ち越し）

| 項目 | 決まり |
|---|---|
| 作り方 | `docker compose exec backend bin/openapi` で `backend/doc/openapi.yaml` を作る（中で `OPENAPI=1` を付けて `spec/requests` を流す。rspec-openapi 0.37.1 は **OpenAPI 3.2.0** の形で書き出す） |
| 中身 | **毎回まっさらから作る**（手で書き足さない。共通の形の正は3章）。**例の値は載せない**（テストの id や時刻で、流すたびに変わるため。形だけ載せる） |
| Git | `backend/doc/openapi.yaml` は **Git に入れる**（PR で API の変化が差分で見える） |
| CI | `bin/openapi --check` で作り直し、差分があれば失敗にする（仕様書の作り直し忘れを防ぐ。`bin/ci` でも流す） |
| 開発中の見方 | `compose.yaml` に **Swagger UI のコンテナ**（`swaggerapi/swagger-ui:v5.36.0`）を足し、`127.0.0.1:9092` で開く（9章 #4 で、OpenAPI 3.2.0 の仕様書を表示できると確かめた）。**見るだけ**（「Try it out」は出さない。別のオリジンなので API は呼べない） |
| 本番 | 出さない（Swagger UI は開発のコンテナだけ。Rails には仕様書を配る URL を作らない） |

### 8.3 CI と E2E（[tech-stack.md](tech-stack.md) 7章の持ち越し）

- CI は環境構築の最初に作る（N-43。変わらず）：Rails（RuboCop・Brakeman・bundler-audit・RSpec＋MySQL のサービス）・Vue（本番の部品の弱点の検査〈`npm audit --omit=dev`〉・lint〈oxlint・ESLint〉・整形〈Prettier〉・型チェック・Vitest・ビルド）・仕様書の差分（8.2）
  - Rails の CI（`ci-backend.yml`・ジョブ名 `backend`・#21）と Vue の CI（`ci-frontend.yml`・ジョブ名 `frontend`・#23）はできた。仕様書の差分の確認は `ci-backend.yml` に入れた（#25）
  - main の保護の必須のチェックは `backend`・`frontend`・`e2e`（`e2e` は #29 で足した。最新の main を取り込んでいることまでは求めない）
- **E2E（Playwright）は、認証の画面ができた #29 から CI に入れた**（`ci-e2e.yml`・ジョブ名 `e2e`）。PR ごとに Chrome で流す。`backend/`・`frontend/`・`e2e/` が変わっていなければ、手順を飛ばして合格にする
  - 画面は、本番用に作ったものを `vite preview`（5175）で出す。`/api` の中継先は環境変数 `API_TARGET` で **E2E 用の Rails（3011・DB `hontomo_e2e`）** にする
  - E2E 用の Rails は、CSRF とログインの回数の制限を本物どおりに確かめるため、`test` ではなく `development` の設定で動かす。手元では `compose.yaml` の `backend-e2e` を Playwright が起動して止める。CI では手順の中で直接起動する
  - DB は消さない。テストのたびに新しい名前で登録する。ログインの失敗の確認は、回数の制限に届かないように Chrome だけで流す
- **6つのブラウザ（要件 N-02）は、公開（デプロイ）の前に流す**（版1.40・#145。ふだんと PR の前、CI は Chrome だけ。ユーザーの決定。2026-12-27）。分かったことと件数は [tech-stack.md](tech-stack.md) 6章
  - **1つのブラウザずつ、`tests/scenarios` と `tests/quality` を分けて流す**（裏で流せる上限の2時間に収めるため。1つのブラウザで合わせて約1時間〜1時間10分）：`npm run test:all -- --project=<名前> --global-timeout=7200000 tests/scenarios`。`npm test -- --project=…` は使わない（Chrome も一緒に流れる）。やり直し（retries）は0。結果と記録はリポジトリの外へ出す
  - 1つのブラウザを最後まで流してから、落ちたものをまとめて直す。テストを通すためにアプリの期待を弱めない
  - **飛ばすテストは、次の3種類だけ**（飛ばしたものは成功に数えない）
    - 動画：`e2e/fixtures/videos.ts` の `canPlayVideo` が、そのブラウザで手元の動画（`blob:`）を**実際に読ませて調べ**、読めなければ飛ばす（ブラウザの名前で決め打ちしない）。今飛ぶのは `webkit`・`mobile-safari` の18本（`scenarios` 8・`quality` 10）。**`chromium`・`msedge`・`mobile-chrome`・`firefox` で1本でも飛んだら異常として扱う**
    - 日本語の変換を確定する Enter：変換中を作る仕組み（CDP）が Chromium だけなので、`webkit`・`mobile-safari`・`firefox` で1本
    - パスワードの間違い2本：回数の制限に届かないように `chromium` だけ
  - `firefox` は、試験用ブラウザの HTTP キャッシュを切る（`playwright.config.ts`）。そのため Firefox では、キャッシュの再確認を通る動きは E2E で確かめない
  - **実機で確かめること**（公開したあとに、本物の iPhone の Safari で）：動画を選ぶ・送る・再生・入れ替え・失敗の表示／動画がある画面の見た目（タイムライン・投稿のモーダル・320〜390px のボタンの並び）とアクセシビリティ／日本語の変換を確定する Enter で投稿しないこと／違うパスワードの文言／縦向きの写真／確認の「投稿する」が開いてすぐは押せないこと（[screen-design.md](screen-design.md) 5.28）

---

## 9. 試して確かめたこと（2026-12-20）

コンテナ `ruby:4.0.10`（Rails 8.1.4.1・rspec-rails 8.1.0・factory_bot_rails 6.5.1・Alba 4.0.3・rspec-openapi 0.37.1）と `mysql:8.4.13`（照合順序 `utf8mb4_0900_bin`）を、使い捨ての網の中で動かして確かめた。PC には何も入れていない。試験のコードはスクラッチパッドの `detail/`（消えてもよい。大事なものはこの文書に写した）。

| # | 試したこと | 結果 |
|---|---|---|
| 1 | 接続元の IP（4.4） | Rails の初期の `remote_ip` は、利用者 → CloudFront → ALB の形のヘッダーで **CloudFront の拠点の住所**（130.176.1.1）になった。`ClientIp` は `CloudFront-Viewer-Address` から本当の利用者の住所を取り、利用者が付けた偽の `X-Forwarded-For` は使わなかった。IPv4・IPv6（角かっこなし・あり）・おかしな値も確かめた（4 examples, 0 failures） |
| 2 | CSRF（4.1・4.2） | `protect_from_forgery store: :cookie` を足しただけでは、**トークンなしの POST が 200 で通った**（Rails はセッションが無効だと確かめを省く）。`protect_against_forgery?` の上書きと `commit_csrf_token` を足すと、トークンなし・別のブラウザで盗んだトークン・ログインやログアウトで取り替えた前のトークン・ほかのサイトの Origin は 403、正しいトークン（見た目が毎回変わっても）は 200。401 で止まった返事にはトークンが付かないこと、`GET /api/auth/csrf` と 403 の返事で新しいトークンが届き、やり直しで通ること、Vite の proxy の `changeOrigin: false` なら通り `true` なら 403 になることも確かめた（16 examples, 0 failures）。送り元の確かめは、モジュールを足すと初期で無効（false）だった |
| 3 | JSON のキーの形（2.2） | camelCase で送り、Rails の中で snake_case で受け、camelCase で返せた。受け取り口（パーサー）で変えると rspec-openapi の仕様書が snake_case になったので、`before_action` で変える形にした。Alba は `backend = :active_support` にしないと日時が `"2026-12-20 05:00:00 UTC"` になり、設定すると `"2026-12-20T05:00:00.123Z"` になった |
| 4 | rspec-openapi（8.2） | request spec から `doc/openapi.yaml`（`openapi: 3.2.0`）ができた。Swagger UI のコンテナ（`127.0.0.1:9092`）で、OAS 3.2 として表示できた（SNS アプリの e2e の Playwright で画面を見た） |
| 5 | 同時の申し込み（5.2） | 10人が同時に定員3人へ申し込む spec。**ロックなし：10人とも参加（赤）**。**ロックの前にふつうの読み取りをする形：10人とも参加（赤）**。**[database-design.md](database-design.md) 6章のとおり：参加3人・キャンセル待ち1〜7番（緑）を5回続けて** |
| 6 | タイムラインの SQL（5.4） | 投稿10,000件・リポスト32,000件（同じ日時の行をわざと多くした）を、目印で20件ずつ全部読み、まとめて読んだものと**完全に一致**（「すべて」31,600件を1,580ページ・抜けも重なりもなし）。1ページは最大17ms（N-12 の1秒より十分速い）。「フォロー中」は `follows` から始める形で最大3ms。リポストが3,000件のときは、MySQL がリポストの索引を使わず全件を読む計画を選んだ（32,000件では索引を使った）。**試していないこと**：日時は秒ぴったりの値で、目印も DB の値をそのまま次のページへ渡した（文字列にして戻す形・マイクロ秒の違いは試していない → 2.6 の決まりと 5.1 のテストで守る） |
| 7 | 入れ子のキーの変換（2.2。2026-12-21・#19） | `ruby:4.0.10` に actionpack 8.1.4.1 を入れ、`ActionController::Parameters.new("blocks" => [{ "type" => "image", "imageKey" => "k1" }], "groupId" => 1).deep_transform_keys { … underscore }` を試した。結果は `{"blocks" => [{"type" => "image", "image_key" => "k1"}], "group_id" => 1}` で、**配列の中のハッシュのキーも変わった**。記事の `blocks` は、受けたあとで戻す（2.2） |
| 8 | キャッシュの初期の設定（2026-12-21・#19） | 前半の試験で作った Rails 8.1.4.1 のひな形で確かめた：`test.rb` は `config.cache_store = :null_store`（何も覚えない）、`development.rb` は `:memory_store`（`tmp/caching-dev.txt` があってもなくても）、`production.rb` は `:solid_cache_store`。キャッシュを使う spec の扱いは 8.1 |
| 9 | 別々のイベントへの同時の申し込み（5.2。2026-12-27・#66。`mysql:8.4.13`） | 申し込みがまだないイベントへ4人が同時に1人ずつ申し込む spec。**REPEATABLE READ：デッドロックで失敗（赤）**。**READ COMMITTED：全員成功（緑）**。定員のロックを外すと、定員2に4人とも参加になる（赤）ことも確かめた（`event_participation_concurrency_spec.rb`） |

---

## 10. この文書で新しく決めたこと（Claude の案。2026-12-20 にユーザーが確認し、すべて確定）

**API の共通の決まり（2章）**
1. URL は `/api/` ＋英語の複数形。ユーザーはユーザー名で、ほかは id で指す。問い合わせの名前は1語の小文字
2. JSON のキーは camelCase。変えるのは Alba（返すとき）と `before_action`（受けるとき）の2か所だけ
3. 日時は UTC の ISO 8601・ミリ秒まで
4. 作る 201・消す 204・変えるは PATCH。いいね・フォロー・リポストは PUT で付け DELETE で外し、何回呼んでも同じ結果（200 で新しい状態と数）
5. エラーの形は `{ code, message, errors[{ field, message }] }`。**入力の誤りは 422**（SNS アプリは 400）、状態のせいでできないことは 409、403 は CSRF だけ、他人のもの・見てはいけないものは 404
6. 一覧は `{ items, nextCursor }` の1つの形・20件ずつ・目印は中身を見せない文字列
7. 60秒ごとに聞く API は `new_count`・`unread_count` の2つ
8. 期限付き URL の時間：見るための URL は1時間、動画を送るための URL は15分
9. 新しく作った文言：403 の「画面を再読み込みしてから、もう一度お試しください」。500 と通信の失敗は、画面が機能定義書の文言（「保存に失敗しました。時間をおいて再度お試しください」など）を出す。本の手入力と表紙の文言は #24・#25 に書いた
10. 一覧の目印の日時はマイクロ秒まで持つ（画面に出す日時はミリ秒）

**共通の JSON の形（3章）**
11. 人・本・投稿・イベント・記事・コメント・グループ・通知の形を3章のとおりにする（`onlineUrl` は見てよい人にだけキーごと入れる。イベントの `status` はサーバーが返すときの時刻で決める。通知の文言は画面が `type` から作る）

**ログインと安全（4章）**
12. CSRF は Rails の仕組みを使い、足りない2か所（`protect_against_forgery?` の上書き・`commit_csrf_token`）を `ApplicationController` で補う。セッションは入れない
13. 画面が読む Cookie は `XSRF-TOKEN`、ヘッダーは `X-CSRF-Token`（axios の `xsrfHeaderName` を変える）。起動時に GET `/api/auth/csrf` を1回呼ぶ。403 のときも新しいトークンを渡し、画面は1回だけやり直す。ログイン・新規登録・ログアウト・退会で取り替える
14. 送り元（Origin）の確かめを有効にする。開発の Vite の proxy は `changeOrigin: false`。本番で Host が渡ることはデプロイのときに確かめる → 版1.41：確かめた（4.1）
15. JWT の Cookie の名前は `access_token`（Path `/api`）・`refresh_token`（Path `/api/auth`）。401 のときの refresh は1本にまとめる
16. 接続元の IP は自分の部品 `ClientIp` で `CloudFront-Viewer-Address` を読む。本番だけ環境変数 `TRUST_CLOUDFRONT=1` で有効にする
17. セキュリティのヘッダーは、画面は CloudFront のレスポンスヘッダーポリシー（既定の振り分けだけ）、API は Rails。CSP の細かい値はデプロイのときに確かめる → 版1.35：`/assets/*` の振り分けにも付ける（4.5）→ 版1.41：CSP は今の値のままにする（4.5）

**サーバーのクラス（5章）**
18. 5.1 の13のクラスの名前・置き場所・役目・必ず書くテスト
19. 定員：人数・キャンセル待ちの先頭・自分の行は、どこで読むときも `.lock` を付ける（9章 #5 の落とし穴）
20. タイムラインは5.4の SQL（目印は日時・種類・id）。「フォロー中」は `follows` から始める。索引が使われることを実装のときに EXPLAIN で確かめる
21. S3 のファイルは DB の確定のあとに `S3ObjectsDeleteJob` で消し、3回だめならログに残して手で片付ける

**決まった時刻の仕事（6章）**
22. 古い通知は毎日 3:00、期限切れのリフレッシュトークンは毎日 3:10（日本時間）に、1,000件ずつ消す

**本（7章。ユーザーの決定にもとづく細かいところ）**
23. NDL サーチは OpenSearch。題名と ISBN だけで探す（版1.6 で著者をやめた）。`mediatype=books&dpid=iss-ndl-opac` で図書に絞る。20秒で打ち切り、同時に待つのは2つまで。同じ検索は1時間キャッシュする
24. 手入力の本：題名は必須（1〜500文字）・著者500文字・出版社255文字・出版年1000〜来年。ISBN はチェックディジットで確かめ、同じ ISBN の本があればそれを使う。ISBN のない本は重なってもよい。誰も直せない・消せない。手入力の欄は新しいモーダルを作らず、S-08 の「本」タブと M-07 の中で開く。画面の言葉：「見つからないときは手で入れる」「入れる」。エラーの文言：「題名を入力してください」「題名は500文字以内で入力してください」「ISBN を正しく入力してください」「出版年を正しく入力してください」（[book.md](features/book.md) 4.3・5.8・6章、画面設計 T-119〜T-121）
25. 表紙のアップロード：自分の本棚の記録に1枚（JPEG・PNG・WebP、5MB まで）。出すのはプロフィールの「本棚」タブと M-04 だけで、ほかはいつも色カード。長い辺600px の WebP。画面の言葉：「表紙を付ける」「表紙を変える」「表紙を外す」。エラーの文言はアイコンと同じ「JPEG・PNG・WebP の画像を選んでください」「画像は5MBまでです」（[book.md](features/book.md) 4.4・5.8・6章、画面設計 T-122・T-123）

**テストと CI（8章）**
26. API ごとに request spec を書く。`backend/doc/openapi.yaml` は Git に入れ、CI で作り直して差分があれば失敗にする
27. 仕様書は開発の Swagger UI のコンテナ（v5.36.0・`127.0.0.1:9092`）で見る。本番には出さない
28. E2E を CI に入れるのは、認証の画面（A-01〜A-04）ができたとき

---

## 11. API の一覧と対応表（版1.1。#19）

各 API の送るもの・返事・エラーは、「文書」欄の機能定義書の API の章に書いた。ここは抜けがないかを見るための一覧。

### 11.1 API の一覧（83）

版1.31（#120）：記事の API のうち、できたのは POST `/api/articles`・PATCH `/api/articles/{投稿ID}` と、GET `/api/users/{username}/articles`。下書き（`/api/articles/drafts`）の5本は次のイシュー。POST `/api/articles` は `requestKey` も受ける（[article.md](features/article.md) 7.2）。版1.33（#124）：下書きの5本と、`draftId` を使う公開もできた。

| 分け | メソッド・URL | 文書 |
|---|---|---|
| 認証（8） | GET `/api/auth/csrf`・POST `/api/auth/signup`・POST `/api/auth/login`・POST `/api/auth/logout`・POST `/api/auth/refresh`・GET `/api/auth/me`・GET `/api/auth/withdrawal_preview`・POST `/api/auth/withdraw` | [authentication.md](features/authentication.md) 8章 |
| 画像・動画（4） | POST `/api/media/images`・POST `/api/media/videos`・POST `/api/media/icons`・POST `/api/media/covers` | [post.md](features/post.md) 7.1 |
| 投稿（4） | POST `/api/posts`・GET `/api/posts/{id}`・PATCH `/api/posts/{id}`・DELETE `/api/posts/{id}` | [post.md](features/post.md) 7.2・[event.md](features/event.md) 7.1 |
| タイムライン（2） | GET `/api/timeline`・GET `/api/timeline/new_count` | [timeline.md](features/timeline.md) 7章 |
| コメント（4） | GET `/api/posts/{id}/comments`・POST `/api/posts/{id}/comments`・GET `/api/comments/{id}/replies`・DELETE `/api/comments/{id}` | [comment.md](features/comment.md) 7章 |
| いいね（6） | PUT・DELETE `/api/posts/{id}/like`・GET `/api/posts/{id}/likes`・PUT・DELETE `/api/comments/{id}/like`・GET `/api/comments/{id}/likes` | [like.md](features/like.md) 7章 |
| リポスト（3） | PUT・DELETE `/api/posts/{id}/repost`・GET `/api/posts/{id}/reposts` | [repost.md](features/repost.md) 7章 |
| ハッシュタグ（2） | GET `/api/hashtags/{言葉}/posts`・GET `/api/hashtags` | [hashtag.md](features/hashtag.md) 7章 |
| プロフィール・フォロー（8） | GET `/api/users/{username}`・PATCH `/api/users/me`・GET `/api/users/{username}/posts`・GET `/api/users/{username}/articles`・PUT・DELETE `/api/users/{username}/follow`・GET `/api/users/{username}/following`・GET `/api/users/{username}/followers` | [profile.md](features/profile.md) 7章 |
| ユーザー検索（1） | GET `/api/users` | [user-search.md](features/user-search.md) 7章 |
| 本・本棚（10） | GET `/api/books/search`・POST `/api/books/import`・POST `/api/books`・GET `/api/books/{id}`・GET `/api/books/{id}/reviews`・GET `/api/books/{id}/posts`・GET `/api/books/{id}/events`・PUT・DELETE `/api/bookshelf/{本ID}`・GET `/api/users/{username}/bookshelf` | [book.md](features/book.md) 8章 |
| イベント（6） | PUT・DELETE `/api/posts/{id}/participation`・GET `/api/posts/{id}/participants`・POST `/api/posts/{id}/event_cancellation`・GET `/api/posts/{id}/event_copy`・GET `/api/events` | [event.md](features/event.md) 7.2 |
| グループ（15） | POST `/api/groups`・GET `/api/groups`・GET `/api/groups/postable`・GET・PATCH・DELETE `/api/groups/{id}`・GET `/api/groups/{id}/posts`・GET `/api/groups/{id}/events`・GET `/api/groups/{id}/members`・PUT・DELETE `/api/groups/{id}/membership`・GET `/api/groups/{id}/requests`・PUT `/api/groups/{id}/members/{username}`・DELETE `/api/groups/{id}/requests/{username}`・DELETE `/api/groups/{id}/members/{username}` | [group.md](features/group.md) 7章 |
| 通知（3） | GET `/api/notifications`・GET `/api/notifications/unread_count`・POST `/api/notifications/read` | [notification.md](features/notification.md) 7章 |
| 記事（7） | GET・POST `/api/articles/drafts`・GET・PATCH・DELETE `/api/articles/drafts/{id}`・POST `/api/articles`・PATCH `/api/articles/{投稿ID}` | [article.md](features/article.md) 7章 |

- Rails の `config/routes.rb` は、`namespace :api` の中へ書く（並びは機能ごとのまとまり順でよいが、`/api/groups/postable`・`/api/books/search`・`/api/books/import` など固定のパスは `/{id}` の行より前に書く。`postable` を id と読まないようにするため）

### 11.2 機能 ID と API

API がないものは、理由を書いた（**画面だけ**＝画面の中で済む／**サーバーの中**＝ほかの API の中で起きる）。

| ID | API | ID | API |
|---|---|---|---|
| A-01 | POST `/api/auth/signup` | EV-01 | POST `/api/posts`（`type: event`） |
| A-02 | POST `/api/auth/login`（起動時に GET `/api/auth/csrf`） | EV-02 | 形の中（Post の `event`＝EventSummary・EventDetail） |
| A-03 | POST `/api/auth/logout` | EV-03 | PUT `/api/posts/{id}/participation` |
| A-04 | どの API も 401。POST `/api/auth/refresh`・GET `/api/auth/me` | EV-04 | DELETE `/api/posts/{id}/participation` |
| A-05 | GET `/api/auth/withdrawal_preview`・POST `/api/auth/withdraw` | EV-05 | サーバーの中（`EventParticipationService.promote!`） |
| BK-01 | GET `/api/books/search` | EV-06 | PATCH `/api/posts/{id}`（`event`） |
| BK-02 | POST `/api/books/import` | EV-07 | POST `/api/posts/{id}/event_cancellation` |
| BK-03 | PUT `/api/bookshelf/{本ID}` | EV-08 | GET `/api/posts/{id}/participants` |
| BK-04 | DELETE `/api/bookshelf/{本ID}` | EV-09 | GET `/api/events` |
| BK-05 | 画面だけ（保存の前後の状態で出す） | EV-10 | GET `/api/posts/{id}/event_copy` → POST `/api/posts` |
| BK-06 | GET `/api/users/{username}/bookshelf` | GR-01 | POST `/api/groups` |
| BK-07 | GET `/api/books/{id}`・`/reviews`・`/posts`・`/events` | GR-02 | GET `/api/groups` |
| BK-08 | POST `/api/books` | GR-03 | GET `/api/groups/{id}`・`/posts`・`/events`・`/members` |
| BK-09 | POST `/api/media/covers` → PUT `/api/bookshelf/{本ID}`（`coverKey`） | GR-04 | PUT `/api/groups/{id}/membership` |
| P-01 | POST `/api/posts`・POST `/api/media/images` | GR-05 | PUT・DELETE `/api/groups/{id}/membership`・GET `/api/groups/{id}/requests`・PUT `/api/groups/{id}/members/{username}`・DELETE `/api/groups/{id}/requests/{username}` |
| P-02 | GET `/api/posts/{id}` | GR-06 | DELETE `/api/groups/{id}/membership` |
| P-03 | PATCH `/api/posts/{id}` | GR-07 | POST `/api/posts`（`groupId`）・GET `/api/groups/postable` |
| P-04 | DELETE `/api/posts/{id}` | GR-08 | PATCH `/api/groups/{id}`・DELETE `/api/groups/{id}/members/{username}`・DELETE `/api/posts/{id}` |
| P-05 | POST `/api/posts`・PATCH `/api/posts/{id}`（`bookId`）。本は BK-01・BK-02・BK-08 | GR-09 | DELETE `/api/groups/{id}` |
| P-06 | POST `/api/posts`（`groupId`）・GET `/api/groups/postable` | US-01 | GET `/api/users` |
| P-07 | POST `/api/media/videos` → POST `/api/posts`（`media`） | US-02 | 画面だけ（リンク） |
| TL-01〜TL-03 | GET `/api/timeline?tab=all\|following\|groups`（3タブすべて実装済み） | HT-01 | 画面だけ（本文から同じ決まりで見つける） |
| TL-04 | GET `/api/timeline`（`cursor`） | HT-02 | GET `/api/hashtags/{言葉}/posts` |
| TL-05 | 形の中（Post・TimelineItem） | HT-03 | GET `/api/hashtags` |
| TL-06 | GET `/api/timeline/new_count` | NT-01 | サーバーの中（`NotificationCreator`） |
| C-01 | POST `/api/posts/{id}/comments` | NT-02 | GET `/api/notifications/unread_count` |
| C-02 | GET `/api/posts/{id}/comments`・GET `/api/comments/{id}/replies` | NT-03 | GET `/api/notifications` |
| C-03 | 形の中（Post の `commentCount`・Comment の `replyCount`・`threadReplyCount`） | NT-04 | POST `/api/notifications/read` |
| C-04 | DELETE `/api/comments/{id}` | NT-05 | 決まった時刻の仕事（`DeleteOldNotificationsJob`。6章） |
| C-05 | POST `/api/posts/{id}/comments`（`parentCommentId`） | RP-01 | PUT・DELETE `/api/posts/{id}/repost` |
| L-01 | PUT・DELETE `/api/posts/{id}/like` | RP-02 | GET `/api/timeline`・GET `/api/users/{username}/posts`（`kind: repost`） |
| L-02 | 形の中（Post の `likeCount`） | RP-03 | GET `/api/posts/{id}/reposts`（数は Post の `repostCount`） |
| L-03 | GET `/api/posts/{id}/likes` | RP-04 | サーバーの中（409 `REPOST_NOT_ALLOWED`・削除のサービス・`GroupEditor`） |
| L-04 | PUT・DELETE `/api/comments/{id}/like`・GET `/api/comments/{id}/likes` | AR-01 | POST `/api/media/images`・POST `/api/articles/drafts`・POST `/api/articles` |
| PF-01 | GET `/api/users/{username}`・`/posts`・`/articles`・`/bookshelf` | AR-02 | POST・PATCH `/api/articles/drafts…` |
| PF-02 | PATCH `/api/users/me`・POST `/api/media/icons` | AR-03 | GET `/api/articles/drafts`・DELETE `/api/articles/drafts/{id}` |
| FL-01 | PUT・DELETE `/api/users/{username}/follow` | AR-04 | POST `/api/articles` |
| FL-02 | 形の中（UserListItem の `followedBy`） | AR-05 | 形の中（Post の `article`＝ArticleCard）・GET `/api/posts/{id}`（ArticleDetail） |
| FL-03 | 形の中（UserProfile の `followingCount`・`followerCount`） | AR-06 | PATCH `/api/articles/{投稿ID}`・DELETE `/api/posts/{id}` |
| FL-04 | GET `/api/users/{username}/following`・`/followers` | AR-07 | GET `/api/users/{username}/articles`（下書きの数は UserProfile の `draftCount`） |

### 11.3 画面と API

| 画面 | 出すデータ | 操作 |
|---|---|---|
| 全画面のメニュー | GET `/api/auth/me`（名前・アイコン）・GET `/api/notifications/unread_count`（60秒ごと） | POST `/api/auth/logout` |
| 起動したとき | GET `/api/auth/csrf`・GET `/api/auth/me` | |
| S-01 ログイン | | POST `/api/auth/login` |
| S-02 新規登録 | | POST `/api/auth/signup` |
| S-03 タイムライン | GET `/api/timeline`・GET `/api/timeline/new_count`（60秒ごと） | POST `/api/posts`（上の入力欄）・いいね・リポスト・DELETE `/api/posts/{id}` |
| S-04 投稿の詳細 | GET `/api/posts/{id}`・GET `/api/posts/{id}/comments`・GET `/api/comments/{id}/replies` | POST `/api/posts/{id}/comments`・DELETE `/api/comments/{id}`・いいね（投稿・コメント）・リポスト・PUT・DELETE `/api/posts/{id}/participation`・POST `/api/posts/{id}/event_cancellation`・DELETE `/api/posts/{id}`・フォロー |
| S-05 プロフィール | GET `/api/users/{username}`・`/posts`・`/articles`・`/bookshelf` | フォロー・いいね・リポスト・DELETE `/api/posts/{id}` |
| S-06 プロフィールの編集 | GET `/api/users/me` | POST `/api/media/icons`・PATCH `/api/users/me` |
| S-07 フォロー・フォロワー | GET `/api/users/{username}/following`・`/followers` | フォロー |
| S-08 検索 | GET `/api/users`・GET `/api/books/search`・GET `/api/hashtags` | POST `/api/books/import`（結果から本棚へ・本のページへ）・POST `/api/books`（手で入れる）・フォロー |
| S-09 本のページ | GET `/api/books/{id}`・`/reviews`・`/posts`・`/events` | （M-04 を開く）・いいね・リポスト・DELETE `/api/posts/{id}` |
| S-10 ハッシュタグの投稿一覧 | GET `/api/hashtags/{言葉}/posts` | いいね・リポスト・DELETE `/api/posts/{id}` |
| S-11 グループの一覧 | GET `/api/groups?tab=joined\|explore` | （M-06 を開く） |
| S-12 グループのページ | GET `/api/groups/{id}`・`/posts`・`/events`・`/members` | PUT・DELETE `/api/groups/{id}/membership`・POST `/api/posts`（`groupId`）・DELETE `/api/posts/{id}`・フォロー |
| S-13 グループの設定 | GET `/api/groups/{id}`・`/requests`・`/members` | PATCH `/api/groups/{id}`・PUT `/api/groups/{id}/members/{username}`・DELETE `/api/groups/{id}/requests/{username}`・DELETE `/api/groups/{id}/members/{username}`・DELETE `/api/groups/{id}` |
| S-14 通知 | GET `/api/notifications` | POST `/api/notifications/read` |
| S-15 自分のイベント | GET `/api/events?tab=…` | DELETE `/api/posts/{id}/participation`・GET `/api/posts/{id}/event_copy`（複製） |
| S-16 退会 | GET `/api/auth/withdrawal_preview` | POST `/api/auth/withdraw` |
| S-17 記事を書く・編集 | GET `/api/articles/drafts/{id}`（下書きの続き）・GET `/api/posts/{id}`（公開した記事の編集）・GET `/api/groups/postable`・GET `/api/groups/{id}`（`?group=` 指定で開いたとき） | POST `/api/media/images`・POST・PATCH `/api/articles/drafts…`・POST `/api/articles`・PATCH `/api/articles/{投稿ID}` |
| S-18 下書きの一覧 | GET `/api/articles/drafts` | DELETE `/api/articles/drafts/{id}` |
| S-19 見つからない | 画面だけ | |
| M-01 投稿・編集 | GET `/api/groups/postable`・GET `/api/posts/{id}/event_copy`（複製から開いたとき） | POST `/api/media/images`・POST `/api/media/videos`・POST `/api/posts`・PATCH `/api/posts/{id}` |
| M-02 ユーザーの一覧 | GET `/api/posts/{id}/likes`・GET `/api/comments/{id}/likes`・GET `/api/posts/{id}/reposts` | フォロー |
| M-03 確認ダイアログ | 画面だけ | （確かめたあと、それぞれの操作の API） |
| M-04 本棚の記録 | GET `/api/books/{id}` の `myEntry`（本棚の一覧から開くときは、その BookshelfEntry） | POST `/api/media/covers`・PUT・DELETE `/api/bookshelf/{本ID}` |
| M-05 イベントの参加者 | GET `/api/posts/{id}/participants` | フォロー |
| M-06 グループを作る | | POST `/api/groups` |
| M-07 本を選ぶ | GET `/api/books/search` | POST `/api/books/import`・POST `/api/books`（手で入れる） |
| M-08 メニューの引き出し | GET `/api/users/me`（名前・アイコン・フォロー数） | POST `/api/auth/logout` |

- 「いいね」は PUT・DELETE `/api/posts/{id}/like`（コメントは `/api/comments/{id}/like`）、「リポスト」は PUT・DELETE `/api/posts/{id}/repost`、「フォロー」は PUT・DELETE `/api/users/{username}/follow`

### 11.4 エラーの code の一覧

| 状態 | code | 文言 | 文書 |
|---|---|---|---|
| 400 | `BAD_REQUEST` | 「リクエストが正しくありません」（画面はその操作の文言） | 2.5 |
| 401 | `UNAUTHENTICATED` | 「ログインの有効期限が切れました。もう一度ログインしてください」（画面は refresh。だめならこの文言を出す） | 4.3・authentication |
| 401 | `INVALID_CREDENTIALS` | 「メールアドレスまたはパスワードが正しくありません」 | authentication |
| 403 | `CSRF_TOKEN_INVALID` | 「画面を再読み込みしてから、もう一度お試しください」 | 4.1 |
| 404 | `NOT_FOUND` | 「ページが見つかりません」（URL がない） | 2.5 |
| 404 | `POST_NOT_FOUND` | 「この投稿は見つかりません」 | post・comment・like・repost・event・article |
| 404 | `USER_NOT_FOUND` | 「このアカウントは存在しません」 | profile・book・group |
| 404 | `BOOK_NOT_FOUND` | 「この本は見つかりません」 | book・post・article |
| 404 | `BOOKSHELF_ENTRY_NOT_FOUND` | 「この記録は見つかりません」 | book |
| 404 | `COMMENT_NOT_FOUND` | 「このコメントは見つかりません」 | comment・like |
| 404 | `PARENT_COMMENT_NOT_FOUND` | 「返信先のコメントは削除されました」 | comment |
| 404 | `GROUP_NOT_FOUND` | 「このグループは見つかりません」 | group |
| 404 | `JOIN_REQUEST_NOT_FOUND` | 「この申請は取り下げられました」 | group |
| 404 | `DRAFT_NOT_FOUND` | 「この下書きは見つかりません」 | article |
| 409 | `USER_CHANGED` | 「別のアカウントに切り替わっています。ページを読み込み直してください」 | 4.3・screen-design |
| 409 | `NOT_GROUP_MEMBER` | 「このグループには投稿できません」 | post・event・article |
| 409 | `REPOST_NOT_ALLOWED` | 「メンバー限定の投稿はリポストできません」 | repost |
| 409 | `GROUP_MEMBERS_ONLY` | 「このグループの投稿はメンバーだけが見られます」 | group |
| 409 | `EVENT_CLOSED` | 「申し込みは締め切りました」 | event |
| 409 | `EVENT_CANCELED` | 「このイベントは中止されました」 | event |
| 409 | `EVENT_STARTED` | 「開始したイベントは取り消し・変更できません」 | event |
| 409 | `EVENT_ENDED` | 「終了したイベントは中止できません」 | event |
| 409 | `CAPACITY_BELOW_PARTICIPANTS` | 「定員は今の参加者の数（○人）より少なくできません」 | event |
| 409 | `DRAFT_LIMIT_REACHED` | 「下書きは20件までです。いらない下書きを削除してください」 | article |
| 409 | `BOOK_CANDIDATE_EXPIRED` | 「本の情報の期限が切れました。もう一度検索してください」 | book・7.2 |
| 422 | `VALIDATION_ERROR` | 項目ごと（各機能定義書の API の章） | すべて |
| 422 | `CANNOT_FOLLOW_SELF` | 「自分自身はフォローできません」 | profile |
| 422 | `HOST_CANNOT_APPLY` | 「開催者は申し込みできません」 | event |
| 422 | `OWNER_CANNOT_LEAVE` | 「管理者は退会できません」 | group |
| 422 | `CANNOT_REMOVE_OWNER` | 「管理者は外せません」 | group |
| 429 | `TOO_MANY_LOGIN_ATTEMPTS` | 「しばらくしてから再度お試しください」 | authentication |
| 429 | `MEDIA_BUSY` | 「ただいま混み合っています。少し待ってから、もう一度お試しください」 | post・profile・book・2.8 |
| 503 | `BOOK_SEARCH_UNAVAILABLE` | 「今は本を探せません。時間をおいて再度お試しください」 | book・7.2 |
| 500 | `INTERNAL_ERROR` | 「エラーが起きました。時間をおいて再度お試しください」（画面はその操作の文言。2.5） | 2.5 |

- Rails では、409・422 の名前ごとに例外のクラスを作らず、`ApiError.new(status:, code:, message:)` の1つのクラスに名前と文言を渡して `rescue_from` で返す形を `app/lib/api_error.rb` で実装済み

---

## 12. 版1.1 で新しく決めたこと（Claude の案。2026-12-21 にユーザーが確認し、すべて確定）

#19 で各機能の API を決めたときに、この文書の決まりに足りない所が見つかったので直した。各機能の API の決めたことは、それぞれの機能定義書の API の章の「詳細設計で決めたこと」にある。

1. ログインの失敗は 401 `INVALID_CREDENTIALS`。画面は login・signup・refresh・logout の 401 では refresh しない（2.5・4.3）
2. 項目に結び付かない入力の誤り（自分をフォロー・開催者の申し込み・管理者の退会など）は、422 でそれぞれの名前の code にする（2.5）
3. 一覧の決まりに足した：2つの区切りがある一覧は目印に区切りを持つ。例外として、コメント・返信は50件ずつ、参加中のグループ（出す場所）・記事の下書き・イベントの参加者はページ分けなし、ハッシュタグを探すのは20件まで（2.6）
4. タイムラインの一覧の返事に `headCursor` を足し、新しい投稿の数の `since` に使う（2.7）
5. 形を直した：UserListItem に `bio`・BookCandidate に `myStatus`・Comment に `replyTo` と `threadReplyCount`（`replyCount` は直接の返信の数）・Notification の `read` を `readAt` に・ArticleDetail に `headerImageKey`（3章）
6. 形を足した：GroupOption・GroupJoinRequest・EventParticipants・EventCopy・AccountDeletionPreview（3.7）・ArticleDraftSummary（3.5）
7. NDL の本の取り込みは POST `/api/books/import { ndlId }` で、検索のときに `ndlId` ごとにとっておいた答えから保存する。検索の返事を返すたびに1件ずつの期限を延ばす。期限切れは 409 `BOOK_CANDIDATE_EXPIRED`（7.2）
8. 本棚の URL は PUT `/api/bookshelf/{本ID}`（入れる・変えるを1つに。7.4 の仮の PATCH を替えた）
9. API の一覧・機能 ID と画面との対応・エラーの code の一覧を 11章にまとめた
10. いくつものエラーが当てはまるときの確かめる順番：401・403 → 400 → 404 → 「もうそうなっている」の 200 → 409 → 422（2.5）
11. 受けるときのキーの変換は配列の中まで効く（試して確かめた。9章 #7）。記事の `blocks` だけは、記事のサービスが lowerCamel に戻して保存する（2.2。4.1 のコードは変えない）
12. テストの初期のキャッシュは何も覚えない（9章 #8）ので、ログインの失敗の数え方と本の検索・取り込みの spec だけ、キャッシュをメモリに替える（8.1）

## 13. 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| 0.1 | 2026-12-20 | たたき台を作成。コンテナで6つを試して確かめた（9章）。調べた結果、openBD の表紙が使えないと分かり、ユーザーが「表紙は色カード＋自分の記録にアップロード」「本は NDL サーチ＋手入力」に決めた（7章）（#17） |
| 1.0 | 2026-12-20 | ユーザーの確認を受けて確定。10章の28項目はすべて案のとおり。見直しで、一覧の目印の日時をマイクロ秒まで持つ決まり（2.6）・繰り上げの中止の確かめ（5.2）を足した（#17） |
| 1.1 | 2026-12-21 | 詳細設計の後半。機能定義書14本に API の章を足し、それに合わせて 2.5・2.6・2.7・3章・4.3・7章を直した。API の一覧と対応表（11章）・版1.1 で決めたこと（12章）を足した（#19。2026-12-21 にユーザーの確認を受けて確定） |
| 1.2 | 2026-12-26 | 画面の環境構築（#23）の反映：8.3 の Vue の CI に、整形のチェックと本番の部品の弱点の検査（`npm audit --omit=dev`）を足し、できた CI を書いた |
| 1.3 | 2026-12-26 | 環境構築の残り（#25）の反映：8.2 に `bin/openapi`・まっさらから作る・例の値は載せない・見るだけ、8.3 に仕様書の確認・必須のチェック・`e2e/` |
| 1.4 | 2026-12-26 | 認証のサーバーの実装（#27）の反映：11.4 の 400・401・500 に、サーバーが返す `message` を書いた。NUL 文字の入ったパスワードは、ハッシュ化せずに入力の誤り（登録は 422、ログインは 401）にする（bcrypt が例外を出すため） |
| 1.5 | 2026-12-26 | 認証の画面と E2E（#29）の反映：4.3 にタブどうしの順番（Web Locks）・起動のときの順番・期限切れの文言を出す相手、8.3 に E2E の CI の形と必須のチェック `e2e` |
| 1.6 | 2026-12-26 | 本・本棚の実装（#31）の反映：7.2 を実装に合わせた（題名と ISBN だけで探す・図書に絞る指定・20秒・同時に待つのは2つまで・巻と著者の整え方・取り込み済みの印）。3.1 の UserProfile の今の項目 |
| 1.7 | 2026-12-27 | 本の表紙の実装（#35）の反映：7.4 に作り（クラスと順番） |
| 1.8 | 2026-12-27 | 投稿・タイムラインのサーバーの実装（#37）の反映：今の返事の項目（3.3）・目印（2.6）・`PostDeletionService`（5.1）・`Post.visible_to`（5.3）・`TimelineQuery`（5.4）・今ある `tab`（11.2） |
| 1.9 | 2026-12-27 | フォローのサーバーの実装（#44）の反映：今の返事の項目（3.1・3.3）・作ったクラス（5.1）・`TimelineQuery`（5.4）・今ある `tab`（11.2） |
| 1.10 | 2026-12-27 | 投稿へのいいねのサーバーの実装（#47）の反映：今の返事の項目（3.3）・目印（2.6）・作ったクラス（5.1） |
| 1.11 | 2026-12-27 | 投稿の画像の実装（#43）の反映：画像を受ける・付けるクラス（2.8）・返事の `media`（3.3）・`PostDeletionService`（5.1） |
| 1.12 | 2026-12-27 | コメントのサーバーの実装（#51）の反映：今の返事の項目（3.3）・作ったクラス（5.1） |
| 1.13 | 2026-12-27 | プロフィールの編集・アイコン・投稿の一覧のサーバーの実装の反映：画像を受けるクラス（2.8）・作ったクラス（5.1）・`TimelineQuery.by_author`（5.4） |
| 1.14 | 2026-12-27 | ユーザー検索のサーバーの実装（#60）の反映：今の返事（3.1）・作ったクラス（5.1） |
| 1.15 | 2026-12-27 | ハッシュタグのサーバーの実装（#62）の反映：Hashtag の形（3.6）・作ったクラス（5.1） |
| 1.16 | 2026-12-27 | イベントを開く・申し込むサーバーの実装（#66）の反映：定員のトランザクションを READ COMMITTED にする（5.2）・Post の `event`（3.3）・`onlineUrl` と `participantsPreview`（3.4）・作ったクラス（5.1）・試したこと（9章） |
| 1.17 | 2026-12-27 | グループのサーバーの実装（#70）の反映：「参加中」の目印（2.6）・作ったクラス（5.1） |
| 1.18 | 2026-12-27 | イベントの変更・中止・参加者の一覧・自分のイベントのサーバーの実装（#75）の反映：409 の `errors`（2.5）・目印（2.6）・`waiting` の上限（3.7）・作ったクラス（5.1）・変更と中止（5.2） |
| 1.19 | 2026-12-27 | アカウントの切り替え（#77）で、確認の順番と `USER_CHANGED`（2.5・11.4）、書き込みに付ける ID と返事の扱い（4.3）を更新 |
| 1.20 | 2026-12-28 | 小さな弱点の直し（#78）：`requestKey` の確かめる順と、検索の言葉をログに残さないこと（2.5）、実在しない日時の目印は 400（2.6） |
| 1.21 | 2026-12-28 | グループの中に投稿するサーバーの実装（#86）の反映：ログで隠す項目（2.5）・目印（2.6）・Post の `group`（3.3）・`applicationsToCancel`（3.6）・作ったクラス（5.1）・申し込みの確かめ直しと退会の取り消し（5.2）・見せる相手（5.3）・グループのタイムライン（5.4）・`withdraw_all` の繰り上げと SQL の本数（5.2） |
| 1.22 | 2026-12-28 | グループの管理者の操作のサーバーの実装（#90）の反映：`canDelete`（3.3）・`GroupLock`・`GroupEditor`・`GroupDeletionService`・`PostDeletionService`・`recheck_group!`（5.1）・`withdraw_non_members`（5.2）・消す仕事の分け方（5.5） |
| 1.23 | 2026-12-28 | イベントの複製のサーバーの実装（#94）の反映：EventCopy の `group`・`groupPostable`（3.7）・`EventCopy`（5.1） |
| 1.24 | 2026-12-28 | イベントの複製とグループの削除が重なったときの返事の直し（#96）：`EventCopy`（5.1） |
| 1.25 | 2026-12-28 | 通知のサーバーの1つ目（#100）の反映：`untilId` の 400（2.5）・通知の目印（2.6）・未読の数は100まで（2.7）・Notification の出し方（3.6）・`NotificationCreator`・`NotificationList`・`NotificationReader`・`PostDeletionService`・`GroupDeletionService`・`CommentLikeCreator`（5.1）・古い通知を消す仕事（6章） |
| 1.26 | 2026-12-28 | 通知のサーバーの2つ目（#104）の反映：イベントとグループの通知を作るクラス（5.1）・投稿を共有ロックしてからイベントをロックする、まとめて取り消すときの通知（5.2） |
| 1.27 | 2026-12-28 | 通知の画面（#108）の反映：通知の2つの GET に `X-User-Id` を付ける（4.3） |
| 1.28 | 2026-12-28 | 退会のサーバー（#107）の反映：退会の下見の並びと中身（3.7）・`AccountDeletionService`・`AccountDeletionPreview`・`WithdrawalPassword`・`ApiErrors` の `InvalidForeignKey`・`CommentTreeDeleter.delete_all_by`（5.1）・`withdraw_all` を退会から呼ぶ（5.2）・`FollowRemover` のやり直し（5.1） |
| 1.29 | 2026-12-29 | リポストのサーバーの実装（#112）の反映：目印の種類（2.6）・TimelineItem（3.3）・作ったクラス（5.1）・タイムラインの読み方（5.4） |
| 1.30 | 2026-12-30 | 動画のサーバー（#116）の反映：動画の送り方と確かめ方・送る URL の署名（2.8）・作ったクラス（5.1） |
| 1.31 | 2026-12-30 | 記事のサーバー（#120）の反映：Post の `article`（3.3）・ArticleCard と ArticleDraft の形（3.5）・作ったクラス（5.1）・できた API（11.1） |
| 1.32 | 2026-12-30 | 退会の画面（#122）の反映：退会の下見と退会は例外で `X-User-Id` を付け、人が替わったら返事を渡さない（4.3） |
| 1.33 | 2026-12-31 | 記事の下書き（#124）の反映：UserProfile の `draftCount`（3.1）・ArticleDraft の形（3.5）・`ArticleDraftSaver`・`ArticleDraftRemover` と公開・退会の変化（5.1）・下書きの API（11.1） |
| 1.34 | 2026-12-31 | イベントの複製の画面（#126）の反映：複製の元の GET に `X-User-Id` を付ける。グループのページの一覧などに付けていることを書き足す（4.3） |
| 1.35 | 2026-12-31 | AWS の構成の Terraform（#130）の反映：画面のセキュリティのヘッダーは `/assets/*` の振り分けにも付ける・CSP に `script-src 'self'` と `form-action 'self'`（4.5） |
| 1.36 | 2026-12-31 | 投稿の動画の画面（#129）の反映：S3 へ直接送るときは共通の `api` を使わない・付けるヘッダー・中断（2.8） |
| 1.37 | 2026-12-31 | 本番の公開前の準備（#136）の反映：画像と動画の重い処理を共通の鍵 `HeavyMedia` で1つずつに（2.8・5.1）・ログインの失敗の回数は IPv6 を `/64` ごとに数える（4.3・5.1）・本番のログに接続元の IP（4.4） |
| 1.38 | 2026-12-31 | 公開前のサーバー安全仕上げ（#138）：429 `MEDIA_BUSY`（2.5・11.4）・重い処理の順番待ちは5秒まで・動画は1本ずつ・使った一時動画の削除（2.8）・記事のハッシュタグの上限とクラスの役目（5.1） |
| 1.39 | 2026-12-31 | 公開前の細かい修正（#143）の反映：ログイン中の GET 全部に `X-User-Id` を付け、断られたら画面の上で知らせる（4.3） |
| 1.40 | 2027-01-01 | 6つのブラウザの E2E（#145）：公開の前の流し方・飛ばす決まり・実機で確かめること（8.3） |
| 1.41 | 2027-01-01 | 本番デプロイの結果（#155）：送り元の確かめと CSP の「デプロイのときに確かめる」を結果に直した（4.1・4.5・決めたことの 14・17） |
| 1.42 | 2027-01-02 | 総点検の反映（#162）：`TL-01〜TL-03` の3タブ実装済み更新（11.2）、出典文言の統一（7.2）、S-17 の `GET /api/groups/{id}` 追記と S-05・S-09・S-10 の操作追記（11.3）、下書き作成の 422→409 例外と `filter_parameters` の記事項目追記（2.5）、`EventDetail` の中止返却追記（3.4）、退会時の CSRF トークン取り替え追記（4.2・10章）、`PostDeletionService`・`GroupDeletionService` の呼ぶ所と `lock_events`・`Post.visible_to` 例外の整理（5.1〜5.3）、`recurring.yml` の `clear_solid_queue_finished_jobs` 追記（6章）、Rails CI の `bundler-audit` 追記（8.3）、`routes.rb` 並び順と `ApiError` 実装済みの反映（11.1・11.4） |
