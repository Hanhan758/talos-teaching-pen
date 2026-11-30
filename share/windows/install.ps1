# 从 Windows 安装包注册教学画笔。脚本与 common.ps1 均由安装.bat 调用。
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
$Dir = Split-Path -Parent $PSScriptRoot

try {
    Write-Host 'TALOS 教学画笔 · Windows 安装'
    foreach ($relative in @('dsh-plugin\package.json', 'dsh-plugin\server.mjs', 'dsh-plugin\web\index.html', 'config\providers.json')) {
        if (-not (Test-Path -LiteralPath (Join-Path $Dir $relative) -PathType Leaf)) {
            throw '安装包不完整。请下载插件的 Windows 安装包，右键选择「全部解压缩」，然后打开解压目录中的「安装.bat」。'
        }
    }
    if ($Dir -match '\\(Downloads|下载|Desktop|桌面)\\') {
        Write-Host '插件会一直从这个目录运行。建议先移到一个稳定的位置。'
        if ((Read-Host '仍要安装在这里吗？[y/N]') -notmatch '^[yY]$') { Pause-Exit 0 }
    }
    $Dsh = Find-Dsh
    Write-Host "找到 Harness：$Dsh"
    Write-Host '粘贴阿里云百炼 API Key 可新增或更换本机密钥。直接回车可沿用已有密钥或跳过。'
    $secure = Read-Host 'API Key' -AsSecureString
    if ($secure.Length) {
        $buffer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try {
            $key = ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($buffer)).Trim()
            if (-not $key) { throw '输入只包含空格，请重新运行安装程序。' }
            Set-DashScopeKey (Join-Path $Dir '.env') $key
            Write-Host '已保存百炼 API Key。'
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($buffer)
            $secure.Dispose()
            $key = $null
        }
    }
    $link = 'link:' + ((Join-Path $Dir 'dsh-plugin') -replace '\\', '/')
    & $Dsh plugin --profile desktop add $link
    if ($LASTEXITCODE -ne 0) { throw "Harness 注册插件失败（退出码 $LASTEXITCODE），请检查上面的命令输出。" }
    Write-Host '教学画笔已注册。请保存当前工作，从托盘完全退出 DeepSeek Harness，再从开始菜单打开，在侧栏选择「教学画笔」。'
} catch {
    Write-Host "安装失败：$($_.Exception.Message)"
    Pause-Exit 1
}
Pause-Exit 0
