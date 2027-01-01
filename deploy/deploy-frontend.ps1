<#
.SYNOPSIS
  画面（Vue）をビルドして、画面用の S3 に送り、CloudFront のキャッシュを消す。

.DESCRIPTION
  1. Node.js 26 で npm ci → npm run build
  2. 画面用の S3 に送る。--delete は使わない（1つ前の画面が使うハッシュ付きのファイルを残すため）
       assets/    ：1年（immutable）
       そのほか   ：5分
       index.html ：いちばん最後。no-cache（いつも最新の assets を指すため）
  3. CloudFront のキャッシュを消して、終わるまで待つ
  4. .js が JavaScript の種類で置かれたかを確かめる（違うと画面が動かない）

  使い方：pwsh -File deploy\deploy-frontend.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/common.ps1"

$root = Initialize-Deploy
$bucket = Get-TerraformOutput 'web_bucket'
$distributionId = Get-TerraformOutput 'cloudfront_distribution_id'
$url = Get-TerraformOutput 'cloudfront_url'
$dist = Join-Path $root 'frontend/dist'
$assets = Join-Path $dist 'assets'

Write-Host '== 1/4 画面を作る'
Push-Location (Join-Path $root 'frontend')
try {
    foreach ($npm in @(@('ci'), @('run', 'build'))) {
        Write-Host (Invoke-Tool -Name fnm -Arguments (@('exec', '--using=26', 'npm.cmd') + $npm))
    }
}
finally { Pop-Location }

$script = Get-ChildItem $assets -Filter '*.js' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $script -or -not (Test-Path (Join-Path $dist 'index.html'))) {
    throw 'frontend/dist に index.html と assets の .js がありません。ビルドを確かめてください。'
}

# Windows の登録によって .js が違う種類で置かれることがあるので、大事な種類は指定する
function Send-Folder([string]$Source, [string]$Destination, [string]$CacheControl, [string[]]$Filters, [string]$ContentType) {
    $arguments = @('s3', 'sync', $Source, $Destination, '--cache-control', $CacheControl) + $Filters
    if ($ContentType) { $arguments += @('--content-type', $ContentType) }
    $null = Invoke-Tool -Name aws -Arguments $arguments
}

$immutable = 'public,max-age=31536000,immutable'
$short = 'public,max-age=300'
$assetsTo = "s3://$bucket/assets/"
$rootTo = "s3://$bucket"

Write-Host '== 2/4 S3 に送る'
Send-Folder $assets $assetsTo $immutable @('--exclude', '*', '--include', '*.js') 'text/javascript'
Send-Folder $assets $assetsTo $immutable @('--exclude', '*', '--include', '*.css') 'text/css'
Send-Folder $assets $assetsTo $immutable @('--exclude', '*', '--include', '*.svg') 'image/svg+xml'
Send-Folder $assets $assetsTo $immutable @('--exclude', '*.js', '--exclude', '*.css', '--exclude', '*.svg')
Send-Folder $dist $rootTo $short @('--exclude', 'assets/*', '--exclude', 'index.html', '--exclude', '*.svg')
Send-Folder $dist $rootTo $short @('--exclude', '*', '--include', '*.svg', '--exclude', 'assets/*') 'image/svg+xml'
# index.html は最後（新しい assets が置かれてから、画面の入口を替える）
$null = Invoke-Tool -Name aws -Arguments @(
    's3', 'cp', (Join-Path $dist 'index.html'), "s3://$bucket/index.html",
    '--cache-control', 'no-cache', '--content-type', 'text/html; charset=utf-8')

Write-Host '== 3/4 CloudFront のキャッシュを消す（終わるまで待ちます）'
$invalidation = Invoke-Tool -Name aws -Arguments @(
    'cloudfront', 'create-invalidation', '--distribution-id', $distributionId, '--paths', '/*',
    '--query', 'Invalidation.Id', '--output', 'text')
$null = Invoke-Tool -Name aws -Arguments @(
    'cloudfront', 'wait', 'invalidation-completed', '--distribution-id', $distributionId, '--id', $invalidation)

Write-Host '== 4/4 .js の種類を確かめる'
$type = Invoke-Tool -Name aws -Arguments @(
    's3api', 'head-object', '--bucket', $bucket, '--key', "assets/$($script.Name)",
    '--query', 'ContentType', '--output', 'text')
if ($type -cnotmatch '^(text|application)/javascript') {
    throw "assets/$($script.Name) の種類が $type です（text/javascript のはず）。"
}

Write-Host ''
Write-Host "できました。$url を開いて確かめてください。"
