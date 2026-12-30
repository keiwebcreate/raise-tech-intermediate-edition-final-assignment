# ALB（docs/infrastructure.md 4章・6.1）。CloudFront から来た通信を、ECS のタスク（Rails の 3000 番）へ渡す

resource "aws_lb" "main" {
  name               = "${var.project_name}-alb"
  load_balancer_type = "application"
  internal           = false
  security_groups    = [aws_security_group.alb.id]
  subnets            = aws_subnet.public[*].id

  # 不正な形のヘッダーはタスクに渡さず捨てる
  drop_invalid_header_fields = true
  enable_deletion_protection = false

  # Rails の Puma の keep-alive（65 秒）より短く保つ。長くすると、Puma が先に切った接続を
  # ALB が使い回して、ときどき 502 になる
  idle_timeout = 60

  tags = { Name = "${var.project_name}-alb" }
}

# CloudFront を通ったことを示す合言葉（cloudfront.tf が X-Origin-Verify ヘッダーに付ける）。
# CloudFront の設定に書く必要があるので、state には残る（state は Git に入れない）
resource "random_password" "origin_secret" {
  length  = 40
  special = false
}

resource "aws_lb_target_group" "api" {
  name        = "${var.project_name}-api"
  port        = 3000
  protocol    = "HTTP"
  target_type = "ip" # Fargate（awsvpc）はタスクのプライベート IP へ送る
  vpc_id      = aws_vpc.main.id

  # タスクを入れ替えるとき、処理中の通信を待つ時間。CloudFront が返事を待つ 60 秒に合わせる
  deregistration_delay = 60

  # Rails の /up（起動できていれば 200）。ALB が直接タスクへ確かめるので、合言葉は要らない
  health_check {
    path                = "/up"
    port                = "traffic-port"
    protocol            = "HTTP"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  tags = { Name = "${var.project_name}-api" }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  # 合言葉がない通信（ALB の住所を直接開いた・CloudFront を通らない）は、固定の 403 で断る
  default_action {
    type = "fixed-response"

    fixed_response {
      content_type = "text/plain"
      message_body = "Forbidden"
      status_code  = "403"
    }
  }
}

resource "aws_lb_listener_rule" "from_cloudfront" {
  listener_arn = aws_lb_listener.http.arn
  priority     = 1

  condition {
    http_header {
      http_header_name = "X-Origin-Verify"
      values           = [random_password.origin_secret.result]
    }
  }

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}
