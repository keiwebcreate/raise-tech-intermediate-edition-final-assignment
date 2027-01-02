# 出力。deploy/ のデプロイスクリプトが terraform output -raw で読む。秘密の値は出さない

output "cloudfront_url" {
  description = "アプリの住所（ブラウザで開く）"
  value       = "https://${aws_cloudfront_distribution.main.domain_name}"
}

output "cloudfront_distribution_id" {
  description = "キャッシュを消す（create-invalidation）ときの配信の ID"
  value       = aws_cloudfront_distribution.main.id
}

output "web_bucket" {
  description = "画面用バケット（画面のビルドを置く先）"
  value       = aws_s3_bucket.web.id
}

output "media_bucket" {
  description = "画像・動画用バケット"
  value       = aws_s3_bucket.media.id
}

output "ecr_repository_url" {
  description = "サーバーのイメージの置き場"
  value       = aws_ecr_repository.api.repository_url
}

output "ecr_repository_name" {
  description = "ECR のリポジトリ名"
  value       = aws_ecr_repository.api.name
}

output "ecs_cluster_name" {
  description = "ECS のクラスター名"
  value       = aws_ecs_cluster.main.name
}

output "ecs_service_name" {
  description = "ECS のサービス名（段階1では空）"
  value       = local.deploy_service ? aws_ecs_service.api[0].name : ""
}

output "log_group_name" {
  description = "アプリのログの置き場（CloudWatch Logs）"
  value       = aws_cloudwatch_log_group.app.name
}

output "alb_dns_name" {
  description = "ALB の住所（直接開くとセキュリティグループで時間切れになることの確認用。docs/deployment.md 4章 #6）"
  value       = aws_lb.main.dns_name
}

output "target_group_arn" {
  description = "ALB の行き先（正常なタスクの数を調べる）"
  value       = aws_lb_target_group.api.arn
}
