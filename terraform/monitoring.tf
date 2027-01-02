# 監視（docs/infrastructure.md 3.1）。大事な所だけ、CloudWatch アラーム → SNS → メール
# Rails のログは JSON ではなく重要度の文字も出ないので、ログを数えるアラームは作らない

resource "aws_sns_topic" "alerts" {
  name = "${var.project_name}-alerts"
}

# メールアドレス（alert_email）を書いたときだけ作る。なければ、アラームは AWS の画面で見るだけになる。
# 作ったあとに届く確認のメールのリンクを押すまで、知らせは届かない
resource "aws_sns_topic_subscription" "email" {
  count = var.alert_email != "" ? 1 : 0

  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# A1：サーバーのエラー（5xx）が 5 分で 5 回以上（ALB が返した分＋Rails が返した分）
resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  alarm_name          = "${var.project_name}-A1-alb-5xx"
  alarm_description   = "5xx errors: 5 or more in 5 minutes"
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 5
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  # エラーがない間はデータが出ないので、0 として足し合わせる
  metric_query {
    id          = "total"
    expression  = "FILL(target, 0) + FILL(elb, 0)"
    label       = "5xx total"
    return_data = true
  }

  metric_query {
    id = "target"

    metric {
      namespace   = "AWS/ApplicationELB"
      metric_name = "HTTPCode_Target_5XX_Count"
      period      = 300
      stat        = "Sum"
      dimensions  = { LoadBalancer = aws_lb.main.arn_suffix }
    }
  }

  metric_query {
    id = "elb"

    metric {
      namespace   = "AWS/ApplicationELB"
      metric_name = "HTTPCode_ELB_5XX_Count"
      period      = 300
      stat        = "Sum"
      dimensions  = { LoadBalancer = aws_lb.main.arn_suffix }
    }
  }
}

# A2：正常なタスクが 0 の状態が 5 分続く。いつも 1 タスクなので、タスクの数の見張りと同じ意味になる
# （タスクの数そのものは有料の機能が要る）。タスクがないとき（段階1）に鳴り続けないよう、サービスと同じ条件で作る。
# タスクが 0 になると ALB はデータ自体を出さなくなり、treat_missing_data = "breaching" だけでは鳴らないので、
# FILL で「データなし」を 0 として数える
resource "aws_cloudwatch_metric_alarm" "no_healthy_task" {
  count = local.deploy_service ? 1 : 0

  alarm_name          = "${var.project_name}-A2-no-healthy-task"
  alarm_description   = "No healthy task for 5 minutes"
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  evaluation_periods  = 5
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  metric_query {
    id          = "healthy"
    expression  = "FILL(raw, 0)"
    label       = "healthy hosts"
    return_data = true
  }

  metric_query {
    id = "raw"

    metric {
      namespace   = "AWS/ApplicationELB"
      metric_name = "HealthyHostCount"
      period      = 60
      stat        = "Minimum"
      dimensions = {
        LoadBalancer = aws_lb.main.arn_suffix
        TargetGroup  = aws_lb_target_group.api.arn_suffix
      }
    }
  }

  # はじめての起動の途中に鳴らないよう、サービスが落ち着いてから作る
  depends_on = [aws_ecs_service.api]
}

# A3：RDS の空き容量が 2GB 未満
resource "aws_cloudwatch_metric_alarm" "rds_free_storage" {
  alarm_name          = "${var.project_name}-A3-rds-free-storage"
  alarm_description   = "RDS free storage under 2 GiB"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 2147483648
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.main.identifier
  }
}

# A4：RDS の CPU が 80% 以上の状態が 15 分続く
resource "aws_cloudwatch_metric_alarm" "rds_cpu" {
  alarm_name          = "${var.project_name}-A4-rds-cpu"
  alarm_description   = "RDS CPU 80 percent or more for 15 minutes"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 80
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.main.identifier
  }
}

# A5：Fargate のメモリーが 85% 以上の状態が 5 分続く（画像・動画の処理でメモリー不足になるのを心配して見る）
resource "aws_cloudwatch_metric_alarm" "task_memory" {
  count = local.deploy_service ? 1 : 0

  alarm_name          = "${var.project_name}-A5-task-memory"
  alarm_description   = "Task memory 85 percent or more for 5 minutes"
  namespace           = "AWS/ECS"
  metric_name         = "MemoryUtilization"
  statistic           = "Average"
  period              = 60
  evaluation_periods  = 5
  threshold           = 85
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]

  dimensions = {
    ClusterName = aws_ecs_cluster.main.name
    ServiceName = aws_ecs_service.api[0].name
  }
}

# 月の予算。アカウントに 0.01 USD の知らせがすでにあるので、既定では作らない（create_budget = true のときだけ）
resource "aws_budgets_budget" "monthly" {
  count = var.create_budget ? 1 : 0

  name         = "${var.project_name}-monthly"
  budget_type  = "COST"
  limit_amount = "20"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # 初期はクレジットを引いたあとの額になり、クレジットで払っている間は 0 に近くて鳴らないので、含めない
  cost_types {
    include_credit = false
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 50
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }
}
