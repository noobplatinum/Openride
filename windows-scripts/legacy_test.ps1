. "$PSScriptRoot\common.ps1"

Invoke-OpenrideWsl -InWorkspace -Command "anchor test --validator legacy"
