# Parameter Store（docs/infrastructure.md 6.2）。ECS が、タスクを起動するときにここから読んで環境変数に入れる。
# 名前はアプリの環境変数と同じにする。暗号化には AWS が管理する鍵（aws/ssm）を使う。
# 値は write only（書き込むだけの項目）で渡すので、state にもログにも残らず、誰も値を知らない。
#
# 版の番号を増やすと、その値だけが新しくなる。DB のパスワードのやり直し（rds.tf の
# local.db_password_version）で JWT の鍵と SECRET_KEY_BASE まで変わらないように、番号を分けてある
# （この 2 つが変わると、全員がログインし直しになる）

locals {
  parameter_prefix = "/${var.project_name}/prod"

  jwt_secret_version      = 1
  secret_key_base_version = 1
}

resource "aws_ssm_parameter" "db_password" {
  name = "${local.parameter_prefix}/HONTOMO_DATABASE_PASSWORD"
  type = "SecureString"

  # rds.tf と同じ値・同じ版の番号
  value_wo         = ephemeral.random_password.db.result
  value_wo_version = local.db_password_version
}

# JWT の署名の鍵（Rails は 32 バイト以上がないと起動しない）
ephemeral "random_password" "jwt" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "jwt_secret" {
  name = "${local.parameter_prefix}/HONTOMO_JWT_SECRET"
  type = "SecureString"

  value_wo         = ephemeral.random_password.jwt.result
  value_wo_version = local.jwt_secret_version
}

# Rails が Cookie の暗号化・署名に使う鍵
ephemeral "random_password" "secret_key_base" {
  length  = 128
  special = false
}

resource "aws_ssm_parameter" "secret_key_base" {
  name = "${local.parameter_prefix}/SECRET_KEY_BASE"
  type = "SecureString"

  value_wo         = ephemeral.random_password.secret_key_base.result
  value_wo_version = local.secret_key_base_version
}
