. "$PSScriptRoot\common.ps1"

Write-Host "=== Checking Openride WSL toolchain ==="
Invoke-OpenrideWsl -Command @'
echo "WSL distro: $(lsb_release -ds 2>/dev/null || cat /etc/os-release | sed -n 's/^PRETTY_NAME=//p')"
echo "Rust:"
rustc --version
cargo --version
echo "Solana:"
solana --version
echo "Anchor:"
anchor --version
echo "Surfpool:"
surfpool --version
echo "Node/Yarn:"
node --version
npm --version
yarn --version
'@

Write-Host "=== All WSL tools verified ==="
