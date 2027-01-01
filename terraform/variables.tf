# 変数（docs/infrastructure.md）。値を変えたいときは terraform.tfvars に書く（Git には入れない）

variable "project_name" {
  description = "名前の頭に付ける言葉。作るものの名前と札（Project）に使う"
  type        = string
  default     = "hontomo"
}

variable "region" {
  description = "AWS のリージョン。組織の決まりで東京は断られるので、シドニーだけ許す（CloudFront は全世界で、リージョンを選ばない）"
  type        = string
  default     = "ap-southeast-2"

  validation {
    condition     = var.region == "ap-southeast-2"
    error_message = "リージョンは ap-southeast-2（シドニー）だけです。東京は組織の決まりで使えません。"
  }
}

variable "alert_email" {
  description = "アラームの知らせを送るメールアドレス。空ならメールを送らない（使うときだけ terraform.tfvars に書く。Git には入れない）"
  type        = string
  default     = ""
  sensitive   = true # plan の表示やログに出さない

  validation {
    condition     = var.alert_email == "" || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email は空か、メールアドレスの形にしてください。"
  }
}

variable "create_budget" {
  description = "月の予算（AWS Budgets）のメールを作るか。アカウントに 0.01 USD の知らせがすでにあるので、既定では作らない。true にするときは alert_email も要る"
  type        = bool
  default     = false

  # 送り先がないまま予算を作ろうとすると、apply の途中で AWS に断られかねないので、先に止める
  validation {
    condition     = !var.create_budget || var.alert_email != ""
    error_message = "create_budget を true にするときは、alert_email も書いてください。"
  }
}

variable "image_digest" {
  description = "ECS で動かすサーバーのイメージの digest（sha256:...）。空のうちは、ECS のタスク定義とサービスを作らない（段階1）"
  type        = string
  default     = ""

  validation {
    condition     = var.image_digest == "" || can(regex("^sha256:[0-9a-f]{64}$", var.image_digest))
    error_message = "image_digest は空か、sha256:（小文字の16進数 64 文字）の形にしてください。"
  }
}

variable "task_cpu" {
  description = "Fargate のタスクの CPU（1024 = 1 vCPU）"
  type        = number
  default     = 1024
}

variable "task_memory" {
  description = "Fargate のタスクのメモリー（MiB）"
  type        = number
  default     = 2048
}

variable "db_instance_class" {
  description = "RDS の大きさ"
  type        = string
  default     = "db.t4g.micro"
}

variable "rails_log_level" {
  description = "Rails のログの細かさ。debug は本番で出さない（SQL の値などがログに残るため）"
  type        = string
  default     = "info"

  validation {
    condition     = contains(["info", "warn", "error"], var.rails_log_level)
    error_message = "rails_log_level は info・warn・error のどれかにしてください。"
  }
}
