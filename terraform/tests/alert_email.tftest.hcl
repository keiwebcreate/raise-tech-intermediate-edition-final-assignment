# alert_email（アラームの知らせ先）がなくても作れて、書けば今までどおり届くことを確かめる。
# にせの AWS で試すので、AWS にはつながず、何も作らない。
#   terraform -chdir=terraform test
# terraform.tfvars があると、その値も読まれる。1つめは、ファイルがないときだけ成功する。

mock_provider "aws" {
  # 権限の文書は JSON でないと断られるので、空の JSON を返す
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
}

# 1. 何も書かないとき（初期の値を確かめるので、ここだけ変数を書かない）
run "default_creates_no_subscription" {
  command = plan

  assert {
    condition     = length(aws_sns_topic_subscription.email) == 0
    error_message = "alert_email を書かないときは、メールの登録を作らない（terraform.tfvars があると失敗する）"
  }

  assert {
    condition     = aws_sns_topic.alerts.name == "hontomo-alerts"
    error_message = "メールがなくても、知らせの通り道（トピック）は作る"
  }

  assert {
    condition     = length(aws_budgets_budget.monthly) == 0
    error_message = "予算は、初めは作らない"
  }
}

# 2. メールアドレスを書いたとき
run "email_creates_subscription" {
  command = plan

  variables {
    alert_email   = "alerts@example.com"
    create_budget = false
  }

  assert {
    condition     = length(aws_sns_topic_subscription.email) == 1
    error_message = "メールの登録を1つ作る"
  }

  assert {
    condition     = nonsensitive(aws_sns_topic_subscription.email[0].endpoint) == "alerts@example.com"
    error_message = "書いたメールアドレスに送る"
  }
}

# 3. メールアドレスの形でないとき
run "invalid_email_is_rejected" {
  command = plan

  variables {
    alert_email   = "not-an-email"
    create_budget = false
  }

  expect_failures = [var.alert_email]
}

# 4. 予算のメールを作るのに、送り先がないとき
run "budget_without_email_is_rejected" {
  command = plan

  variables {
    alert_email   = ""
    create_budget = true
  }

  expect_failures = [var.create_budget]
}

# 5. 予算のメールと、送り先があるとき
run "budget_with_email_is_created" {
  command = plan

  variables {
    alert_email   = "alerts@example.com"
    create_budget = true
  }

  assert {
    condition     = length(aws_budgets_budget.monthly) == 1
    error_message = "予算を1つ作る"
  }
}
