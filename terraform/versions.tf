# Terraform と、AWS を操作する部品（プロバイダー）の設定

terraform {
  # write only（書き込むだけの項目）と ephemeral（その場限りの値）は 1.11 以降。PC の版（1.17）に合わせる
  required_version = ">= 1.17"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    # ばらばらの文字列を作る部品（DB のパスワード・JWT の鍵・CloudFront の合言葉）
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }

  # state（何を作ったかの記録）は、このフォルダの terraform.tfstate に置く。
  # 合言葉などが残るので Git には入れない（.gitignore）。
  # apply は必ず本体のフォルダから流す（作業用のフォルダで流すと、記録がそこにだけ残り、消せなくなる）
}

provider "aws" {
  region = var.region

  # 作るものすべてに付ける札。コンソールや請求で、このアプリのものと見分けられる
  default_tags {
    tags = {
      Project   = var.project_name
      ManagedBy = "terraform"
    }
  }
}
