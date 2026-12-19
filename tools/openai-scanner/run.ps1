# OpenAI 账户自动扫描 - PowerShell 一键脚本
# 
# 用法：
#   .\tools\openai-scanner\run.ps1
#   .\tools\openai-scanner\run.ps1 -DryRun
#   .\tools\openai-scanner\run.ps1 -BatchSize 5

param(
    [string]$ApiKey,
    [switch]$DryRun,
    [int]$BatchSize = 3,
    [string]$ApiUrl = "https://outlook-email.tempmail16.workers.dev"
)

$ErrorActionPreference = "Stop"

# 设置代理
$env:ALL_PROXY = "socks5h://127.0.0.1:10808"

# 检查 API Key
if (-not $ApiKey) {
    Write-Host "错误：必须提供 API Key" -ForegroundColor Red
    Write-Host "用法：.\tools\openai-scanner\run.ps1 -ApiKey <your-key>"
    exit 1
}

# 构建参数
$scanArgs = @(
    "tools/openai-scanner/scan.js",
    "--api-key", $ApiKey,
    "--batch-size", $BatchSize,
    "--api-url", $ApiUrl
)

if ($DryRun) {
    $scanArgs += "--dry-run"
}

Write-Host "=== OpenAI 账户自动扫描 ===" -ForegroundColor Cyan
Write-Host "模式: $(if ($DryRun) { '预览' } else { '执行' })"
Write-Host "每批: $BatchSize 个账户"
Write-Host ""

# 执行扫描
node @scanArgs

# 检查是否生成了 to-move.txt
$moveFile = "tools/openai-scanner/to-move.txt"
if (Test-Path $moveFile) {
    $count = (Get-Content $moveFile | Where-Object { $_ -match '@' }).Count
    
    if ($count -gt 0 -and -not $DryRun) {
        Write-Host ""
        Write-Host "=== 执行移动 ===" -ForegroundColor Cyan
        
        # 生成并执行 SQL
        $emails = Get-Content $moveFile | Where-Object { $_ -match '@' }
        $inClause = ($emails | ForEach-Object { "'$_'" }) -join ","
        $sql = "UPDATE accounts SET group_id = 2, updated_at = CURRENT_TIMESTAMP WHERE email IN ($inClause)"
        
        # 加载环境变量
        $devVars = Get-Content "A:/cloudflare/.dev.vars" | Where-Object { $_ -match '=' }
        foreach ($line in $devVars) {
            $parts = $line -split '=', 2
            [Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
        }
        
        # 执行
        Write-Host "移动 $count 个账户到 OpenAI 分组..."
        $result = npx wrangler d1 execute outlook-email-db --remote --command $sql 2>&1
        
        if ($result -match '"changes":\s*(\d+)') {
            Write-Host "✓ 成功移动 $($Matches[1]) 个账户" -ForegroundColor Green
        }
    }
}

Write-Host ""
Write-Host "完成！" -ForegroundColor Green
