$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
. (Join-Path $repoRoot "windows-scripts\common.ps1")

Write-Host "Starting Solana local validator with OpenRide deployed."
Write-Host "Keep this terminal open while running the mobile demo."

$cmd = "anchor build --ignore-keys && mkdir -p .anchor && solana-test-validator --reset --ledger .anchor/mobile-demo-ledger --bind-address 127.0.0.1 --rpc-port 8899 --bpf-program 7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE target/deploy/openride.so"
Invoke-OpenrideWsl -InWorkspace -Command $cmd
