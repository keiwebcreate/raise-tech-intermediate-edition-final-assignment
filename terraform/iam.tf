# IAM ロール（docs/infrastructure.md 6.2）。ECS の 2 つのロールを分ける：
#   タスク実行ロール：ECS 自身が使う（イメージを ECR から取る・ログを送る・Parameter Store の値を環境変数に入れる）
#   タスクロール：アプリ（Rails）が使う（画像・動画用 S3 の操作だけ。画面用の S3 には触れない）

data "aws_caller_identity" "current" {}

data "aws_iam_policy_document" "ecs_tasks_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }

    # このアカウントの ECS からだけ引き受けられる（ほかのアカウントに使われないように）
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

# --- タスク実行ロール -----------------------------------------------------

resource "aws_iam_role" "task_execution" {
  name               = "${var.project_name}-task-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

# ECR から取る・CloudWatch Logs へ送る、の標準の権限
resource "aws_iam_role_policy_attachment" "task_execution_managed" {
  role       = aws_iam_role.task_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# 3 つの秘密の値だけ読める
data "aws_iam_policy_document" "task_execution_ssm" {
  statement {
    actions = ["ssm:GetParameters"]
    resources = [
      aws_ssm_parameter.db_password.arn,
      aws_ssm_parameter.jwt_secret.arn,
      aws_ssm_parameter.secret_key_base.arn,
    ]
  }
}

resource "aws_iam_role_policy" "task_execution_ssm" {
  name   = "read-parameters"
  role   = aws_iam_role.task_execution.id
  policy = data.aws_iam_policy_document.task_execution_ssm.json
}

# --- タスクロール ---------------------------------------------------------

resource "aws_iam_role" "task" {
  name               = "${var.project_name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

# 画像・動画用バケットだけ。キーの頭は次の 6 つ：
#   tmp/（一時置き場）・posts/（投稿）・articles/（記事）・drafts/（記事の下書き）・icons/（アイコン）・covers/（本の表紙）
# 頭で絞ると、置き場を足したときに本番だけ壊れる。このバケットには画像・動画しかないので /* にする。
# 操作は、置く・写す（元の GetObject と先の PutObject）・消す・あるかを見る・期限付き URL の署名。
# ListBucket がないと、ないファイルが「ない」ではなく「権限がない」になる（頭で絞る条件は付けない）
data "aws_iam_policy_document" "task_media" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.media.arn}/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.media.arn]
  }
}

resource "aws_iam_role_policy" "task_media" {
  name   = "media-bucket"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.task_media.json
}
