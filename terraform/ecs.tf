# ECS Fargate（docs/infrastructure.md 4章）。Rails のコンテナを 1 つ動かす。
#
# 2 段階で作る：
#   段階1：image_digest が空のうちは、クラスターとログの置き場までを作る（タスク定義とサービスは作らない）。
#          ECR にイメージを置く前にサービスを作ると、起動に失敗し続けるため
#   段階2：ECR にイメージを置き、image_digest を指定して plan → apply すると、タスク定義とサービスができる

locals {
  deploy_service = var.image_digest != ""
}

resource "aws_ecs_cluster" "main" {
  name = "${var.project_name}-cluster"

  # Container Insights は有料のメトリクスが増えるので使わない
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}

# Rails の標準出力のログ。14 日で消える
resource "aws_cloudwatch_log_group" "app" {
  name              = "/${var.project_name}/app"
  retention_in_days = 14
}

resource "aws_ecs_task_definition" "api" {
  count = local.deploy_service ? 1 : 0

  family                   = "${var.project_name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = tostring(var.task_cpu)
  memory                   = tostring(var.task_memory)
  execution_role_arn       = aws_iam_role.task_execution.arn
  task_role_arn            = aws_iam_role.task.arn

  # パソコン（Docker）と同じ x86_64。イメージも linux/amd64 で作る
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  # command・entryPoint は書かない。Dockerfile の ./bin/rails server が最後に並ぶときだけ、
  # 起動時に db:prepare が流れる（bin/docker-entrypoint）
  container_definitions = jsonencode([
    {
      name      = "api"
      image     = "${aws_ecr_repository.api.repository_url}@${var.image_digest}"
      essential = true

      portMappings = [{ containerPort = 3000, protocol = "tcp" }]

      # 秘密ではない設定。S3_ENDPOINT・S3_PUBLIC_ENDPOINT・RAILS_MAX_THREADS・AWS の鍵は書かない
      # （S3_ENDPOINT があると開発用のダミーの鍵を使う。RAILS_MAX_THREADS は DB の接続の数も減らす。
      #   S3 の鍵はタスクロールから自動で渡る）
      environment = [
        { name = "DB_HOST", value = aws_db_instance.main.address },
        { name = "S3_BUCKET", value = aws_s3_bucket.media.bucket },
        { name = "AWS_REGION", value = var.region },
        # 決まった時刻の仕事（Solid Queue）を Puma の中で動かす
        { name = "SOLID_QUEUE_IN_PUMA", value = "1" },
        # CloudFront-Viewer-Address から接続元を取る（CloudFront の後ろだけ。alb.tf の合言葉とセット）
        { name = "TRUST_CLOUDFRONT", value = "1" },
        { name = "RAILS_LOG_LEVEL", value = var.rails_log_level },
      ]

      # 秘密の値は、タスクを起動するとき ECS が Parameter Store から読んで環境変数に入れる
      secrets = [
        { name = "HONTOMO_DATABASE_PASSWORD", valueFrom = aws_ssm_parameter.db_password.arn },
        { name = "HONTOMO_JWT_SECRET", valueFrom = aws_ssm_parameter.jwt_secret.arn },
        { name = "SECRET_KEY_BASE", valueFrom = aws_ssm_parameter.secret_key_base.arn },
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.app.name
          "awslogs-region"        = var.region
          "awslogs-stream-prefix" = "api"
        }
      }

      # 止めるとき、処理中のリクエストを待つ秒数（CloudFront が返事を待つ 60 秒に合わせる）
      stopTimeout = 60
    }
  ])
}

resource "aws_ecs_service" "api" {
  count = local.deploy_service ? 1 : 0

  name            = "${var.project_name}-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api[0].arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = true # NAT Gateway を使わないので、外への通信はパブリック IP で行う
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3000
  }

  # はじめての起動は DB を 3 つ作るので時間がかかる。その間はヘルスチェックの失敗を数えない
  health_check_grace_period_seconds = 180

  # 新しいタスクが起動に失敗し続けたら、前の版へ自動で戻す
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  # 入れ替えの間は、新旧のタスクが同時に動く（止まらないようにするため）
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  wait_for_steady_state = true

  # リスナーのルール（ターゲットグループが ALB につながる）と、ロールの権限ができてからサービスを作る
  depends_on = [
    aws_lb_listener_rule.from_cloudfront,
    aws_iam_role_policy.task_execution_ssm,
    aws_iam_role_policy_attachment.task_execution_managed,
    aws_iam_role_policy.task_media,
  ]
}
