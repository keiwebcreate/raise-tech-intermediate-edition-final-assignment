# インフラ構成：ほんとも（Hontomo）

| 項目 | 内容 |
|---|---|
| 版 | 1.13 |
| 作成日 | 2026-12-20 |
| 状態 | **確定**（2026-12-20、ユーザーの確認済み。版1.2 はサーバーの環境構築で分かったことの反映） |
| リージョン | シドニー（ap-southeast-2）。**東京は使わない**（組織の設定で断られる） |

---

## 1. 構成概要（設計方針）

画面は **S3＋CloudFront**、API は **CloudFront → ALB → ECS Fargate（Rails のコンテナ）→ RDS MySQL 8.4.13**、画像・動画は S3 に置く（講義と同じ構成。[requirements.md](requirements.md) 4章）。AWS は **Terraform** で作る。形は前の SNS アプリ（`../Intermediate_edition/docs/infrastructure.md`）と同じで、Spring Boot・PostgreSQL の部分を Rails・MySQL に置き換えた。

| 方針 | 内容 |
|---|---|
| 画面と API の入口 | 利用者が開くのは CloudFront の住所（`https://xxxx.cloudfront.net`）。画面は S3、`/api/*` は ALB に振り分ける。ALB は自分の CloudFront からの通信だけを Rails へ渡す |
| HTTPS | CloudFront に最初から付いている証明書（`*.cloudfront.net`）を使う。**独自ドメインは使わない**ので、ACM の証明書・Route 53 もいらない（N-21） |
| 画面 | Vue を PC の Node.js 26 でビルドし、`dist/` を非公開の S3 に置く。CloudFront が配るので、Web サーバーはいらない |
| API | Rails をコンテナにし、ECS Fargate で動かす。**Puma が 3000 番で直接受ける**（Thruster は使わない。ユーザーの決定）。ALB が 3000 番へ渡す |
| 決まった時刻の仕事 | **Solid Queue を Puma の中で動かす**（環境変数 `SOLID_QUEUE_IN_PUMA`。ユーザーの決定）。ECS のサービスは1つだけ |
| 画面と API は同じオリジン | 画面からは `/api/...` で呼ぶ。ドメインが同じなので CORS の設定はいらない（[tech-stack.md](tech-stack.md) 2章）。画像・動画用の S3 の CORS は別に設定する（6.2） |
| DB は RDS | MySQL 8.4.13。インターネットには出さない（N-31）。中に DB を3つ作る（7章） |
| 画像・動画は S3 | 画像・動画用のバケットは公開しない。画面には期限付きの URL を渡す。画像は Rails を通して保存し、動画は画面から S3 へ直接送る（[post.md](features/post.md)） |
| 秘密の情報 | DB のパスワード・JWT の鍵・Rails の `SECRET_KEY_BASE` は Parameter Store に入れる。コードや Git には書かない（N-30） |
| 作り方 | **Terraform**（AWS の部品をコードで書いて作る道具。講義と同じ）。ファイルは `terraform/`。作り直しや片付け（`terraform destroy`）がコマンドでできる |
| 費用 | Fargate は常時1タスク、RDS は Single-AZ（1台だけ）。NAT Gateway は使わず、Fargate の外向きの通信はパブリック IP で行う。**使うときだけ作り、終わったら `terraform destroy` で片付ける**（N-44。8章）。destroy のときは DB のスナップショットを残さない（7.4） |

---

## 2. アーキテクチャ図

```mermaid
flowchart LR
  U[利用者のブラウザ] -->|HTTPS 443| CF[CloudFront<br>画面と API の入口]

  subgraph AWS["AWS シドニー（ap-southeast-2）"]
    subgraph VPC
      subgraph PUB["パブリックサブネット（2つの AZ）"]
        ALB[ALB<br>ロードバランサー]
        subgraph ECS["ECS Fargate サービス（常時1タスク）"]
          RA[Rails コンテナ :3000<br>Puma＋Solid Queue]
        end
      end
      subgraph PRI["プライベートサブネット（2つの AZ）"]
        RDS[(RDS MySQL 8.4.13<br>Single-AZ・DB 3つ)]
      end
    end
    WEB[(S3<br>Vue のビルド結果)]
    S3[(S3<br>画像・動画・アイコン)]
  end

  CF -->|画面・JS・CSS<br>HTTPS・OAC| WEB
  CF -->|/api/*<br>HTTP 80| ALB
  ALB -->|HTTP 3000<br>タスクのプライベート IP| RA
  RA -->|3306・TLS| RDS
  RA -->|IAM ロール| S3
  U -.->|動画の送信・画像と動画の表示<br>HTTPS・期限付き URL| S3
```

Rails のコンテナの起動・ログ・外への通信（どれもタスクのパブリック IP から出ていく）：

```mermaid
flowchart LR
  ECR[ECR<br>コンテナイメージ] -->|起動時にイメージを取得| RA[Rails コンテナ]
  PS[Parameter Store<br>秘密の情報] -->|起動時に環境変数へ入れる| RA
  RA -->|awslogs| CW[CloudWatch Logs<br>ログ]
  RA -->|HTTPS| EXT[NDL サーチ<br>本の情報]
```

文字で書くと：

```
利用者 ──HTTPS──▶ CloudFront ── 画面 ──HTTPS──▶ S3（Vue）
                           └─ /api/* ──HTTP──▶ ALB ──HTTP :3000──▶ ECS Fargate（Rails：Puma＋Solid Queue）
                                                                    ├──TLS :3306──▶ RDS（MySQL）
                                                                    ├──▶ S3（画像・動画）
                                                                    └──HTTPS──▶ NDL サーチ
利用者 ──動画の送信・画像と動画の表示：期限付き URL／HTTPS──▶ S3（画像・動画）
```

- CloudFront は世界中にある AWS の配信の拠点。シドニーリージョンを選ぶものではなく、AWS 全体で1つ作る
- 独自ドメインを使わないので、CloudFront → ALB は HTTP。**この区間と ALB → Fargate の通信は暗号化されない**。「AWS の中だから暗号化されている」とは扱わない。ここも HTTPS にするなら、ALB 用のドメインと証明書から設計し直す
- Rails → RDS は TLS（暗号化）にする（7.3）
- 図の2つの AZ（データセンターの区画）は、サブネットを用意する範囲。常時1タスク・RDS Single-AZ なので、2つの AZ で同時に動く形ではない

---

## 3. AWS サービス一覧

| サービス | 役割 | 現時点の案 |
|---|---|---|
| CloudFront | 画面と API の入口 | 1つ。HTTP は HTTPS へ移す。S3 と ALB の2つのオリジン（配信元）。詳細は5章 |
| CloudFront Functions | Vue Router の画面の URL の書き換え | 画面用の S3 の既定のビヘイビアにだけ付け、画面の URL を `/index.html` に書き換える。API・`/assets/*`・静的ファイルは対象外 |
| VPC | AWS の中の自分専用のネットワーク | 2つの AZ にパブリックサブネット2つ・プライベートサブネット2つ。RDS の DB サブネットグループは2つの AZ を含める（RDS の決まり） |
| ALB（Application Load Balancer） | CloudFront から受けて Rails へ渡す | 1つ。HTTP（80）。ターゲットグループは `ip` 型、行き先はタスクのプライベート IP の **3000** 番 |
| ECS Fargate | Rails のコンテナを動かす | ECS クラスター1つ・サービス1つ・常時1タスク。詳細は4章 |
| ECR | コンテナイメージの保管 | Rails 用のリポジトリ1つ。タグはコミット ID など変えないものにし、タスク定義ではイメージの digest で版を固定する |
| RDS | MySQL のデータベース | MySQL 8.4.13・`db.t4g.micro`・20 GB gp3・Single-AZ・自動バックアップ7日（N-41）。詳細は7章 |
| S3（画面用） | Vue のビルド結果 | 非公開のバケット1つ。CloudFront の OAC（CloudFront だけに読ませる仕組み）で読ませる。静的ウェブサイトホスティングは使わない |
| S3（画像・動画用） | 投稿・記事の画像、動画、アイコン、本の表紙 | 非公開のバケット1つ。`tmp/` は1日で自動で消す（[database-design.md](database-design.md) の S3 のキー）。動画を画面から直接送るため、CloudFront の住所からの PUT を CORS で許す |
| IAM | 権限の管理 | タスク実行ロールとタスクロールを分ける（6.2） |
| Systems Manager Parameter Store | 秘密の情報の保管 | `SecureString`（暗号化して保存）。ECS が起動時にコンテナの環境変数へ入れる |
| CloudWatch | ログ・監視 | `awslogs` で標準出力を送り14日保存。ALB の 5xx・正常なターゲットの数、RDS の空き容量・CPU、Fargate のメモリーを見張る（詳細は 3.1）。ECS のタスクの数そのものは有料の機能（Container Insights）が要るので、常時1タスクのこのアプリでは正常なターゲットの数で同じことを見る |
| SNS | 知らせ | アラームの知らせの通り道。トピック1つ。**メールは `alert_email` を書いたときだけ送る**（初めは空。ユーザーの決定。2027-01-01）。メールアドレスは Terraform の変数で渡し、Git には書かない |
| AWS Budgets | 料金の見張り | **初めは作らない**（Terraform の変数 `create_budget` の初期値は `false`。ユーザーの決定）。`true` にすると、月 20 USD の 50%・80% でメール（8章）。`true` にするときは `alert_email` も要る |

### 3.1 監視アラーム（A1〜A5）

CloudWatch アラームは `terraform/monitoring.tf` で次の5つを作り、発報時は SNS トピック（`hontomo-alerts`）へ送る（メールは `alert_email` を指定したときだけ購読を作る）。

| ID | アラーム名 | 作成段階 | メトリクス | 集計 | 期間×継続回数 | しきい値 | 欠測時の扱い |
|---|---|---|---|---|---|---|---|
| A1 | `hontomo-A1-alb-5xx` | 段階1 | `AWS/ApplicationELB` の `HTTPCode_Target_5XX_Count`＋`HTTPCode_ELB_5XX_Count`（`FILL(..., 0)` で合計） | `Sum` | 5分×1回 | 5回以上（`>= 5`） | `notBreaching` |
| A2 | `hontomo-A2-no-healthy-task` | 段階2 | `AWS/ApplicationELB` の `HealthyHostCount`（`FILL(raw, 0)` で欠測を0補完） | `Minimum` | 1分×5回連続 | 1未満（`< 1`） | `breaching` |
| A3 | `hontomo-A3-rds-free-storage` | 段階1 | `AWS/RDS` の `FreeStorageSpace` | `Minimum` | 5分×1回 | 2 GiB 未満（`< 2,147,483,648` バイト） | `notBreaching` |
| A4 | `hontomo-A4-rds-cpu` | 段階1 | `AWS/RDS` の `CPUUtilization` | `Average` | 5分×3回連続（15分） | 80%以上（`>= 80`） | `notBreaching` |
| A5 | `hontomo-A5-task-memory` | 段階2 | `AWS/ECS` の `MemoryUtilization` | `Average` | 1分×5回連続（5分） | 85%以上（`>= 85`） | `notBreaching` |

---

## 4. ECS Fargate の構成

| 項目 | 内容 |
|---|---|
| コンテナ | Rails の1コンテナ。`backend/Dockerfile`（Rails が作るもの）を土台にする：`ruby:4.0.10-slim`（Debian 13）・jemalloc・UID 1000 のユーザー `rails` で動かす。足すもの：`ffmpeg`（ffprobe。動画の長さ・形式を読む）、**`libvips`（画像の縮小。`--skip-active-storage` だと Rails は入れない）**、**`libssl-dev`（build ステージ。trilogy の組み立てに要る）**、RDS の CA 証明書（7.3。`ADD --chmod=0644` は自動で作るフォルダにも 0644 を付け、`rails` ユーザーが中へ入れなくなるので、フォルダは先に `RUN mkdir` で作る）。テスト用の gem は入れない（`BUNDLE_WITHOUT="development:test"`）。実際に作って確かめた：[tech-stack.md](tech-stack.md) 6章 #9〜#16。**Thruster は使わない**ので、最後の行を `./bin/thrust ./bin/rails server` から `./bin/rails server` にし、`EXPOSE 3000` にする。**`./bin/rails server` には引数を足さない**（`bin/docker-entrypoint` は、最後の2つが `./bin/rails` と `server` のときだけ `db:prepare` を流すので、`-p` などを足すと何も言わずに飛ばされる）。CPU は x86_64 |
| ポート | **3000**（Puma の初期の番号。1024 以上なので、root 以外のユーザーでそのまま開ける）。引数なしの `./bin/rails server` は、本番では `0.0.0.0:3000`（コンテナの外から受け付ける形）で待つことを確かめた（12章 #10） |
| 中で動くもの | Puma（スレッド3本。`RAILS_MAX_THREADS` の初期値）と、Puma の中から起動する Solid Queue（見張り役・時刻の仕事・仕事の受け渡し・仕事をする係の4つのプロセス）。手元の測定は12章 |
| タスク数 | 常時1タスク。ECS のサービスが、異常なタスクを入れ替える。更新のときは、少しのあいだ新旧のタスクが重なる |
| 大きさ | **1 vCPU・2 GB**（ユーザーの決定。前の SNS アプリと同じ）。手元では、何もしていないときで約 440 MB（部品を入れたときのファイルのキャッシュも含む、多めの目安。12章 #6）。版1.12：実際の AWS では、メモリーは最大 20.07%（約 0.4 GB）だった（12.1） |
| 一時的な置き場 | Fargate の初期の 20 GB。動画（100 MB まで）を投稿に付けるときに、S3 から一時的に落として ffprobe で調べ、ffmpeg で付録を消して詰め直し、S3 へ置く（版1.6。1本で、元と詰め直しの合わせて最大約205 MB。終われば消す）。開発の PC（S3Mock・CPU 16）では、約103 MB の動画で 1.3〜2.0 秒（[tech-stack.md](tech-stack.md) 6章 #71）。版1.12：実際の AWS では、約100.4 MB の動画の投稿（`POST /api/posts` の全体）が 3,051 ミリ秒（1回だけの値。12.1） |
| ネットワーク | `awsvpc`。パブリックサブネットに置き、パブリック IP を付ける。ECR・Parameter Store・CloudWatch・S3・NDL サーチへは、このパブリック IP から出ていく。受け付けるのは ALB からだけ |
| 設定 | ふつうの値はタスク定義の環境変数：`DB_HOST`（RDS の住所）・画像・動画用の S3 のバケットの名前 `S3_BUCKET`（本番はないと Rails が起動しない）・`AWS_REGION`（`S3_ENDPOINT` と `S3_PUBLIC_ENDPOINT` は開発だけで、本番では設定しない）・`SOLID_QUEUE_IN_PUMA=1`・`TRUST_CLOUDFRONT=1`（`CloudFront-Viewer-Address` を信じる。[detailed-design.md](detailed-design.md) 4.4）・`RAILS_LOG_LEVEL` など。秘密の値は Parameter Store を指す `secrets` で入れる（6.2） |
| DB の準備 | コンテナの起動時に、Rails の `bin/docker-entrypoint` が `bin/rails db:prepare` を流す（Rails の初期の形）。DB がなければ作り、表を作り、新しい migration があれば当てる（7.1）。SNS アプリの Flyway の役目 |
| ログ | Rails は本番で標準出力にログを出す（Rails の初期の形。リクエスト ID と**接続元の IP** 付き。版1.8：`ClientIp` が `CloudFront-Viewer-Address` から読んだ、`/64` にまとめる前の住所。「Started … for」の行の IP は CloudFront の住所になるので、これを見る。返事には出さない）。`awslogs` で CloudWatch Logs へ送り、14日で消える。パスワード・トークン・メールアドレスは出さない（N-42） |
| ヘルスチェック | **Rails の `/up`**（Rails が最初から持つ。アプリが起動していれば 200）を ALB が 3000 番で見る。`/up` のログは Rails が出さない（`silence_healthcheck_path`）。`/api` の外なので、CloudFront からは届かない。DB は見ない（11章 #8）。ALB は15秒おき・時間切れ5秒・正常2回・異常3回。ECS のサービスの起動の猶予は **180秒**（はじめての起動で DB を3つ作るため。長くしても料金は変わらず、起動の途中で止められるのを防ぐ） |
| 更新 | 新しいイメージのタスク定義を登録し、ECS のサービスを更新する。デプロイサーキットブレーカーと自動のロールバック（新しいタスクが起動しないとき、前の版に戻す）を有効にする。古いタスクは、処理中の通信を60秒まで待ってから止める（ターゲットグループの登録解除の待ち時間と `stopTimeout`。CloudFront が返事を待つ時間に合わせる。5章） |

- Rails の本番の設定は初期のまま `config.assume_ssl = true`（前に HTTPS を受け持つ中継がいる、と Rails に教える）・`config.force_ssl = true`。ALB からは HTTP で届くが、Rails は HTTPS で来たものとして扱うので、HTTP へ戻す転送はせず、Cookie には自動で Secure が付く。手元で、この設定のまま HTTP の `/up` が 200 を返すこと（12章 #5）と、HTTP で返した Cookie に `secure` が付くこと（12章 #11）を確かめた。SNS アプリでは Cookie の Secure を自分の設定で付けたが、Rails は初期の設定で済む
- `force_ssl` は、HSTS（このサイトは HTTPS だけで開く、とブラウザに覚えさせるヘッダー。`max-age=63072000; includeSubDomains`）も自分で付ける（12章 #11）。CloudFront の側で HSTS を重ねて付けない（5章）
- 常時1タスクなので、障害のときに止まらないことは約束しない。タスクを2つ以上にしても、ログインの失敗の回数は Solid Cache（MySQL）で同じ数を見て、時刻の仕事は Solid Queue が1回にまとめる（[tech-stack.md](tech-stack.md) 4.3・5章）
- 版1.9（#138）：画像・動画の重い処理の順番待ちと、動画を1本ずつにする席（`HeavyMedia`。[detailed-design.md](detailed-design.md) 2.8）は、**プロセスの中だけ**の鍵。常時1タスク・Puma 1プロセスだから足りる。**タスクやプロセスを増やすときは、ここを見直す**（増やした分だけ同時に流れる）

---

## 5. CloudFront と API の配信設定

| URL・対象 | 行き先 | 設定 |
|---|---|---|
| `/api`・`/api/*` | ALB → Rails | 画面より先に見る。`CachingDisabled`（キャッシュしない）。GET・HEAD・OPTIONS・PUT・POST・PATCH・DELETE を許す。レスポンスヘッダーポリシーは付けない |
| `/assets/*` | 画面用の S3 | Vite が名前にハッシュを付けた JS・CSS を長くキャッシュする。セキュリティのヘッダーを付ける。書き換えはしない |
| そのほか（`/`・Vue Router の画面の URL・`/index.html`） | 画面用の S3 | 既定のビヘイビア。セキュリティのヘッダーを付ける。S3 向けの CloudFront Functions で、画面の URL を `/index.html` に書き換える。静的ファイルのパス（最後の部分に `.` があるもの）は書き換えない |

- どのビヘイビアも、HTTP は HTTPS へ移す。料金の区分は `PriceClass_200`（日本とオーストラリアを含む）、IPv6 は有効
- **`/index.html` 専用のビヘイビアは作らない**。ビヘイビアは書き換える前の URL で選ばれるので、専用のものを作っても `/` や `/users/…` には効かない。更新したときに古い HTML が残らないようにすること（短いキャッシュ）は、S3 に置くときに `index.html` に `Cache-Control: no-cache` を付けて行う（9章。`deploy/deploy-frontend.ps1` で行う）
- API へのリクエストには、AWS の管理ポリシー **`Managed-AllViewerAndCloudFrontHeaders-2022-06`** を使い、Cookie・ヘッダー（CSRF の `X-CSRF-Token` を含む）・クエリ文字列と、CloudFront が付ける `CloudFront-Viewer-Address` を ALB へ渡す。Rails が返す `Set-Cookie` もブラウザへ届く。API の返事は共有のキャッシュに入れない
- 画面のために、配信全体の 403・404 を一律に `index.html`／200 に置き換えることはしない。API の 401・403・404 と JSON のエラーをそのまま返すため
- 画面用の S3 は OAC を使い、この配信の ARN を条件に読み取りを許す。API の Cookie は S3 へ渡さない
- セキュリティのヘッダーは、CloudFront のレスポンスヘッダーポリシーと Rails で、重ならないよう分ける。API の HSTS は Rails の `force_ssl` が付ける（4章）。画面（S3 から配るもの）は CloudFront のレスポンスヘッダーポリシー（既定と `/assets/*` の2つのビヘイビア。`nosniff` は JS・CSS にこそ要るため）、API は Rails が付ける（分け方の表と CSP は [detailed-design.md](detailed-design.md) 4.5。版1.12：CSP は今の値のまま、本番で動画の投稿までの操作をして、違反は0件だった。画像の投稿はしていない。12.1）
- **接続元の IP**（ログインの失敗の回数。N-23）：CloudFront → ALB を通ると、Rails の `request.remote_ip` は CloudFront の拠点の住所になる（Rails は `X-Forwarded-For` を右から見て、信頼する中継でない最初の住所を使うため）。そこで、CloudFront が付ける **`CloudFront-Viewer-Address`**（「住所:ポート」）の住所の部分を使う。利用者が付けた `X-Forwarded-For` は信じない。SNS アプリで同じ形を AWS で確かめた（偽のヘッダーは記録されなかった）。Rails では、**自分の小さな部品 `ClientIp` で読む**（信頼する中継の設定は、CloudFront の拠点の住所が多く変わるので使わない）。本番だけ環境変数 `TRUST_CLOUDFRONT=1` で有効にする（詳細設計で試して決めた。[detailed-design.md](detailed-design.md) 4.4）。版1.8：ログインの失敗の回数は、**IPv6 の住所を `/64` ごとに数える**（`::ffff:` の形は IPv4 に戻して数える。[detailed-design.md](detailed-design.md) 4.3）。`/64` をいくつも持つ回線は、すり抜けがゼロにはならない
- 画像は1枚ずつ API に送る（1枚5 MB まで。[post.md](features/post.md)）。大きさの上限は Rails で確かめる。動画（100 MB まで）は期限付きの URL で S3 へ直接送るので、ALB・Rails は通らない
- **時間切れ**：CloudFront がオリジン（ALB）の返事を待つ時間は **60秒**（初期の30秒から延ばす。ユーザーの決定。2026-12-31）、ALB のアイドルタイムアウトは **60秒**。長くかかる API は2つ
  - **動画の投稿**：サーバーが S3 から落として、ffprobe で調べ（10秒で打ち切り）、ffmpeg で詰め直し（15秒で打ち切り）、S3 へ置く。この2つだけで25秒になりうるうえ、S3 との出し入れと順番待ちが加わるので、30秒では足りないことがある。版1.9（#138）：順番待ちは1回5秒まで（ffprobe と ffmpeg の2回）で、ほかの動画の処理中なら待たずに 429 になる。上限からの見積もりは、待ち5秒×2＋処理約27秒（打ち切りの10秒・15秒と、強制終了の猶予1秒ずつ）＝約37秒＋S3 との出し入れ（測った値ではない）。30秒で打ち切ると、画面には失敗と出たのに投稿はできている、ということが起きうる。版1.12：本番の 1 vCPU で、約100.4 MB の動画1本は 3,051 ミリ秒で、60秒に収まった（12.1）。**動画の処理中に画像が重なったときは、本番では未確認**
  - **本の検索**：NDL サーチの答えを20秒まで待つ（つなぐ3秒を合わせておおむね23秒。[detailed-design.md](detailed-design.md) 7.2）
- **ALB の方は延ばさない**。Puma の keep-alive（65秒）より ALB のアイドルタイムアウト（60秒）を短く保つ。逆になると、Puma が先に切った接続を ALB が使い回して、ときどき 502 になる。どちらかの API を長くするときは、ここを見直す（上限は公式の文書：[CloudFront の上限](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html)・[ALB の属性](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html)）

---

## 6. セキュリティ（ポート・アクセス制限）

### 6.1 セキュリティグループ（通信の許可の一覧）

| 相手 | 受け付けるポート | どこから |
|---|---|---|
| ALB | 80 | **CloudFront からだけ**（AWS が用意する CloudFront の住所の一覧〈マネージドプレフィックスリスト〉） |
| Fargate のタスク | **3000** | **ALB のセキュリティグループからだけ** |
| RDS | **3306** | **Fargate のセキュリティグループからだけ** |

- CloudFront の住所の一覧には、ほかの人の CloudFront も含まれる。そこで、CloudFront から ALB へ送るときに秘密の値のヘッダー（`X-Origin-Verify`）を付け、ALB はそのヘッダーがある通信だけを Rails へ渡す。それ以外は 403 を返す。秘密の値はコード・ログに書かない
- Fargate にはパブリック IP を付けるが、インターネットからの受信は許さない。SSH（22番）も開けない
- RDS は「インターネットから使えない」設定（`publicly_accessible = false`）にし、プライベートサブネットに置く（N-31）

### 6.2 そのほか

| 項目 | 内容 |
|---|---|
| S3 | 2つのバケットとも「パブリックアクセスをすべてブロック」。画面用は CloudFront の OAC に読み取りを許す。画像・動画用はタスクロールと期限付きの URL で読み書きする |
| 画像・動画用の S3 の CORS | 動画を画面から直接送るため、CloudFront の住所（`https://xxxx.cloudfront.net`）からの PUT を許す。CORS はブラウザに通信を許す決まりで、誰に許すかの確認ではないので、非公開の設定と期限付きの URL と組み合わせる |
| タスク実行ロール | ECS が使う権限：ECR からイメージを取る・CloudWatch Logs に送る・Parameter Store の値を読む（`ssm:GetParameters`） |
| タスクロール | Rails が使う権限：画像・動画用の S3 で、必要なものの読み取り・保存・コピー・削除と、一覧（`s3:ListBucket`。これがないと、ないファイルを写そうとしたときに「ない」ではなく「権限がない」が返り、「選び直してください」を出せない）。画面用の S3 には書けない |
| 秘密の情報 | Parameter Store の `SecureString` に3つ：DB のパスワード（`HONTOMO_DATABASE_PASSWORD`。`rails new` に `--name hontomo` を付けたときに、Rails が作る `database.yml` が読む名前。7.1）・JWT の鍵（`HONTOMO_JWT_SECRET`。32バイト以上。本番はないか短いと Rails が起動しない）・`SECRET_KEY_BASE`（Rails が Cookie の暗号化・署名に使う。CSRF のトークンを入れる暗号化した Cookie もこれに頼る）。Rails の credentials（`master.key`）は使わない。値は Terraform がその場で作って書き込むだけにし、state に残さない（SNS アプリと同じ書き方。ephemeral・write-only） |
| 暗号化 | RDS・S3 は保存するデータを暗号化する。利用者 → CloudFront、CloudFront → S3、利用者 → 画像・動画用の S3、Rails → RDS は暗号化した通信。CloudFront → ALB → Fargate は2章のとおり暗号化しない |
| Terraform の state | 何を作ったかの記録（`terraform.tfstate`）。`terraform/` に置き、Git に入れない。CloudFront → ALB の秘密のヘッダーの値は state に残るので、PC の外に出さない |

- Parameter Store の値を変えても、動いているコンテナの環境変数は変わらない。新しいタスクを起動して入れる
- `SECRET_KEY_BASE` を変えると、暗号化した Cookie が読めなくなる。destroy して作り直すと値が変わるので、全員がもう一度ログインする（JWT の鍵も同じ）

---

## 7. RDS（MySQL）

### 7.1 中に作る DB（3つ）

| DB | 中身 | 作り方 |
|---|---|---|
| `hontomo_production` | アプリの表（[database-design.md](database-design.md) の20テーブル） | コンテナの起動時の `db:prepare` が、DB ごと作って migration で表を作る。**Terraform の `db_name` は書かない**（RDS に作らせると、`database.yml` の照合順序の指定がこの DB にだけ効かないため） |
| `hontomo_production_cache` | Solid Cache の表 | コンテナの起動時の `db:prepare` が、DB ごと作って `db/cache_schema.rb` を読み込む |
| `hontomo_production_queue` | Solid Queue の表 | 同じく `db/queue_schema.rb` を読み込む |

- `db:prepare` は「なければ作る、あれば新しい migration だけ当てる」ので、毎回の起動で流してよい。手元で、本番の設定のまま3つの DB と表ができ、2回目は何もしないことを確かめた（12章 #1）
- DB の名前・ユーザー名・パスワードの環境変数は、Rails のアプリの名前から決まる。`backend/` に `rails new` するとアプリの名前が `backend` になってしまうので、**`rails new backend --name hontomo ...`** で作る。こうすると `hontomo_production`（と `_cache`・`_queue`）・ユーザー名 `hontomo`・`HONTOMO_DATABASE_PASSWORD` になることを確かめた（12章 #9）
- DB を作るので、Rails がつなぐユーザーには DB を作る権限が要る。RDS のマスターユーザー（名前は `hontomo`。上の `database.yml` の本番のユーザー名と同じ）を使う。アプリ専用の弱い権限のユーザーに分けるのは、上級編で考える
- DB の形を変える更新（migration）の前に、RDS のスナップショット（その時点の写し）を手で取る。ECS のロールバックでは DB は戻らない（承認済み AWS 環境での取得・`available` 確認・失敗時停止・削除手順は [デプロイの手順 3.1](deployment.md#31-稼働中の環境で-db-の形を変える更新migrationを行うとき)）

### 7.2 文字コードと照合順序

- **Rails の `database.yml` に `encoding: utf8mb4`・`collation: utf8mb4_0900_bin` を書く**。`db:prepare` が DB を作るとき、この指定で作る。手元で、サーバーの照合順序が MySQL の初期の `utf8mb4_0900_ai_ci` のままでも、3つの DB と表が `utf8mb4_0900_bin` で作られることを確かめた（12章 #2）
- 二重の守りとして、**RDS のパラメータグループ**（ファミリー `mysql8.4`）で `character_set_server = utf8mb4`・`collation_server = utf8mb4_0900_bin` にする。RDS の初期値は、どちらも未設定（12章 #4）

### 7.3 Rails → RDS の暗号化（TLS）

- MySQL につなぐ部品 trilogy は、**何も設定しないと暗号化しないでつなぐ**（手元の `mysql:8.4.13` で、つないだあとの `Ssl_cipher` が空だった。12章 #3）。RDS の MySQL 8.4 も、初期は暗号化しない接続を受け付ける（`require_secure_transport` が未設定。12章 #4）
- そこで次の2つで守る
  - RDS のパラメータグループで **`require_secure_transport = 1`**（暗号化しない接続を断る）
  - Rails の `database.yml`（本番）で trilogy の TLS を必須にし、AWS が配る RDS の CA 証明書（`global-bundle.pem`）をイメージに入れて、相手が本物の RDS かも確かめる
- trilogy の設定は、本番の `database.yml` の primary に次の2つを書く（`cache`・`queue` は `<<: *primary_production` で引き継ぐ）。`verify_identity` は、暗号化に加えて、証明書と住所の名前まで確かめる指定

  ```yaml
  ssl_mode: verify_identity
  ssl_ca: /rails/config/certs/rds-global-bundle.pem   # Dockerfile が入れている
  ```

  手元の MySQL で確かめたのは、何も書かないと暗号化されない・暗号化を必須にすると TLSv1.3 になる・知らない証明書は断る、の3つ（[tech-stack.md](tech-stack.md) 6章 #82）
- 版1.8（#136）：この2行を `database.yml` に入れた。本番のイメージと、TLS 必須の使い捨ての MySQL 8.4.13（自作の CA で署名した証明書）で次を確かめた（[tech-stack.md](tech-stack.md) 6章 #85）
  - `db:prepare` が通り、DB が3つできる。3つの接続とも TLSv1.3
  - 知らない CA の証明書（イメージに入っている RDS 用の束のまま）は断る
  - 名前の違う住所は、CA が正しくても断る
  - 暗号化しない接続は、MySQL の側が断る
- 版1.12：**本物の RDS に、3つの DB とも TLSv1.3 でつながった**（12.1）。起動のときの `db:prepare` が DB につなぐので、TLS の指定に誤りがあればタスクは起動しない。最初に見るログはここ。手元で本番のイメージを動かすときも、これからは TLS の MySQL が要る

### 7.4 そのほか

| 項目 | 内容 |
|---|---|
| 大きさ | `db.t4g.micro`（2 vCPU・1 GB。CPU は Arm）・20 GB gp3・Single-AZ（ユーザーの決定） |
| バックアップ | 自動バックアップ7日（N-41） |
| 接続の数 | Puma のスレッド3本と Solid Queue の4つのプロセスが、3つの DB につなぐ。RDS のつなげる上限はメモリから決まる。版1.12：本番では、上限60のうち10（点検のタスクの接続も入った、その時点の数。12.1） |
| 片付け | **`terraform destroy` のときは、スナップショットを残さない**（ユーザーの決定。最後の写しを取らない `skip_final_snapshot = true`、自動バックアップも一緒に消す）。destroy すると DB のデータはすべて消え、次に作るときは空の DB から始まる。残しておくとその分の保管料がかかり続けるので、残さない。なお `terraform/rds.tf` の自動片付けでは手動スナップショットは消えないため、migration 前に手動スナップショットを取った場合は復旧不要と判断した時点または撤収時に手動で削除し、残存0件を確かめる（[デプロイの手順 6章](deployment.md#6-消す確かめたらその日のうちに)） |

---

## 8. 費用

シドニーの料金（2026-12-20 に AWS の料金の API〈`aws pricing get-products`〉で調べた。税は含まない）。

| もの | 1時間あたり（USD） | 計算 |
|---|---|---|
| Fargate（1 vCPU・2 GB・x86_64） | 0.0592 | 1 vCPU 0.04856＋2 GB × 0.00532 |
| ALB | 約 0.033 | 1台 0.0252＋使った量（LCU 0.008。ほとんど使わないので、多めに見積もった） |
| パブリック IPv4 × 3 | 0.015 | 1つ 0.005。ALB が AZ ごとに1つ（2つ）＋タスク1つ |
| RDS（db.t4g.micro・Single-AZ） | 0.025 | |
| RDS の容量（20 GB gp3） | 約 0.004 | 1 GB 月 0.138 × 20 ÷ 730 時間 |
| **合計** | **約 0.136** | **約 3.3 USD／日** |

- このほか、ECR のイメージの置き場・CloudWatch Logs・S3・CloudFront は、使う量が少ないので小さい（CloudFront は無料の範囲に収まる見込み）。NAT Gateway は使わない
- SNS アプリの記録では、組織（AWS Projects）の**月の支出の上限は 20 USD**。動かしっぱなしだと約6日で届くので、**確かめるときだけ作り、終わったら `terraform destroy` で片付ける**（N-44）。クレジットの残りは約 159.83 USD（2026-12-20。`aws freetier get-account-plan-state`）
- 費用は「動かした時間 × 約 0.136 USD」で見積もる。Cost Explorer に出るのは翌日以降
- 版1.12：2027-01-01 のデプロイは40分20秒で、計算では **約 0.09 USD**（税別）。実際の請求額はまだ確かめていない
- **料金の知らせ**：アカウントにすでにある「0.01 USD を超えたらメール」に頼り、**予算（AWS Budgets）は初めは作らない**（`create_budget = false`。ユーザーの決定。2026-12-31）。`true` にすると月 20 USD の 50%・80% でメールする予算を作る（クレジットで払っている間も鳴るように、クレジットは含めずに数える）。`true` にするときは `alert_email` も書く。ないと `plan` の前に止まる。月の上限に近づいたことは知らせないので、消し忘れに注意する

---

## 9. デプロイ手順（概要）

詳しいコマンドは [デプロイの手順](deployment.md) にある（PC の PowerShell 7 から流すスクリプトは `deploy/`。10章）。AWS の部品は Terraform で作り、アプリのビルド・イメージの登録・S3 への配置は分けて流す。

1. **段階1（`terraform apply`：`image_digest` 空）**：VPC・サブネット・経路・セキュリティグループ、RDS（パラメータグループ・DB サブネットグループ）、S3 の2バケット（画像・動画用の CORS を含む）、ECR、ALB、CloudFront（オリジン・ビヘイビア・OAC・CloudFront Functions・ALB への秘密のヘッダー）、IAM ロール、Parameter Store、ECS クラスター・ログの置き場、監視アラーム A1・A3・A4・SNS トピックなど、**ECS タスク定義・サービスとアラーム A2・A5 以外のすべて**を作る
2. **イメージの登録（`deploy/deploy-backend.ps1`）**：Rails のイメージを作ってコンテナの中身（ffprobe・ffmpeg・libvips・RDS の証明書）を確かめ、ECR に登録して digest を `terraform/image.auto.tfvars` に書く
3. **段階2（`terraform apply`：`image_digest` 指定）**：登録したイメージを指す ECS のタスク定義とサービス、および監視アラーム A2・A5 を作り、ALB の `ip` 型のターゲットグループへ 3000 番でつなぐ。ECR にイメージがないまま最初のタスクを起動しないよう、作る段階を分ける
4. コンテナの起動時に `db:prepare` が DB を3つ作り、表を作る（7.1）
5. **画面の配置（`deploy/deploy-frontend.ps1`）**：Vue を Node.js 26 でビルドし、`dist/` を画面用の S3 に置く。静的ファイルを先に、`index.html` を最後に置き（`Cache-Control: no-cache` を付ける。5章）、CloudFront のキャッシュを消す。前の画面が使うハッシュ付きのファイルは、すぐには消さない
6. **確かめる**：ログイン・トークンの更新・ログアウト・投稿・画像と動画の送信と表示・画面の URL を直接開く・再読み込み・API のエラーの返事・決まった時刻の仕事が動くこと・ALB や Fargate へ直接つなぐと断られること・監視とログ・Rails → RDS が暗号化されていること（[デプロイの手順 4章](deployment.md#4-本番の確認pc)）

更新に失敗したら、API は前の正常なイメージを指すタスク定義へ戻し、画面は直前の変更を取り消す PR をマージして、もう一度 `deploy/deploy-frontend.ps1` を流して戻す（[デプロイの手順](deployment.md) 8章）。DB の変更は ECS のロールバックでは戻らないので、前のアプリでも動く形にするか、スナップショットから戻すかを別に判断する。

---

## 10. 未決事項

| 項目 | 現時点の案・決める時期 |
|---|---|
| ビルド・デプロイを流す場所 | ~~デプロイのときに決める~~ → **自分の PC から PowerShell 7 のスクリプトで流す**（ユーザーの決定。2027-01-01）。`deploy/` のスクリプトと [デプロイの手順](deployment.md)。SNS アプリでは、組織の制限で GitHub の OIDC〈鍵を置かずに AWS へ入る仕組み〉が作れなかった。AWS の鍵を GitHub に置かずに済む |
| ヘルスチェックの数字 | ~~Terraform を書くときに決める~~ → ALB は15秒おき・時間切れ5秒・正常2回・異常3回、ECS の起動の猶予は180秒（4章） |
| 接続元の IP の Rails での読み方 | ~~詳細設計で試して決める~~ → 自分の部品 `ClientIp`（[detailed-design.md](detailed-design.md) 4.4） |
| セキュリティのヘッダーの分け方 | ~~詳細設計で決める~~ → 画面は CloudFront、API は Rails（[detailed-design.md](detailed-design.md) 4.5）。CSP は今の値のまま、本番で違反0件（動画の投稿までの操作。版1.12。12.1） |
| Rails → RDS の TLS の書き方 | ~~環境構築・デプロイで確かめる~~ → `ssl_mode: verify_identity` と `ssl_ca`（7.3）。版1.8：`database.yml` に入れた（#136）。版1.12：本物の RDS につながった（12.1） |
| 実際の使われ方 | ~~デプロイのときに測る~~ → 版1.12：メモリーは最大 20.07%、CPU は最大 31.70%、RDS の接続は 10/60（12.1）。使った人は1人で、混んだときの値ではない。サーバーの起動だけの時間は測っていない |
| 可用性・スケール | 初めは常時1タスク・RDS Single-AZ。増やすときの準備は4章 |
| 動画の配信 | 今は S3 の期限付きの URL から直接。見る人が増えて費用や速さが気になったら、S3 も CloudFront から配る |

---

## 11. この文書で新しく決めたこと（Claude の案。2026-12-20 にユーザーが確認し、すべて確定）

ユーザーが決めたこと（2026-12-20）：**Thruster は使わず Puma が 3000 番で受ける**・**Solid Queue は Puma の中**・**Fargate は 1 vCPU・2 GB、RDS は db.t4g.micro**・**`terraform destroy` のときは DB のスナップショットを残さない**（11章の確認のときに）。それ以外の次の項目は Claude の案。

1. **Terraform は 1.17.3**（2026-12-02 の最新。PC に入っているものと同じ）、**aws プロバイダーは 6.75.0**（2026-12-03 の最新）。`versions.tf` で `required_version = ">= 1.17"`・プロバイダーは `~> 6.75`
2. Terraform の state は `terraform/` のファイルに置き、Git に入れない（SNS アプリと同じ。1人で作るので、S3 に置く仕組みは使わない）
3. 独自ドメインは使わない。CloudFront に付いている証明書で HTTPS（SNS アプリと同じ）
4. Fargate はパブリックサブネット＋パブリック IP、NAT Gateway なし。RDS はプライベートサブネット（SNS アプリと同じ。費用を抑えるため）
5. ALB は CloudFront の住所の一覧＋秘密のヘッダー（`X-Origin-Verify`）で、自分の CloudFront からだけ受ける（SNS アプリと同じ）
6. 接続元の IP は `CloudFront-Viewer-Address` を使い、`Managed-AllViewerAndCloudFrontHeaders-2022-06` で ALB へ渡す。Rails での読み方は詳細設計で決めた（自分の部品 `ClientIp`。[detailed-design.md](detailed-design.md) 4.4）
7. 本番のイメージは Rails が作る `Dockerfile` を土台に、`ffmpeg`（ffprobe）と RDS の CA 証明書を足し、Thruster の起動をやめて `./bin/rails server`（3000番）にする
8. **ヘルスチェックは Rails の `/up`**（DB は見ない）。DB が止まったときにタスクを入れ替えても直らず、入れ替えが繰り返されるだけなので。DB は RDS のアラームで見張る。SNS アプリ（DB も見る readiness）とは違う
9. **DB の準備は、コンテナの起動時の `db:prepare`**（Rails の初期の形）。3つの DB もこれで作る（7.1）
10. Rails のアプリは `rails new backend --name hontomo` で作り、DB の名前・ユーザー名をアプリの名前 `hontomo` にそろえる。Rails がつなぐユーザーは RDS のマスターユーザー `hontomo`（DB を作る権限が要るため）。tech-stack.md 7章の手順にも書き足す
11. 照合順序は `database.yml` で指定し、パラメータグループ `mysql8.4` でも `character_set_server`・`collation_server` を設定する（7.2）
12. **Rails → RDS は TLS を必須にする**：パラメータグループで `require_secure_transport = 1`、trilogy で TLS と相手の確認（7.3）
13. 秘密の値は3つ（DB のパスワード・JWT の鍵・`SECRET_KEY_BASE`）を Parameter Store に入れ、Terraform がその場で作って書き込むだけにする（state に残さない）。Rails の credentials（`master.key`）は使わない
14. Rails の `assume_ssl`・`force_ssl` は初期のまま有効（Cookie に Secure が自動で付く）
15. ログは Rails の初期のまま標準出力。CloudWatch Logs に14日保存
16. RDS は 20 GB gp3・自動バックアップ7日・保存するデータの暗号化。動かしている間に migration で DB の形を変えるときは、その前に手でスナップショットを取り、不要になった時点または撤収時に手動で削除して残存0件を確かめる（7.4・[デプロイの手順 3.1](deployment.md#31-稼働中の環境で-db-の形を変える更新migrationを行うとき)）
17. 画像・動画用の S3 は `tmp/` を1日で消す・CloudFront の住所からの PUT を CORS で許す（SNS アプリと同じ）
18. CloudFront のビヘイビアは5章のとおり（`/api/*` はキャッシュしない・`/assets/*` は長く・`index.html` は短く・Vue Router の URL は CloudFront Functions で書き換え）→ 版1.7：`index.html` 専用のビヘイビアは作らず、`Cache-Control: no-cache` で行う（5章）
19. 監視は CloudWatch のアラーム＋SNS のメール＋AWS Budgets（SNS アプリと同じ）→ 版1.7：予算は初めは作らない（8章）→ 版1.11：メールは `alert_email` を書いたときだけ → 版1.13：アラーム A1〜A5 のしきい値・期間・作成段階は `terraform/monitoring.tf` で確定済み（3.1）
20. ~~ビルド・デプロイを流す場所は、デプロイのときに決める~~ → **確定**：自分の PC から PowerShell 7 のスクリプト（`deploy/`）で流す（10章。2027-01-01、ユーザーの決定）

---

## 12. 実際に試して確かめたこと（2026-12-20）

PC には何も入れず、スクラッチパッド（使い捨ての作業場所）と Docker のコンテナで試した。Rails は [tech-stack.md](tech-stack.md) 7章と同じ指定（`rails new --api -d trilogy --skip-active-storage --skip-action-cable --skip-kamal`）で作り、`RAILS_ENV=production` で流した。MySQL は使い捨ての `mysql:8.4.13`（サーバーの照合順序は初期のまま）。確かめたあと、コンテナと網は片付けた。

| # | 試したこと | 結果 |
|---|---|---|
| 1 | 本番の設定のまま `bin/rails db:prepare` を2回 | 1回目で `*_production`・`*_production_cache`・`*_production_queue` の3つの DB ができ、Solid Cache の表（3つ）・Solid Queue の表（15個）ができた。2回目はエラーなしで何もしなかった |
| 2 | #1 でできた DB と表の照合順序 | サーバーは `utf8mb4_0900_ai_ci` のままでも、`database.yml` の `collation: utf8mb4_0900_bin` で、3つの DB と表が `utf8mb4_0900_bin` になった |
| 3 | trilogy でつないだあとの `SHOW SESSION STATUS` の `Ssl_version`・`Ssl_cipher` | **どちらも空＝暗号化していない**（MySQL の側は TLS を使える状態だった）。本番では TLS を設定する（7.3） |
| 4 | RDS の MySQL 8.4 の初期のパラメータ（`aws rds describe-engine-default-parameters --db-parameter-group-family mysql8.4`、シドニー） | `require_secure_transport`・`character_set_server`・`collation_server` はどれも未設定（変更できる） |
| 5 | 本番の設定（`assume_ssl`・`force_ssl` が有効）で Puma を起動し、HTTP で `/up` | **200**（HTTPS への転送は起きない）。ALB の HTTP のヘルスチェックに使える |
| 6 | 何もしていないときのメモリ（30秒ほど待って、コンテナ全体の使用量〈cgroup の `memory.current`〉を測った） | Puma だけ：約 340 MB。`SOLID_QUEUE_IN_PUMA=1`：約 440 MB（Solid Queue のプロセスが4つ増え、全体で約 100 MB 増えた）。同じコンテナで部品を入れたときのファイルのキャッシュも含むので、多めの目安。アプリのコード・部品が増えると大きくなる |
| 7 | `rails new` が作る本番の `database.yml` | DB の名前・ユーザー名はアプリの名前、パスワードは環境変数 `<アプリ名>_DATABASE_PASSWORD`、住所は `DB_HOST`。cache・queue の DB は primary の設定を引き継ぐ |
| 8 | `rails new` に `--skip-bundle` を付けたとき | Solid Cache・Solid Queue の準備（`cache_schema.rb`・`queue_schema.rb`・本番の設定）が作られなかった。環境構築では `--skip-bundle` を付けないか、`bin/rails solid_cache:install solid_queue:install` を流す |
| 9 | `rails new backend --name hontomo --api -d trilogy ...`（`--skip-bundle` なし） | フォルダは `backend`、アプリの名前は `Hontomo`。`database.yml` は `hontomo_production`・`_cache`・`_queue`、ユーザー名 `hontomo`、`HONTOMO_DATABASE_PASSWORD`。Solid の準備（`cache_schema.rb`・`queue_schema.rb`・`recurring.yml` など）もできた |
| 10 | #9 で、引数なしの `./bin/rails server`（本番。Dockerfile の最後の行と同じ形） | `Listening on http://0.0.0.0:3000` |
| 11 | #9 に Cookie を返すだけの小さな動作を足し、HTTP で `curl -i` | `set-cookie: ...; httponly; samesite=lax; secure`（`secure` が自動で付いた）。`strict-transport-security: max-age=63072000; includeSubDomains` も返った |

ffprobe（動画の確認）は、そのあとの動画の実装（#116）で開発の PC で確かめた（[tech-stack.md](tech-stack.md) 6章 #71。本番の構成での時間は 12.1）。版1.8：本番のイメージと使い捨ての TLS の MySQL で、正しい証明書は通り、違う証明書・違う名前・暗号化しない接続は断られることを確かめた（7.3）。版1.12：本物の RDS につながることも確かめた（12.1）。

### 12.1 本番デプロイの結果

2027-01-01（日本時間）に、[デプロイの手順](deployment.md) のとおりに作り、確かめて、消した（コードは `f211a6e`）。**今は AWS に何も動いていない。**

**かかった時間**

| したこと | 時間 | 結果 |
|---|---|---|
| 段階1 の `apply`（サーバー以外） | 約9分 | 61個を追加 |
| `deploy-backend.ps1`（イメージを置く） | 57秒 | 成功 |
| 段階2 の `apply`（サーバー） | 1分28秒 | 4個を追加 |
| `deploy-frontend.ps1`（画面を置く） | 1分36秒 | 成功 |
| 作り始めから画面の配置まで | 約14分 | 12:22:06 〜 12:35:47 |
| `destroy` | 5分33秒 | 65個を削除 |
| 動いていた時間 | 40分20秒 | 12:22:06 〜 13:02:26。約 0.09 USD（計算。税別） |

**確かめたこと**（番号は手順書 4章）

| # | 内容 | 結果 |
|---|---|---|
| 1 | ALB から見たサーバーの状態 | `healthy` |
| 2 | DB（`primary`・`cache`・`queue`） | 3つとも TLSv1.3・`utf8mb4_0900_bin`。接続は 10/60（点検のタスクの分も入る） |
| 2 | Solid Queue | プロセス4つ |
| 2 | 期限付きの URL（サーバーから本物の S3 へ） | 正しい送信と読み取りは 200。大きさ違い・種類違い・期限切れの送信と読み取りは 403（期限は2秒にして試した） |
| 2 | S3 の5つの置き場（`posts`・`articles`・`drafts`・`icons`・`covers`） | タスクロールで写す・消すができ、ないファイルは「権限がない」ではなく「ない」と返る |
| 3 | HTTP で開く | 301 で HTTPS へ |
| 4 | API のキャッシュ | 2回とも `Miss from cloudfront`・`age` なし |
| 5 | CloudFront の `/up` | 画面の HTML（Rails の `/up` には届かない） |
| 6 | ALB を直接開く | 時間切れ（`curl` の終了コード 28） |
| 8 | ない静的ファイル（`/users/（名前）/…/node.js`） | S3 の `AccessDenied`（403）。`index.html` に置き換わらない |
| 9 | ブラウザの CSP の違反（登録・ログインと動画の投稿の範囲） | 0件。ブラウザから S3 への動画の直接の送信（CORS）も通った |
| 10 | 約100.4 MB（100,388,375 バイト）の動画の投稿 | 成功。ブラウザの操作全体で10秒ちょっと（手で計った目安）。サーバーは、送り先の発行が 183 ミリ秒、`POST /api/posts` が 3,051 ミリ秒。1回だけの値 |
| 10 | 長すぎる動画（150秒）・大きすぎる動画（100 MB 超え） | どちらも画面で断られた |
| 12 | ログの接続元の IP | 1種類の IPv6。CloudFront の住所でも、内部の住所でもない |
| 13 | ログのエラー | 作った直後は44行のうち0件。消す前は487行のうち7件で、どれも想定どおりの入力・ログインのエラー。5xx は0件 |
| 14 | 負荷の最大（60秒ごと） | メモリー 20.07%・CPU 31.70% |
| 16 | アラーム A1〜A5 | すべて `OK`（A2 は作った直後に鳴り、約2分で戻った） |
| 17 | 消し忘れの見回り | 動いている間は23種類を見つけ、消したあとは24項目すべて「なし」。`terraform state list` は0件。RDS の自動の写しは、消した直後だけ見え、約2分で消えた。削除後にオーナーが AWS の画面も目視し、残りがないことを確認 |

**まだ確かめていないこと**

- #7・#8：本番の Cookie の `Secure` と、画面の URL を直接開く・再読み込みは、記録が残っていない
- #9：画像・記事・下書き・本棚の表紙・アイコン・イベント・グループの、本番のブラウザからの書き込み
- #10：投稿した動画の、本番での再生・早送りは、記録が残っていない
- #11：動画の処理中に、別の人が画像を選んだときの動き。そのため待つ時間（`WAIT_SECONDS`＝5秒）は変えない
- #12：自分の公開 IP と同じかどうかと、IPv4 の回線
- #15：画像の URL が約55分後に開け、65分後に断られること（2秒の期限で断られることは、#2 で確かめた）
- 手順書 5章：iPhone の実機（持っていないため）
- 実際の請求額（翌日と3日後に確認予定）
- 1日で消える `tmp/` と、午前3時の片付けの仕事（当日中に消したため）

---

## 13. 確認元（すべて 2026-12-20）

| もの | 確認したところ |
|---|---|
| Terraform・aws プロバイダー | `gh api repos/hashicorp/terraform/releases/latest`（v1.17.3）・`gh api repos/hashicorp/terraform-provider-aws/releases/latest`（v6.75.0）、PC の `terraform version` |
| 料金 | `aws pricing get-products`（`AmazonECS`・`AmazonRDS`・`AWSELB`・`AmazonVPC`、`regionCode = ap-southeast-2`） |
| RDS の初期のパラメータ | `aws rds describe-engine-default-parameters --db-parameter-group-family mysql8.4 --region ap-southeast-2` |
| クレジットの残り | `aws freetier get-account-plan-state` |
| Rails の本番の形 | 12章で作った Rails 8.1.4.1 のひな形（`Dockerfile`・`bin/docker-entrypoint`・`config/puma.rb`・`config/environments/production.rb`・`config/database.yml`） |
| SNS アプリで確かめたこと | `../Intermediate_edition/docs/infrastructure.md`・`deployment.md`（CloudFront-Viewer-Address・秘密のヘッダー・write-only の秘密の値・月の支出の上限） |

### 13.1 AWS 公式資料

- [CloudFront による SPA と API の配信](https://docs.aws.amazon.com/solutions/improved-single-page-application-performance-using-amazon-cloudfront/)
- [S3 オリジンのアクセス制限（OAC）](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)
- [ALB の CloudFront 向けアクセス制限](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/restrict-access-to-load-balancer.html)
- [Fargate のネットワーク](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)
- [Parameter Store の値を環境変数で渡す](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-ssm-paramstore.html)
- [RDS for MySQL の SSL/TLS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/mysql-ssl-connections.html)

## 14. 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| 0.1 | 2026-12-20 | たたき台を作成。SNS アプリの infrastructure.md を型に、Rails・MySQL 用にした。ユーザーの決定：Thruster は使わず Puma が 3000 番・Solid Queue は Puma の中・Fargate 1 vCPU・2 GB と RDS db.t4g.micro。`db:prepare` で DB 3つができること・照合順序・trilogy が初期は TLS を使わないこと・メモリ・`--name hontomo` で DB の名前がそろうこと・Cookie の Secure と HSTS を、使い捨てのコンテナで確かめた（#15） |
| 1.0 | 2026-12-20 | ユーザーの確認を受けて確定。11章の20項目は案のとおり。destroy のときは DB のスナップショットを残さない（ユーザーの決定。7.4）。tech-stack.md 1.1・requirements.md 1.6 もこの文書に合わせた（#15） |
| 1.1 | 2026-12-20 | 詳細設計（[detailed-design.md](detailed-design.md)）の反映。接続元の IP の読み方（`ClientIp`・環境変数 `TRUST_CLOUDFRONT=1`）とセキュリティのヘッダーの分け方を詳細設計書を指すようにし、openBD をやめた（ユーザーの決定）ので外へ出る通信から外し、S3 に本の表紙を足した（#17） |
| 1.2 | 2026-12-21 | サーバーの環境構築（#21）の反映。4章の本番の Dockerfile に、`libvips`・`libssl-dev`・証明書のフォルダを先に作ること・`BUNDLE_WITHOUT="development:test"` を足した（実際に `docker build` して、ffprobe・libvips・`rails` ユーザーで証明書が読めることを確かめた） |
| 1.3 | 2026-12-26 | 認証の実装（#27）の反映：JWT の鍵の環境変数の名前を `HONTOMO_JWT_SECRET` にした（本番は必須） |
| 1.4 | 2026-12-26 | 本・本棚の実装（#31）の反映：5章に時間切れ（本の検索は約23秒。CloudFront の30秒・ALB の60秒は初期のまま） |
| 1.5 | 2026-12-27 | 本の表紙の実装（#35）の反映：4章に S3 の環境変数の名前、6.2 のタスクロールに `s3:ListBucket`（本物の S3 ではまだ確かめていない。デプロイのときに確かめる） |
| 1.6 | 2026-12-30 | 動画のサーバー（#116）の反映：4章の一時的な置き場に、S3 からの読み取り・詰め直しと、開発の PC で測った時間 |
| 1.7 | 2026-12-31 | AWS の構成の Terraform（#130）の反映：CloudFront が ALB の返事を待つ時間を60秒に（ALB は60秒のまま。5章）・DB は3つとも `db:prepare` が作り、Terraform の `db_name` は書かない（7.1）・起動の猶予180秒とヘルスチェックの数字（4章・10章）・ヘッダーは `/assets/*` にも付ける・`/index.html` 専用のビヘイビアは作らない（5章）・タスクの数は正常なターゲットの数で見る・Fargate のメモリーのアラーム（3章）・予算は初めは作らない（3章・8章）・TLS の書き方（7.3。`database.yml` への反映は別のイシュー）・一時的な置き場は約205 MB（4章） |
| 1.8 | 2026-12-31 | 本番の公開前の準備（#136）の反映：`database.yml` に TLS と相手の確認を入れ、使い捨ての TLS の MySQL で確かめた（7.3・10章・12章）・本番のログに接続元の IP を付ける（4章）・ログインの失敗の回数は IPv6 を `/64` ごとに数える（5章） |
| 1.9 | 2026-12-31 | 公開前のサーバー安全仕上げ（#138）：重い処理の鍵はプロセスの中だけであること（4章）・動画の投稿にかかる時間の見積もり（5章） |
| 1.10 | 2027-01-01 | デプロイの手順書とスクリプト（#149）：手順書 [deployment.md](deployment.md) と `deploy/` を足した（9章）。流す場所は自分の PC の PowerShell 7（10章。ユーザーの決定）。画面の戻し方は、変更を取り消す PR と再デプロイ（9章） |
| 1.11 | 2027-01-01 | `terraform.tfvars` なしでデプロイできるようにした（#153。ユーザーの決定）：`alert_email` は初めは空で、空ならメールの登録を作らない（3章・8章・11章の19） |
| 1.12 | 2027-01-01 | 本番デプロイの結果（#155）：12.1 に、確かめたこと・かかった時間・まだ確かめていないことを書いた。4章・5章・7章・8章・10章・12章の「未計測」「デプロイのときに」を実測に直した |
| 1.13 | 2027-01-02 | 総点検の反映（#162）：3.1 に監視アラーム A1〜A5 の詳細一覧を追記し 11章 #19・#20 を確定済みに更新、9章を段階1・段階2の実物の2段階デプロイ手順に修正、7.1・7.4・11章 #16 に migration 前の手動スナップショット取得・削除手順（`deployment.md`）への相互参照を追記 |
