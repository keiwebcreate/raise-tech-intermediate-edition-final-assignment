# RDS MySQL 8.4（docs/infrastructure.md 7章）。インターネットからは見えず、Fargate のタスクからだけつながる

locals {
  # Rails の database.yml の本番のユーザー名と同じ。DB を作る権限が要るので、マスターユーザーを使う
  db_username = "hontomo"

  # DB のパスワードの版の番号。RDS（ここ）と Parameter Store（ssm.tf）の両方がこの番号を使う。
  # パスワードは流すたびに変わるので、apply が途中で失敗してやり直すと、片方だけ新しい値になりうる。
  # Rails がパスワード違いで起動しないときは、この番号を 1 つ増やして apply し、新しいタスクを起動する
  db_password_version = 1
}

resource "aws_db_subnet_group" "main" {
  name       = "${var.project_name}-db-subnets"
  subnet_ids = aws_subnet.private[*].id

  tags = { Name = "${var.project_name}-db-subnets" }
}

resource "aws_db_parameter_group" "main" {
  name        = "${var.project_name}-db-mysql84"
  family      = "mysql8.4"
  description = "Hontomo MySQL 8.4: utf8mb4 binary collation and TLS required"

  parameter {
    name  = "character_set_server"
    value = "utf8mb4"
  }

  # MySQL の初期の ai_ci は「は＝ば」「あ＝ア」になるので使わない（docs/database-design.md 1章）
  parameter {
    name  = "collation_server"
    value = "utf8mb4_0900_bin"
  }

  # 暗号化しない接続を断る。Rails 側も TLS の設定が要る（docs/infrastructure.md 7.3）
  parameter {
    name  = "require_secure_transport"
    value = "1"
  }

  tags = { Name = "${var.project_name}-db-mysql84" }
}

# DB のパスワード。ephemeral（その場限りの値）なので state に書かれない。
# ssm.tf の HONTOMO_DATABASE_PASSWORD にも、同じ実行の中で同じ値を渡す
ephemeral "random_password" "db" {
  length  = 32
  special = false # 英数字だけ
}

resource "aws_db_instance" "main" {
  identifier     = "${var.project_name}-db"
  engine         = "mysql"
  engine_version = "8.4.13" # 手元の MySQL と同じ版に固定する
  instance_class = var.db_instance_class

  # 勝手に版が上がると、固定した版と食い違うので、自動では上げない
  auto_minor_version_upgrade = false

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  # db_name は書かない。DB は 3 つとも、起動時の db:prepare が database.yml の照合順序で作る
  username = local.db_username

  # write only（書き込むだけの項目）。AWS に送るだけで、state に書かれない
  password_wo         = ephemeral.random_password.db.result
  password_wo_version = local.db_password_version

  parameter_group_name   = aws_db_parameter_group.main.name
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  availability_zone      = local.azs[0]
  multi_az               = false
  publicly_accessible    = false

  backup_retention_period = 7
  copy_tags_to_snapshot   = true

  # 使うときだけ作り、終わったら destroy する。最後の写しは残さない（ユーザーの決定）
  skip_final_snapshot      = true
  delete_automated_backups = true
  deletion_protection      = false

  apply_immediately = true

  tags = { Name = "${var.project_name}-db" }
}
