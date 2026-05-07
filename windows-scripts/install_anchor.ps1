param(
    [string] $AnchorVersion = "1.0.1"
)

. "$PSScriptRoot\common.ps1"

Write-Host "=== Installing Anchor CLI $AnchorVersion in WSL ==="
Invoke-OpenrideWsl -Command @"
cargo install avm --git https://github.com/solana-foundation/anchor --tag v$AnchorVersion --locked --force
cargo install --git https://github.com/solana-foundation/anchor --tag v$AnchorVersion anchor-cli --locked --force
anchor --version
"@

Write-Host "=== Anchor installation complete ==="
