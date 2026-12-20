# syntax=docker/dockerfile:1
# check=error=true

# 本番用のイメージ（ECS Fargate で動かす。infrastructure.md 4章）。開発用は ./Dockerfile.dev
# Rails が作ったものから変えた所：
#   ・Thruster は使わない（Puma が 3000 番で直接受ける）
#   ・ffmpeg（ffprobe）・libvips を入れる（動画の確認・画像の縮小）
#   ・RDS の CA 証明書を入れる（RDS へ TLS でつなぐときに使う。デプロイのときに database.yml で使う）
#   ・master.key は使わない。秘密の値は環境変数（SECRET_KEY_BASE など。本番は Parameter Store）で渡す
# 手元で作るとき：docker build -t hontomo backend

# Make sure RUBY_VERSION matches the Ruby version in .ruby-version
ARG RUBY_VERSION=4.0.10
FROM docker.io/library/ruby:$RUBY_VERSION-slim AS base

# Rails app lives here
WORKDIR /rails

# Install base packages
#   ffmpeg … ffprobe で動画の長さ・形式を読む／libvips … 画像の縮小・WebP への変換
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y curl default-mysql-client libjemalloc2 libvips ffmpeg && \
    ln -s /usr/lib/$(uname -m)-linux-gnu/libjemalloc.so.2 /usr/local/lib/libjemalloc.so && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives

# Set production environment variables and enable jemalloc for reduced memory usage and latency.
ENV RAILS_ENV="production" \
    BUNDLE_DEPLOYMENT="1" \
    BUNDLE_PATH="/usr/local/bundle" \
    BUNDLE_WITHOUT="development:test" \
    LD_PRELOAD="/usr/local/lib/libjemalloc.so"

# Throw-away build stage to reduce size of final image
FROM base AS build

# Install packages needed to build gems
#   libssl-dev … trilogy を組み立てるのに OpenSSL のヘッダーが要る（足りないと openssl/err.h で止まる）
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y build-essential git libyaml-dev pkg-config libssl-dev && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives

# Install application gems
COPY vendor/* ./vendor/
COPY Gemfile Gemfile.lock ./

RUN bundle install && \
    rm -rf ~/.bundle/ "${BUNDLE_PATH}"/ruby/*/cache "${BUNDLE_PATH}"/ruby/*/bundler/gems/*/.git && \
    # -j 1 disable parallel compilation to avoid a QEMU bug: https://github.com/rails/bootsnap/issues/495
    bundle exec bootsnap precompile -j 1 --gemfile

# Copy application code
COPY . .

# Precompile bootsnap code for faster boot times.
# -j 1 disable parallel compilation to avoid a QEMU bug: https://github.com/rails/bootsnap/issues/495
RUN bundle exec bootsnap precompile -j 1 app/ lib/




# Final stage for app image
FROM base

# Run and own only the runtime files as a non-root user for security
RUN groupadd --system --gid 1000 rails && \
    useradd rails --uid 1000 --gid 1000 --create-home --shell /bin/bash
USER 1000:1000

# Copy built artifacts: gems, application
COPY --chown=rails:rails --from=build "${BUNDLE_PATH}" "${BUNDLE_PATH}"
COPY --chown=rails:rails --from=build /rails /rails

# RDS（MySQL）の CA 証明書。Rails → RDS を TLS でつなぐときに、相手が本物の RDS かを確かめるのに使う（infrastructure.md 7.3）
# --chmod=0644 が必要：付けないと root だけが読める形（600）で入り、UID 1000 の rails ユーザーが読めずに TLS が失敗する。
# フォルダは先に RUN mkdir で作る：ADD が自動で作るフォルダにも 0644 が付き、実行の権限（x）がなくて中へ入れなくなる（試して確かめた）
RUN mkdir -p /rails/config/certs
ADD --chmod=0644 --chown=rails:rails https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /rails/config/certs/rds-global-bundle.pem

# Entrypoint prepares the database.
ENTRYPOINT ["/rails/bin/docker-entrypoint"]

# Puma が 3000 番で直接受ける（Thruster は使わない）。
# 引数は足さないこと：bin/docker-entrypoint は、最後の2つが ./bin/rails と server のときだけ db:prepare を流す（足すと何も言わずに飛ばされる）
EXPOSE 3000
CMD ["./bin/rails", "server"]
