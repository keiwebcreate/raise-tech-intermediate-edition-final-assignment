# デプロイの手順：ほんとも（Hontomo）

AWS に **作る → 載せる → 確かめる → 消す** を、上から順に進める手順書です。構成は [インフラ構成](infrastructure.md)、費用は [8章](infrastructure.md#8-費用)、前に流したときの結果（2027-01-01）は [12.1](infrastructure.md#121-本番デプロイの結果)。

## 0. この手順書の読み方

- コマンドは **PowerShell 7** で、**本体のフォルダのいちばん上**（`compose.yaml` がある所）から流します
- 1つずつ「コマンド → 何をしているか → こうなれば成功 → 違ったら」の順です
- お金がかかるのは **2章（段階1）から 6章（消す）まで**。約 0.136 USD／時、約 3.3 USD／日（税別）。**出した日のうちに消します**
- AWS のコマンドの出力には、アカウント ID（12桁の番号）が入ることがあります。そのまま人に見せたり、貼ったりしないでください

### 言葉

| 言葉 | 意味 |
|---|---|
| リージョン | AWS の建物がある地域。このアプリは**シドニー（`ap-southeast-2`）だけ** |
| Terraform | AWS の部品を、コードから作ったり消したりする道具 |
| plan | 何が作られる（消える）かの予告。何も変わらない |
| apply | plan のとおりに、実際に作る（消す） |
| state（`terraform.tfstate`） | Terraform が「何を作ったか」を覚えておく記録。**なくすとまとめて消せなくなる** |
| イメージ | サーバーのプログラムと部品を、1つに固めたもの |
| ECR | イメージを置く AWS の倉庫 |
| digest | イメージの指紋（`sha256:` で始まる長い文字）。中身が同じなら同じ値 |
| タスク | ECS で動いているサーバー1台分 |

### 使うプログラム

| プログラム | すること |
|---|---|
| `deploy/deploy-backend.ps1` | イメージを作って ECR に置き、`terraform/image.auto.tfvars` に digest を書く |
| `deploy/deploy-frontend.ps1` | 画面を作って S3 に置き、CloudFront のキャッシュを消す |
| `deploy/check-production.ps1` | 本番の中から、DB の暗号化と S3 の動きを調べる |
| `deploy/check-aws-leftovers.ps1` | 消し忘れを調べる（読むだけ） |

どのプログラムも、AWS の部品を作ったり消したりはしません（`terraform apply`・`destroy` は、あなたが打ちます）。

## 1. 始める前（お金はかからない）

### 1. 時間を決める

今日中に「消す」まで終えられる時間があるか確かめ、**消し始める時刻を先に決めて、紙か予定表に書きます**。

### 2. 道具の準備

- 道具：Terraform 1.17.3・AWS CLI・Docker Desktop・PowerShell 7・fnm（Node.js 26）
- Docker Desktop を起動し、開発の Vite（画面の開発サーバー）は止めます（`npm ci` が部品のフォルダを作り直すため）

### 3. 状態を確かめる

```powershell
git switch main; git pull --ff-only; git status --short
aws configure get region
$env:AWS_REGION; $env:AWS_DEFAULT_REGION
Test-Path terraform\image.auto.tfvars
Test-Path terraform\terraform.tfstate
pwsh -File deploy\check-aws-leftovers.ps1
aws freetier get-account-plan-state
```

| 行 | 何をしているか | こうなれば成功 | 違ったら |
|---|---|---|---|
| `git …` | 最新の `main` にする | `git status --short` に何も出ない | 変更を片付ける。プログラムは、変更があると止まる |
| `aws configure get region` | AWS の行き先 | `ap-southeast-2` | `aws configure set region ap-southeast-2` |
| `$env:…` | 環境変数の行き先 | 何も出ないか、`ap-southeast-2` | `Remove-Item env:AWS_REGION` など |
| `Test-Path …image.auto.tfvars` | 前回の残り | `False` | `True` なら消す（7章） |
| `Test-Path …terraform.tfstate` | 記録があるか | はじめてなら `False` | `True` で前回のものを消し終えていなければ、先に 6章 |
| `check-aws-leftovers.ps1` | 消し忘れ | 全部「なし」 | 残っていれば、先に消す |
| `get-account-plan-state` | クレジットの残り（**人に見せない**） | 残りがある | 足りなければ始めない |

### 4. 今月使った額を見る

AWS の請求の画面で確かめるのが確実です（`aws ce get-cost-and-usage` でも見られますが、1回ごとに少額かかります）。**使った額＋今回の見込み（時間 × 0.136 USD）が 15 USD を超えるなら、始めません**。

### 5. アラームのメールを受け取りたいときだけ（ふだんは飛ばす）

`terraform\terraform.tfvars` は作らなくてもデプロイできます。作らないと、アラームが鳴ってもメールは来ません（状態は 4章の16で見ます）。受け取りたいときだけ、見本を写して `alert_email` に自分のメールアドレスを書きます。このファイルは Git に入りません。

```powershell
Copy-Item terraform\terraform.tfvars.example terraform\terraform.tfvars
notepad terraform\terraform.tfvars
```

### 6. 先にイメージを作っておく

```powershell
pwsh -File deploy\deploy-backend.ps1 -BuildOnly
```

- 何をしているか：AWS に触らず、イメージを作って中身（ffprobe・ffmpeg・ruby-vips・RDS の証明書）を確かめる。本番のときが短くなる
- こうなれば成功：`OK：` が4つ出て、`できました（タグ hontomo-api:xxxxxxx）`
- 違ったら：Docker が起動しているか、`main` で変更がないかを確かめる

### 7. 確かめ用の動画を作る

6 のイメージを使うので、6 のあとに作ります。iPhone で使う3本（短い・140秒超え・100MB 超え）は、iCloud Drive などで iPhone の「ファイル」に入れておきます。

```powershell
$out = Join-Path $env:TEMP 'hontomo-check'; New-Item -ItemType Directory -Force $out | Out-Null
$image = "hontomo-api:$(git rev-parse --short HEAD)"
docker run --rm --user 0 -v "${out}:/out" --entrypoint ffmpeg $image `
  -f lavfi -i testsrc2=s=1920x1080:r=30 -f lavfi -i sine -t 130 -c:v libx264 -preset veryfast `
  -b:v 6100k -minrate 6100k -maxrate 6100k -bufsize 12200k -x264-params nal-hrd=cbr `
  -pix_fmt yuv420p -c:a aac -movflags +faststart /out/check-100mb.mp4
(Get-Item "$out\check-100mb.mp4").Length     # 104857600 以下
# 短い動画（10秒）・長すぎる動画（150秒）・大きすぎる動画（100MB 超え。130秒）
$sets = @(@('check-short',10,'1000k'), @('check-too-long',150,'1000k'), @('check-too-big',130,'7000k'))
foreach ($s in $sets) {
  docker run --rm --user 0 -v "${out}:/out" --entrypoint ffmpeg $image `
    -f lavfi -i testsrc2=s=1280x720:r=30 -f lavfi -i sine -t $s[1] -c:v libx264 -preset veryfast `
    -b:v $s[2] -minrate $s[2] -maxrate $s[2] -bufsize 14000k -x264-params nal-hrd=cbr `
    -pix_fmt yuv420p -c:a aac -movflags +faststart "/out/$($s[0]).mp4"
}
```

- こうなれば成功：4本できる。`check-100mb.mp4` は約 100MB（2027-01-01 は 100.4MB）、`check-too-big.mp4` は 100MB を超える
- 違ったら：Docker がフォルダを共有できるかを確かめる

## 2. 段階1（ここから、お金がかかる）

ネットワーク・ロードバランサー・データベース・倉庫・配信など、**サーバーのタスク以外の全部**を作ります。

```powershell
terraform -chdir=terraform init -input=false
terraform -chdir=terraform plan -input=false "-out=stage1.tfplan"
```

- 何をしているか：部品の道具を用意して、何が作られるかの予告を保存する
- こうなれば成功：`Plan: 61 to add, 0 to change, 0 to destroy.`（メールを書いたときは 62）
- 違ったら：**`apply` しない**。件数が 65（メールを書いたときは 66）なら `image.auto.tfvars` が残っている（7章）
- `-out=…` は**必ず引用符**で囲む（PowerShell が2つに分けてしまうため）

```powershell
terraform -chdir=terraform apply stage1.tfplan
```

- 何をしているか：予告のとおりに作る。2027-01-01 は約9分
- こうなれば成功：`Apply complete! Resources: 61 added`（メールを書いたときは 62）
- 違ったら：8章
- **始めた時刻を書く**。`alert_email` を書いたときだけ、メール「AWS Notifications」のリンクを押す（押さないとアラームが届かない）
- **`terraform.tfstate` は、消し終わるまで絶対に消さない・動かさない**（`terraform.tfvars` を作ったときは、それも）。`git clean -fdx` も打たない。`terraform.tfstate` をなくすと、まとめて消せなくなる

## 3. 段階2（サーバー）と画面

```powershell
pwsh -File deploy\deploy-backend.ps1
terraform -chdir=terraform plan -input=false "-out=stage2.tfplan"
```

- 何をしているか：イメージを ECR に置いて digest を書き、サーバーの部品の予告を出す
- こうなれば成功：`Plan: 4 to add, 0 to change, 0 to destroy.`（タスク定義・サービス・アラーム A2・A5）。段階1のあとで `terraform.tfvars` を足すと、メールの登録の分で 5 になる
- `terraform\image.auto.tfvars` の digest を控えておく（戻すときに使う）
- 違ったら：`apply` しない。プログラムが止まったら、出ている文を読む

```powershell
terraform -chdir=terraform apply stage2.tfplan
pwsh -File deploy\deploy-frontend.ps1
terraform -chdir=terraform output -raw cloudfront_url
```

- 何をしているか：サーバーを動かす → 画面を置く → アプリの住所を出す
- こうなれば成功：`apply` は、サーバーが落ち着くまで待ってから終わる（2027-01-01 は約1分半。画面の配置も約1分半）。画面のプログラムは `できました。…`
- 違ったら：`apply` が終わらないときは、別の画面でログを見る（8章）

### 3.1 稼働中の環境で DB の形を変える更新（migration）を行うとき

本番のコンテナは起動時に `db:prepare` が新しい migration を自動で当てるため、ECS のロールバックだけでは DB の形は戻りません（[インフラ構成 7.1](infrastructure.md#71-中に作る-db3つ)）。承認済みの AWS 環境で、稼働中の RDS に対して DB の形を変える更新を行う場合は、新しいタスクを適用する（段階2 の `terraform apply`）**前に**、ほんとも用の識別子と元 DB（`hontomo-db`）を指定して手動スナップショットを取り、`available` になるまで完了を確認してから進みます。

```powershell
$snapId = "hontomo-pre-migration-$(Get-Date -Format 'yyyyMMdd-HHmm')"
aws rds create-db-snapshot --db-instance-identifier hontomo-db --db-snapshot-identifier $snapId
aws rds wait db-snapshot-available --db-instance-identifier hontomo-db --db-snapshot-identifier $snapId
aws rds describe-db-snapshots --db-instance-identifier hontomo-db --db-snapshot-identifier $snapId `
  --query "DBSnapshots[0].{Id:DBSnapshotIdentifier,Db:DBInstanceIdentifier,Status:Status}" --output table
```

- 何をしているか：ほんとも用の識別子（`hontomo-…`）を付けて `hontomo-db` の手動スナップショットを取り、完了（`available`）を待ってから識別子と元 DB を照合する
- こうなれば成功：`Id` が控えたほんとも用の識別子、`Db` が `hontomo-db`、`Status` が `available` になる。控えた識別子は、あとで削除するまで手元に残す（他アプリの手動スナップショットと混同しない）
- 違ったら：**作成や `available` の確認に失敗したときは、新タスクの適用（`terraform apply`）を止める**（スナップショットがない状態で migration を流さない）

**手動スナップショットの削除と残存0件の確認**：`terraform/rds.tf` の自動片付け（`skip_final_snapshot = true`・`delete_automated_backups = true`）では、**手動スナップショットは消えません**（残ると保管料がかかり続けます）。更新が落ち着いて復旧不要と判断した時点、または撤収時（6章）に、控えたほんとも用の識別子だけを指定して削除し、`deploy/check-aws-leftovers.ps1`（名前・元 DB・`Project=hontomo` タグでほんとも分のみ抽出）または元 DB・識別子を絞った `describe-db-snapshots` で、ほんとも用スナップショットの残存0件を確かめます（他アプリの手動スナップショットを混同・誤削除しない。既存の撤収方針に収め、撤収後も保管する例外を設ける場合はオーナー確認のうえで判断する）。

```powershell
aws rds delete-db-snapshot --db-snapshot-identifier $snapId
pwsh -File deploy\check-aws-leftovers.ps1
aws rds describe-db-snapshots --db-instance-identifier hontomo-db --snapshot-type manual `
  --query "DBSnapshots[].DBSnapshotIdentifier" --output text
```

## 4. 本番の確認（PC）

**時間のかかるものを先に仕込みます**：①画像を1枚投稿し、画面を再読み込みして、画像の URL をメモ帳に控える（人に見せない）②**控えた時刻**を書く（URL の期限は、そこから約60分）。

まず、住所を変数に入れておきます。

```powershell
$url = terraform -chdir=terraform output -raw cloudfront_url
$domain = $url -replace '^https://', ''
$alb = terraform -chdir=terraform output -raw alb_dns_name
```

| # | すること | 成功 |
|---|---|---|
| 1 | 正常なタスクの数：`aws elbv2 describe-target-health --target-group-arn (terraform -chdir=terraform output -raw target_group_arn) --query "TargetHealthDescriptions[].TargetHealth.State" --output text` | `healthy`（ALB が `/up` を見ている） |
| 2 | `pwsh -File deploy\check-production.ps1` | `CHECK` の行が全部 `OK`（TLS・照合順序・接続の数・S3 の大きさ違い・種類違い・期限切れ・ないファイル・5つの置き場） |
| 3 | `curl.exe -sI "http://$domain/api/auth/csrf"` | 301 で `https://` へ |
| 4 | API をキャッシュしない（下の「API のキャッシュ」） | どちらも `x-cache: Miss from cloudfront`。`age` がない |
| 5 | `"$url/up"` を開く | 画面の HTML が出る（ALB の `/up` には届かない） |
| 6 | `curl.exe -m 15 -sI "http://$alb/api/auth/csrf"`（ALB を直接開く） | **時間切れ**（セキュリティグループが先に断るので、403 までも届かない）。すぐあとの `$LASTEXITCODE` が **28**。ほかの数字（6 は名前が引けない）は、何も出なくても合格にしない |
| 7 | 新規登録・ログイン・更新・ログアウト | できる。Cookie に `Secure`（＝送り元の確かめも通っている） |
| 8 | `/users/（名前）` を直接開く・再読み込み、`/assets/nope.js` | 前の2つは画面が出る。最後は 403 |
| 9 | 投稿・画像・記事・下書き・本棚の表紙・アイコン・イベント・グループ | できる。F12 のコンソールに CSP の違反がない |
| 10 | `check-100mb.mp4`（約 100MB）を投稿 | 60秒以内に終わる。時間を書く（2027-01-01 は、ブラウザ全体で10秒ちょっと、ログの `POST /api/posts` は約3.1秒） |
| 11 | 10 の最中に、別のアカウントで画像を選ぶ | 止まらない。待ちすぎなら「混み合っています」の案内になる |
| 12 | ログの接続元（8章 のコマンド） | `[自分の公開 IP]` が付く。IPv6 のことがある。CloudFront の住所ではない。**IP は報告に書かず「同じだった」とだけ書く** |
| 13 | ログのエラー（下の「ログのエラー」） | 終了コードが 0、行数が 0 でない、最後の行で何も出ない |
| 14 | メモリーの**最大**（下） | 85% 未満 |
| 15 | 控えた画像の URL を、**約55分後**と**65分後**の2回、新しいシークレットウィンドウで開く | 55分後は**まだ開ける**、65分後は断られる（403 か 400。画面に出る `Code` も書く）。55分後にもう断られたら、タスクの鍵の期限で早く切れている（画像が出ないだけで、再読み込みで直る。記録する） |
| 16 | `aws cloudwatch describe-alarms --alarm-name-prefix hontomo- --query "MetricAlarms[].[AlarmName,StateValue]" --output table` | A1〜A5 が `OK`（A2 は作った直後に一度鳴ることがある。2027-01-01 は約2分で戻った） |
| 17 | `pwsh -File deploy\check-aws-leftovers.ps1` | 今は「残っている」がたくさん出る（**見回り係が本当に見つけられることの証明**）。Elastic IP の2件は ALB が使っているもので、`destroy` で一緒に消える |

メモリー（CPU は `MemoryUtilization` を `CPUUtilization` に変える）：

```powershell
$t = (Get-Date).ToUniversalTime()
aws cloudwatch get-metric-statistics --namespace AWS/ECS --metric-name MemoryUtilization `
  --dimensions Name=ClusterName,Value=hontomo-cluster Name=ServiceName,Value=hontomo-api `
  --start-time $t.AddHours(-2).ToString('yyyy-MM-ddTHH:mm:ssZ') --end-time $t.ToString('yyyy-MM-ddTHH:mm:ssZ') --period 60 --statistics Maximum `
  --query "max_by(Datapoints,&Maximum).[Timestamp,Maximum]" --output text
```

API のキャッシュ（2回流す。要る行だけを出すのは、`Set-Cookie` の中身を画面に出さないため）：

```powershell
curl.exe -s -o NUL -D - "$url/api/auth/csrf" | Select-String '^HTTP/|^x-cache:|^age:'
```

ログのエラー：

```powershell
$log = aws logs tail /hontomo/app --since 2h
$LASTEXITCODE; $log.Count
$log | Select-String 'Error|FATAL' | Where-Object Line -notmatch 'rescue_from handled (ApiError|ActiveRecord::RecordInvalid) '
```

- 除いているのは、ログインの失敗や入力の誤りなど、想定どおりに断ったときの行だけ。**`rescue_from handled` を全部除いてはいけない**（本物の不具合〈500〉も、この形で出る）
- 出た行があれば、クラスの名前を読む。`ActiveRecord::RecordNotFound`（404）のように、断るのが正しいものもある

**`WAIT_SECONDS`（5秒）の見直し**（2027-01-01 は 11 を試していないので、5秒のまま）：動画1本の処理の時間を書き残します。10 が60秒に近い、11 で何度も断られる、のどちらかなら、その場で直さず別のイシューにします。

見られないもの：`tmp/` が1日で消えるところと、午前3時の片付けの仕事（当日中に消すため）。仕組みが動いていることは、2 の `solid-queue` で見ます。

## 5. iPhone（Safari）での確認

**サーバーが受け付ける動画は MP4（H.264）だけ**です。iPhone で撮ったままの動画（多くは MOV や HEVC）は、断られるのが正しいことがあります。

| # | すること | 成功 |
|---|---|---|
| 1 | 用意した `check-short.mp4` を「ファイル」から選ぶ → 送る → 投稿 → 再生・早送り・全画面 | できる |
| 2 | iPhone で撮ったままの動画を選ぶ | 投稿できる、**または**「MP4 の動画を選んでください」と出る。どちらだったかを書く。固まる・違う文言なら不具合 |
| 3 | 動画を入れ替える・外す・送っている途中でやめる | 前の動画が残らない |
| 4 | `check-too-long.mp4`（150秒）・`check-too-big.mp4`（100MB 超え） | 画面の案内が出て断られる |
| 5 | 動画のあるタイムラインと投稿の画面 | ボタンがはみ出さない。横に動かない |
| 6 | 日本語を変換している途中で、キーボードの確定（Enter）を押す | 送信されない。確定のあとの Enter は送信される |
| 7 | パスワードをわざと違えてログイン（**10回未満**。15分に10回で止まる） | 画面設計書のとおりの文言 |
| 8 | 縦向きに撮った写真を、投稿・アイコン・表紙に使う | 横倒しにならない |
| 9 | 出す場所がグループから「自分のタイムライン」に戻ったあとの確認で、「投稿する」をすばやく2回押す | 約0.4秒は押せず、うっかり投稿されない。そのあとは普通に押せる。**遅く感じないか**も書く |
| 10 | 画面の読み上げ（VoiceOver）で、動画のある投稿を1つ読む | 動画の操作にたどり着ける |

9 の出し方：グループを出す場所にして投稿を書きかけたまま、別の端末でそのグループを抜ける → 「投稿する」を押す（[画面設計書](screen-design.md) 5.17 の 6）。

試験用のアカウントは、本物のメールアドレスや、ほかで使っているパスワードを使いません。

## 6. 消す（確かめたら、その日のうちに）

1. 要るもの（測った値・画面の写し・ログの要点）を先に控える。**ログも投稿も画像も、全部消える**
2. 調べるためのタスクが残っていないか確かめる

```powershell
aws ecs list-tasks --cluster hontomo-cluster --query "length(taskArns)"
```

- こうなれば成功：`1`（サービスの分だけ）。違ったら、2〜3分待つ

3. 消す

```powershell
terraform -chdir=terraform plan -destroy -input=false "-out=destroy.tfplan"
```

- こうなれば成功：`Plan: 0 to add, 0 to change, 65 to destroy.`（メールを書いたときは 66）。違ったら、何が残るのかを読んでから進む

```powershell
terraform -chdir=terraform apply destroy.tfplan
terraform -chdir=terraform state list
pwsh -File deploy\check-aws-leftovers.ps1
```

- こうなれば成功：`state list` に何も出ず、見回りが全部「なし」。2027-01-01 は5分33秒。S3 と ECR は中身ごと消える設定なので、先に空にしなくてよい
- 違ったら：8章
- **手動スナップショットを取っていた場合（3.1）**：`terraform destroy` では手動スナップショットは消えないため、控えておいたほんとも用の識別子を指定して `aws rds delete-db-snapshot --db-snapshot-identifier <識別子>` で削除し、`pwsh -File deploy\check-aws-leftovers.ps1` または元 DB（`hontomo-db`）・識別子を絞った `aws rds describe-db-snapshots` でほんとも用スナップショットの残存0件を確かめる（他アプリの手動スナップショットを混同・誤削除しない。撤収後も保管する例外を設ける場合はオーナー確認）

### 消し忘れゼロの確認

- [ ] `state list` が空
- [ ] `check-aws-leftovers.ps1` が全部「なし」で、「調べられなかった」もない（RDS の自動の写しは、直後だけ見えることがある。2027-01-01 は約2分で消えた。数分後にもう一度。3.1 で手動スナップショットを取っていた場合も、ここで「RDS の写し（手動と自動）」が「なし」であることを確認）
- [ ] AWS の画面でも、シドニーの ECS・RDS・ロードバランサー・S3 と、CloudFront を目で見る
- [ ] 消し終わった時刻を書き、動いていた時間 × 0.136 USD を計算する
- [ ] **翌日と3日後**に請求の画面を見て、増え続けていない（反映は遅れる）
- [ ] 全部終わってから、控えや動画を消す

```powershell
Remove-Item terraform\image.auto.tfvars, terraform\*.tfplan -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:TEMP 'hontomo-check') -Recurse -Force -ErrorAction SilentlyContinue
```

## 7. 20 USD を超えないための決まり

- 作るのは「今日中に消せる日」だけ。1回の目安は **8時間まで（約 1.1 USD）**
- 途中で出かける・眠る・分からなくなったら、**直そうとせず、まず消す**。何度でも作り直せる
- 予算のメールは作らない決まりなので、20 USD に近づいても知らせは来ない。頼れるのは、決めた時刻と見回りだけ
- 段階1 だけでも1時間に約 0.07 USD かかる。「サーバーを載せていないから無料」ではない
- **段階1 の前に `image.auto.tfvars` が残っていたら消す**。残っていると、まだないイメージでサーバーを作ろうとして失敗する（`plan` が 65（メールを書いたときは 66）になるので気づける）

## 8. 困ったとき・戻し方

ログを見る（`/hontomo/app` は PowerShell で打つ。Git Bash だと場所の名前に変えられてしまう）：

```powershell
aws logs tail /hontomo/app --since 15m
```

| こうなった | すること |
|---|---|
| `explicit deny in a service control policy` | リージョンがシドニーか確かめる。権限を足しても直らない |
| 段階1 が途中で止まった | 原因を読み、もう一度 `plan` から。作れた分は state に残っている。分からなければ `destroy` |
| 段階2 が終わらない・タスクが止まる | まずログ。`certificate verify failed` は証明書・住所、`Access denied` はパスワード、`S3_BUCKET`・`HONTOMO_JWT_SECRET` は環境変数。ログが空なら `aws ecs describe-services --cluster hontomo-cluster --services hontomo-api --query "services[0].events[:5].message"` |
| `Access denied for user` | RDS と Parameter Store のパスワードがずれた。**はじめての公開なら、消して作り直すのがいちばん確実**。消せないデータがあるときは、`terraform/rds.tf` の `db_password_version` を1つ増やす PR → `apply` → `aws ecs update-service --cluster hontomo-cluster --service hontomo-api --force-new-deployment` |
| 新しい版でおかしくなった | `image.auto.tfvars` を、控えておいた前の digest に戻して `plan` → `apply`。**DB の形は戻らない**（migration を伴う更新前に取った手動スナップショット〈3.1〉から戻すか、前のアプリでも動く形にするかを別に判断する）。PR #88 より前の版には絶対に戻さない（承認制のグループの投稿が全員に見える） |
| 画面がおかしくなった | 直前の変更を取り消す PR をマージして、もう一度 `deploy-frontend.ps1` |
| 画面が真っ白 | F12 のコンソール。CSP の違反か、`.js` の種類か。キャッシュなら1〜2分待つ |
| 動画が 504 | 60秒を超えた。投稿は**できていることがある**ので、先にタイムラインを見る |
| `check-production.ps1` が `NG` | `NG` の行の名前（`db-…`・`s3-…`・`solid-queue`）を控えて、ログを見る。タスクが残っていないか `aws ecs list-tasks --cluster hontomo-cluster` |
| `destroy` が途中で止まった | もう一度 `plan -destroy` → `apply`。何度やっても同じなら、見回りで残りを調べ、名前を確かめてから AWS の画面で消す |
| state をなくした | `apply` し直さない（二重に作られる）。見回りで出た `hontomo` のものを、AWS の画面で1つずつ消す |

**人に見せない・貼らない**：`plan` の出力（アカウント ID）、`terraform show -json`・`elbv2 describe-rules`・`cloudfront get-distribution-config` の出力（CloudFront の合言葉が出る）、期限付きの URL、クレジットの残り。
