<#
.SYNOPSIS
  サーバー（Rails）のイメージを作って ECR に置き、terraform/image.auto.tfvars に digest を書く。

.DESCRIPTION
  1. docker build（linux/amd64。Fargate と同じ x86_64）
  2. イメージの中で ffprobe・ffmpeg・ruby-vips・RDS の証明書を確かめる
  3. ECR に push して、digest（sha256:...）を terraform/image.auto.tfvars に書く

  タグはコミットの短い ID。ECR は同じタグを上書きできないので、同じコミットのイメージが
  すでに ECR にあれば、作り直さずにその digest を使う。

  -BuildOnly は、AWS に触らず 1・2 だけを行う（先に一度作っておくと、本番の作業が短くなる）。
  AWS の部品は作らない。最後に表示する plan を見てから、人が次の操作をする。

  使い方：pwsh -File deploy\deploy-backend.ps1 [-BuildOnly]
#>
[CmdletBinding()]
param([switch]$BuildOnly)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/common.ps1"

# ECR にこのタグのイメージがあれば digest、なければ $null。
# 権限などの失敗は Invoke-Tool が止める（「まだない」と取り違えない）
function Find-ImageDigest {
    $output = Invoke-Tool -Name aws -Arguments @(
        'ecr', 'list-images', '--repository-name', $repoName,
        '--query', "imageIds[?imageTag=='$tag'].imageDigest | [0]", '--output', 'text')
    $found = @($output -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if (-not $found) { throw 'ECR の一覧の返事が空です。' }
    $digests = @($found | Where-Object { $_ -cne 'None' })
    if (-not $digests) { return $null }
    if ($digests[0] -cnotmatch '^sha256:[0-9a-f]{64}$') { throw 'ECR から読んだ digest の形が違います。' }
    return $digests[0]
}

# 置く前に、イメージの中身が使えることを確かめる
function Test-Image([string]$Image) {
    $certificate = '/rails/config/certs/rds-global-bundle.pem'
    $checks = [ordered]@{
        'ffprobe'      = @('ffprobe', '-version')
        'ffmpeg'       = @('ffmpeg', '-version')
        'ruby-vips'    = @('bundle', 'exec', 'ruby', '-e', "require 'vips'; puts Vips::LIBRARY_VERSION")
        'RDS の証明書' = @('ruby', '-e', "abort unless File.read('$certificate').include?('BEGIN CERTIFICATE')")
    }
    foreach ($name in $checks.Keys) {
        $command = $checks[$name]
        $arguments = @('run', '--rm', '--entrypoint', $command[0], $Image) + $command[1..($command.Count - 1)]
        $null = Invoke-Tool -Name docker -Arguments $arguments
        Write-Host "  OK：$name"
    }
}

function Build-Image([string]$Image) {
    Write-Host '== イメージを作る'
    $null = Invoke-Tool -Name docker -Arguments @(
        'build', '--platform', 'linux/amd64', '--provenance=false', '--sbom=false', '-t', $Image, 'backend')
    Write-Host '== イメージの中身を確かめる'
    Test-Image $Image
}

# BuildOnly は AWS の設定を読まないので、Git の確かめだけ
$root = if ($BuildOnly) { Assert-MainRepository } else { Initialize-Deploy }
$tag = Invoke-Tool -Name git -Arguments @('rev-parse', '--short', 'HEAD')

if ($BuildOnly) {
    Build-Image "hontomo-api:$tag"
    Write-Host ''
    Write-Host "できました（タグ hontomo-api:$tag）。AWS には触っていません。"
    return
}

$repoUrl = Get-TerraformOutput 'ecr_repository_url'
$repoName = Get-TerraformOutput 'ecr_repository_name'
$image = "${repoUrl}:$tag"

$digest = Find-ImageDigest
if ($digest) {
    Write-Host "ECR に $tag のイメージがすでにあります。作り直さず、その digest を使います。"
}
else {
    Build-Image $image

    Write-Host '== ECR に送る（数分かかります）'
    # パスワードは引数ではなく、標準入力で渡す
    $password = Invoke-Tool -Name aws -Arguments @('ecr', 'get-login-password')
    $registry = $repoUrl.Split('/')[0]
    $null = Invoke-Tool -Name docker -Arguments @('login', '--username', 'AWS', '--password-stdin', $registry) -InputText $password
    $null = Invoke-Tool -Name docker -Arguments @('push', $image)

    # タグを指定して引き直す
    $digest = Find-ImageDigest
    if (-not $digest) { throw "送ったのに、ECR で $tag の digest が読めません。" }
}

[IO.File]::WriteAllText((Join-Path $root 'terraform/image.auto.tfvars'), "image_digest = `"$digest`"`n")

Write-Host ''
Write-Host "できました。タグ $tag を terraform/image.auto.tfvars に書きました。"
Write-Host 'サーバーの部品はまだ作っていません。plan の件数を確かめてから次へ進みます（docs/deployment.md の段階2）：'
# PowerShell は、引用符がないと -out=stage2.tfplan を2つに分けてしまう
Write-Host '  terraform -chdir=terraform plan -input=false "-out=stage2.tfplan"'
