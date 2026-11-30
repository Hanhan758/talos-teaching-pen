# 从 DeepSeek Harness 移除插件注册，保留插件目录和画布。
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
$Dir = Split-Path -Parent $PSScriptRoot

try {
    Write-Host 'TALOS 教学画笔 · Windows 卸载'
    $Dsh = Find-Dsh
    & $Dsh plugin --profile desktop remove $PluginId
    if ($LASTEXITCODE -ne 0) { throw "Harness 移除插件失败（退出码 $LASTEXITCODE），请检查上面的命令输出。" }
} catch {
    Write-Host "卸载失败：$($_.Exception.Message)"
    Pause-Exit 1
}
Write-Host '已从 Harness 移除教学画笔。请保存当前工作，从托盘完全退出并重新打开 DeepSeek Harness。'
if ((Read-Host '同时移除本文件夹 .env 中的百炼 API Key 吗？[y/N]') -match '^[yY]$') {
    try {
        Set-DashScopeKey (Join-Path $Dir '.env') ''
        Write-Host '本文件夹的 .env 中已无百炼 API Key。'
    } catch {
        Write-Host "插件已移除，清除百炼密钥失败：$($_.Exception.Message)"
        Pause-Exit 1
    }
}
Write-Host '画布保存在本文件夹的 data\ 目录。'
Pause-Exit 0
