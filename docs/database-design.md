# データベース設計書：ほんとも（Hontomo）

| 項目 | 内容 |
|---|---|
| 版 | 1.25 |
| 作成日 | 2026-12-20 |
| 状態 | **確定**（2026-12-20、ユーザーの確認済み） |
| データベース | **MySQL 8.4.13**（開発は Docker、本番は RDS。[tech-stack.md](tech-stack.md) 3.3）。この文書の動きも MySQL 8.4.13 で確かめた |

要件は [requirements.md](requirements.md)、機能ごとの決まりは [features.md](features.md) と `features/` の機能定義書を正とする。この文書は、それをテーブルの形にしたもの。SNS アプリ（`../Intermediate_edition/docs/database-design.md`。PostgreSQL）を型にした。

---

## 1. 共通の決まり

| 項目 | 決まり |
|---|---|
| テーブル名・列名 | 英小文字とアンダーバー（`snake_case`）。テーブル名は複数形（Rails の決まり） |
| ID | `bigint` の自動の連番（`AUTO_INCREMENT`。Rails の初期値） |
| 日時 | `datetime(6)`（マイクロ秒まで）。**UTC で保存**し、画面で日本時間にして表示する（要件 N-08）。MySQL には時差の情報つきの型（PostgreSQL の `timestamptz`）がないので、「UTC で入れる」をアプリ（Rails の初期設定）で守る。`timestamp` 型は 2038年までしか入らないので使わない |
| 文字コード | `utf8mb4`（絵文字が入る形）。`varchar(n)` は**文字数**で数えるので、絵文字も1文字（[post.md](features/post.md) 3.1 と同じ数え方） |
| 照合順序（文字の比べ方） | **`utf8mb4_0900_bin`**（大文字・小文字、ひらがな・カタカナ、濁点の有無をすべて区別する）をデータベース全体の初期値にする。同じとみなしたいものは、アプリでそろえた形を別に保存する（1.2） |
| 種類を表す列 | `varchar` に、決まった値だけを入れる CHECK 制約を付ける。Rails の `enum` を文字列の値で使う（DB を見ても意味がわかる）。MySQL の `ENUM` 型は使わない |
| 真偽（はい・いいえ） | `boolean`（MySQL では `tinyint(1)` になる） |
| パスワード | `password_digest` 列（Rails の `has_secure_password` が使う名前。中身は bcrypt のハッシュ。要件 N-22） |
| 消したときの動き | 外部キー（つながりの決まり）の `ON DELETE` で、親を消したら子も消す。ただし MySQL の制限と機能の決まりのため、**アプリが先に行う処理**がある（7章） |
| 外部キーの索引 | MySQL は外部キーの列に索引を自動で作る（同じ列で始まる索引がないとき）。4章には、それ以外の索引を書く |
| テーブルの変更 | Rails の migration のファイルを足して行う。main に入ったファイルは書き換えない |
| 作る時期 | テーブルは、その機能を作るときに migration で足していく（SNS アプリと同じ）。この文書は全体の完成形 |

### 1.1 MySQL で気をつけること（PostgreSQL の SNS アプリとの違い）

2026-12-20 に、使い捨ての MySQL 8.4.13 のコンテナで動きを確かめた（「確かめた」と書いたもの）。

| 違い | 起きること | この設計での扱い |
|---|---|---|
| 照合順序の初期値 `utf8mb4_0900_ai_ci` | 「は」と「ば」、「あ」と「ア」、「A」と「ａ」が**同じ**とみなされる。一意制約の列に「ハス」があると「バス」が入らない（確かめた） | 照合順序は `utf8mb4_0900_bin`。同じとみなすもの（大文字・小文字、全角・半角）は、アプリでそろえた列を持つ（1.2） |
| 部分索引がない | SNS アプリの「返信を除いたコメントだけの索引」が作れない | 返信かどうかの列を入れた複合索引で代わりにする（4章） |
| `pg_trgm`（部分一致を速くする仕組み）がない | `LIKE '%言葉%'` は全件を見る | 今の規模（同時に10人ほど。要件 N-11）なら十分速い。人が増えたら全文検索の索引（ngram）を考える |
| 連鎖削除の深さは15まで | 返信が20段あるコメントの途中を消すと「exceeds max depth of 15」で失敗する（確かめた）。id の大きい順に消すと通った | コメントはアプリが id の大きい順に消してから、親を消す（7.3） |
| `ON DELETE SET NULL` の列は CHECK 制約に使えない | 作るときにエラー 3823 になる（確かめた）。`CASCADE` の列は使える | `SET NULL` の列（2つ。7.1）には CHECK 制約を付けない |
| CHECK 制約で今の時刻（`NOW()`）を使えない | 「今より後」は DB では確かめられない | 「今より後」「1年以内」はアプリで確かめる。CHECK は時刻によらない決まり（終了は開始より後、など）だけ |
| 一意制約は NULL をいくつでも許す | NULL の行は重なりとみなされない | ISBN のない本（`books.isbn13` が NULL）が何冊あってもよい。通知の重なりを防ぐ鍵（`notifications.dedupe_key`）も、要らない通知は NULL にする |
| `groups` は予約語 | そのまま `CREATE TABLE groups` と書くとエラー（確かめた）。`` `groups` `` と囲めば作れる | Rails は名前を自動で囲むので、`groups` のままにする。SQL を手で書くときは必ず囲む |
| 分離レベルの初期値は REPEATABLE READ | トランザクションの中で最初に読んだ時点の「写し」を読み続ける。ロックの前に読むと、ほかの人の申し込みが数に入らない | 定員の数え方で気をつける（6章） |
| trilogy（MySQL につなぐ部品）が `utf8mb4_0900_bin` を知らない | 接続の照合順序がこれだと、読んだ文字列が文字ではなくバイト列になる（確かめた。[tech-stack.md](tech-stack.md) 6章 #31） | 照合順序は変えず、`database.yml` で返事の文字コード（`character_set_results`）だけを指定し直す |

### 1.2 そろえた形（正規化）で持つ列

照合順序で「同じ」とみなすと、「は」と「ば」まで同じになってしまう（1.1）。そこで、決まりどおりにそろえた形をアプリで作って保存し、比べるときはそろえた形どうしで比べる（SNS アプリの「小文字で保存」と同じ考え方）。

| 列 | そろえ方 | 使い道 |
|---|---|---|
| `users.email` | 小文字 | ログイン・登録済みかの確認（一意） |
| `users.username` | 小文字（使える文字は半角英数字と `_` だけ） | プロフィールの URL・登録済みかの確認（一意） |
| `users.display_name_normalized` | NFKC ＋ 小文字 | ユーザー検索（[user-search.md](features/user-search.md) 3章） |
| `groups.name_normalized` | NFKC ＋ 小文字 | グループを探す（[group.md](features/group.md) 4.2） |
| `hashtags.name` | NFKC ＋ 小文字 | ハッシュタグの一覧・検索（一意。[hashtag.md](features/hashtag.md) 3章） |

- **NFKC**：文字の形をそろえる Unicode の決まり。「ＴＡＲＯ」→「TARO」、半角カナ「ﾀﾛｳ」→「タロウ」になる。ひらがなとカタカナはそのまま（user-search.md 3章：別の文字）
- そろえる処理は1つの関数にまとめ、テストを書く。検索の言葉も同じ関数でそろえてから探す
- 表示名・グループ名を変えたら、そろえた列も一緒に変える（モデルの保存の前に自動で作る）
- `LIKE` の `%`・`_` は、ただの文字として探すようにエスケープする（Rails の `sanitize_sql_like`。user-search.md 3章）

---

## 2. ER 図

テーブルが20あるので、4つの図に分けた。図には主な列だけを書き、すべての列は3章に書く。`PK` は主キー、`FK` は外部キー、`UK` は一意。

### 2.1 ユーザー・ログイン・フォロー・本棚

```mermaid
erDiagram
  users ||--o{ refresh_tokens : "ログイン中の端末"
  users ||--o{ follows : "フォローする"
  users ||--o{ follows : "フォローされる"
  users ||--o{ bookshelf_entries : "本棚に入れる"
  books ||--o{ bookshelf_entries : "入れられる"

  users {
    bigint id PK
    varchar email UK "小文字"
    varchar password_digest "bcrypt"
    varchar username UK "小文字・3〜15文字"
    varchar display_name "50文字"
    varchar display_name_normalized "検索用"
    varchar bio "160文字・NULL可"
    varchar icon_image_key "S3のキー・NULL可"
  }
  refresh_tokens {
    bigint id PK
    bigint user_id FK
    varchar token_hash UK "SHA-256"
    datetime expires_at
    datetime revoked_at "NULL可"
  }
  follows {
    bigint id PK
    bigint follower_id FK "する人"
    bigint following_id FK "される人"
  }
  books {
    bigint id PK
    varchar source "ndl/manual"
    varchar ndl_id UK "NDLサーチのID・手入力はNULL"
    varchar isbn13 UK "NULL可"
    varchar title
    varchar authors
  }
  bookshelf_entries {
    bigint id PK
    bigint user_id FK "user_id+book_id で一意"
    bigint book_id FK
    varchar status "want_to_read/reading/read"
    tinyint rating "1〜5・読了だけ"
    varchar review "1000文字・NULL可"
    boolean is_public
    varchar cover_image_key "自分で付けた表紙・NULL可"
    datetime finished_at "読了にした日時"
  }
```

### 2.2 投稿とその反応

`users` とのつながり（投稿した人・コメントした人・いいねした人など）は、線が多くなるので省いた。どの表も `user_id` で `users` を指す。

```mermaid
erDiagram
  groups |o--o{ posts : "中に出す"
  books |o--o{ posts : "付ける"
  posts ||--o{ post_media : "画像・動画"
  posts ||--o| events : "イベント投稿"
  posts ||--o| articles : "記事"
  posts ||--o{ comments : "付く"
  comments ||--o{ comments : "返信"
  comments ||--o{ comment_likes : "付く"
  posts ||--o{ post_likes : "付く"
  posts ||--o{ reposts : "広められる"
  posts ||--o{ post_hashtags : "書かれる"
  hashtags ||--o{ post_hashtags : "使われる"

  posts {
    bigint id PK
    bigint user_id FK
    bigint group_id FK "NULLならグループの外"
    varchar post_type "normal/event/article"
    varchar content "280文字・記事はNULL"
    bigint book_id FK "NULL可"
    datetime edited_at "NULL可"
    datetime created_at "並び順"
  }
  post_media {
    bigint id PK
    bigint post_id FK
    varchar media_type "image/video"
    varchar s3_key UK
    tinyint position "1〜4"
  }
  articles {
    bigint id PK
    bigint post_id FK "一意"
    varchar title "100文字"
    varchar header_image_key "NULL可"
    json blocks "ブロックの並び"
    varchar excerpt "書き出し100文字"
    int char_count "文字の合計"
  }
  comments {
    bigint id PK
    bigint post_id FK
    bigint parent_comment_id FK "返信先・NULL可"
    bigint root_comment_id FK "一番上・NULL可"
    varchar content "280文字"
  }
  comment_likes {
    bigint id PK
    bigint comment_id FK
    bigint user_id FK
  }
  post_likes {
    bigint id PK
    bigint post_id FK
    bigint user_id FK
  }
  reposts {
    bigint id PK
    bigint post_id FK
    bigint user_id FK
  }
  hashtags {
    bigint id PK
    varchar name UK "そろえた形・30文字"
  }
  post_hashtags {
    bigint id PK
    bigint post_id FK
    bigint hashtag_id FK
  }
```

### 2.3 グループ・イベント

```mermaid
erDiagram
  users ||--o{ groups : "管理する"
  groups ||--o{ group_memberships : "メンバー・承認待ち"
  users ||--o{ group_memberships : "入る"
  groups |o--o{ posts : "中に出す"
  posts ||--o| events : "イベント投稿"
  events ||--o{ event_participations : "申し込み"
  users ||--o{ event_participations : "申し込む"

  groups {
    bigint id PK
    bigint owner_id FK "管理者"
    varchar name "50文字"
    varchar name_normalized "検索用"
    varchar description "500文字・NULL可"
    varchar join_policy "open/approval"
  }
  group_memberships {
    bigint id PK
    bigint group_id FK "group_id+user_id で一意"
    bigint user_id FK
    varchar status "member/pending"
    datetime joined_at "メンバーになった日時"
  }
  events {
    bigint id PK
    bigint post_id FK "一意"
    varchar title "50文字"
    datetime starts_at
    datetime ends_at
    varchar location_type "venue/online"
    varchar venue "会場・NULL可"
    varchar online_url "https・NULL可"
    smallint capacity "2〜100"
    datetime deadline_at "締め切り"
    datetime canceled_at "中止・NULL可"
  }
  event_participations {
    bigint id PK
    bigint event_id FK "event_id+user_id で一意"
    bigint user_id FK
    varchar status "participating/waiting"
    datetime created_at "申し込んだ日時・順番"
  }
```

### 2.4 記事の下書き・通知

```mermaid
erDiagram
  users ||--o{ article_drafts : "書く"
  groups |o--o{ article_drafts : "出す予定"
  books |o--o{ article_drafts : "付ける予定"
  users ||--o{ notifications : "受け取る"
  users |o--o{ notifications : "したこと"
  posts |o--o{ notifications : "もとの投稿"
  comments |o--o{ notifications : "もとのコメント"
  groups |o--o{ notifications : "もとのグループ"

  article_drafts {
    bigint id PK
    bigint user_id FK
    bigint group_id FK "NULL可・グループが消えたらNULL"
    bigint book_id FK "NULL可"
    varchar title "空でもよい"
    varchar header_image_key "NULL可"
    json blocks "空の並びでもよい"
    datetime updated_at "最後に保存した日時"
  }
  notifications {
    bigint id PK
    bigint recipient_id FK "知らせる相手"
    bigint actor_id FK "した人・NULL可"
    varchar notification_type "17種類"
    bigint post_id FK "NULL可"
    bigint comment_id FK "NULL可"
    bigint group_id FK "NULL可"
    varchar subject_text "題名・グループ名"
    varchar excerpt "コメントの先頭"
    varchar dedupe_key UK "重なり防止・NULL可"
    datetime read_at "NULLなら未読"
  }
```

---

## 3. テーブルの定義

表の「NULL」欄：○ = 空（NULL）でもよい、× = 必ず入る。`created_at`・`updated_at` は Rails が自動で入れる。

### 3.1 `users`（ユーザー）

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| email | varchar(254) | × | メールアドレス。小文字にそろえて保存（CHECK 制約：`email = LOWER(email)`）。**一意** |
| password_digest | varchar(255) | × | パスワードの bcrypt のハッシュ |
| username | varchar(15) | × | ユーザー名（`@` は付けない）。小文字で保存（CHECK 制約）。**一意**。形（3〜15文字の半角英数字と `_`）はアプリで確かめる。変えられない |
| display_name | varchar(50) | × | 表示名 |
| display_name_normalized | varchar(200) | × | 表示名をそろえた形（1.2）。NFKC で文字が増えることがあるので長めにとる |
| bio | varchar(160) | ○ | 自己紹介 |
| icon_image_key | varchar(255) | ○ | アイコン画像の S3 のキー。NULL なら初期のアイコン |
| created_at | datetime(6) | × | 登録した日時（「2026年12月から利用しています」） |
| updated_at | datetime(6) | × | 最後に変えた日時 |

- 退会したら行を消す（7.2）。メールアドレスとユーザー名はすぐにもう一度使える（要件 6.1 #25）

### 3.2 `refresh_tokens`（リフレッシュトークン）

SNS アプリと同じ。ログインを続けるための「引換券」（[authentication.md](features/authentication.md) 7.1）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| user_id | bigint | × | 持ち主（`users.id`） |
| token_hash | varchar(64) | × | トークンの SHA-256 のハッシュ（16進数64文字）。**一意**。トークンそのものは保存しない（Rails の `schema.rb` は `char` を書き残せないので `varchar`） |
| expires_at | datetime(6) | × | 期限（発行から7日） |
| revoked_at | datetime(6) | ○ | 使えなくした日時（取り替え・ログアウト・使い回しの検知）。NULL なら有効 |
| created_at | datetime(6) | × | 発行した日時 |

- 有効なのは「`revoked_at` が NULL で、`expires_at` が今より後」の行だけ。取り消した行が使われたら、その人の行をすべて取り消す
- 期限の切れた行は、まとめて消す（毎日 3:10〈日本時間〉に1,000件ずつ。[detailed-design.md](detailed-design.md) 6章）

### 3.3 `follows`（フォロー）

SNS アプリと同じ。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| follower_id | bigint | × | フォロー**する**人（`users.id`） |
| following_id | bigint | × | フォロー**される**人（`users.id`） |
| created_at | datetime(6) | × | フォローした日時 |

- **`(follower_id, following_id)` で一意**：同じ人を2回フォローできない
- **CHECK 制約 `follower_id <> following_id`**：自分自身はフォローできない
- 行を直すことはないので、`updated_at` は持たない

### 3.4 `books`（本）

外部の API（NDL サーチ）から取り込んだ本と、利用者が手で入れた本。全員で1冊を共有する（[book.md](features/book.md) 5.2）。消さない・直さない（手で入れた本も。[detailed-design.md](detailed-design.md) 7.3）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー（本のページの URL `/books/{本ID}`） |
| source | varchar(10) | × | `ndl`（NDL サーチから取り込んだ）・`manual`（手で入れた）のどちらか（CHECK 制約）。詳細設計で足した |
| ndl_id | varchar(255) | ○ | NDL サーチでの本の ID。**一意**（ISBN のない本はこれで区別する。要件 6.1 #15）。手で入れた本は NULL（CHECK 制約：`(source = 'ndl') = (ndl_id IS NOT NULL)`） |
| isbn13 | varchar(13) | ○ | 13けたの ISBN（10けたは13けたにして入れる）。**一意**（同じ ISBN の本は1冊だけ）。ISBN のない本は NULL |
| title | varchar(500) | × | 題名 |
| authors | varchar(500) | ○ | 著者。複数なら「、」でつないだ1つの文字 |
| publisher | varchar(255) | ○ | 出版社 |
| published_year | smallint | ○ | 出版年 |
| created_at | datetime(6) | × | 取り込んだ日時 |
| updated_at | datetime(6) | × | 最後に変えた日時 |

- 取り込むときは、先に ISBN（なければ `ndl_id`）で探し、あればそれを使う。同時に取り込まれたら、一意制約のエラーを受けて、できた方を使う（book.md 5.2）。手で入れるときも、ISBN があれば先に探し、あればそれを使う
- **表紙の画像は本に持たない**。画面は題名入りの色カードを出し、表紙は利用者が自分の本棚の記録に付ける（3.5 の `cover_image_key`。詳細設計で openBD をやめた。[detailed-design.md](detailed-design.md) 7.1）
- ISBN のない手入力の本は、同じ題名でも重なってよい（見分けようがないため。要件 6.1 #15 の例外）
- 題名・著者の長さは NDL の書誌に合わせて長めにとった。NDL の値が列より長いときは、列の長さに切る（題名は巻を残す）
- `isbn13` は `char` ではなく `varchar(13)`（Rails の `schema.rb` が `char` を書き残せないため。`refresh_tokens.token_hash` と同じ）

### 3.5 `bookshelf_entries`（本棚の記録）

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| user_id | bigint | × | 本棚の持ち主（`users.id`） |
| book_id | bigint | × | 本（`books.id`） |
| status | varchar(20) | × | `want_to_read`（読みたい）・`reading`（読書中）・`read`（読了）のどれか（CHECK 制約） |
| rating | tinyint | ○ | 星 1〜5（CHECK 制約）。**読了のときだけ**（CHECK 制約：`rating IS NULL OR status = 'read'`。要件 6.1 #8） |
| review | varchar(1000) | ○ | 感想 |
| is_public | boolean | × | 公開（TRUE）か自分だけ（FALSE）。はじめは TRUE |
| cover_image_key | varchar(255) | ○ | 自分でアップロードした表紙の S3 のキー（8章）。**一意**。なければ NULL（画面は色カード）。記録が見られる人だけに見せる（5.3）。詳細設計で足した（[detailed-design.md](detailed-design.md) 7.4） |
| finished_at | datetime(6) | ○ | 読了にした日時（CHECK 制約：`finished_at IS NULL OR status = 'read'`）。読了から戻したら NULL、また読了にしたらその日時 |
| created_at | datetime(6) | × | 本棚に入れた日時 |
| updated_at | datetime(6) | × | 最後に変えた日時（本のページの「感想」タブの並び順） |

- **`(user_id, book_id)` で一意**：同じ本を2回入れられない（book.md 4.2）
- 並び順（book.md 5.6）：「読了」は `finished_at` の新しい順、「読みたい」「読書中」は `created_at` の新しい順、「すべて」は `COALESCE(finished_at, created_at)`（読了した日時、なければ入れた日時）の新しい順

### 3.6 `posts`（投稿）

ふつうの投稿・イベント投稿・記事の3種類を、この1つの表に入れる。イベントと記事だけが持つ項目は、1対1の別の表（3.8・3.10）に入れる。記事の下書きはこの表に入れない（3.11）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー（投稿の詳細の URL `/posts/{投稿ID}`） |
| user_id | bigint | × | 投稿した人（`users.id`） |
| group_id | bigint | ○ | 出したグループ（`groups.id`）。**NULL ならグループの外**（自分のタイムライン）。あとから変えない（post.md 3章） |
| post_type | varchar(10) | × | `normal`（ふつう）・`event`（イベント）・`article`（記事）のどれか（CHECK 制約） |
| content | varchar(280) | ○ | 本文（イベントの説明も兼ねる）。**記事のときは NULL、それ以外は必ず入る**（CHECK 制約：`(post_type = 'article') = (content IS NULL)`）。空白だけにしないこと・前後の空白を取ることはアプリで行う |
| book_id | bigint | ○ | 付けた本・課題本（`books.id`） |
| edited_at | datetime(6) | ○ | 編集した日時。NULL なら編集していない（「編集済み」の表示） |
| request_key | varchar(32) | ○ | 送り直しの番号（[post.md](features/post.md) 7.2。版1.13）。番号を送らない投稿は NULL。`(user_id, request_key)` が一意 |
| created_at | datetime(6) | × | 投稿した日時。**タイムラインなどの並び順**（記事は公開したときにこの行ができるので、公開した日時になる。[timeline.md](features/timeline.md) 3章） |
| updated_at | datetime(6) | × | 最後に変えた日時 |

- 見てよい人は、この行の `group_id` と、今のグループの参加方法・メンバーかで毎回決める（5章）。参加方法を写した列は持たない（参加方法を変えたときに直す行が出ないように）
- **`group_id` は版1.15（#86）で足した**。外部キーは連鎖削除（グループを消すと、中の投稿とイベントも消える）。`groups` の表（#70）とは別の回にし、見せる相手の絞り込み（`Post.visible_to`）と同じコミットで入れた

### 3.7 `post_media`（投稿の画像・動画）

SNS アプリと同じ。ふつうの投稿とイベント投稿だけが使う（記事の画像は 3.10 の決まり）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| post_id | bigint | × | 付いている投稿（`posts.id`） |
| media_type | varchar(10) | × | `image`・`video` のどちらか（CHECK 制約） |
| s3_key | varchar(255) | × | S3 のキー。**一意** |
| position | tinyint | × | 並び順。1〜4（CHECK 制約） |
| created_at | datetime(6) | × | 保存した日時 |

- **`(post_id, position)` で一意**：1つの投稿に**4つまで**しか入らない
- 「動画は1本だけ」「画像と動画を混ぜない」「記事には付けない」はサーバーで確かめる（SNS アプリと同じ）
- 版1.8：付け外し・並べ替えのときは、その投稿の行を**すべて入れ替える**（1行ずつ直すと `(post_id, position)` の一意とぶつかる）。投稿の行をロックしてから行う。残すキーが今もこの投稿のものかも、ロックの中で確かめ直す
- 版1.21：動画を付けられるようにした（表は変えない）。`media_type` は、キーの拡張子が `.mp4` なら `video`、ほかは `image`。動画の投稿の行は1つだけ（`position` は 1）。キーは `posts/{年}/{月}/{16進32文字}.mp4`

### 3.8 `events`（イベント）

イベント投稿1つに1行（[event.md](features/event.md)）。説明は投稿の本文、課題本は投稿の本、画像は投稿の画像を使う。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| post_id | bigint | × | イベント投稿（`posts.id`）。**一意** |
| title | varchar(50) | × | 題名 |
| starts_at | datetime(6) | × | 開始日時 |
| ends_at | datetime(6) | × | 終了日時（CHECK 制約：`ends_at > starts_at`） |
| location_type | varchar(10) | × | `venue`（会場）・`online`（オンライン）のどちらか（CHECK 制約） |
| venue | varchar(100) | ○ | 会場。会場のときだけ入る |
| online_url | varchar(500) | ○ | オンラインの URL。オンラインのときだけ入る。**開催者と参加者にだけ返す**（5章）。`https://` で始まること（CHECK 制約：`online_url LIKE 'https://%'`。要件 N-33） |
| capacity | smallint | × | 定員。2〜100（CHECK 制約。要件 6.1 #5）。開催者は数えない |
| deadline_at | datetime(6) | × | 申し込みの締め切り（CHECK 制約：`deadline_at <= starts_at`） |
| canceled_at | datetime(6) | ○ | 中止した日時。NULL なら中止していない。中止は取り消せない |
| created_at | datetime(6) | × | 作った日時 |
| updated_at | datetime(6) | × | 最後に変えた日時 |

- 場所の CHECK 制約：「会場なら `venue` が入り `online_url` が NULL」か「オンラインなら `online_url` が入り `venue` が NULL」のどちらか
- 「今より後」「1年以内」「終了は開始から7日以内」「5分きざみ」はアプリで確かめる（1.1）
- **状態（募集中・満席・締め切り・開催中・終了・中止）は列に持たない**。見るたびに、時刻・`canceled_at`・参加者の数から決める（event.md 3.1）。時間がたつと変わるものを列に持つと、書き換える仕組みが要るため
- 参加者の数も列に持たず、そのたびに数える（6章）

### 3.9 `event_participations`（イベントの申し込み）

参加者とキャンセル待ちの人の記録。開催者の行は作らない（event.md 4.1）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| event_id | bigint | × | イベント（`events.id`） |
| user_id | bigint | × | 申し込んだ人（`users.id`） |
| status | varchar(20) | × | `participating`（参加者）・`waiting`（キャンセル待ち）のどちらか（CHECK 制約） |
| created_at | datetime(6) | × | 申し込んだ日時。**キャンセル待ちの順番と参加者の一覧の並び順**（同じ日時なら `id` の小さい順） |
| updated_at | datetime(6) | × | 最後に変えた日時（繰り上がったとき） |

- **`(event_id, user_id)` で一意**：同じ人が2回申し込めない
- **取り消したら行を消す**。申し込み直すと新しい行になるので、自然にキャンセル待ちの最後に並ぶ（event.md 4.4）
- キャンセル待ちの「○番目」は、同じイベントの `waiting` の行のうち、自分より前（`created_at`・`id` が小さい）の数＋1
- 終わったイベントの行は残す（自分のイベントの「終わったイベント」に、参加者だったイベントを出すため。event.md 4.10）

### 3.10 `articles`（記事）

公開した記事1つに1行（[article.md](features/article.md)）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| post_id | bigint | × | 記事の投稿（`posts.id`）。**一意** |
| title | varchar(100) | × | 題名 |
| header_image_key | varchar(255) | ○ | 見出し画像の S3 のキー |
| blocks | json | × | 本文のブロックの並び（下の形） |
| excerpt | varchar(101) | × | 書き出し（見出し・段落・引用・項目を順に空白でつないだもの。改行は空白に。画像の説明は入れない）。100文字を超えたら、はじめの100文字＋「…」（版1.22。画面には全文の長さが渡らないので、サーバーが付ける）。保存のたびにアプリが blocks から作る |
| char_count | int | × | 本文の文字の合計（article.md 3.2）。保存のたびにアプリが数える。読む時間の目安に使う |
| created_at | datetime(6) | × | 作った日時（公開した日時。投稿の `created_at` と同じ） |
| updated_at | datetime(6) | × | 最後に変えた日時 |

**blocks の形**（article.md 3.1・3.3）

```json
[
  {"type": "heading",   "text": "読んだきっかけ"},
  {"type": "paragraph", "text": "友だちに勧められて…\n二行目"},
  {"type": "quote",     "text": "本の一文"},
  {"type": "list",      "items": ["一つめ", "二つめ"]},
  {"type": "image",     "imageKey": "articles/2026/12/ab12cd.webp", "caption": "表紙"}
]
```

- 画像は、別の表を作らず、**S3 のキーを JSON の中に持つ**（見出し画像は `header_image_key`）。数（見出し1枚＋文中10枚）・自分の画像か（一時置き場の場所に自分の利用者 ID があるか、この記事にすでにある画像か）はサーバーが毎回確かめる（article.md 3.3）
- JSON の形（知っている種類・決まった項目だけ・文字の長さ・ブロック100個・箇条書き30項目）もサーバーが毎回確かめる。DB は「正しい JSON か」だけを守る
- タイムラインなどのカードは `title`・`header_image_key`・`excerpt`・`char_count` だけを読み、10,000文字の `blocks` は読まない（要件 N-12 の速さのため）。`blocks` を読むのは投稿の詳細と編集だけ
- 版1.22（#120 の `create_articles`）：索引は `post_id`（一意）だけ。プロフィールの「記事」は `posts` の `(user_id, created_at, id)` を使う。文字の列の照合順序は、ほかの表と同じ `utf8mb4_0900_bin`。`blocks` には初期値を付けられない（MySQL の json）ので、アプリが必ず入れる。キーは `imageKey`（lowerCamel）のまま持ち、`imageUrl` は入れない

### 3.11 `article_drafts`（記事の下書き）

まだ公開していない記事（article.md 4.2）。**`posts` とは別の表**にした（2026-12-20、ユーザーの決定）。下書きは `posts` にないので、タイムライン・検索・ハッシュタグ・いいね・コメント・リポスト・通知のどこからも、つながりようがない（要件 N-25 を表の形で守る）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー（続きを書く画面の URL `/articles/drafts/{下書きID}/edit`） |
| user_id | bigint | × | 書いた人（`users.id`）。**本人だけ**が読める・変えられる・消せる |
| group_id | bigint | ○ | 出す予定のグループ（`groups.id`）。NULL なら自分のタイムライン。**グループが消えたら NULL に戻る**（`ON DELETE SET NULL`。article.md 4.9） |
| book_id | bigint | ○ | 付ける予定の本（`books.id`） |
| title | varchar(100) | × | 題名。空の文字（`''`）でもよい（下書きは空でも保存できる。article.md 4.2） |
| header_image_key | varchar(255) | ○ | 見出し画像の S3 のキー |
| blocks | json | × | 本文のブロックの並び（形は 3.10 と同じ）。空の並び `[]` でもよい |
| created_at | datetime(6) | × | はじめて保存した日時 |
| updated_at | datetime(6) | × | 最後に保存した日時（下書きの一覧の並び順・「12:30 に保存」） |

- 1人 **20件まで**（article.md 4.2）。アプリが、その人の `users` の行をロックしてから数える（同時に2つ保存しても21件にならないように。版1.23：分離レベルを READ COMMITTED にし、クエリキャッシュを使わない。初めのままだと、ロックの前に読んだ古い写しで数えて21件目ができる）
- 版1.23（#124 の `create_article_drafts`）：索引は `(user_id, updated_at)`・`group_id`・`book_id` の3つ。外部キーは `user_id` が `CASCADE`・`group_id` が `SET NULL`・`book_id` が `RESTRICT`。CHECK 制約はない。`blocks` には初期値を付けられないので、アプリが必ず `[]` 以上を入れる。文字の列は `utf8mb4_0900_bin`
- 出す予定のグループは、下書きの間は変えられる。メンバーかどうかは、公開のときに確かめる
- **公開するとき**（article.md 4.4）：同じトランザクションで、`posts`（`post_type = 'article'`）と `articles` の行を作り、ハッシュタグを記録し、下書きの行を消す。画像は下書きの置き場から正式な場所へ移し、`blocks` の中のキーも書き換える。公開したあとの URL は投稿の詳細 `/posts/{投稿ID}`、編集は `/articles/{投稿ID}/edit`

### 3.12 `comments`（コメント・返信）

SNS アプリと同じ（[comment.md](features/comment.md)）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| post_id | bigint | × | コメントした投稿（`posts.id`） |
| user_id | bigint | × | コメントした人（`users.id`） |
| parent_comment_id | bigint | ○ | 返信先のコメント（`comments.id`）。NULL なら投稿への直接のコメント |
| root_comment_id | bigint | ○ | 返信が並ぶ一番上のコメント（`comments.id`）。返信の返信も、一番上のコメントの ID を持つ |
| content | varchar(280) | × | 本文 |
| created_at | datetime(6) | × | コメントした日時 |
| request_key | varchar(32) | ○ | 送り直しの番号（[comment.md](features/comment.md) 7章。版1.13）。番号を送らないコメントは NULL。`(user_id, post_id, request_key)` が一意 |

- `parent_comment_id` と `root_comment_id` は、両方あるか両方ないか（CHECK 制約。どちらも `ON DELETE CASCADE` なので CHECK 制約を付けられる。1.1）
- 返信先が**同じ投稿のコメント**であることは、サーバーで確かめる
- 編集しないので `updated_at` は持たない
- **返信は必ず返信先より後にできるので、`id` は返信先より大きい**。消すときはこれを使う（7.3）

### 3.13 `comment_likes`（コメントへのいいね）・3.14 `post_likes`（投稿へのいいね）

SNS アプリと同じ。投稿のいいねの表の名前は、要件 7章のとおり `post_likes` にした（SNS アプリは `likes`）。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| comment_id（`comment_likes`）／post_id（`post_likes`） | bigint | × | いいねしたコメント・投稿 |
| user_id | bigint | × | いいねした人（`users.id`） |
| created_at | datetime(6) | × | いいねした日時（いいねした人の一覧の並び順） |

- **`(comment_id, user_id)`・`(post_id, user_id)` で一意**：1人1回（[like.md](features/like.md) 3章）
- 付けるか外すかで、行を直すことはないので `updated_at` は持たない
- 2つの表に分けるのは、1つの表で「投稿か、コメントか」を見分けると、外部キーを DB で守れなくなるため（SNS アプリと同じ）

### 3.15 `reposts`（リポスト）

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| post_id | bigint | × | 元の投稿（`posts.id`）。リポストのリポストも元の投稿を指す（[repost.md](features/repost.md) 3章） |
| user_id | bigint | × | リポストした人（`users.id`） |
| created_at | datetime(6) | × | リポストした日時（タイムラインでの並び順） |

- **`(post_id, user_id)` で一意**：1人1回（要件 6.1 #11）
- 承認制のグループの投稿はリポストできない。これは参加方法を見る決まりなので、サーバーで確かめる。参加方法が承認制に変わったら、その中の投稿のリポストをアプリが消す（7.2）

### 3.16 `groups`（グループ）

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー（グループのページの URL `/groups/{グループID}`） |
| owner_id | bigint | × | 管理者（グループを作った人。`users.id`）。1人だけ（要件 6.1 #13） |
| name | varchar(50) | × | 名前。ほかのグループと同じでもよい |
| name_normalized | varchar(200) | × | 名前をそろえた形（1.2） |
| description | varchar(500) | ○ | 説明 |
| join_policy | varchar(10) | × | `open`（誰でも入れる）・`approval`（承認制）のどちらか（CHECK 制約）。はじめは `open` |
| created_at | datetime(6) | × | 作った日時（「探す」タブの並び順） |
| updated_at | datetime(6) | × | 最後に変えた日時 |

- 表の名前 `groups` は MySQL の予約語（1.1）。Rails が囲むのでそのまま使う

### 3.17 `group_memberships`（グループのメンバー・承認待ち）

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| group_id | bigint | × | グループ（`groups.id`） |
| user_id | bigint | × | メンバー・申請した人（`users.id`） |
| status | varchar(10) | × | `member`（メンバー）・`pending`（承認待ち）のどちらか（CHECK 制約） |
| joined_at | datetime(6) | ○ | メンバーになった日時（「参加中」タブ・メンバーの一覧の並び順）。メンバーなら必ず入り、承認待ちなら NULL（CHECK 制約：`(status = 'member') = (joined_at IS NOT NULL)`） |
| created_at | datetime(6) | × | 参加・申請した日時（承認待ちの一覧の並び順） |
| updated_at | datetime(6) | × | 最後に変えた日時 |

- **`(group_id, user_id)` で一意**：1人1行
- 承認待ちの一覧の並びは **id の順**（版1.12。行は申請のたびに新しくできるので、id の順が申請した順）。「参加中」タブの中の承認待ちは、id の大きい順
- **管理者もメンバーの行を持つ**（グループを作ったときに `member` で作る）。「メンバーか」を1つの表だけで確かめられるようにするため。管理者かどうかは `groups.owner_id` で見る
- 退会・外す・申請の取り下げ・お断りは、行を消す（もう一度参加・申請できる。group.md 4.5・4.8）

### 3.18 `hashtags`（ハッシュタグ）・3.19 `post_hashtags`（投稿のハッシュタグ）

| 列（`hashtags`） | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| name | varchar(30) | × | そろえた形（NFKC＋小文字。1.2）。`#` は付けない。**一意**（URL `/hashtags/{言葉}`） |
| last_used_at | datetime(6) | × | 投稿や編集で最後に新しく付けた日時（検索の結果の並び順。[hashtag.md](features/hashtag.md) 4.3。画面には返さない） |
| created_at | datetime(6) | × | はじめて使われた日時 |

| 列（`post_hashtags`） | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| post_id | bigint | × | 投稿（`posts.id`） |
| hashtag_id | bigint | × | ハッシュタグ（`hashtags.id`） |
| created_at | datetime(6) | × | 記録した日時 |

- **`(post_id, hashtag_id)` で一意**：同じハッシュタグを2回書いても1つ（hashtag.md 3章）
- 投稿・編集・記事の公開のときに、アプリが本文から取り出して記録し直す。下書きは記録しない（下書きは `posts` にないので、記録しようがない）
- 使われなくなったハッシュタグの行は消さない。検索の結果には、見てよい投稿が1件以上あるものだけを出す（hashtag.md 4.3）
- 長さ30文字は、そろえた形で数える
- どちらの表も `updated_at` は持たない。使われていないハッシュタグの `last_used_at` は戻さない

### 3.20 `notifications`（通知）

何を誰に知らせるかは [notification.md](features/notification.md) 3章。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| id | bigint | × | 主キー |
| recipient_id | bigint | × | 知らせる相手（`users.id`） |
| actor_id | bigint | ○ | したこと（いいね・コメント・申し込みなど）をした人（`users.id`）。**人のしたことでない知らせ（下の表の「—」）は NULL** |
| notification_type | varchar(40) | × | 種類（下の表の17種類。CHECK 制約） |
| post_id | bigint | ○ | もとの投稿（`posts.id`）。投稿が消えたら NULL になる（`ON DELETE SET NULL`。7.2） |
| comment_id | bigint | ○ | もとのコメント（`comments.id`）。コメントが消えたら通知も消える |
| group_id | bigint | ○ | もとのグループ（`groups.id`）。グループが消えたら通知も消える |
| subject_text | varchar(50) | ○ | 作ったときのイベントの題名・グループ名（notification.md 3.3：消えたあとも名前を出すため） |
| excerpt | varchar(31) | ○ | コメント・返信の先頭30文字（長ければ最後に「…」を付けて入れる） |
| dedupe_key | varchar(100) | ○ | 同じ通知を2回作らないための鍵（下）。**一意**。要らない種類は NULL |
| read_at | datetime(6) | ○ | 既読にした日時。NULL なら未読 |
| created_at | datetime(6) | × | 作った日時（一覧の並び順・90日で消す） |

| # | notification_type | 人（actor_id） | post_id | comment_id | group_id | subject_text | dedupe_key |
|---|---|---|---|---|---|---|---|
| 1 | `post_liked` | いいねした人 | ○ | | | | `post_liked:{人}:{投稿}` |
| 2 | `comment_liked` | いいねした人 | ○ | ○ | | | `comment_liked:{人}:{コメント}` |
| 3 | `post_commented` | コメントした人 | ○ | ○ | | | |
| 4 | `comment_replied` | 返信した人 | ○ | ○ | | | |
| 5 | `followed` | フォローした人 | | | | | `followed:{人}:{相手}` |
| 6 | `post_reposted` | リポストした人 | ○ | | | | `post_reposted:{人}:{投稿}` |
| 7 | `event_applied`（参加）・`event_waitlisted`（キャンセル待ち） | 申し込んだ人 | ○ | | | 題名 | |
| 8 | `event_participation_canceled` | 取り消した人 | ○ | | | 題名 | |
| 9 | `event_promoted` | — | ○ | | | 題名 | |
| 10 | `event_time_changed` | — | ○ | | | 題名 | |
| 11 | `event_place_changed` | — | ○ | | | 題名 | |
| 12 | `event_canceled` | — | ○（中止）／なし（投稿・グループの削除・退会） | | | 題名 | |
| 13 | `event_application_revoked` | — | | | | 題名 | |
| 14 | `group_join_requested` | 申請した人 | | | ○ | グループ名 | |
| 15 | `group_join_approved` | — | | | ○ | グループ名 | |
| 16 | `group_deleted` | — | | | | グループ名 | |

- #7 は文言が2つある（参加／キャンセル待ち）ので、種類を2つに分けた（合わせて17種類）
- **`actor_id` を NULL にする理由**：`actor_id` は「その人が退会したら、その人がしたことの通知も消える」（notification.md 3.3）ように `ON DELETE CASCADE` にしている。開催者が退会したときにできる中止の通知（#12）などに開催者を入れると、同じ退会でその通知まで消えてしまう。人のしたことでない知らせは、もとから NULL にしておく
- **`dedupe_key`**：いいね・リポスト・フォローは、同じ人の同じものへの通知を2回作らない（notification.md 3.3）。鍵に「種類・した人・もの」を入れて一意にし、2回目は作らない（一意制約のエラーを受けて何もしない）。90日たって消えたら、また作れる
- 文言に出す人の名前・アイコンは、見るときに `actor_id` から読む（notification.md 3.3）
- 押した先（投稿の詳細など）で見てよいかは、そのときに確かめる（5章）
- 未読の数は `recipient_id = 自分 AND read_at IS NULL` を数える。100以上は画面で「99+」
- **90日より古い通知を消す**：`created_at` が90日より前の行を消す（毎日 3:00〈日本時間〉に1,000件ずつ。[detailed-design.md](detailed-design.md) 6章。notification.md 4.4）
- 版1.17（#100）：表を作った（`updated_at` は持たない）。通知は、きっかけの行を保存した**あと**、同じトランザクションで作る。`dedupe_key` の一意の違反は `NotificationCreator` の中で受ける（外へ出すと、「もういいねしていた」の受け方に混ざり、いいねまで取り消される）。見られない人には作らない（notification.md 3.3）。通知の行は、外部キーのために、指す投稿・コメント・利用者の行へ共有ロックをかける（6.1）
- 版1.18（#104）：イベントとグループの通知（#7〜#16）も作るようにした。何人にもなるものは `insert_all!` で1つの SQL にまとめる（1,000件ずつ）。グループの削除の #16 は `group_id` を入れない（入れると連鎖で消える）

---

## 4. 索引（さくいん。探すのを速くするための目次）

外部キーの列の索引は、MySQL が自動で作るので省いた（1章）。一意制約も索引になる。

| テーブル | 列 | 使う場面 |
|---|---|---|
| users | `email`（一意） | ログイン |
| users | `username`（一意） | プロフィールの URL・検索の「完全一致」「前方一致」 |
| refresh_tokens | `token_hash`（一意） | 更新・ログアウトでトークンを探す |
| refresh_tokens | `expires_at` | 期限切れをまとめて消す |
| follows | `(follower_id, following_id)`（一意） | フォロー中か・「フォロー中」タブ |
| follows | `(follower_id, id)` | フォロー中の一覧（新しくフォローした順） |
| follows | `(following_id, id)` | フォロワーの数・一覧 |
| books | `ndl_id`（一意）・`isbn13`（一意） | 取り込み済みかを探す |
| bookshelf_entries | `(user_id, book_id)`（一意） | 本棚にあるか・自分の状態 |
| bookshelf_entries | `cover_image_key`（一意） | 同じ表紙のキーを2つの記録に使わせない |
| bookshelf_entries | `(user_id, status, finished_at)` | 本棚タブの絞り込み・読了の冊数 |
| bookshelf_entries | `(book_id, is_public, status)` | 本のページの星の平均・読んだ人の数 |
| bookshelf_entries | `(book_id, is_public, updated_at)` | 本のページの「感想」タブ |
| posts | `(group_id, created_at, id)` | 「すべて」タブ（`group_id IS NULL`）・グループのページ・「グループ」タブ（版1.15 で `(created_at, id)` から替えた） |
| posts | `(user_id, created_at, id)` | 「フォロー中」タブ・プロフィールの「投稿」タブ |
| posts | `(book_id, created_at, id)` | 本のページの「投稿」タブ |
| posts | `(user_id, request_key)`（一意） | 送り直しで2件にしない（NULL は何行でも入る。版1.13） |
| post_media | `(post_id, position)`（一意）・`s3_key`（一意） | 投稿の画像・動画を並び順で出す |
| events | `post_id`（一意） | 投稿からイベントを読む |
| events | `starts_at` | 自分のイベント・グループと本の「イベント」タブの並び順 |
| event_participations | `(event_id, user_id)`（一意） | 申し込んでいるか |
| event_participations | `(event_id, status, created_at, id)` | 参加者の数・キャンセル待ちの順番・繰り上げる人 |
| event_participations | `(user_id, status)` | 自分のイベントの「参加予定」 |
| articles | `post_id`（一意） | 投稿から記事を読む |
| article_drafts | `(user_id, updated_at)` | 下書きの一覧・20件の数 |
| comments | `(post_id, parent_comment_id, created_at, id)` | 投稿のコメントの一覧・コメント数（`parent_comment_id IS NULL`。部分索引の代わり） |
| comments | `(root_comment_id, created_at, id)` | 返信の一覧・「返信を表示（N件）」 |
| comments | `(parent_comment_id)` | 直接の返信の数（「↩ 返信 N」） |
| comments | `(user_id, post_id, request_key)`（一意） | 送り直しで2件にしない（版1.13） |
| comment_likes | `(comment_id, user_id)`（一意） | いいね数・自分がいいねしたか |
| comment_likes | `(comment_id, id)` | いいねした人の一覧（新しい順） |
| post_likes | `(post_id, user_id)`（一意） | いいね数・自分がいいねしたか |
| post_likes | `(post_id, id)` | いいねした人の一覧（新しい順） |
| reposts | `(post_id, user_id)`（一意） | リポスト数・自分がリポストしたか |
| reposts | `(post_id, id)` | リポストした人の一覧（新しい順） |
| reposts | `(created_at, id)` | 「すべて」タブのリポスト |
| reposts | `(user_id, created_at, id)` | 「フォロー中」タブ・プロフィールのリポスト |
| groups | `created_at` | 「探す」タブ（言葉がないとき） |
| group_memberships | `(group_id, user_id)`（一意） | メンバーか（見せる相手の確かめ） |
| group_memberships | `(group_id, status, joined_at)` | メンバーの一覧・メンバー数・承認待ちの一覧 |
| group_memberships | `(user_id, status, joined_at)` | 「参加中」タブ・「グループ」タブ |
| hashtags | `name`（一意） | ハッシュタグの一覧・検索の前方一致 |
| post_hashtags | `(post_id, hashtag_id)`（一意） | 編集で記録し直す |
| post_hashtags | `(hashtag_id, post_id)` | ハッシュタグの投稿一覧 |
| notifications | `(recipient_id, id)` | 通知の一覧（新しい順） |
| notifications | `(recipient_id, read_at)` | 未読の数・すべて既読にする |
| notifications | `dedupe_key`（一意） | 同じ通知を2回作らない |
| notifications | `created_at` | 90日より古い通知を消す |

- ユーザー検索（表示名の部分一致）・グループを探す（名前の部分一致）は索引を使わず、全件を見る（1.1）
- いいね数・コメント数・リポスト数・フォロー数・メンバー数・参加者の数・読了の冊数は、列に数を持たず毎回数える（数がずれる心配がない。今の規模なら十分速い。SNS アプリと同じ）。一覧では、まとめて数える SQL にして N+1 問題を起こさない
- 索引は、機能を作るときに、実際の SQL を見て直す（直したら、この表も直す）

---

## 5. 見せる相手を SQL で絞る（要件 N-25）

決まりは [features.md](features.md) 2.1。ここでは、それを SQL の条件でどう書くかを決める。Rails では、この条件を1つの名前付きの条件（`scope`。例：`Post.visible_to(user)`）にまとめ、**すべての一覧・詳細・数・検索で同じものを使う**。

### 5.1 投稿を見てよいか

見る人を `:viewer` とすると、次のどれかに当たる投稿だけを見てよい。

```sql
posts.group_id IS NULL                       -- グループの外
OR posts.user_id = :viewer                   -- 自分が出した投稿（承認制のグループを抜けたあとも。features.md 2.1）
OR EXISTS (                                  -- 誰でも入れるグループ
  SELECT 1 FROM `groups` g
  WHERE g.id = posts.group_id AND g.join_policy = 'open'
)
OR EXISTS (                                  -- 承認制のグループのメンバー（承認待ちは入らない）
  SELECT 1 FROM group_memberships gm
  WHERE gm.group_id = posts.group_id
    AND gm.user_id = :viewer
    AND gm.status = 'member'
)
```

- `LEFT JOIN groups` でなく `EXISTS` にする（版1.15）。`visible_to(…).lock`（コメントを書くとき）で `LEFT JOIN` だと `groups` の行まで排他ロックがかかり、同じグループのコメントが待ち合う

- 見てはいけない投稿の詳細・コメント・いいね・申し込みは 404 にする（features.md 2.1）
- コメント数・いいね数など、投稿についての数も、この条件で見てよい投稿だけを数える
- ハッシュタグの検索の結果は「この条件に当たる投稿が1件以上あるハッシュタグ」だけ（hashtag.md 4.3）

### 5.2 タブ・一覧ごとの条件

| 一覧 | 投稿の条件 | リポスト |
|---|---|---|
| 「すべて」タブ | `group_id IS NULL` | すべてのリポスト（元の投稿が 5.1 に当たり、グループの外か、誰でも入れるグループのもの） |
| 「フォロー中」タブ | `group_id IS NULL` で、投稿した人が自分かフォロー中の人 | 自分とフォロー中の人のリポスト（元の投稿の条件は「すべて」と同じ） |
| 「グループ」タブ | 自分が `member` のグループの投稿 | 出さない |
| グループのページ | そのグループの投稿（承認制でメンバーでなければ 409。抜けた投稿者も。版1.15） | 出さない |
| プロフィールの「投稿」 | その人の投稿のうち 5.1 に当たるもの | その人のリポスト（元の投稿の条件は「すべて」と同じ） |
| 本のページ・ハッシュタグの一覧 | 5.1 に当たるもの | 出さない |

- **リポストは、元の投稿が承認制のグループのものならできない**（repost.md）。読むときも、元の投稿を 5.1 と「グループの外か、誰でも入れるグループ」（`Post.repostable`）の両方で絞る（版1.20。5.1 だけだと、メンバーと投稿した本人には承認制の投稿も見える）
- タイムラインは、投稿の行とリポストの行を、それぞれの日時（投稿は `posts.created_at`、リポストは `reposts.created_at`）で混ぜて並べる（版1.20：別々に読んで、アプリで混ぜる）。続きの読み込みの目印は「日時・種類（投稿かリポストか）・id」の3つの組にする（同じ日時の投稿とリポストがあっても、抜けたり2回出たりしないように）。読み方は [detailed-design.md](detailed-design.md) 5.4

### 5.3 そのほかの見せる相手

| もの | 条件 |
|---|---|
| オンラインの URL（`events.online_url`） | 見る人が開催者（`posts.user_id`）か、`event_participations` に `status = 'participating'` の行がある人のときだけ、返事に入れる。それ以外の人への返事（一覧・検索・通知・本のページ・リポストも）には**列を入れない**（シリアライザーで出し分ける） |
| 本棚の記録（自分で付けた表紙も） | `is_public = TRUE OR user_id = :viewer`。星の平均・読んだ人の数・読了の冊数は、本人が見ても `is_public = TRUE` だけで数える（要件 6.1 #7・[profile.md](features/profile.md) 3.1） |
| 記事の下書き | `article_drafts.user_id = :viewer` の行だけ。ほかの表とつながらないので、一覧に混ざることはない |
| 承認制のグループのメンバーの一覧・イベント | 見る人が `member` のときだけ |
| 通知 | `recipient_id = :viewer` の行だけ |
| メールアドレス | 本人への返事にだけ入れる |

---

## 6. 定員とキャンセル待ちを守る（要件 N-15・N-16）

同時に何人が申し込んでも定員を超えない・繰り上げがもれなく1回になるように、**イベントの行をロックしてから数える**。ロックの書き方とテストは [detailed-design.md](detailed-design.md) 5.2・8.1（同時に10人が申し込むテストで、この決まりのとおりなら定員を守り、ロックなし・ロックの前のふつうの読み取りでは定員を超えることを確かめた）。

### 6.1 決まり

1. イベントにかかわる処理（申し込み・取り消し・変更・中止・繰り上げ）は、1つのトランザクションにまとめる
2. イベントにかかわる処理の全体のロック順は、**必要なグループ（`FOR SHARE`／`FOR UPDATE`）→ 投稿（`FOR SHARE`）→ イベント（`FOR UPDATE`）→ 申し込み（`FOR UPDATE`）** とする（下の 7・9。単一イベントの `events` 行は Rails の `Event.lock.find_by(id:)` で排他ロックし、同じイベントの処理をここで1つずつ順番にする）。複数件をまとめてロックする `lock_events` では、**投稿とイベントをそれぞれ ID 昇順（`.order(:id)`）でまとめてロックする**（申し込み行の一括ロックはイベントの排他ロック下で行うため、ID 順の指定は不要）
3. ロックのあとで、参加者の数を数える・キャンセル待ちの先頭を探す・自分の申し込みの行を読む。**これらの判断に使う読み取りは、すべてロック付きの読み取り**（`SELECT … FOR UPDATE`。Rails：`.lock`）にする
4. なぜ3が要るか：MySQL の初期の分離レベル（REPEATABLE READ）では、ふつうの読み取りは、トランザクションの中で最初に読んだ時点の「写し」を読み続ける（1.1）。退会・グループの退会のように、**ロックの前に「どのイベントを触るか」を読む処理**では、ロックのあとにふつうに数えると、その間に入ったほかの人の申し込みが数に入らず、定員を超えて繰り上げてしまう。ロック付きの読み取りは、写しではなく**いちばん新しい確定した行**を読むので、この心配がない。あわせて、ふつうの申し込み・取り消しでは、ロックをトランザクションの最初の読み取りにする習慣も続ける
5. 退会・グループの退会などで、いくつものイベントを触るときは、**先に触るイベントの id をすべて集め、id の小さい順にまとめて1回でロックしてから**処理する（2つの処理がお互いを待って止まる「デッドロック」を防ぐ）。途中で別のイベントを足してロックしない。版1.18：その前に、そのイベントの投稿も id の小さい順にまとめて共有ロックする（下の9）
6. イベントにかかわるトランザクションは、**分離レベルを READ COMMITTED にする**（Rails：`transaction(isolation: :read_committed)`。いちばん外側で指定する）。REPEATABLE READ のままだと、申し込みがまだないイベントをロック付きで読んだときに「行と行のすき間」までロックし、別々のイベントへの同時の申し込みがデッドロックになる（[detailed-design.md](detailed-design.md) 5.2・9章 #9）。上の3・4の決まりは、そのまま守る
7. **グループのメンバーを変える処理は、トランザクションの最初に `groups` の行をロックする**（版1.12。参加・申請・退会・取り下げ・承認・お断り。版1.16：メンバーを外す・名前や参加方法の変更・グループの削除も。`GroupLock` にまとめた。`Group.lock.find_by(id:)`）。同じグループの処理が1つずつ順番になる。ロックしないと、取り下げられた申請を「承認した」ことにしたり、同じ人の同時の参加が失敗したりする。グループ②（版1.15）でイベントも触るようになり、分離レベルは上の6のとおりにした。ロックの順は **グループ → 投稿 → イベント → 申し込み**。グループへの投稿と、グループのイベントへの申し込みは、`groups` の行を**共有ロック**（`FOR SHARE`）してからメンバーかを確かめ直す（退会の排他ロックと順番になる。ロックしないと、抜けた人の申し込みが残る）。このとき確かめ直しの読み取りは、クエリキャッシュを使わない
8. **REPEATABLE READ のままのトランザクションでは、行がないかもしれない所への DELETE やロック付きの読み取りを、そこに行を足す前にしない**（版1.14。定員に限らず、すべての処理）。当たる行がないと索引の「行と行のすき間」をロックする。すき間のロックは2つの処理が同時に持てるが、そのあとの追加は相手のロックを待つので、デッドロックになる。消すときは、先にふつうに読んで、行があるときだけ id を指して消す（手本は `PostMediaChange.replace`。7.4）
9. **通知の行を足すと、指す投稿・コメント・利用者の行に共有ロックがかかる**（版1.17。外部キーの確かめ。#100）。ロックの順が崩れないように、次のようにする
   - コメントのいいねは、いいねの行を足す**前に**、投稿の行を `FOR SHARE` でロックする（コメントの削除は 投稿 → コメント の順。しないと、いいね〈コメント → 投稿〉と待ち合ってデッドロックになる。試して確かめた）
   - すべて既読は `FOR UPDATE SKIP LOCKED` で、ほかの処理が触っている行を待たずに飛ばす（コメントの連鎖削除と逆の順で待ち合わないように）
   - 投稿の削除は READ COMMITTED にする（通知の索引のすき間で、別の投稿の削除と待ち合わないように。MySQL は、外部キーと一意制約の確かめでは、この分離レベルでもすき間をロックする）
   - 版1.18：イベントの処理（申し込み・取り消し・中止・グループの退会と参加方法の変更の取り消し）は、イベントの行をロックする**前に**、投稿の行を `FOR SHARE` でロックする（投稿の編集・削除は 投稿 → イベントの順。しないと、申し込み〈イベント → 投稿〉と待ち合ってデッドロックになる。ロックを外して同時のテストで確かめた）。投稿と JOIN したままロックしない
10. **退会は、自分の行（`users`）を最後にロックする**（版1.19。#107）。通知やいいねの行を足すと `users` の行に共有ロックがかかり、ほかの処理は グループ・投稿・イベントを先につかんでから `users` を待つので、退会が先に `users` を排他ロックすると待ち合う（負けて失敗するのは、小さい処理をしているほかの人になりうる）。順は次のとおりで、どれも id の小さい順にまとめてロックする
    - ① `groups`：管理者のグループ・自分のメンバーの行（承認待ちも）のグループ・自分の通知が指すグループ・自分がリポストした投稿のグループ（版1.20。参加方法の変更がリポストを消すのと順番にする）・自分の下書きが指すグループ（版1.23。抜けたグループもある）
    - ② `posts`：自分の投稿・管理者のグループの中の投稿・自分のコメントが付いた投稿・自分がいいねした投稿・自分がいいねしたコメントの投稿・自分の申し込みがあるイベントの投稿（終わったもの・中止も）・自分の通知が指す投稿・自分がリポストした投稿（版1.20）
    - ③ `events`：中止しておらず終わっていないもののうち、自分が開いた・管理者のグループの中の・自分が申し込んだもの
    - ④ `refresh_tokens`：自分の行（本人の別のタブの更新と待ち合わないように）
    - ⑤ `users`：自分の行（`FOR UPDATE`）。もうなければ 401
    - 版1.23：下書き（`article_drafts`）は ⑤ の**あと**、行を消す直前に id の順で `FOR UPDATE` する（下の12。表紙の S3 のキーを読むのと同じ所）
    - 「自分の通知」は、自分あてと、自分がしたことの両方（`recipient_id`・`actor_id`）。`users` より先に、自分の行が指すものを全部つかむのは、このあと `users` の削除が連鎖で消す行が、ほかの処理に書き換えられないようにするため
    - ⑤のあとで ①〜④ の id をもう一度集め（クエリキャッシュを使わない）、つかんでいないものがあれば、**全部戻して最初からやり直す**（本人の別のタブが、間に投稿や申し込みをしたとき）。あとから足してロックしない（順が崩れるため）。⑤のあとは、外部キーの共有ロックが取れないので、自分を指す行は増えない
    - やり直しは、`Deadlocked` のときと合わせて3回まで（お互いをフォローしている2人の同時の退会などで起きる）。3回ともだめなら 500
    - この順が効いていることは、`users` を最初にロックする形に変えて同時のテスト（12件）を流すと、1回につき約52回のデッドロックが MySQL の記録（`innodb_metrics` の `lock_deadlocks`）に残り、この順では0回になることで確かめた（そのときの12件での値）。退会がやり直すので、結果だけを見るテストは通ってしまうため、今の同時のテストは退会の側のデッドロックも数え、順を間違えると落ちる。ただし、1回では落ちない例もある（わざと間違えたとき、足した確かめのうち2例〈例3・9〉は落ちなかった）
    - 「フォローをやめる」は、この順でも退会と逆になりうる（取り消しは `follows` の行の本体 → `following_id` の索引の順、退会の連鎖削除はその逆にロックする）。`FollowRemover` は `Deadlocked` を受けたら1回だけやり直す（退会の確定を待って、0件で終わる）。いいねの取り消し2つ（投稿・コメント）は、順を固定した同じ形のテストで起きなかったので、そのまま

11. **リポスト**（版1.20。#112）：リポストするときは、グループの行を `FOR SHARE`（グループの投稿だけ）→ 投稿の行を `FOR SHARE` でロックしてから、参加方法を確かめて足す。取り消すときは、投稿の行を `FOR SHARE` でロックし、自分の行の id をふつうに読んで、id を指して消す。投稿を先にロックするのは、投稿の削除・退会の連鎖削除（投稿 → リポスト）とロックの順をそろえるため。どちらも READ COMMITTED で、クエリキャッシュは使わない

12. **記事の下書き**（版1.23。#124）：ロックの順のいちばん後ろに下書きを足す。**グループ → 投稿 → イベント → 申し込み → `users` → 下書き**

| 処理 | ロックの順 | 違う順にすると |
|---|---|---|
| 作る | グループ（`FOR SHARE`）→ 自分の `users`（`FOR UPDATE`）→ 数える → 足す | `users` を先にすると、グループの削除（グループ → 通知のために `users`）と待ち合う |
| 直す | グループ（`FOR SHARE`）→ 下書き（`FOR UPDATE`） | 間にグループが消えると、外部キーの失敗で 500 になる |
| 下書きからの公開 | グループ → 投稿・記事を足す（`users` に共有ロックがかかる）→ 下書き（`FOR UPDATE`）→ 消す → ハッシュタグ | 下書きを先にすると、本人の退会（`users` → 下書き）と待ち合う見込み |
| 退会 | 今の順（`users` まで）→ 下書き | |

下書きを作る・直す・消すは READ COMMITTED で、クエリキャッシュを使わない。公開は、記事の公開の分離レベル（初めのまま）で下書きをロックして読み直す（ロック付きの読み取りは、いちばん新しい確定した行を読む）

13. **まとめて作る通知は、相手（`recipient_id`）の id の小さい順に作る**（版1.24。#143）。行を足すと相手の `users` の行に共有ロックがかかるので（上の9）、ロックを取る順をそろえて、同時に動く処理どうしが待ち合わないようにする。同じ相手の行（日時の変更と場所の変更）は、もとの順のまま。順にそろえるのは1,000件ずつに分ける前（`NotificationCreator.create_all`）

### 6.2 流れ

| 処理 | ロックのあとに行うこと |
|---|---|
| 申し込む（event.md 4.3） | 中止・締め切り・開催者・申し込み済みを確かめる → 参加者の数 ＜ 定員なら `participating`、そうでなければ `waiting` の行を作る → 開催者に通知（#7） |
| 取り消す（4.4） | 自分の行を消す → 参加者だったなら開催者に通知（#8）→ 締め切りの前なら繰り上げ |
| 定員を増やす・締め切りを延ばす（4.6） | 定員 ≧ 参加者の数を確かめて保存 → 締め切りの前なら繰り上げ |
| 中止（4.7） | `canceled_at` を入れる → 参加者・キャンセル待ちの人に通知（#12） |
| 繰り上げ（4.5） | 空いた席 ＝ 定員 − 参加者の数。`waiting` の行を `created_at`・`id` の小さい順に、空いた席の数だけ `participating` にする → 繰り上がった人に通知（#9） |

- 繰り上げと通知は、きっかけの処理と同じトランザクションの中で行う（notification.md 3.3）。版1.17：通知はトランザクションの最後のほうで作る。版1.18：イベントの通知（#7〜#13）も作るようにした。変更の通知（#10・#11）は、繰り上げの前に作る（待っていた人にも届くように）
- 参加者の数を列に持たない（毎回数える）のは、ロックの中で数えれば正しく、数の列とずれる心配がないため

---

## 7. 消したときの動き

### 7.1 外部キーの動き

| 子の表の列 → 親の表 | 親を消したとき |
|---|---|
| ほとんどの `user_id`（`posts`・`comments`・各いいね・`reposts`・`follows` の両方・`bookshelf_entries`・`event_participations`・`group_memberships`・`article_drafts`・`refresh_tokens`）・`groups.owner_id`・`notifications.recipient_id`・`notifications.actor_id` → `users` | 一緒に消える（`CASCADE`） |
| `posts.group_id`・`group_memberships.group_id`・`notifications.group_id` → `groups` | 一緒に消える（`CASCADE`） |
| `article_drafts.group_id` → `groups` | **NULL にする**（`SET NULL`。下書きは自分のタイムラインに戻る） |
| `post_media`・`events`・`articles`・`comments`・`post_likes`・`reposts`・`post_hashtags` の `post_id` → `posts` | 一緒に消える（`CASCADE`） |
| `notifications.post_id` → `posts` | **NULL にする**（`SET NULL`。中止の通知 #12 を残すため） |
| `event_participations.event_id` → `events` | 一緒に消える（`CASCADE`） |
| `comments.parent_comment_id`・`root_comment_id`・`comment_likes.comment_id`・`notifications.comment_id` → `comments` | 一緒に消える（`CASCADE`） |
| `posts.book_id`・`bookshelf_entries.book_id`・`article_drafts.book_id` → `books` | 消せない（`RESTRICT`。本は消さない） |
| `post_hashtags.hashtag_id` → `hashtags` | 消せない（`RESTRICT`。ハッシュタグは消さない） |

`SET NULL` の列は `article_drafts.group_id` と `notifications.post_id` の2つだけで、どちらにも CHECK 制約は付けない（1.1）。

### 7.2 アプリが先に行うこと

**コメントを書く・コメントを消す・投稿を消す、の3つは、トランザクションの最初に投稿の行をロックする**（`SELECT … FOR UPDATE`）。ロックしないと、同時に起きたときに投稿の削除がデッドロックで失敗する（MySQL 8.4.13 で確かめた）。

外部キーの連鎖削除は「最後の守り」にし、通知・繰り上げ・S3 のファイルのように**消える前に読まないといけないもの**は、アプリが**同じトランザクションの中で先に**行う。

| 消すもの | アプリが先に行うこと（この順） |
|---|---|
| 投稿（[post.md](features/post.md) 4.5） | ① 終わっていない・中止していないイベントなら、イベントの行をロックし、参加者・キャンセル待ちの人を読み、中止の通知（#12。`post_id` なし。版1.18：消した本人には作らない）を作る ② その投稿についての通知のうち、#12 **以外**を消す（版1.17：`Notification.delete_for_posts`） ③ コメントを id の大きい順に消す（7.3） ④ S3 のキー（`post_media`・記事の画像）を集める ⑤ 投稿を消す（画像の行・イベント・申し込み・記事・いいね・リポスト・ハッシュタグの記録が連鎖で消える）⑥ 確定したあとに S3 のファイルを消す |
| コメント（[comment.md](features/comment.md) 4.4） | 下の返信を含めて、id の大きい順に消す（7.3）。いいねと、そのコメントについての通知（#2〜#4）は連鎖で消える |
| グループ（[group.md](features/group.md) 4.9） | 版1.16：ロックの順に合わせて、投稿を先にした。① 中の投稿の id を集め、id の小さい順にまとめてロックする ② 中の終わっていない・中止していないイベントの id を集めて小さい順にロックし、その申し込み者に中止の通知（#12）、管理者のほかのメンバーに削除の通知（#16。`group_id` なし）を作る（版1.18） ③ 中の投稿について、上の「投稿」の②〜④を行う（版1.17：②の通知の削除は、投稿の数によらず SQL 1回） ④ グループを消す（メンバー・承認待ち・中の投稿・#14・#15 の通知が連鎖で消え、出す予定の下書きは自分のタイムラインに戻る）⑤ 確定したあとに S3 のファイルを消す |
| 退会（[authentication.md](features/authentication.md) 4.5） | 版1.19：① 6.1 の10 の順でロックする（`users` は最後。足りなければ最初からやり直す）② 自分が開いたイベントと、管理者のグループの中のイベント（終わっていない・中止していないもの）をまとめて1回で、申し込み者に中止の通知（#12。同じ人に同じイベントの知らせは2つ届かない。どちらも消えるので `canceled_at` は変えない）③ 管理者のグループごとに、メンバーに削除の通知（#16）④ 自分の投稿と、管理者のグループの中の投稿について、上の「投稿」の②〜④を行う（コメントは id の大きい順に先に消す）⑤ 管理者のグループを消し、自分の投稿を消す（ほかは連鎖で消える）⑥ 残ったイベントの自分の申し込みを取り消し、締め切りの前なら繰り上げる（6章。**⑤のあと**。先に行うと、もうすぐ消えるイベントで繰り上げの通知を出してしまう）⑦ ほかの人の投稿に書いた自分のコメントを、下の返信ごと id の大きい順に消す（7.3）⑧ 本棚の記録の行と下書きの行をロックして、表紙と下書きの画像の S3 のキーを集め、アイコンのキーを足す（版1.23）⑨ `users` の行を消す（いいね・リポスト・本棚・フォロー・終わったイベントの申し込み・メンバーの行・トークン・自分あてと自分がしたことの通知が連鎖で消える）⑩ 確定したあとに S3 のファイルを消す。途中で失敗したら、何も消えない |
| グループの退会・メンバーを外す（承認制。group.md 4.6・4.8） | 中の終わっていない・中止していないイベントのうち、その人が申し込んだものの id を集めて小さい順にロック → 申し込みを取り消し、参加者だったら開催者に通知（#8。版1.18）して、繰り上げる → メンバーの行を消す |
| 参加方法を「誰でも入れる → 承認制」に変える（group.md 4.8） | 版1.16：`groups` の行をロックして参加方法を保存し、同じトランザクションの中で（版1.20 の順）：① 中の投稿のうち、リポストがあるものとイベントの投稿の id を集め、小さい順に1回で共有ロックする（`FOR SHARE`） → ② 中の終わっていない・中止していないイベントの id を集めて小さい順にロックし、メンバーでない人の申し込みを取り消し、通知（#13。版1.18）し、繰り上げる → ③ リポストの id を集めて、1,000件ずつ id を指して消す。**リポストを消すのは最後**（先に消すと、投稿の削除〈投稿 → 連鎖でリポスト〉と待ち合う見込みのため） |
| 下書き（article.md 4.3） | 本人の行を `FOR UPDATE` してから S3 のキーを集める → 行を消す → 確定したあとに S3 のファイルを消す（版1.23：下書きからの公開も、記事を作るのと同じトランザクションで同じことをする。[article.md](features/article.md) 7.2） |
| 本棚の記録（表紙を付けていたら） | 表紙の S3 のキーを集める → 行を消す → 確定したあとに S3 のファイルを消す（表紙を外す・差し替えるときも、前のファイルを同じように消す） |

- 「投稿」の②で #12 以外を消すのは、`notifications.post_id` が `SET NULL` で、放っておくと押しても行き先のない通知が残るため（post.md 4.5：その投稿についての通知を消す）
- 版1.17：投稿の削除（`PostDeletionService`）は READ COMMITTED にした（6.1 の9）
- 版1.22：投稿・グループの削除と退会で集める S3 のキーは、`PostFileKeys.for(post_ids)` の1つで読む（投稿の画像・動画と、記事の見出し画像・文中の画像。記事の `blocks` は大きいので100件ずつ読む）。投稿の行をロックしたあと・消す前に呼ぶ
- これらの手順は、まとめてサービスのクラスに書き、それぞれテストを書く（クラスの名前とテストは [detailed-design.md](detailed-design.md) 5.1）

### 7.3 コメントの消し方（連鎖削除の深さ）

MySQL の連鎖削除は15段までで、それより深い返信があると、消すときにエラーになる（1.1。確かめた）。返信の深さには上限がない（comment.md 3章）ので、次のようにする。

- 返信は必ず返信先より後にできるので、**id は返信先より大きい**（3.12）
- そこで、消す範囲のコメントを集めて、**id の大きい順に1行ずつ消す**（`DELETE … ORDER BY id DESC`）。下の返信から先に消えるので、連鎖が深くならない
- 消す範囲の集め方：一番上のコメントを消すときは `root_comment_id` が同じもの、途中の返信を消すときは `parent_comment_id` をたどったもの（同じ `root_comment_id` の返信の id と返信先を読み、Ruby で前から順に集める。MySQL の `WITH RECURSIVE` は初めの設定だと1,000段で止まり、深さに上限がない決まりを守れないので使わない）。投稿・グループ・退会で消すときは、その投稿のコメントすべて
- テストで、16段以上の返信を消せることを確かめる

### 7.4 S3 のファイル

- DB の削除が確定（コミット）してから、S3 のファイルを消す（先に消すと、DB の失敗で戻したときに画像だけがなくなるため。[authentication.md](features/authentication.md) 4.5）
- 消すキーは、DB を消す前に集めておく（消したあとは読めないため）
- 版1.24（#143）：集めるときは、**投稿100件ずつ**で `post_media` と `articles` を読む（`PostFileKeys`。投稿が多くても、1つの SQL の条件が長くならない。記事の `blocks` も一度に大量に読まない）
- 版1.16：消す仕事は、**キーを500個ずつに分けて**予約する（仕事の表の `arguments` は `text`〈64KB まで〉で、1つに全部入れると約1,200枚で予約に失敗する）。1つの予約が失敗しても、残りは予約する
- S3 の削除に失敗しても、DB は戻さない。残ったファイルはログに残す（3回までやり直し、だめならログを見て手で消す。[detailed-design.md](detailed-design.md) 5.5）
- 版1.14：投稿の画像の行（`post_media`。3.7）を入れ替えるときは、**先にその投稿の画像の id をロックなしで読み、あるときだけ id を指して消す**。`post_id` を指して消すと、画像のない投稿（新しい投稿・画像を初めて足す編集）ですき間をロックし、同時の投稿や編集がデッドロックする（6.1 の8）。ロックなしの読み取りでよいのは、編集ではトランザクションの最初の SQL で投稿の行をロックしていて、そのあとに読むため。新しい投稿は、まだほかの人から見えない

---

## 8. 画像・動画の保存

| 項目 | 決まり |
|---|---|
| 保存先 | S3（公開しない。[infrastructure.md](infrastructure.md) で決める）。DB には S3 のキーだけを持つ |
| キーの形 | 投稿の画像・動画：`posts/{年}/{月}/{ランダムな文字列}.{拡張子}`、記事の画像：`articles/{年}/{月}/{ランダムな文字列}.webp`、下書きの画像：`drafts/{利用者 ID}/{ランダムな文字列}.webp`、アイコン：`icons/{ランダムな文字列}.webp`、本の表紙：`covers/{ランダムな文字列}.webp`、一時置き場：`tmp/{利用者 ID}/{ランダムな文字列}.{拡張子}`（1日で自動で消える） |
| 自分の画像か | 一時置き場はキーに入れた利用者 ID で自分のものか確かめ（post.md 3.2・article.md 3.3）、下書きの画像はキーの形ではなく「その下書き（または編集中の記事）に今あるキーか」そのもので確かめる（別の下書きの画像を指せないようにする） |
| 表示 | サーバーが期限付きの URL（署名付き URL）を作って画面に渡す |
| 差し替え・削除 | 前のファイルは S3 からも消す（7.4） |
| 本の表紙 | 外部の表紙は使わない。利用者がアップロードした表紙を `bookshelf_entries.cover_image_key` に持つ（3.5。詳細設計で openBD をやめた） |
| Rails の Active Storage | 使わない（2026-12-20、ユーザーの決定。10章 #4） |

---

## 9. 要件・機能との対応

| 要件・機能 | テーブル・列 |
|---|---|
| 投稿・コメントは280文字まで | `posts.content`・`comments.content`（varchar(280)） |
| 画像は4枚まで、または動画1本 | `post_media`（position 1〜4。動画1本・混ぜないはサーバー） |
| 投稿の種類（ふつう・イベント・記事） | `posts.post_type` と、1対1の `events`・`articles` |
| 本を1冊付ける・課題本 | `posts.book_id` |
| 出す場所（あとから変えない） | `posts.group_id` |
| ISBN が同じ本は1冊（要件 6.1 #15） | `books.isbn13`・`books.ndl_id` の一意制約（ISBN のない手入力の本は例外） |
| 本棚は1人1冊1回・星は読了だけ | `bookshelf_entries` の一意制約・CHECK 制約 |
| 公開／自分だけ・星の平均は公開だけ（6.1 #7） | `bookshelf_entries.is_public`（5.3） |
| 定員 2〜100・定員を超えない（N-15） | `events.capacity` の CHECK 制約・イベントの行のロック（6章） |
| キャンセル待ちの順番・繰り上げはもれなく1回（N-16） | `event_participations.status`・`created_at`・ロック（6章） |
| オンラインの URL は参加者だけ・`https://` だけ（N-25・N-33） | `events.online_url`（5.3・CHECK 制約） |
| 中止 | `events.canceled_at` |
| 承認制のグループの投稿はメンバーだけ（N-25） | `groups.join_policy`・`group_memberships`（5.1） |
| 管理者は1人 | `groups.owner_id` |
| 記事の下書きは本人だけ（N-25） | `article_drafts`（`posts` と別の表） |
| 記事のブロックは JSON・`v-html` なし（N-27） | `articles.blocks`・`article_drafts.blocks`（json） |
| いいね・リポスト・フォロー・本棚は1人1回 | 各表の一意制約 |
| ハッシュタグは大文字・小文字を区別しない | `hashtags.name`（そろえた形）の一意制約 |
| 通知・未読の数・90日で消す | `notifications`（`read_at`・`created_at`） |
| 同じ人の同じものへの通知は1回 | `notifications.dedupe_key` の一意制約 |
| 退会で本人のデータをすべて消す（6.1 #22） | `users` を指す外部キーの `CASCADE` と、アプリが先に行うこと（7.2） |
| ログインを7日続ける | `refresh_tokens` |

---

## 10. この文書で新しく決めたこと（Claude の案。2026-12-20 にユーザーが確認し、すべて確定）

**ユーザーが決めたこと**（2026-12-20）
- 記事の下書きは `posts` と別の表（`article_drafts`）にする。下書きの URL は `/articles/drafts/{下書きID}/edit` に変える（画面設計書・機能定義書も直した）
- 画像・動画は Rails の Active Storage を使わず、S3 のキーを列や JSON に持つ（下の #4）

そのほかは Claude の案。

**全体の決まり**
1. 照合順序は `utf8mb4_0900_bin`（すべて区別する）。大文字・小文字、全角・半角を同じとみなすものは、アプリでそろえた列（`display_name_normalized`・`groups.name_normalized`・`hashtags.name` など）を持つ（1.2）。MySQL の初期値（`ai_ci`）は「は」と「ば」まで同じになるため使わない（確かめた）
2. 種類を表す列は `varchar`＋CHECK 制約にし、Rails の `enum` を文字列の値で使う。MySQL の `ENUM` 型は使わない（1章）
3. 投稿の種類は `posts.post_type`。イベント・記事だけが持つ項目は、`post_id` で投稿を指す1対1の表（`events`・`articles`）にする。Rails の `delegated_type`（親の投稿が子を「表の名前＋ID」で指す仕組み）は、外部キーを張れないので使わない（3.6）
4. （**ユーザーの決定**）画像は Rails の **Active Storage を使わず**、S3 のキーを列や JSON に持つ（SNS アプリと同じ）。Active Storage の表は「どの表のどの行か」を文字で持つため外部キーがなく、この設計で多く使う DB の連鎖削除（グループの削除など）では、画像の記録が消えずに残るため（8章）
5. 記事の画像は `post_media` に入れず、見出し画像は `articles.header_image_key`、文中の画像は blocks の JSON の `imageKey` に S3 のキーを持つ（article.md 3.3 の例の `imageId` を `imageKey` に直した）。画像の表は作らない（3.10）
6. 数（いいね・コメント・リポスト・フォロー・メンバー・参加者・読了）は列に持たず毎回数える（4章。SNS アプリと同じ）

**本・本棚**
7. 本は `ndl_id` を必ず持って一意、`isbn13` は一意で空でもよい。著者は「、」でつないだ1つの文字。出版年は数（3.4）（→ 版 1.2 で、手入力の本は `ndl_id` を NULL にした）
8. 本棚の「すべて」の並びは、読了した日時（なければ入れた日時）の新しい順。本のページの「感想」タブは、最後に変えた日時の新しい順（3.5）

**投稿・記事**
9. 並び順は、どの種類も `posts.created_at`。下書きを別の表にしたので、記事の行は公開したときにでき、`created_at` が公開した日時になる。公開した日時の列（`published_at`）は持たない（3.6）
10. 記事は、書き出し100文字（`excerpt`）と文字の合計（`char_count`）を保存のときに作って持つ。タイムラインのカードで、10,000文字の JSON を読まずに済むようにするため（3.10）
11. 下書きの題名は空の文字でもよく、blocks は空の並びでもよい。20件の上限は、その人の行をロックして数える。出す予定のグループが消えたら、DB が自動で NULL（自分のタイムライン）に戻す（3.11）

**イベント**
12. 中止は `canceled_at` で持つ。状態（募集中・満席など）と参加者の数は列に持たず、そのたびに決める（3.8）
13. 申し込みは `participating`／`waiting` の2つ。取り消したら行を消す。順番は申し込んだ日時（同じなら id）（3.9）
14. 定員を守る仕組みは「イベントの行を `FOR UPDATE` でロックし、そのあとの参加者の数・キャンセル待ちの先頭・自分の行は、ロック付きの読み取りで読む」。いくつものイベントを触るときは、先に id を集めて小さい順にまとめてロックする（6章。要件 6.2 の未決事項。細かい書き方とテストは [detailed-design.md](detailed-design.md) 5.2）

**グループ**
15. 管理者も `group_memberships` にメンバーの行を持つ。メンバーになった日時（`joined_at`）を持ち、承認待ちは NULL（3.17）

**通知**
16. 通知の種類は17（#7 を「参加」「キャンセル待ち」の2つに分けた）。人のしたことでない知らせ（#9〜#13・#15・#16）は `actor_id` を NULL にする（退会で一緒に消えないように）（3.20）
17. 作ったときの題名・グループ名（`subject_text`）とコメントの先頭（`excerpt`）を通知に写して持つ（3.20）
18. いいね・リポスト・フォローの通知を2回作らないことは、`dedupe_key` の一意制約で守る（3.20）
19. 投稿を消したときは、その投稿の通知のうち中止（#12）**以外**をすべて消す。notification.md 3.3 の「#1〜#4・#6〜#8」に、**#9〜#11（繰り上げ・日時・場所の変更）も足す**（消えた投稿の通知を残さないため）（7.2）
20. **コメント・返信を消したら、そのコメントについての通知（#2〜#4）も消す**（今は決まっていなかった。押しても行き先がないため）（3.20）
21. グループを消したら、そのグループへの申請・承認の通知（#14・#15）も消す。削除の通知（#16）は、グループを指さずに作る（7.1）

**消すとき**
22. 外部キーの連鎖削除は最後の守りにし、通知・繰り上げ・S3 のキーは、アプリが同じトランザクションの中で先に行う（7.2）
23. コメントは、id の大きい順に消す（MySQL の連鎖削除が15段までのため。7.3）
24. ハッシュタグの行は、使われなくなっても消さない（3.18）。ハッシュタグの長さ30文字は、そろえた形（NFKC＋小文字）で数える（NFKC で文字が増えることがあるため。画面とサーバーで同じ関数を使う）

**そのほか**
25. ユーザー検索・グループを探すは、今は索引を使わず全件を見る（人が増えたら全文検索の索引を考える）（1.1）
26. ログインの失敗の回数（N-23）・古い通知を消す仕組み・Rails が自分で作る表（`schema_migrations` など。Rails 8 の Solid Cache・Solid Queue を使うならその表も）は、技術スタック・詳細設計で決め、この文書には書かない（技術スタックで決めた：失敗の回数は Rails のキャッシュ〈本番は Solid Cache〉、古い通知は Solid Queue の決まった時刻の仕事、Rails と Solid Cache・Solid Queue の表と DB の分け方は [tech-stack.md](tech-stack.md) 3.3・4.3・5章）

---

## 11. 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| 0.1 | 2026-12-20 | たたき台を作成。要件 7章と各機能定義書の「関係する画面・テーブル」をもとに、SNS アプリの database-design.md を型にした。記事の下書きは別の表（ユーザーの決定）。MySQL の照合順序・予約語・連鎖削除の深さ・CHECK 制約と外部キーの組み合わせを、使い捨てのコンテナ（MySQL 8.4.13）で確かめた（#11） |
| 1.0 | 2026-12-20 | ユーザーの確認を受けて確定。画像は Active Storage を使わない（ユーザーの決定）。10章の26項目はすべて案のとおり。見直しで 6.1（ロックのあとの読み取りはロック付き・まとめて小さい順にロック）と 7.2（中止の通知を2回送らない）を直した（#11） |
| 1.1 | 2026-12-20 | 技術スタックで MySQL を 8.4.13 に決めたので、前書きの版と 10章 #26 の行き先（tech-stack.md）を書いた（#13） |
| 1.2 | 2026-12-20 | 詳細設計（[detailed-design.md](detailed-design.md)）の反映。openBD の表紙が使えないと分かり、ユーザーが「表紙は色カード＋自分の記録にアップロード」「本は NDL サーチ＋手入力」に決めたので、`books.cover_image_url` をなくし、`books.source` を足して `ndl_id` を NULL 可にし、`bookshelf_entries.cover_image_key`・S3 のキー `covers/`・消すときの順番を足した。古い通知・期限切れのトークンを消す時刻、タイムラインの SQL、ロックの書き方、消すクラス、S3 の片付けは詳細設計書を指すようにした（#17） |
| 1.3 | 2026-12-26 | 認証の実装（#27）の反映：`refresh_tokens.token_hash` を `varchar(64)` に（Rails の `schema.rb` は `char` を書き残せない）。1.1 に、trilogy が `utf8mb4_0900_bin` を知らないことと対処を足した |
| 1.4 | 2026-12-26 | 本・本棚の実装（#31）の反映：`books.isbn13` を `varchar(13)` に。長すぎる NDL の値の扱い（3.4） |
| 1.5 | 2026-12-27 | 投稿の実装（#37）の反映：`posts.group_id` はグループの表を作るときに足し、それまで「すべて」の索引は `(created_at, id)`（3.6・4章） |
| 1.6 | 2026-12-27 | フォローの実装（#44）の反映：`follows` は `updated_at` を持たない（3.3） |
| 1.7 | 2026-12-27 | 投稿へのいいねの実装（#47）の反映：いいねの表は `updated_at` を持たない（3.13・3.14） |
| 1.8 | 2026-12-27 | 投稿の画像の実装（#43）の反映：`post_media` の行の入れ替え方（3.7） |
| 1.9 | 2026-12-27 | コメントの実装（#51）の反映：投稿の行のロック（7.2）・返信の集め方（7.3）・索引（4章） |
| 1.10 | 2026-12-27 | ハッシュタグのサーバーの実装（#62）の反映：`last_used_at` が変わるとき・2つの表は `updated_at` を持たない（3.18・3.19） |
| 1.11 | 2026-12-27 | イベントを開く・申し込むサーバーの実装（#66）の反映：定員のトランザクションの分離レベル（6.1） |
| 1.12 | 2026-12-27 | グループのサーバーの実装（#70）の反映：`posts.group_id` を足す時期（3.6）・承認待ちの並び（3.17）・グループの行のロック（6.1） |
| 1.13 | 2026-12-28 | 小さな弱点の直し（#78）：`posts`・`comments` に送り直しの番号 `request_key` と一意の索引（3.6・3.12・4章） |
| 1.14 | 2026-12-28 | 同時の画像付きの投稿がデッドロックする直し（#81）：行がないかもしれない所への DELETE・ロック付きの読み取りの決まり（6.1）・`post_media` の行の消し方（7.4）。表は変えない |
| 1.15 | 2026-12-28 | グループの中に投稿するサーバーの実装（#86）の反映：`posts.group_id` と索引 `(group_id, created_at, id)`（3.6・4章）・見せる相手を `EXISTS` の形に（5.1・5.2）・グループの行の共有ロックとロックの順（6.1） |
| 1.16 | 2026-12-28 | グループの管理者の操作のサーバーの実装（#90）の反映：グループの行を先にロックする処理（6.1）・グループの削除と参加方法の変更の順（7.2）・消す仕事を500個ずつに分ける（7.4）。表は変えない |
| 1.17 | 2026-12-28 | 通知のサーバーの1つ目（#100）の反映：`notifications` を作った（3.20）・通知の行がかける共有ロックと、コメントのいいね・すべて既読・投稿の削除の決まり（6.1 の9）・通知を作る所（6.2）・投稿とグループの削除で通知を消す（7.2） |
| 1.18 | 2026-12-28 | 通知のサーバーの2つ目（#104）の反映：イベントとグループの通知（3.20）・イベントより先に投稿を共有ロックする（6.1 の5・9）・通知を作る順（6.2）・投稿とグループの削除、退会、参加方法の変更の通知（7.2）。表は変えない |
| 1.19 | 2026-12-28 | 退会のサーバー（#107）の反映：退会のロックの順（`users` は最後。自分の行が指すものを先にロックする。6.1 の10）・退会で消す順（7.2）・フォローをやめる操作が退会と重なったときのやり直し（6.1 の10）。表は変えない |
| 1.20 | 2026-12-29 | リポストのサーバーの実装（#112）の反映：`reposts` を作った（3.15）・リポストを出す条件と読み方（5.2）・リポストのロック（6.1 の11）・退会でロックするもの（6.1 の10）・参加方法の変更で消す順（7.2） |
| 1.21 | 2026-12-30 | 動画のサーバー（#116）の反映：`post_media` の動画の行の決まり（3.7）。表は変えない |
| 1.22 | 2026-12-30 | 記事のサーバー（#120）の反映：`articles` を作った。`excerpt` は varchar(101)（3.10）・消すときに記事の画像も集める（7.2） |
| 1.23 | 2026-12-31 | 記事の下書き（#124）の反映：`article_drafts` を作った（3.11）・下書きのロックの順（6.1 の12）・退会で下書きが指すグループと下書きをロックする（6.1 の10・7.2） |
| 1.24 | 2026-12-31 | 公開前の細かい修正（#143）の反映：まとめて作る通知は相手の id の順（6.1 の13）・消すファイルのキーは投稿100件ずつ読む（7.4） |
| 1.25 | 2027-01-02 | 総点検の反映（#162）：`bookshelf_entries.cover_image_key` の一意索引を追記（4章）、イベント処理の全体のロック順と複数件一括ロックの ID 昇順指定を整理（6.1）、下書き画像のキー検証を実装に合わせて修正（8章） |
