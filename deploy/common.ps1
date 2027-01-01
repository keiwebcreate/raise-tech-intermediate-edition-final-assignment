# デプロイ用のスクリプトが読み込む、共通の部品。単独では流さない。手順は docs/deployment.md。
# 決まり：
#   ・AWS はシドニー（ap-southeast-2）だけ
#   ・秘密の値（ECR のパスワードなど）は、表示も引数にもしない。ARN とアカウント ID は表示しない
#   ・AWS の部品を作る・消すのはしない。plan を見て確かめた人が、terraform のコマンドを打つ

$ErrorActionPreference = 'Stop'

$script:Region = 'ap-southeast-2'

# 表示する文から、ARN とアカウント ID（12桁の数字）を伏せる
function Hide-SensitiveText([string]$Text) {
    return $Text -replace 'arn:[^\s"'']+', '(ARN は伏せます)' -replace '(?<!\d)\d{12}(?!\d)', '************'
}

# 外のコマンドを流して、標準出力の文字を返す。終了コードが 0 でなければ止まる。
# 外のコマンドは必ずこれを通す（失敗を見落とさないため）。InputText は標準入力にだけ渡す。
function Invoke-Tool {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string[]]$Arguments,
        [string]$InputText
    )

    # 終了コードは下で自分で確かめる
    $PSNativeCommandUseErrorActionPreference = $false
    $global:LASTEXITCODE = 0
    $lines = [Collections.Generic.List[string]]::new()
    # 進み具合やエラーの文（標準エラー）は、伏せ字にしてすぐ表示する。標準出力は表示せずに集める
    $receive = {
        if ($_ -is [Management.Automation.ErrorRecord]) { Write-Host (Hide-SensitiveText $_.ToString()) }
        else { $lines.Add([string]$_) }
    }
    if ($InputText) { $InputText | & $Name @Arguments 2>&1 | ForEach-Object $receive }
    else { & $Name @Arguments 2>&1 | ForEach-Object $receive }

    if ($LASTEXITCODE -ne 0) {
        # ビルドの原因は標準出力に出ることが多いので、失敗したときは表示する。秘密を渡したとき（InputText）は出さない
        if (-not $InputText) { foreach ($line in $lines) { Write-Host (Hide-SensitiveText $line) } }
        # 引数や出力は、例外の文に入れない（秘密の値やアカウント ID が入りうる）
        throw "$Name が終了コード $LASTEXITCODE で失敗しました。上に出ている文を確かめてください。"
    }
    return ($lines -join "`n").Trim()
}

# AWS の設定と環境変数のリージョンが、シドニー以外なら止まる
function Assert-Region {
    try { $configured = Invoke-Tool -Name aws -Arguments @('configure', 'get', 'region') }
    catch { $configured = '' }
    if ($configured -cne $script:Region) {
        throw "AWS のリージョンが「$configured」です。$($script:Region)（シドニー）にしてください（aws configure set region $($script:Region)）。"
    }
    foreach ($name in 'AWS_REGION', 'AWS_DEFAULT_REGION') {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value -and $value -cne $script:Region) {
            throw "環境変数 $name が $value です。$($script:Region)（シドニー）にするか、消してください。"
        }
    }
}

# Git だけを見る。本体のフォルダ・main・変更なし・origin/main と同じ、を確かめて、リポジトリの一番上の場所を返す
function Assert-MainRepository {
    # 一番上へ移ってから比べる（移る前だと --git-dir と --git-common-dir の書き方が違って、誤って止まる）
    Set-Location $PSScriptRoot
    Set-Location (Invoke-Tool -Name git -Arguments @('rev-parse', '--show-toplevel'))
    $root = (Get-Location).ProviderPath

    $gitDir = [IO.Path]::GetFullPath((Invoke-Tool -Name git -Arguments @('rev-parse', '--git-dir')), $root)
    $commonDir = [IO.Path]::GetFullPath((Invoke-Tool -Name git -Arguments @('rev-parse', '--git-common-dir')), $root)
    if ($gitDir -ne $commonDir) {
        throw 'ここは作業用のフォルダ（worktree）です。デプロイは本体のフォルダから流してください。'
    }
    $branch = Invoke-Tool -Name git -Arguments @('branch', '--show-current')
    if ($branch -cne 'main') {
        throw "今のブランチは「$branch」です。デプロイは main でだけ流します（git switch main）。"
    }
    if (Invoke-Tool -Name git -Arguments @('status', '--porcelain')) {
        throw '手元に変更があります。デプロイは変更のない main でだけ流します（コミットするか、片付けてください）。'
    }
    $null = Invoke-Tool -Name git -Arguments @('fetch', 'origin', 'main')
    $head = Invoke-Tool -Name git -Arguments @('rev-parse', 'HEAD')
    $remote = Invoke-Tool -Name git -Arguments @('rev-parse', 'origin/main')
    if ($head -cne $remote) {
        throw 'main が origin/main と違います（git pull --ff-only で最新にしてください）。'
    }
    return $root
}

# AWS に触るスクリプトが、最初に呼ぶ。リポジトリの一番上の場所を返す
function Initialize-Deploy {
    Assert-Region
    return Assert-MainRepository
}

# terraform の出力を読む（一番上のフォルダで呼ぶ）。空なら止まる
function Get-TerraformOutput([Parameter(Mandatory)][string]$Name) {
    $hint = "terraform の出力 $Name が読めません。先に段階1（ecs_service_name は段階2）を終えてください（docs/deployment.md）。"
    try { $value = Invoke-Tool -Name terraform -Arguments @('-chdir=terraform', 'output', '-raw', $Name) }
    catch { throw $hint }
    if (-not $value) { throw $hint }
    return $value
}
