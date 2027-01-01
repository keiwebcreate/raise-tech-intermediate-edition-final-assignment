# PowerShell 7 / no Pester or external tools. Run: pwsh -File deploy/tests/deploy.tests.ps1
# Every subject executes with & in an in-process runspace. Never start a child pwsh.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$Repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$Cases = [Collections.Generic.List[object]]::new()
$Results = [Collections.Generic.List[object]]::new()

function Assert-True($Condition, [string]$Message) {
    if (-not $Condition) { throw "ASSERT: $Message" }
}
function Assert-Equal($Actual, $Expected, [string]$Message) {
    Assert-True ($Actual -ceq $Expected) "$Message (expected=$Expected actual=$Actual)"
}
function Add-Case([string]$Group, [string]$Name, [string[]]$Files, [scriptblock]$Body) {
    $Cases.Add([pscustomobject]@{ Group=$Group; Name=$Name; Files=$Files; Body=$Body })
}
function Read-Ast([string]$Path) {
    $tokens = $null; $errors = $null
    $ast = [Management.Automation.Language.Parser]::ParseFile($Path, [ref]$tokens, [ref]$errors)
    Assert-Equal @($errors).Count 0 "構文エラー: $Path $((@($errors) | ForEach-Object { $_.Message }) -join ', ')"
    return $ast
}

# Literal/array/variable arguments only: no evaluation of subject code for static checks.
function Get-StaticWords($Node, $Ast, [int]$Depth = 0) {
    if ($null -eq $Node -or $Depth -gt 12) { return }
    if ($Node -is [Management.Automation.Language.StringConstantExpressionAst]) { return $Node.Value }
    if ($Node -is [Management.Automation.Language.ConstantExpressionAst]) { return [string]$Node.Value }
    if ($Node -is [Management.Automation.Language.ExpandableStringExpressionAst]) {
        if ($Node.NestedExpressions.Count -eq 0) { return $Node.Value }
        return
    }
    if ($Node -is [Management.Automation.Language.VariableExpressionAst]) {
        $varName = $Node.VariablePath.UserPath
        $assignments = @($Ast.FindAll({ param($n)
            $n -is [Management.Automation.Language.AssignmentStatementAst] -and
            $n.Left -is [Management.Automation.Language.VariableExpressionAst] -and
            $n.Left.VariablePath.UserPath -eq $varName -and $n.Extent.StartOffset -lt $Node.Extent.StartOffset
        }, $true))
        foreach ($a in $assignments) { Get-StaticWords $a.Right $Ast ($Depth + 1) }
        return
    }
    foreach ($child in $Node.FindAll({ param($n)
        $n -is [Management.Automation.Language.StringConstantExpressionAst] -or
        $n -is [Management.Automation.Language.ConstantExpressionAst]
    }, $true)) { Get-StaticWords $child $Ast ($Depth + 1) }
}
function Assert-NoTerraformMutation($Ast) {
    foreach ($command in $Ast.FindAll({ param($n) $n -is [Management.Automation.Language.CommandAst] }, $true)) {
        $name = $command.GetCommandName()
        $words = @(foreach ($element in $command.CommandElements) { Get-StaticWords $element $Ast })
        if ($name -match '^(terraform(?:\.exe)?|Invoke-Tool)$' -and
            ($name -match '^terraform' -or $words -contains 'terraform')) {
            Assert-True (-not (@($words | Where-Object { $_ -match '^(apply|destroy)$' }).Count)) 'terraform apply/destroy の実行コード'
        }
    }
}

# Fixture protocol: git returns a disposable repository; AWS/terraform values below are fake.
# Unknown operations set state.Unexpected AND throw, so subject catch blocks cannot hide them.
$SandboxCode = {
    param($state, $subject, $operation, $parameters)
    $ErrorActionPreference = 'Stop'
    function Invoke-FakeNative([string]$Name, [object[]]$Arguments, [object[]]$Stdin) {
        $a = @($Arguments | ForEach-Object { [string]$_ })
        $line = $a -join ' '
        $call = [pscustomobject]@{ Name=$Name; Args=$a; Text=$line; Input=($Stdin -join "`n"); Location=(Get-Location).Path }
        $state.Calls.Add($call)
        $global:LASTEXITCODE = 0
        if ($state.FailPattern -and "$Name $line" -match $state.FailPattern) {
            $global:LASTEXITCODE = 23
            # Deliberately echo stdin, to verify that Invoke-Tool does not include it in errors.
            if ($Stdin.Count) { return "mock failure $($Stdin -join '')" }
            return 'mock command failed'
        }
        switch ($Name) {
            git {
                switch -Regex ($line) {
                    '^rev-parse --show-toplevel$' { return $state.Root }
                    '^rev-parse --git-dir$' { if ($state.Worktree) { return '.git/worktrees/test' }; return '.git' }
                    '^rev-parse --git-common-dir$' { return '.git' }
                    '^(branch --show-current|rev-parse --abbrev-ref HEAD)$' { return $state.Branch }
                    '^status --(short|porcelain(?:=v1)?)$' { return $state.Dirty }
                    '^fetch(?: origin(?: main)?)?$' { return }
                    '^rev-parse --short(?:=\d+)? HEAD$' { return 'abc1234' }
                    '^rev-parse HEAD$' { return ('a' * 40) }
                    '^rev-parse origin/main$' { if ($state.Behind) { return ('b' * 40) }; return ('a' * 40) }
                }
            }
            terraform {
                if ($line -match '^-chdir=terraform output -raw (\w+)$') {
                    if ($state.EmptyOutput) { return '' }
                    if ($state.Outputs.ContainsKey($Matches[1])) { return $state.Outputs[$Matches[1]] }
                }
            }
            docker {
                if ($line -match '^(build|run|login|push) ') { return }
            }
            fnm {
                if ($line -match '^exec --using=26 npm.cmd (ci|run build)$') { return }
            }
            aws {
                if ($line -eq 'configure get region') { return $state.Region }
                if ($state.Mode -eq 'leftovers') {
                    $key = ($a | Select-Object -First 2) -join ' '
                    if ($state.LeftoverCommands -contains $key) {
                        $state.ReadChecks.Add($key)
                        if ($state.LeftoverResponses.ContainsKey($key)) { return $state.LeftoverResponses[$key] }
                        # AWS CLI 2.39.3 の実物：OAC が0件だと、自動のページ送りでは何も出力しない（終了コードは 0）
                        if ($key -eq 'cloudfront list-origin-access-controls') {
                            if ($a -notcontains '--no-paginate') { return }
                            return '{"OriginAccessControlList":{"Marker":"","MaxItems":100,"IsTruncated":false,"Quantity":0}}'
                        }
                        $queryIndex=[Array]::IndexOf($a, '--query')
                        if ($queryIndex -ge 0 -and $a[$queryIndex+1] -match '^length\(') {
                            if ($key -eq 'ecs list-clusters' -and $state.Remaining) { return '1' }
                            return '0'
                        }
                        if ($key -eq 'ecs list-clusters' -and $state.Remaining) {
                            if ($a -contains '--query' -and $a -contains 'text') { return $state.TaskArn.Replace('task/', 'cluster/') }
                            return (@{clusterArns=@($state.TaskArn.Replace('task/', 'cluster/'))} | ConvertTo-Json -Compress)
                        }
                        if ($a -contains '--query') {
                            if ($a -contains 'text') { return 'None' }
                            return '[]'
                        }
                        return $state.EmptyLists
                    }
                } else {
                    switch -Regex ($line) {
                        '^ecr list-images ' {
                            $state.ListCount++
                            if ($state.Existing -or $state.ListCount -gt 1) { return $state.Digest }
                            return 'None'
                        }
                        '^ecr describe-images ' { return $state.Digest }
                        '^ecr get-login-password(?: |$)' { return $state.Password }
                        '^s3 (cp|sync) ' { return }
                        '^cloudfront create-invalidation ' {
                            if ($a -contains 'text') { return 'I_TEST' }
                            return '{"Invalidation":{"Id":"I_TEST","Status":"InProgress"}}'
                        }
                        '^cloudfront wait invalidation-completed ' { return }
                        '^s3api head-object ' {
                            if ($a -contains 'text') { return 'text/javascript' }
                            return '{"ContentType":"text/javascript"}'
                        }
                        '^ecs describe-services ' {
                            $s = @{taskDefinition='hontomo-task:1'; networkConfiguration=@{awsvpcConfiguration=@{subnets=@('subnet-test');securityGroups=@('sg-test');assignPublicIp='ENABLED'}}}
                            if ($line -match '--query services\[0\]\.taskDefinition') { return $s.taskDefinition }
                            if ($line -match '--query services\[0\]\.networkConfiguration') { return ($s.networkConfiguration | ConvertTo-Json -Depth 10 -Compress) }
                            if ($a -contains '--query') { return ($s | ConvertTo-Json -Depth 10 -Compress) }
                            return (@{services=@($s)} | ConvertTo-Json -Depth 10 -Compress)
                        }
                        '^ecs run-task ' {
                            $i = [Array]::IndexOf($a, '--overrides')
                            if ($i -lt 0 -or $a[$i+1] -notmatch '^file://') { throw 'ASSERT: overrides must use file://' }
                            $path = $a[$i+1].Substring(7)
                            $state.JsonPath = $path
                            $state.JsonBytes = [IO.File]::ReadAllBytes($path)
                            $state.JsonText = [IO.File]::ReadAllText($path)
                            if ($a -contains 'text') { return $state.TaskArn }
                            return (@{tasks=@(@{taskArn=$state.TaskArn});failures=@()} | ConvertTo-Json -Depth 6 -Compress)
                        }
                        '^ecs wait tasks-stopped ' { return }
                        '^ecs describe-tasks ' {
                            if ($line -match '--query .*exitCode' -and $a -contains 'text') { return [string]$state.TaskExit }
                            if ($line -match '--query .*lastStatus' -and $a -contains 'text') { return 'STOPPED' }
                            return (@{tasks=@(@{taskArn=$state.TaskArn;lastStatus='STOPPED';containers=@(@{name='api';exitCode=$state.TaskExit})})} | ConvertTo-Json -Depth 8 -Compress)
                        }
                        '^ecs stop-task ' { return '{}' }
                        '^logs (get-log-events|filter-log-events) ' {
                            if ($a -contains 'text') { return 'CHECK OK fixture' }
                            return '{"events":[{"message":"CHECK OK fixture"}]}'
                        }
                    }
                }
            }
        }
        $state.Unexpected.Add("$Name $line")
        throw "MOCK: 未定義の呼び出し: $Name $line"
    }
    # Pipeline input is recorded separately from arguments (especially docker login).
    foreach ($tool in @('git','aws','docker','terraform','fnm')) {
        $definition = @'
[CmdletBinding(PositionalBinding=$false)]
param([Parameter(Position=0,ValueFromRemainingArguments=$true)][object[]]$NativeArgs,
      [Parameter(ValueFromPipeline=$true)]$PipelineValue)
begin { $received = [Collections.Generic.List[object]]::new() }
process { if ($null -ne $PipelineValue) { $received.Add($PipelineValue) } }
end { Invoke-FakeNative '__TOOL__' @($NativeArgs) @($received.ToArray()) }
'@
        Set-Item "function:$tool" ([scriptblock]::Create($definition.Replace('__TOOL__', $tool)))
    }
    $savedRegion = $env:AWS_REGION; $savedDefault = $env:AWS_DEFAULT_REGION
    $savedPath = $env:PATH; $savedTemp = $env:TEMP; $savedTmp = $env:TMP
    try {
        # Defense in depth: an unmocked executable cannot fall through PATH.
        $env:PATH = ''; $env:TEMP = $state.Temp; $env:TMP = $state.Temp
        $env:AWS_REGION = $state.EnvRegion; $env:AWS_DEFAULT_REGION = $state.EnvDefault
        Set-Location $state.Start
        $global:LASTEXITCODE = 0
        if ($operation -eq 'script') {
            & $subject @parameters
        } else {
            . $subject
            $required=switch ($operation) { initialize {'Initialize-Deploy'}; output {'Get-TerraformOutput'}; tool {'Invoke-Tool'}; stdin {'Invoke-Tool'} }
            if ($required -and -not (Get-Command $required -CommandType Function -ErrorAction SilentlyContinue)) {
                throw "ASSERT: 未実装の関数: $required"
            }
            switch ($operation) {
                initialize { Initialize-Deploy }
                output { Get-TerraformOutput -Name web_bucket }
                tool { Invoke-Tool -Name docker -Arguments @('push','fixture') }
                stdin { Invoke-Tool -Name docker -Arguments @('login','--password-stdin','fixture') -InputText $state.Password }
                probe { $state.Password | docker login --password-stdin fixture }
                probe-tools {
                    git rev-parse --show-toplevel
                    terraform -chdir=terraform output -raw web_bucket
                    aws configure get region
                    docker build --platform linux/amd64 --provenance=false --sbom=false -t fixture backend
                    fnm exec --using=26 npm.cmd run build
                }
                probe-unknown { aws totally-unprepared command }
            }
        }
        $state.Exit = $global:LASTEXITCODE
    } catch {
        $state.Error = $_.ToString()
        $state.Exit = 1
    } finally {
        $env:AWS_REGION=$savedRegion; $env:AWS_DEFAULT_REGION=$savedDefault
        $env:PATH=$savedPath; $env:TEMP=$savedTemp; $env:TMP=$savedTmp
    }
}

function New-Fixture([string]$Mode = '') {
    $root = Join-Path ([IO.Path]::GetTempPath()) ('deploy-test-' + [guid]::NewGuid().ToString('N'))
    foreach ($dir in @('terraform','backend','frontend/dist/assets','deploy','scratch','nested')) {
        [void][IO.Directory]::CreateDirectory((Join-Path $root $dir))
    }
    foreach ($file in @('index.html','assets/app.js','assets/app.css','icon.svg')) {
        [IO.File]::WriteAllText((Join-Path $root "frontend/dist/$file"), 'fixture')
    }
    foreach ($file in @('common.ps1','deploy-backend.ps1','deploy-frontend.ps1','check-production.ps1','check-aws-leftovers.ps1')) {
        $source=Join-Path $Repo "deploy/$file"
        if (Test-Path $source) { [IO.File]::Copy($source, (Join-Path $root "deploy/$file")) }
    }
    # Use the actual Ruby code, with non-ASCII input even if the implementation uses ASCII.
    $rubyPath = Join-Path $Repo 'deploy/production_check.rb'
    if (Test-Path $rubyPath) {
        $ruby = [IO.File]::ReadAllText($rubyPath) + "`n# 日本語のテスト`n"
        [IO.File]::WriteAllText((Join-Path $root 'deploy/production_check.rb'), $ruby)
    }
    return @{
        Root=$root; Start=(Join-Path $root 'nested'); Temp=(Join-Path $root 'scratch'); Mode=$Mode
        Branch='main'; Dirty=''; Behind=$false; Worktree=$false; Region='ap-southeast-2'
        EnvRegion='ap-southeast-2'; EnvDefault='ap-southeast-2'; EmptyOutput=$false
        Existing=$false; Digest=('sha256:' + ('a' * 64)); ListCount=0
        Password='FAKE_STDIN_SENTINEL_149'; FailPattern=''; Remaining=$false; TaskExit=0
        TaskArn='arn:aws:ecs:ap-southeast-2:000000000000:task/hontomo/fixture'
        JsonPath=''; JsonText=''; JsonBytes=@(); Error=''; Exit=0; Display=''
        Calls=[Collections.Generic.List[object]]::new(); Unexpected=[Collections.Generic.List[string]]::new()
        ReadChecks=[Collections.Generic.List[string]]::new()
        Outputs=@{ecr_repository_url='000000000000.dkr.ecr.ap-southeast-2.amazonaws.com/hontomo-api';ecr_repository_name='hontomo-api';web_bucket='hontomo-web-test';media_bucket='hontomo-media-test';cloudfront_distribution_id='D_TEST';cloudfront_url='https://fixture.invalid';ecs_cluster_name='hontomo';ecs_service_name='hontomo-api';log_group_name='/ecs/hontomo-api'}
        LeftoverCommands=@('ecs list-clusters','elbv2 describe-load-balancers','elbv2 describe-target-groups','rds describe-db-instances','rds describe-db-snapshots','rds describe-db-instance-automated-backups','rds describe-db-parameter-groups','rds describe-db-subnet-groups','ecr describe-repositories','s3api list-buckets','cloudfront list-distributions','cloudfront list-functions','cloudfront list-origin-access-controls','cloudfront list-response-headers-policies','ssm describe-parameters','logs describe-log-groups','sns list-topics','cloudwatch describe-alarms','ec2 describe-vpcs','ec2 describe-network-interfaces','ec2 describe-security-groups','ec2 describe-nat-gateways','ec2 describe-addresses','iam list-roles')
        LeftoverResponses=@{}
        EmptyLists='{"clusterArns":[],"LoadBalancers":[],"TargetGroups":[],"DBInstances":[],"DBSnapshots":[],"DBInstanceAutomatedBackups":[],"DBParameterGroups":[],"DBSubnetGroups":[],"repositories":[],"Buckets":[],"DistributionList":{"Items":[],"Quantity":0},"FunctionList":{"Items":[],"Quantity":0},"OriginAccessControlList":{"Items":[],"Quantity":0},"ResponseHeadersPolicyList":{"Items":[],"Quantity":0},"Parameters":[],"logGroups":[],"Topics":[],"MetricAlarms":[],"CompositeAlarms":[],"Vpcs":[],"NetworkInterfaces":[],"SecurityGroups":[],"NatGateways":[],"Addresses":[],"Roles":[]}'
    }
}
function Invoke-Subject($State, [string]$File, [string]$Operation = 'script', [hashtable]$Parameters = @{}) {
    $ps = [powershell]::Create()
    try {
        [void]$ps.AddScript($SandboxCode.ToString()).AddArgument($State).AddArgument((Join-Path $State.Root "deploy/$File")).AddArgument($Operation).AddArgument($Parameters)
        $output = $ps.Invoke()
        $State.Display = (@($output | ForEach-Object { [string]$_ }) + @($ps.Streams.Information | ForEach-Object { [string]$_ }) + @($ps.Streams.Warning | ForEach-Object { [string]$_ }) + @($ps.Streams.Error | ForEach-Object { [string]$_ }) + @($ps.Streams.Verbose | ForEach-Object { [string]$_ }) + @($ps.Streams.Debug | ForEach-Object { [string]$_ })) -join "`n"
        Assert-Equal $State.Unexpected.Count 0 "未定義モック: $($State.Unexpected -join ', ')"
        # Infrastructure failures are test errors, never a successful negative assertion.
        Assert-True (-not ($State.Error -match '(MOCK:|ASSERT:|not recognized|parameter cannot be found)')) $State.Error
        return @($output)
    } finally { $ps.Dispose() }
}
function Assert-Success($s) { Assert-Equal $s.Error '' '例外なし'; Assert-Equal $s.Exit 0 '終了コード' }
function Assert-Failure($s) { Assert-True ($s.Error -ne '' -or $s.Exit -ne 0) '失敗として止まる' }
function Calls($s, [string]$Name, [string]$Pattern = '.*') {
    return @($s.Calls | Where-Object { $_.Name -eq $Name -and $_.Text -match $Pattern })
}
function Assert-NoImageFile($s) { Assert-True (-not (Test-Path (Join-Path $s.Root 'terraform/image.auto.tfvars'))) '失敗時は tfvars を作らない' }
function Assert-ImageFile($s) {
    $path = Join-Path $s.Root 'terraform/image.auto.tfvars'
    Assert-True (Test-Path $path) 'digest ファイルを作る'
    $lines = [IO.File]::ReadAllLines($path)
    Assert-Equal $lines.Count 1 'tfvars は1行だけ'
    Assert-Equal $lines[0] ('image_digest = "' + $s.Digest + '"') '取得した digest を書く'
}

$common = @('common.ps1')
foreach ($scenario in @('branch','dirty','behind','region','env-region','env-default','worktree')) {
    $value = $scenario
    Add-Case 'Initialize-Deploy' "拒否: $value" $common ({
        switch ($value) {
            branch { $s.Branch='feature/test' }; dirty { $s.Dirty=' M backend/test.rb' }
            behind { $s.Behind=$true }; region { $s.Region='ap-northeast-1' }
            env-region { $s.EnvRegion='ap-northeast-1' }; env-default { $s.EnvDefault='ap-northeast-1' }
            worktree { $s.Worktree=$true }
        }
        $null = Invoke-Subject $s 'common.ps1' initialize
        Assert-Failure $s
        Assert-Equal @(Calls $s terraform).Count 0 '初期化で Terraform を呼ばない'
    }.GetNewClosure())
}
Add-Case 'Initialize-Deploy' '正常時は最上位パス・リージョン確認が先・最上位で Git 判定' $common {
    $out = @(Invoke-Subject $s 'common.ps1' initialize)
    Assert-Success $s
    Assert-Equal ([IO.Path]::GetFullPath([string]$out[-1])) $s.Root '最上位のパス'
    Assert-Equal $s.Calls[0].Name 'aws' 'リージョンを先に確認'
    Assert-True (@(Calls $s git '^fetch').Count -gt 0) 'origin/main を取得する'
    foreach ($call in @(Calls $s git '^rev-parse --git-(dir|common-dir)$')) {
        Assert-Equal $call.Location $s.Root 'Git ディレクトリは最上位で判定'
    }
}
Add-Case 'Invoke-Tool' '非0終了で道具名と終了コードを含む失敗' $common {
    $s.FailPattern='^docker push '
    $null = Invoke-Subject $s 'common.ps1' tool
    Assert-Failure $s
    Assert-True ($s.Error -match 'docker' -and $s.Error -match '23') '道具名・終了コードを含む例外'
}
Add-Case 'Invoke-Tool' 'InputText は標準入力だけに渡り失敗文に出ない' $common {
    $s.FailPattern='^docker login '
    $null = Invoke-Subject $s 'common.ps1' stdin
    Assert-Failure $s
    $login = @(Calls $s docker '^login ')
    Assert-Equal $login.Count 1 'login が1回'
    Assert-Equal $login[0].Input $s.Password '標準入力の値'
    Assert-True (($s.Error + $s.Display + ($login[0].Args -join ' ')) -notlike "*$($s.Password)*") 'stdin の秘密を出さない'
}
Add-Case 'Get-TerraformOutput' '空の出力を拒否する' $common {
    $s.EmptyOutput=$true
    $null = Invoke-Subject $s 'common.ps1' output
    Assert-Failure $s
    Assert-Equal @(Calls $s terraform '^-chdir=terraform output -raw web_bucket$').Count 1 '指定の output を読む'
}

$backend = @('common.ps1','deploy-backend.ps1')
Add-Case 'backend' '既存タグは build/push せず同じ digest を1行で保存' $backend {
    $s.Existing=$true
    $null = Invoke-Subject $s 'deploy-backend.ps1'
    Assert-Success $s
    Assert-Equal @(Calls $s docker '^(build|push) ').Count 0 '既存タグを作り直さない'
    Assert-True (@(Calls $s aws '^ecr list-images .*abc1234').Count -gt 0) '短いコミットのタグを検索'
    Assert-ImageFile $s
}
Add-Case 'backend' '新規 build の4指定・中身4検証・login/push/digest の順序' $backend {
    $null = Invoke-Subject $s 'deploy-backend.ps1'
    Assert-Success $s
    $build = @(Calls $s docker '^build ')
    Assert-Equal $build.Count 1 'build が1回'
    foreach ($flag in @('--platform','linux/amd64','--provenance=false','--sbom=false','-t','backend')) {
        Assert-True ($build[0].Args -contains $flag) "build の指定 $flag"
    }
    $runs = @(Calls $s docker '^run ')
    foreach ($needle in @('ffprobe','ffmpeg','vips','(\.pem|\.crt|cert)')) {
        Assert-True (@($runs | Where-Object { $_.Text -match $needle }).Count -gt 0) "イメージ内検証 $needle"
    }
    foreach ($run in $runs) {
        Assert-True ($run.Args -contains '--rm' -and $run.Args -contains '--entrypoint') '検証は run --rm --entrypoint'
    }
    foreach ($tool in @('ffprobe','ffmpeg')) {
        Assert-True (@($runs | Where-Object { $_.Text -match $tool -and $_.Text -match '-version' }).Count -gt 0) "$tool -version を実行"
    }
    $login = @(Calls $s docker '^login '); $push = @(Calls $s docker '^push ')
    Assert-Equal $login.Count 1 'login が1回'; Assert-Equal $push.Count 1 'push が1回'
    $digest = @($s.Calls | Where-Object { $_.Name -eq 'aws' -and $_.Text -match '^ecr (list-images|describe-images) ' })[-1]
    $b = $s.Calls.IndexOf($build[0]); $l = $s.Calls.IndexOf($login[0]); $p = $s.Calls.IndexOf($push[0])
    Assert-True ($b -lt $l -and $l -lt $p -and $p -lt $s.Calls.IndexOf($digest)) 'build → login → push → digest'
    foreach ($r in $runs) { Assert-True ($s.Calls.IndexOf($r) -gt $b -and $s.Calls.IndexOf($r) -lt $l) '検証は build と login の間' }
    Assert-Equal $login[0].Input $s.Password 'ECR パスワードは標準入力'
    Assert-True (($s.Display + $s.Error + (($s.Calls | ForEach-Object { $_.Text }) -join ' ')) -notlike "*$($s.Password)*") 'パスワードを引数・表示に出さない'
    Assert-ImageFile $s
}
foreach ($failure in @('list-images','push','digest','verification')) {
    $value=$failure
    Add-Case 'backend' "失敗時に tfvars を書かない: $value" $backend ({
        switch ($value) {
            list-images { $s.FailPattern='^aws ecr list-images ' }
            push { $s.FailPattern='^docker push ' }
            digest { $s.Digest='sha256:bad' }
            verification { $s.FailPattern='^docker run ' }
        }
        $null=Invoke-Subject $s 'deploy-backend.ps1'
        Assert-Failure $s; Assert-NoImageFile $s
        if ($s.FailPattern) {
            Assert-True (@($s.Calls | Where-Object { "$($_.Name) $($_.Text)" -match $s.FailPattern }).Count -gt 0) '指定した失敗箇所まで実行した'
        }
        if ($value -eq 'list-images') { Assert-Equal @(Calls $s docker).Count 0 '検索失敗を未登録と扱わない' }
        if ($value -eq 'verification') { Assert-Equal @(Calls $s docker '^(login|push) ').Count 0 '検証失敗で公開しない' }
    }.GetNewClosure())
}
Add-Case 'backend' 'BuildOnly は AWS/Terraform を呼ばずローカルタグで build/検証' $backend {
    $null=Invoke-Subject $s 'deploy-backend.ps1' script @{BuildOnly=$true}
    Assert-Success $s
    Assert-Equal @(Calls $s aws).Count 0 'AWS は0回'; Assert-Equal @(Calls $s terraform).Count 0 'Terraform は0回'
    $build=@(Calls $s docker '^build ')
    Assert-Equal $build.Count 1 'build が1回'
    Assert-True ($build[0].Args -contains 'hontomo-api:abc1234') 'ローカル用タグ'
    foreach ($needle in @('ffprobe','ffmpeg','vips','(\.pem|\.crt|cert)')) {
        Assert-True (@(Calls $s docker "^run .*$needle").Count -gt 0) "BuildOnly の検証 $needle"
    }
    Assert-Equal @(Calls $s docker '^(login|push) ').Count 0 '公開しない'; Assert-NoImageFile $s
}
Add-Case 'backend' '既存タグでも不正な digest を保存しない' $backend {
    $s.Existing=$true; $s.Digest='sha256:bad'
    $null=Invoke-Subject $s 'deploy-backend.ps1'
    Assert-Failure $s; Assert-NoImageFile $s
}
Add-Case 'backend' '64文字でも16進数以外の digest を保存しない' $backend {
    $s.Digest='sha256:' + ('g' * 64)
    $null=Invoke-Subject $s 'deploy-backend.ps1'
    Assert-Failure $s; Assert-NoImageFile $s
}

$frontend=@('common.ps1','deploy-frontend.ps1')
Add-Case 'frontend' 'キャッシュ・Content-Type・送信順・削除なし・無効化と待機・head-object' $frontend {
    $null=Invoke-Subject $s 'deploy-frontend.ps1'
    Assert-Success $s
    $node=@(Calls $s fnm)
    Assert-Equal $node.Count 2 'ci/build の2回'
    Assert-Equal $node[0].Text 'exec --using=26 npm.cmd ci' '依存関係'
    Assert-Equal $node[1].Text 'exec --using=26 npm.cmd run build' 'ビルド'
    foreach ($call in $node) { Assert-Equal $call.Location (Join-Path $s.Root 'frontend') 'frontend で実行' }
    $uploads=@(Calls $s aws '^s3 (cp|sync) ')
    Assert-True ($uploads.Count -ge 4) 'assets とその他と index を送る'
    Assert-True ($uploads[-1].Text -match 'index\.html' -and $uploads[-1].Text -match 'no-cache') 'index.html は最後・no-cache'
    $otherSeen=$false
    foreach ($u in $uploads) {
        if ($u.Text -match '(assets[/\\]|\*\.(js|css))') {
            Assert-True (-not $otherSeen) 'assets をその他のファイルより先に送る'
        } else {
            $otherSeen=$true
            if ($u.Text -notmatch 'index\.html') { Assert-True ($u.Text -match 'max-age=300') 'その他のキャッシュは5分' }
        }
    }
    foreach ($u in $uploads) { Assert-True ($u.Args -notcontains '--delete') '--delete を付けない' }
    foreach ($pair in @(@('js','text/javascript'),@('css','text/css'),@('svg','image/svg\+xml'))) {
        $matching=@($uploads | Where-Object { $_.Text -match "\.$($pair[0])" -and $_.Text -match "--content-type $($pair[1])" })
        Assert-True ($matching.Count -gt 0) "Content-Type $($pair[0])"
        if ($pair[0] -in @('js','css')) {
            foreach ($u in $matching) { Assert-True ($u.Text -match 'immutable' -and $u.Text -match '31536000') 'assets は1年 immutable' }
        }
    }
    $create=@(Calls $s aws '^cloudfront create-invalidation '); $wait=@(Calls $s aws '^cloudfront wait invalidation-completed ')
    Assert-Equal $create.Count 1 '無効化を作る'; Assert-Equal $wait.Count 1 '完了を待つ'
    Assert-True ($s.Calls.IndexOf($uploads[-1]) -lt $s.Calls.IndexOf($create[0]) -and $s.Calls.IndexOf($create[0]) -lt $s.Calls.IndexOf($wait[0])) '送信 → 無効化 → 待機'
    Assert-True ($wait[0].Text -match 'I_TEST') '作った無効化を待つ'
    Assert-True (@(Calls $s aws '^s3api head-object .*\.js').Count -gt 0) 'JS の Content-Type を確認'
}
Add-Case 'frontend' 'ビルド失敗時に S3 送信なし' $frontend {
    $s.FailPattern='^fnm exec --using=26 npm.cmd run build$'
    $null=Invoke-Subject $s 'deploy-frontend.ps1'
    Assert-Failure $s
    Assert-Equal @(Calls $s fnm '^exec --using=26 npm.cmd run build$').Count 1 'ビルドまで到達する'
    Assert-Equal @(Calls $s aws '^s3 (cp|sync) ').Count 0 'ビルド失敗で送信しない'
}

$production=@('common.ps1','check-production.ps1','production_check.rb')
function Assert-ProductionCleanup($s) {
    Assert-True ($s.JsonPath -ne '') '実際に overrides ファイルを渡した'
    Assert-True (-not (Test-Path $s.JsonPath)) '一時 JSON を削除'
    Assert-Equal @(Get-ChildItem -File -Recurse $s.Temp).Count 0 '一時フォルダに残さない'
}
Add-Case 'production' 'JSON は ASCII・command は runner の3要素・一時ファイル削除' $production {
    $null=Invoke-Subject $s 'check-production.ps1'
    Assert-Success $s
    Assert-True ($s.JsonBytes.Count -gt 0) 'JSON のバイトを取得'
    Assert-Equal @($s.JsonBytes | Where-Object { $_ -gt 127 }).Count 0 '非 ASCII バイトなし'
    $json=$s.JsonText | ConvertFrom-Json
    $cmd=@($json.containerOverrides[0].command)
    Assert-Equal $cmd.Count 3 'command は3要素'
    Assert-Equal $cmd[0] 'bin/rails' 'rails'; Assert-Equal $cmd[1] 'runner' 'runner'
    Assert-True (($cmd[-2..-1] -join ' ') -ne './bin/rails server') 'server 起動で db:prepare を流さない'
    Assert-True ($cmd[2] -match '日本語のテスト') '非 ASCII のコードを失わず渡す'
    Assert-ProductionCleanup $s
}
Add-Case 'production' 'Ruby コードは7000文字以内' @('production_check.rb') {
    $code=[IO.File]::ReadAllText((Join-Path $Repo 'deploy/production_check.rb'))
    Assert-True ($code.Length -gt 0 -and $code.Length -le 7000) "コード長 $($code.Length)"
}
Add-Case 'production' 'タスク終了コード1を失敗として扱い一時ファイル削除' $production {
    $s.TaskExit=1
    $null=Invoke-Subject $s 'check-production.ps1'
    Assert-Failure $s
    Assert-True (@(Calls $s aws '^ecs describe-tasks ').Count -gt 0) '終了コードを調べる'
    Assert-ProductionCleanup $s
}
foreach ($phase in @('wait','describe-tasks','logs')) {
    $value=$phase
    Add-Case 'production' "途中失敗でも起動タスクを stop-task・一時ファイル削除: $value" $production ({
        $s.FailPattern = switch ($value) { wait {'^aws ecs wait tasks-stopped '}; describe-tasks {'^aws ecs describe-tasks '}; logs {'^aws logs '} }
        $null=Invoke-Subject $s 'check-production.ps1'
        Assert-Failure $s
        Assert-True (@($s.Calls | Where-Object { "$($_.Name) $($_.Text)" -match $s.FailPattern }).Count -gt 0) '指定した途中失敗まで実行した'
        Assert-Equal @(Calls $s aws '^ecs run-task ').Count 1 '起動は1回'
        $stop=@(Calls $s aws '^ecs stop-task ')
        Assert-True ($stop.Count -gt 0) '失敗後も stop-task'
        Assert-True ($stop[0].Args -contains $s.TaskArn) '自分で起動したタスクだけ止める'
        Assert-ProductionCleanup $s
    }.GetNewClosure())
}

$leftovers=@('common.ps1','check-aws-leftovers.ps1')
foreach ($scenario in @('empty','remaining','failed','remaining-and-failed')) {
    $value=$scenario
    Add-Case 'leftovers' "結果と終了コード: $value" $leftovers ({
        $s.Mode='leftovers'; $s.Remaining=$value -in @('remaining','remaining-and-failed')
        if ($value -in @('failed','remaining-and-failed')) { $s.FailPattern='^aws rds describe-db-instances(?: |$)' }
        $null=Invoke-Subject $s 'check-aws-leftovers.ps1'
        $expected=switch ($value) { empty {0}; remaining {1}; default {2} }
        Assert-Equal $s.Exit $expected '終了コード'
        Assert-Equal $s.Error '' '集計して終了する'
        if ($expected -eq 2) { Assert-True ($s.Display -match '調べられなかった') 'API 失敗を明示' }
        if ($value -eq 'remaining') { Assert-True ($s.Display -match '残っている') '残存を明示' }
        Assert-True ($s.Display -notmatch 'arn:') 'ARN を表示しない'
        foreach ($call in $s.Calls) {
            Assert-Equal $call.Name 'aws' '見回りは AWS のみ'
            Assert-True ($call.Text -eq 'configure get region' -or $call.Args[1] -match '^(list-|describe-)') '読むだけの API'
        }
        foreach ($key in $s.LeftoverCommands) {
            Assert-True (@($s.Calls | Where-Object { ($_.Args[0..1] -join ' ') -eq $key }).Count -gt 0) "見回り対象 $key"
        }
    }.GetNewClosure())
}

# AWS CLI 2.39.3 output skeletons and bundled botocore service-2.json shapes.
# Nonempty responses ensure a misspelled key cannot silently pass as an empty list.
# CloudFront distributions use the projection in the script's --query.
$remainingResponses = [ordered]@{
    'ecs list-clusters' = '{"clusterArns":["arn:aws:ecs:ap-southeast-2:000000000000:cluster/hontomo-fixture"]}'
    'elbv2 describe-load-balancers' = '{"LoadBalancers":[{"LoadBalancerName":"hontomo-fixture"}]}'
    'elbv2 describe-target-groups' = '{"TargetGroups":[{"TargetGroupName":"hontomo-fixture"}]}'
    'rds describe-db-instances' = '{"DBInstances":[{"DBInstanceIdentifier":"hontomo-fixture"}]}'
    'rds describe-db-snapshots' = '{"DBSnapshots":[{"DBSnapshotIdentifier":"hontomo-fixture","DBInstanceIdentifier":"hontomo-fixture"}]}'
    'rds describe-db-instance-automated-backups' = '{"DBInstanceAutomatedBackups":[{"DBInstanceIdentifier":"hontomo-fixture"}]}'
    'rds describe-db-parameter-groups' = '{"DBParameterGroups":[{"DBParameterGroupName":"hontomo-fixture"}]}'
    'rds describe-db-subnet-groups' = '{"DBSubnetGroups":[{"DBSubnetGroupName":"hontomo-fixture"}]}'
    'ecr describe-repositories' = '{"repositories":[{"repositoryName":"hontomo-fixture"}]}'
    's3api list-buckets' = '{"Buckets":[{"Name":"hontomo-fixture"}]}'
    'cloudfront list-distributions' = '[{"Id":"D_FIXTURE","Comment":"hontomo-fixture"}]'
    'cloudfront list-functions' = '{"FunctionList":{"Quantity":1,"Items":[{"Name":"hontomo-fixture"}]}}'
    'cloudfront list-origin-access-controls' = '{"OriginAccessControlList":{"Quantity":1,"Items":[{"Name":"hontomo-fixture"}]}}'
    'cloudfront list-response-headers-policies' = '{"ResponseHeadersPolicyList":{"Quantity":1,"Items":[{"ResponseHeadersPolicy":{"ResponseHeadersPolicyConfig":{"Name":"hontomo-fixture"}}}]}}'
    'ssm describe-parameters' = '{"Parameters":[{"Name":"/hontomo/fixture"}]}'
    'logs describe-log-groups' = '{"logGroups":[{"logGroupName":"/hontomo/fixture"}]}'
    'sns list-topics' = '{"Topics":[{"TopicArn":"arn:aws:sns:ap-southeast-2:000000000000:hontomo-fixture"}]}'
    'cloudwatch describe-alarms' = '{"MetricAlarms":[{"AlarmName":"hontomo-fixture"}],"CompositeAlarms":[]}'
    'ec2 describe-vpcs' = '{"Vpcs":[{"VpcId":"vpc-fixture","Tags":[{"Key":"Project","Value":"hontomo"}]}]}'
    'ec2 describe-network-interfaces' = '{"NetworkInterfaces":[{"NetworkInterfaceId":"eni-fixture","Description":"hontomo-fixture","Groups":[],"TagSet":[]}]}'
    'ec2 describe-security-groups' = '{"SecurityGroups":[{"GroupName":"hontomo-fixture","Tags":[]}]}'
    'ec2 describe-nat-gateways' = '{"NatGateways":[{"NatGatewayId":"nat-fixture","State":"available"}]}'
    'ec2 describe-addresses' = '{"Addresses":[{"AllocationId":"eipalloc-fixture"}]}'
    'iam list-roles' = '{"Roles":[{"RoleName":"hontomo-fixture"}]}'
}
foreach ($entry in $remainingResponses.GetEnumerator()) {
    $key=$entry.Key; $response=$entry.Value
    Add-Case 'leftovers' "AWS 出力の形で1種類だけ残存: $key" $leftovers ({
        $s.Mode='leftovers'; $s.LeftoverResponses[$key]=$response
        $null=Invoke-Subject $s 'check-aws-leftovers.ps1'
        Assert-Equal $s.Error '' '例外なし'
        Assert-Equal $s.Exit 1 '残存を終了コード1で検出'
        Assert-Equal ([regex]::Matches($s.Display, '残っている：').Count) 1 '対象の1種類を検出'
        Assert-Equal ([regex]::Matches($s.Display, '(?m)^なし：').Count) 23 'ほかの23種類は空'
        Assert-True ($s.Display -notmatch '調べられなかった|arn:|000000000000') '失敗や識別情報の表示なし'
        Assert-Equal $s.ReadChecks.Count 24 '24種類すべて確認'
    }.GetNewClosure())
}
foreach ($pair in @(
    @('cloudfront list-functions','FunctionList'),
    @('cloudfront list-origin-access-controls','OriginAccessControlList'),
    @('cloudfront list-response-headers-policies','ResponseHeadersPolicyList')
)) {
    $key=$pair[0]; $listKey=$pair[1]
    Add-Case 'leftovers' "一覧の続きは確認不能: $key" $leftovers ({
        $s.Mode='leftovers'
        $s.LeftoverResponses[$key]=(@{ $listKey=@{Quantity=0;Items=@();NextMarker='fixture-next'} } | ConvertTo-Json -Depth 5 -Compress)
        $null=Invoke-Subject $s 'check-aws-leftovers.ps1'
        Assert-Equal $s.Error '' '集計して終了'
        Assert-Equal $s.Exit 2 '続きがあれば終了コード2'
        Assert-True ($s.Display -match '調べられなかった' -and $s.Display -notmatch '全部ありません') '未確認を空としない'
    }.GetNewClosure())
}

Add-Case 'leftovers' 'OAC が0件なら「なし」と数える' $leftovers {
    $s.Mode='leftovers'
    $null=Invoke-Subject $s 'check-aws-leftovers.ps1'
    Assert-Equal $s.Error '' '例外なし'
    Assert-True ($s.Display -match '(?m)^なし：CloudFront の OAC$') 'OAC を「なし」と表示'
    Assert-True ($s.Display -notmatch '調べられなかった') '調べられなかったものはない'
    Assert-True ($s.Display -match '全部ありません') '全部なしと表示'
    Assert-Equal $s.Exit 0 '終了コード'
    $oac=@(Calls $s aws '^cloudfront list-origin-access-controls ')
    Assert-Equal $oac.Count 1 'OAC の確認は1回'
    Assert-True ($oac[0].Args -contains '--no-paginate') '自動のページ送りを止める'
}
Add-Case 'leftovers' '返事が空なら「なし」とせず確認不能' $leftovers {
    $s.Mode='leftovers'; $s.LeftoverResponses['ecs list-clusters']=''
    $null=Invoke-Subject $s 'check-aws-leftovers.ps1'
    Assert-Equal $s.Error '' '集計して終了'
    Assert-Equal $s.Exit 2 '空の返事は終了コード2'
    Assert-True ($s.Display -match '(?m)^調べられなかった：ECS クラスター$' -and $s.Display -notmatch '全部ありません') '空の返事を0件としない'
}
foreach ($file in @('common.ps1','deploy-backend.ps1','deploy-frontend.ps1','check-production.ps1','check-aws-leftovers.ps1')) {
    $value=$file
    Add-Case 'static' "構文: $value" @($value) ({ $null=Read-Ast (Join-Path $Repo "deploy/$value") }.GetNewClosure())
    Add-Case 'static' "Terraform apply/destroy 実行なし: $value" @($value) ({
        Assert-NoTerraformMutation (Read-Ast (Join-Path $Repo "deploy/$value"))
    }.GetNewClosure())
}

# Harness self-checks are separate from subject cases and never counted as green deployment tests.
# These exercise pipeline mocks, exit propagation, the parser and display-only exclusions.
function Test-Harness {
    $null=Read-Ast $PSCommandPath
    foreach ($source in @('terraform apply','& terraform destroy','Invoke-Tool -Name terraform -Arguments @("-chdir=terraform","apply")','$a=@("destroy"); Invoke-Tool -Name terraform -Arguments $a')) {
        $t=$null; $e=$null
        $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$t,[ref]$e)
        $rejected=$false
        try { Assert-NoTerraformMutation $ast } catch { $rejected=$true }
        Assert-True $rejected "静的検査は危険な呼び出しを検出: $source"
    }
    $t=$null; $e=$null
    Assert-NoTerraformMutation ([Management.Automation.Language.Parser]::ParseInput('Write-Host "terraform apply stage2.tfplan"',[ref]$t,[ref]$e))
    $probe=New-Fixture
    try {
        # The probe operation does not load a production script.
        $ps=[powershell]::Create()
        try {
            [void]$ps.AddScript($SandboxCode.ToString().Replace('. $subject', '# no subject for probe')).AddArgument($probe).AddArgument('').AddArgument('probe').AddArgument(@{})
            $null=$ps.Invoke()
            Assert-Equal $ps.Streams.Error.Count 0 "モック実行エラー $($ps.Streams.Error -join ' / ')"
            Assert-Equal $probe.Error '' 'モックの自己検証'
            Assert-Equal $probe.Calls.Count 1 'モックの呼び出し件数'
            Assert-Equal $probe.Calls[0].Input $probe.Password 'パイプライン入力の自己検証'
            Assert-Equal $probe.Calls[0].Text 'login --password-stdin fixture' '引数記録の自己検証'
        } finally { $ps.Dispose() }
        $probe.Calls.Clear()
        $ps=[powershell]::Create()
        try {
            [void]$ps.AddScript($SandboxCode.ToString().Replace('. $subject', '# no subject for probe')).AddArgument($probe).AddArgument('').AddArgument('probe-tools').AddArgument(@{})
            $out=@($ps.Invoke())
            Assert-Equal $ps.Streams.Error.Count 0 '5つの道具のモック実行'
            Assert-Equal $probe.Error '' '5つの道具のモック例外なし'
            Assert-Equal $probe.Calls.Count 5 '5つとも関数で受け取る'
            Assert-Equal $out[0] $probe.Root 'Git が使い捨てフォルダを返す'
            Assert-Equal $probe.Calls[3].Text 'build --platform linux/amd64 --provenance=false --sbom=false -t fixture backend' 'Docker の全引数を保持'
        } finally { $ps.Dispose() }
        $probe.FailPattern='^docker login '
        $ps=[powershell]::Create()
        try {
            [void]$ps.AddScript($SandboxCode.ToString().Replace('. $subject', '# no subject for probe')).AddArgument($probe).AddArgument('').AddArgument('probe').AddArgument(@{})
            $null=$ps.Invoke()
            Assert-Equal $probe.Exit 23 'モックの非0終了コード'
        } finally { $ps.Dispose() }
        $ps=[powershell]::Create()
        try {
            [void]$ps.AddScript($SandboxCode.ToString().Replace('. $subject', '# no subject for probe')).AddArgument($probe).AddArgument('').AddArgument('probe-unknown').AddArgument(@{})
            $null=$ps.Invoke()
            Assert-Equal $probe.Unexpected.Count 1 '未定義呼び出しを記録'
            Assert-True ($probe.Error -match 'MOCK:') '未定義呼び出しを失敗にする'
        } finally { $ps.Dispose() }
        $ps=[powershell]::Create()
        try {
            $exitProbe=Join-Path $probe.Temp 'exit-probe.ps1'
            [IO.File]::WriteAllText($exitProbe, 'exit 2')
            [void]$ps.AddScript('param($path) & $path; $global:LASTEXITCODE').AddArgument($exitProbe)
            $out=$ps.Invoke()
            Assert-Equal ([int]$out[-1]) 2 '同プロセスの & 呼び出しで exit 2 を取得'
        } finally { $ps.Dispose() }
    } finally { Remove-Item -LiteralPath $probe.Root -Recurse -Force }
}

try { Test-Harness } catch { Write-Output "HARNESS ERROR: $_ $($_.ScriptStackTrace)"; exit 1 }
Write-Output 'HARNESS OK: 構文・静的検査・モックの標準入力・exit の取得'
foreach ($case in $Cases) {
    $s=$null; $reason=''; $ok=$false
    try {
        foreach ($file in $case.Files) {
            if (-not (Test-Path (Join-Path $Repo "deploy/$file"))) { throw "未実装: deploy/$file" }
            if ($file -like '*.ps1') { $null=Read-Ast (Join-Path $Repo "deploy/$file") }
        }
        $s=New-Fixture
        & $case.Body
        $ok=$true
    } catch { $reason=$_.ToString() }
    finally {
        if ($null -ne $s) { Remove-Item -LiteralPath $s.Root -Recurse -Force }
    }
    $Results.Add([pscustomobject]@{Group=$case.Group;Name=$case.Name;Pass=$ok;Reason=$reason})
    $label=if ($ok) {'PASS'} else {'FAIL'}
    Write-Output "$label [$($case.Group)] $($case.Name) $reason"
}
foreach ($group in $Results | Group-Object Group) {
    $red=@($group.Group | Where-Object { -not $_.Pass }).Count
    Write-Output "GROUP $($group.Name): red=$red total=$($group.Count)"
}
$failed=@($Results | Where-Object { -not $_.Pass }).Count
Write-Output "TOTAL: pass=$($Results.Count-$failed) fail=$failed total=$($Results.Count)"
if ($failed) { exit 1 }
exit 0
