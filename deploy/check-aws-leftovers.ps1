<#
.SYNOPSIS
  AWS に消し忘れがないかを調べる（読むだけ。list- と describe- のコマンドだけを流す）。

.DESCRIPTION
  名前の頭が hontomo か、札 Project=hontomo のものを探す。terraform の出力は使わない
  （消したあとは読めないため）。ブランチは問わない。
  コマンドが失敗したら、0件と数えず「調べられなかった」にする。

  終了コード：0＝全部なし ／ 1＝残っているものがある ／ 2＝調べられないものがある（残りもあれば 2）

  使い方：pwsh -File deploy\check-aws-leftovers.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/common.ps1"

try { Assert-Region }
catch {
    Write-Host "調べられなかった：$(Hide-SensitiveText $_.Exception.Message)"
    exit 2
}

# 名前の頭が hontomo（/hontomo/app・rds:hontomo-db-…・ELB app/hontomo-alb/… のような形も含める）
function Test-HontomoName([string]$Name) { return $Name -match '(^|[/: ])hontomo' }
function Test-HontomoTag($Tags) { return [bool](@($Tags) | Where-Object { $_.Key -ceq 'Project' -and $_.Value -ceq 'hontomo' }) }
function Select-Items($Value) { return @($Value) | Where-Object { $null -ne $_ } }

# Command … aws の引数／Find … 返事から「ほんともの残り」の名前を取り出す
$checks = @(
    @{ Label = 'ECS クラスター'; Command = @('ecs', 'list-clusters'); Find = {
            param($r) Select-Items $r.clusterArns | ForEach-Object { ($_ -split ':cluster/')[-1] } | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'ロードバランサー'; Command = @('elbv2', 'describe-load-balancers'); Find = {
            param($r) Select-Items $r.LoadBalancers | ForEach-Object LoadBalancerName | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'ロードバランサーの行き先'; Command = @('elbv2', 'describe-target-groups'); Find = {
            param($r) Select-Items $r.TargetGroups | ForEach-Object TargetGroupName | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'RDS のデータベース'; Command = @('rds', 'describe-db-instances'); Find = {
            param($r) Select-Items $r.DBInstances | Where-Object { (Test-HontomoName $_.DBInstanceIdentifier) -or (Test-HontomoTag $_.TagList) } |
                ForEach-Object DBInstanceIdentifier } }
    @{ Label = 'RDS の写し（手動と自動）'; Command = @('rds', 'describe-db-snapshots'); Find = {
            param($r) Select-Items $r.DBSnapshots | Where-Object {
                (Test-HontomoName $_.DBSnapshotIdentifier) -or (Test-HontomoName $_.DBInstanceIdentifier) -or (Test-HontomoTag $_.TagList) } |
                ForEach-Object DBSnapshotIdentifier } }
    @{ Label = 'RDS の自動バックアップ'; Command = @('rds', 'describe-db-instance-automated-backups'); Find = {
            param($r) Select-Items $r.DBInstanceAutomatedBackups | Where-Object { Test-HontomoName $_.DBInstanceIdentifier } |
                ForEach-Object DBInstanceIdentifier } }
    @{ Label = 'RDS の設定の組'; Command = @('rds', 'describe-db-parameter-groups'); Find = {
            param($r) Select-Items $r.DBParameterGroups | ForEach-Object DBParameterGroupName | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'RDS のサブネットの組'; Command = @('rds', 'describe-db-subnet-groups'); Find = {
            param($r) Select-Items $r.DBSubnetGroups | ForEach-Object DBSubnetGroupName | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'ECR のリポジトリ'; Command = @('ecr', 'describe-repositories'); Find = {
            param($r) Select-Items $r.repositories | ForEach-Object repositoryName | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'S3 のバケット'; Command = @('s3api', 'list-buckets'); Find = {
            param($r) Select-Items $r.Buckets | ForEach-Object Name | Where-Object { Test-HontomoName $_ } } }
    # 返事には ALB へ送る合言葉が入るので、ID とコメントだけを読む
    @{ Label = 'CloudFront の配信'; Command = @('cloudfront', 'list-distributions', '--query', 'DistributionList.Items[].{Id:Id,Comment:Comment}'); Find = {
            param($r) Select-Items $r | Where-Object { Test-HontomoName $_.Comment } | ForEach-Object { "$($_.Id)（$($_.Comment)）" } } }
    @{ Label = 'CloudFront の関数'; Command = @('cloudfront', 'list-functions'); Paged = 'FunctionList'; Find = {
            param($r) Select-Items $r.FunctionList.Items | ForEach-Object Name | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'CloudFront の OAC'; Command = @('cloudfront', 'list-origin-access-controls', '--no-paginate'); Paged = 'OriginAccessControlList'; Find = {
            param($r) Select-Items $r.OriginAccessControlList.Items | ForEach-Object Name | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'CloudFront のヘッダーの決まり'; Command = @('cloudfront', 'list-response-headers-policies', '--type', 'custom'); Paged = 'ResponseHeadersPolicyList'; Find = {
            param($r) Select-Items $r.ResponseHeadersPolicyList.Items |
                ForEach-Object { $_.ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Name } | Where-Object { Test-HontomoName $_ } } }
    # 値は読まない（名前の一覧だけ）
    @{ Label = 'Parameter Store の秘密の値'; Command = @('ssm', 'describe-parameters'); Find = {
            param($r) Select-Items $r.Parameters | ForEach-Object Name | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'ログの置き場'; Command = @('logs', 'describe-log-groups'); Find = {
            param($r) Select-Items $r.logGroups | ForEach-Object logGroupName | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'SNS の知らせ先'; Command = @('sns', 'list-topics'); Find = {
            param($r) Select-Items $r.Topics | ForEach-Object { ($_.TopicArn -split ':')[-1] } | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'CloudWatch のアラーム'; Command = @('cloudwatch', 'describe-alarms'); Find = {
            param($r) @(Select-Items $r.MetricAlarms) + @(Select-Items $r.CompositeAlarms) |
                ForEach-Object AlarmName | Where-Object { Test-HontomoName $_ } } }
    @{ Label = 'VPC'; Command = @('ec2', 'describe-vpcs'); Find = {
            param($r) Select-Items $r.Vpcs | Where-Object {
                (Test-HontomoTag $_.Tags) -or (Test-HontomoName (($_.Tags | Where-Object Key -eq 'Name').Value)) } |
                ForEach-Object VpcId } }
    # AWS が作る網の口には札が付かないので、セキュリティグループの名前と説明でも探す
    @{ Label = 'ネットワークの口'; Command = @('ec2', 'describe-network-interfaces'); Find = {
            param($r) Select-Items $r.NetworkInterfaces | Where-Object {
                (Test-HontomoTag $_.TagSet) -or (Test-HontomoName $_.Description) -or
                (@(Select-Items $_.Groups) | Where-Object { Test-HontomoName $_.GroupName }) } |
                ForEach-Object NetworkInterfaceId } }
    @{ Label = 'セキュリティグループ'; Command = @('ec2', 'describe-security-groups'); Find = {
            param($r) Select-Items $r.SecurityGroups | Where-Object { (Test-HontomoName $_.GroupName) -or (Test-HontomoTag $_.Tags) } |
                ForEach-Object GroupName } }
    # ほんともでは作らないもの。名前に関係なくシドニーの全部を見る
    @{ Label = 'NAT Gateway'; Command = @('ec2', 'describe-nat-gateways'); NotOurs = $true; Find = {
            param($r) Select-Items $r.NatGateways | Where-Object { $_.State -ne 'deleted' } | ForEach-Object NatGatewayId } }
    @{ Label = 'Elastic IP'; Command = @('ec2', 'describe-addresses'); NotOurs = $true; Find = {
            param($r) Select-Items $r.Addresses | ForEach-Object { $_.AllocationId ?? $_.PublicIp } } }
    @{ Label = 'IAM ロール'; Command = @('iam', 'list-roles'); Find = {
            param($r) Select-Items $r.Roles | ForEach-Object RoleName | Where-Object { Test-HontomoName $_ } } }
)

$remaining = 0
$unknown = 0
foreach ($check in $checks) {
    try {
        $text = Invoke-Tool -Name aws -Arguments ($check.Command + @('--output', 'json'))
        if (-not $text) { throw '返事が空です。' }
        $response = $text | ConvertFrom-Json
        # 一覧に続きがあると、見落とすので調べられなかったことにする
        if ($check.ContainsKey('Paged') -and $response.($check.Paged).NextMarker) { throw '一覧に続きがあります。' }
        $names = @(& $check.Find $response)
    }
    catch {
        $unknown++
        Write-Host "調べられなかった：$($check.Label)"
        continue
    }

    if (-not $names) {
        Write-Host "なし：$($check.Label)"
        continue
    }
    $remaining++
    Write-Host (Hide-SensitiveText "残っている：$($check.Label)（$($names.Count)件）$($names -join '、')")
    if ($check.ContainsKey('NotOurs')) {
        Write-Host '  ↑ ほんともの物ではないかもしれません。消さずに、AWS の画面で確かめてください。'
    }
}

Write-Host ''
if ($unknown) {
    Write-Host "調べられなかったものが $unknown 種類あります。「消し忘れなし」とは言えません。原因を直して、もう一度流してください。"
    exit 2
}
if ($remaining) {
    Write-Host "残っているものが $remaining 種類あります。"
    exit 1
}
Write-Host '全部ありません。'
exit 0
