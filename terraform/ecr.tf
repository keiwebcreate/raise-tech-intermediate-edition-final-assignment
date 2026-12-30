# ECR（コンテナイメージの置き場。docs/infrastructure.md 3章）

resource "aws_ecr_repository" "api" {
  name = "${var.project_name}-api"

  # 同じタグで別の中身を上書きできないようにする（タスク定義は digest で指定する）
  image_tag_mutability = "IMMUTABLE"

  # destroy のときに、イメージが残っていても消せるようにする
  force_delete = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = { Name = "${var.project_name}-api" }
}

# 新しい 5 つだけ残す（古いイメージの保管料を増やさない）
resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the latest 5 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 5
      }
      action = { type = "expire" }
    }]
  })
}
