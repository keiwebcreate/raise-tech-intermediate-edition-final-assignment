<#
.SYNOPSIS
  本番の DB の暗号化・接続と、S3 の動きを、本番の中から調べる。

.DESCRIPTION
  RDS は外から見えないので、サービスと同じタスク定義で 1回だけのタスクを起動し、
  deploy/production_check.rb を rails runner で流す。表示するのは CHECK の行だけ。
  失敗しても、起動したタスクを止め、一時ファイルを消す。

  使い方：pwsh -File deploy\check-production.ps1（段階2のあと）
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/common.ps1"

$null = Initialize-Deploy
$cluster = Get-TerraformOutput 'ecs_cluster_name'
$service = Get-TerraformOutput 'ecs_service_name'
$logGroup = Get-TerraformOutput 'log_group_name'

# サービスと同じタスク定義・ネットワークの設定を使う
$describe = @('ecs', 'describe-services', '--cluster', $cluster, '--services', $service)
$taskDefinition = Invoke-Tool -Name aws -Arguments ($describe + @('--query', 'services[0].taskDefinition', '--output', 'text'))
$network = Invoke-Tool -Name aws -Arguments ($describe + @('--query', 'services[0].networkConfiguration', '--output', 'json'))
if (-not $taskDefinition -or $taskDefinition -ceq 'None' -or -not $network -or $network -ceq 'null') {
    throw 'サービスの設定が読めません。段階2の apply が終わっているか確かめてください。'
}
$taskDefinition = ($taskDefinition -split '/')[-1]

$code = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'production_check.rb'))
$overrides = @{ containerOverrides = @(@{ name = 'api'; command = @('bin/rails', 'runner', $code) }) }
# JSON は英数字だけにする（日本語の Windows では、AWS CLI が別の文字コードで読むおそれがある）
$json = $overrides | ConvertTo-Json -Depth 5 -Compress -EscapeHandling EscapeNonAscii
if ($json.Length -gt 8192) { throw "上書きの JSON が $($json.Length) 文字です（上限 8192）。production_check.rb を短くしてください。" }

$taskArn = $null
$finished = $false
$temp = Join-Path ([IO.Path]::GetTempPath()) ('hontomo-check-' + [guid]::NewGuid().ToString('N'))
try {
    $null = New-Item -ItemType Directory -Path $temp
    $overridesFile = Join-Path $temp 'overrides.json'
    $networkFile = Join-Path $temp 'network.json'
    [IO.File]::WriteAllText($overridesFile, $json)
    [IO.File]::WriteAllText($networkFile, $network)

    Write-Host '== 確認用のタスクを起動する（2〜3分かかります）'
    $started = Invoke-Tool -Name aws -Arguments @(
        'ecs', 'run-task', '--cluster', $cluster, '--task-definition', $taskDefinition,
        '--launch-type', 'FARGATE', '--count', '1', '--started-by', 'hontomo-check',
        '--network-configuration', "file://$networkFile", '--overrides', "file://$overridesFile",
        '--output', 'json') | ConvertFrom-Json
    $taskArn = @($started.tasks)[0].taskArn
    if (-not $taskArn) {
        $reasons = @($started.failures | ForEach-Object reason) -join '、'
        throw "タスクを起動できませんでした：$(Hide-SensitiveText $reasons)"
    }

    $null = Invoke-Tool -Name aws -Arguments @('ecs', 'wait', 'tasks-stopped', '--cluster', $cluster, '--tasks', $taskArn)
    $described = Invoke-Tool -Name aws -Arguments @('ecs', 'describe-tasks', '--cluster', $cluster, '--tasks', $taskArn, '--output', 'json') |
        ConvertFrom-Json
    $task = @($described.tasks)[0]
    $exitCode = @($task.containers | Where-Object name -eq 'api')[0].exitCode
    if ($null -eq $exitCode) {
        throw "タスクが起動できずに止まりました：$(Hide-SensitiveText $task.stoppedReason)"
    }

    # ログが届くまで少し遅れることがあるので、数回読み直す
    $taskId = ($taskArn -split '/')[-1]
    $results = @()
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            $events = Invoke-Tool -Name aws -Arguments @(
                'logs', 'get-log-events', '--log-group-name', $logGroup, '--log-stream-name', "api/api/$taskId",
                '--start-from-head', '--output', 'json') | ConvertFrom-Json
            $results = @($events.events | ForEach-Object message | Where-Object { $_ -cmatch '^CHECK ' })
        }
        catch {
            if ($attempt -eq 3) { throw }
        }
        if ($results) { break }
        if ($attempt -lt 3) { Start-Sleep -Seconds 5 }
    }
    foreach ($line in $results) { Write-Host (Hide-SensitiveText $line) }

    if ($task.lastStatus -cne 'STOPPED') { throw 'タスクが止まっていません。' }
    if ("$exitCode" -cne '0') { throw "本番の確認が失敗しました（タスクの終了コード $exitCode）。NG の行を見てください。" }
    if (-not $results) { throw 'ログに CHECK の行がありません。aws logs tail /hontomo/app で確かめてください。' }
    $finished = $true
    Write-Host '本番の確認は全部 OK です。'
}
finally {
    # 途中で失敗したら、自分が起動したタスクを止めて、止まったことを確かめる
    if ($taskArn -and -not $finished) {
        try {
            $null = Invoke-Tool -Name aws -Arguments @('ecs', 'stop-task', '--cluster', $cluster, '--task', $taskArn)
            $null = Invoke-Tool -Name aws -Arguments @('ecs', 'wait', 'tasks-stopped', '--cluster', $cluster, '--tasks', $taskArn)
        }
        catch {
            Write-Warning "確認用のタスクが止まったか分かりません。aws ecs list-tasks --cluster $cluster で確かめてください。"
        }
    }
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
