# セキュリティグループ（docs/infrastructure.md 6.1）。入口を最小にする。SSH（22番）はどこにも開けない。
# ルールは 1 つずつ別のリソースで書く（グループの中に書くと、あとからの変更で作り直しになりやすいため）。
# AWS に送る description は英数字だけ（日本語は受け付けられない）

# CloudFront から ALB へ来る通信の送り元の一覧（AWS が管理している）
data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

# --- ALB ---------------------------------------------------------------

resource "aws_security_group" "alb" {
  name        = "${var.project_name}-alb"
  description = "ALB: from CloudFront only"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${var.project_name}-alb" }
}

# ALB には CloudFront からだけ入れる（80 番。CloudFront → ALB は HTTP。独自ドメインがなく、ALB に証明書を付けないため）。
# 一覧にはほかの人の CloudFront も含まれるので、合言葉のヘッダー（alb.tf）でも確かめる
resource "aws_vpc_security_group_ingress_rule" "alb_from_cloudfront" {
  security_group_id = aws_security_group.alb.id
  description       = "HTTP from CloudFront"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront.id
}

resource "aws_vpc_security_group_egress_rule" "alb_to_app" {
  security_group_id            = aws_security_group.alb.id
  description                  = "To Rails tasks"
  ip_protocol                  = "tcp"
  from_port                    = 3000
  to_port                      = 3000
  referenced_security_group_id = aws_security_group.app.id
}

# --- ECS のタスク（Rails） ----------------------------------------------

resource "aws_security_group" "app" {
  name        = "${var.project_name}-app"
  description = "Fargate tasks: from ALB only"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${var.project_name}-app" }
}

# タスクにはパブリック IP があるが、3000 番には ALB からしか入れない
resource "aws_vpc_security_group_ingress_rule" "app_from_alb" {
  security_group_id            = aws_security_group.app.id
  description                  = "3000 from ALB"
  ip_protocol                  = "tcp"
  from_port                    = 3000
  to_port                      = 3000
  referenced_security_group_id = aws_security_group.alb.id
}

# ECR（イメージ）・Parameter Store・CloudWatch Logs・S3・NDL サーチ（本の検索）は、443 番で出る
# （VPC エンドポイントは有料なので使わない）
resource "aws_vpc_security_group_egress_rule" "app_https" {
  security_group_id = aws_security_group.app.id
  description       = "HTTPS to AWS APIs and NDL Search"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "app_to_db" {
  security_group_id            = aws_security_group.app.id
  description                  = "MySQL to RDS"
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
  referenced_security_group_id = aws_security_group.db.id
}

# --- RDS -----------------------------------------------------------------

# 出る通信のルールは作らない（RDS から自分でつなぎに行く先はない）
resource "aws_security_group" "db" {
  name        = "${var.project_name}-db"
  description = "RDS: from Fargate tasks only"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${var.project_name}-db" }
}

resource "aws_vpc_security_group_ingress_rule" "db_from_app" {
  security_group_id            = aws_security_group.db.id
  description                  = "MySQL from Fargate tasks"
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
  referenced_security_group_id = aws_security_group.app.id
}
