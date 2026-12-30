# CloudFront（docs/infrastructure.md 4章・5章）。HTTPS の入口。外から開けるのはここだけ。
#   /api と /api/* → ALB（キャッシュしない。Cookie・CSRF のヘッダー・接続元を渡す）
#   /assets/*      → 画面用 S3（ファイル名が中身ごとに変わる。長くキャッシュする）
#   それ以外       → 画面用 S3（Vue Router の URL は /index.html に書き換える）

# AWS が用意している設定
data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

# Cookie・URL の後ろの値・利用者のヘッダーをすべて ALB に渡す。
# CloudFront が付ける CloudFront-Viewer-Address（本当の接続元）も含む
data "aws_cloudfront_origin_request_policy" "all_viewer" {
  name = "Managed-AllViewerAndCloudFrontHeaders-2022-06"
}

locals {
  web_origin_id = "web"
  alb_origin_id = "alb"

  # 画像・動画用バケットの住所（期限付き URL の送り先・読み込み元）
  media_origin = "https://${aws_s3_bucket.media.bucket_regional_domain_name}"

  # 画面の CSP（読み込んでよい場所の決まり）。改行が入ると AWS に断られるおそれがあるので、1 行につなぐ。
  # 'unsafe-inline' はスタイルだけ（Vuetify のため）。JavaScript には付けない
  web_csp = join("; ", [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: ${local.media_origin}",
    "media-src 'self' blob: ${local.media_origin}",
    "connect-src 'self' ${local.media_origin}",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ])
}

resource "aws_cloudfront_origin_access_control" "web" {
  name                              = "${var.project_name}-web"
  description                       = "OAC for the web bucket"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# 画面の URL（/users/a_b など）を開いたり再読み込みしたりしても画面が出るように、/index.html に書き換える。
# 画面用の振り分けにだけ付ける（API の 403・404 は書き換えない）。テストは functions/spa-rewrite.test.mjs
resource "aws_cloudfront_function" "spa_rewrite" {
  name    = "${var.project_name}-spa-rewrite"
  runtime = "cloudfront-js-2.0"
  comment = "Rewrite SPA routes to /index.html"
  publish = true
  code    = file("${path.module}/functions/spa-rewrite.js")
}

# 画面（S3 から返すもの）のセキュリティのヘッダー。index.html の <meta> は使わず、ここで全部を付ける。
# API には付けない（HSTS などは Rails が付ける。docs/detailed-design.md 4.5）
resource "aws_cloudfront_response_headers_policy" "web" {
  name = "${var.project_name}-web"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 63072000 # 2 年
      include_subdomains         = true
      override                   = true
    }

    content_type_options {
      override = true
    }

    frame_options {
      frame_option = "DENY"
      override     = true
    }

    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }

    content_security_policy {
      content_security_policy = local.web_csp
      override                = true
    }
  }

  # Permissions-Policy は専用の項目がないので、ここで付ける
  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "camera=(), microphone=(), geolocation=()"
      override = true
    }
  }
}

resource "aws_cloudfront_distribution" "main" {
  enabled             = true
  comment             = var.project_name
  default_root_object = "index.html"
  is_ipv6_enabled     = true
  http_version        = "http2and3"
  # 日本とオーストラリアを含む範囲
  price_class = "PriceClass_200"

  # 画面用 S3（OAC で、この配信だけが読める）
  origin {
    origin_id                = local.web_origin_id
    domain_name              = aws_s3_bucket.web.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.web.id
  }

  # ALB。合言葉のヘッダーを付けて、CloudFront を通った通信だけが ALB のルールに当たるようにする
  origin {
    origin_id   = local.alb_origin_id
    domain_name = aws_lb.main.dns_name

    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.origin_secret.result
    }

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      # ALB の返事を待つ秒数。動画の投稿は中身を確かめるので、30 秒では足りないことがある。
      # ALB の idle_timeout と同じ 60 秒
      origin_read_timeout = 60
    }
  }

  # 1. /api と /api/*：ログインした人ごとに中身が違うので保存しない。ヘッダーのポリシーは付けない
  dynamic "ordered_cache_behavior" {
    for_each = ["/api", "/api/*"]

    content {
      path_pattern             = ordered_cache_behavior.value
      target_origin_id         = local.alb_origin_id
      viewer_protocol_policy   = "redirect-to-https"
      allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
      cached_methods           = ["GET", "HEAD"]
      compress                 = true
      cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
      origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
    }
  }

  # 2. /assets/*：長く保存する。書き換えはしない（ないファイルは 403 のまま）
  ordered_cache_behavior {
    path_pattern               = "/assets/*"
    target_origin_id           = local.web_origin_id
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.web.id
  }

  # 3. それ以外：画面の URL は /index.html に書き換える
  default_cache_behavior {
    target_origin_id           = local.web_origin_id
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.web.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.spa_rewrite.arn
    }
  }

  # custom_error_response は書かない（配信全体に効くので、API の 404 が画面の HTML になってしまう）

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # 独自ドメインは使わず、*.cloudfront.net の証明書を使う
  viewer_certificate {
    cloudfront_default_certificate = true
  }

  tags = { Name = "${var.project_name}-cdn" }
}
