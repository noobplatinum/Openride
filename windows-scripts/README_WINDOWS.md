# Openride Windows scripts

Folder ini berisi pengganti PowerShell untuk file `.sh` di root repo. Script `.ps1` dijalankan dari Windows PowerShell, tetapi toolchain Solana/Anchor-nya berjalan di WSL Ubuntu karena itu jalur Windows yang paling stabil untuk Anchor.

Default distro: `Ubuntu-22.04`. Kalau nama distro berbeda, set dulu:

```powershell
$env:OPENRIDE_WSL_DISTRO = "Nama-Distro-Anda"
```

## Yang sudah disiapkan

- WSL Ubuntu 22.04
- Paket build Linux: `build-essential`, `pkg-config`, `libssl-dev`, `libudev-dev`, `curl`, `git`
- Rust `1.89.0` + `rustfmt` + `clippy`
- Solana/Agave CLI `3.1.10`
- AVM `1.0.1`
- Anchor CLI `1.0.1`, dikompilasi dari source agar cocok dengan Ubuntu 22.04
- Surfpool CLI `1.2.1`
- Node.js `24.x`
- Yarn `1.x`
- Dependency JavaScript proyek, termasuk `@coral-xyz/anchor` yang dipakai oleh `tests/openride.ts`

## Urutan pakai

Dari root repo Windows:

```powershell
.\windows-scripts\setup_env.ps1
```

Install atau refresh dependency JavaScript:

```powershell
.\windows-scripts\setup_env.ps1
powershell -NoProfile -Command ". .\windows-scripts\common.ps1; Invoke-OpenrideWsl -InWorkspace -Command 'yarn install'"
```

Jalankan test:

```powershell
.\windows-scripts\run_test.ps1
```

## Padanan `.sh`

- `install_anchor.sh` -> `.\windows-scripts\install_anchor.ps1`
- `setup_env.sh` -> `.\windows-scripts\setup_env.ps1`
- `run_build.sh` -> `.\windows-scripts\run_build.ps1`
- `run_test.sh` -> `.\windows-scripts\run_test.ps1`
- `legacy_test.sh` -> `.\windows-scripts\legacy_test.ps1`
- `test_help.sh` -> `.\windows-scripts\test_help.ps1`
