$ErrorActionPreference = 'Stop'
$codexPath = (Get-Command codex.exe -CommandType Application).Source
$nodePath = (Get-Command node.exe -CommandType Application).Source
$encrypted = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'worker.key')
$secure = ConvertTo-SecureString -String $encrypted.Trim()
$secret = [Net.NetworkCredential]::new('', $secure).Password
$secret | & $nodePath (Join-Path $PSScriptRoot 'repair-desk.mjs') $codexPath
exit $LASTEXITCODE
