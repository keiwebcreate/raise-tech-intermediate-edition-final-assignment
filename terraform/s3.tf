# S3（docs/infrastructure.md 6.2）。2 つのバケットを、どちらも公開しない：
#   web   ：画面（Vue のビルドの結果）。CloudFront（OAC）からだけ読める
#   media ：画像・動画。タスクロールと、期限付き URL からだけ使える

# --- 画面用 -----------------------------------------------------------------

resource "aws_s3_bucket" "web" {
  bucket_prefix = "${var.project_name}-web-"

  # destroy のときに、ファイルが残っていても消せるようにする
  force_destroy = true

  tags = { Name = "${var.project_name}-web" }
}

resource "aws_s3_bucket_public_access_block" "web" {
  bucket = aws_s3_bucket.web.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "web" {
  bucket = aws_s3_bucket.web.id

  rule {
    object_ownership = "BucketOwnerEnforced" # ACL を使わない
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "web" {
  bucket = aws_s3_bucket.web.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # SSE-S3
    }
  }
}

# バケットのポリシーは 1 つしか持てないので、CloudFront（OAC）の読み取りの許可も
# この文書にまとめる（別の aws_s3_bucket_policy を作らない）
data "aws_iam_policy_document" "web" {
  # このアプリの CloudFront からの読み取りだけを許す（ほかの人の CloudFront は SourceArn で断る）
  statement {
    sid       = "AllowCloudFrontRead"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.web.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.main.arn]
    }
  }

  # HTTPS 以外の通信は断る
  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.web.arn, "${aws_s3_bucket.web.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "web" {
  bucket = aws_s3_bucket.web.id
  policy = data.aws_iam_policy_document.web.json

  depends_on = [aws_s3_bucket_public_access_block.web]
}

# --- 画像・動画用 -----------------------------------------------------------

resource "aws_s3_bucket" "media" {
  bucket_prefix = "${var.project_name}-media-"

  # destroy のときに、画像・動画が残っていても消せるようにする
  force_destroy = true

  tags = { Name = "${var.project_name}-media" }
}

resource "aws_s3_bucket_public_access_block" "media" {
  bucket = aws_s3_bucket.media.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "media" {
  bucket = aws_s3_bucket.media.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

data "aws_iam_policy_document" "media" {
  # HTTPS 以外の通信は断る（期限付き URL も HTTPS）
  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.media.arn, "${aws_s3_bucket.media.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "media" {
  bucket = aws_s3_bucket.media.id
  policy = data.aws_iam_policy_document.media.json

  depends_on = [aws_s3_bucket_public_access_block.media]
}

# 動画は、ブラウザが期限付き URL で S3 へ直接送る（PUT）。そのため、画面の住所（CloudFront）からの
# PUT だけを許す。署名に入るヘッダーのうち、ブラウザに許可が要るのは Content-Type だけ
resource "aws_s3_bucket_cors_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  cors_rule {
    allowed_origins = ["https://${aws_cloudfront_distribution.main.domain_name}"]
    allowed_methods = ["PUT"]
    allowed_headers = ["Content-Type"]
  }
}

# 投稿されなかった一時置き場（tmp/）のファイルと、途中で止まった送信（マルチパート）を、1 日で消す
resource "aws_s3_bucket_lifecycle_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  rule {
    id     = "expire-tmp"
    status = "Enabled"

    filter {
      prefix = "tmp/"
    }

    expiration {
      days = 1
    }
  }

  rule {
    id     = "abort-incomplete-multipart"
    status = "Enabled"

    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}
