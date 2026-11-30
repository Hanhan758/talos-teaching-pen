# Windows 安装和卸载共用的 DSH 查找与密钥文件处理。
$PluginId = '@talos/teaching-pen'
$EnvName = 'DASHSCOPE_API_KEY'

function Pause-Exit([int]$Code) {
    Read-Host '按回车关闭' | Out-Null
    exit $Code
}

function Find-Dsh {
    $command = Get-Command 'dsh.cmd' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command.Path }

    $registration = Get-ItemProperty 'HKCU:\Software\DeepSeekHarness\Command' -ErrorAction SilentlyContinue
    if ($registration.Directory) {
        $cli = Join-Path $registration.Directory 'dsh.cmd'
        if (Test-Path -LiteralPath $cli -PathType Leaf) { return $cli }
    }

    $uninstallKeys = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    $installDirs = @(Get-ItemProperty -Path $uninstallKeys -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like '*DeepSeek*Harness*' -and $_.InstallLocation } |
        ForEach-Object { $_.InstallLocation })
    foreach ($root in @("$env:LOCALAPPDATA\Programs", $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        if ($root -and (Test-Path -LiteralPath $root -PathType Container)) {
            $installDirs += @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -like '*DeepSeek*' -or $_.Name -like '*Harness*' } |
                ForEach-Object { $_.FullName })
        }
    }
    foreach ($directory in $installDirs) {
        $cli = Join-Path $directory 'resources\runtime\cli\bin\dsh.cmd'
        if (Test-Path -LiteralPath $cli -PathType Leaf) { return $cli }
    }

    Write-Host '没自动找到 DeepSeek Harness。可从开始菜单中应用的快捷方式查看安装位置。'
    $manual = (Read-Host '请粘贴 Harness 安装目录或 dsh.cmd 的完整路径').Trim().Trim('"')
    if ($manual) {
        if ((Split-Path -Leaf $manual) -ieq 'dsh.cmd' -and (Test-Path -LiteralPath $manual -PathType Leaf)) {
            return (Get-Item -LiteralPath $manual).FullName
        }
        $cli = Join-Path $manual 'resources\runtime\cli\bin\dsh.cmd'
        if (Test-Path -LiteralPath $cli -PathType Leaf) { return (Get-Item -LiteralPath $cli).FullName }
    }
    throw '找不到 dsh.cmd。请先安装 DeepSeek Harness，并确认安装目录。'
}

function Set-DashScopeKey([string]$File, [string]$Value) {
    $exists = [IO.File]::Exists($File)
    if (-not $exists -and -not $Value) { return }
    $text = if ($exists) { [IO.File]::ReadAllText($File) } else { '' }
    # 跳过其他变量完整的引号值（可跨行），仅移除当前变量的定义。
    $assignments = '(?m)^[ \t]*(?:export[ \t]+)?(?<name>[A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*(?:"[^"]*"|''[^'']*''|`[^`]*`|[^\r\n]*)[^\r\n]*(?:\r?\n|$)'
    $newText = [regex]::Replace($text, $assignments, {
        param($match)
        if ($match.Groups['name'].Value -ceq $EnvName) { return '' }
        return $match.Value
    })
    if ($Value) {
        if ($Value -notmatch '^[A-Za-z0-9_.-]+$') { throw '密钥包含意外字符，请重新复制百炼 API Key。' }
        $newline = if ($text.Contains("`r`n")) { "`r`n" } elseif ($text.Contains("`n")) { "`n" } else { [Environment]::NewLine }
        if ($newText -and -not $newText.EndsWith("`n")) { $newText += $newline }
        $newText += "$EnvName=$Value$newline"
    }
    if ($text -ceq $newText) { return }
    $temporary = [IO.Path]::Combine([IO.Path]::GetDirectoryName($File), [IO.Path]::GetRandomFileName())
    try {
        [IO.File]::WriteAllText($temporary, $newText, (New-Object System.Text.UTF8Encoding($false)))
        if ($exists) {
            [IO.File]::Replace($temporary, $File, [System.Management.Automation.Language.NullString]::Value)
        } else {
            [IO.File]::Move($temporary, $File)
        }
    } finally {
        if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
    }
}
