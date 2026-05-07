$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$script:WslDistro = if ($env:OPENRIDE_WSL_DISTRO) { $env:OPENRIDE_WSL_DISTRO } else { "Ubuntu-22.04" }

function ConvertTo-BashSingleQuotedString {
    param(
        [Parameter(Mandatory = $true)]
        [string] $Value
    )

    return "'" + ($Value -replace "'", "'\''") + "'"
}

function ConvertTo-WslPath {
    param(
        [Parameter(Mandatory = $true)]
        [string] $WindowsPath
    )

    $fullPath = [IO.Path]::GetFullPath($WindowsPath)
    if ($fullPath -match '^([A-Za-z]):\\(.*)$') {
        $drive = $Matches[1].ToLowerInvariant()
        $rest = $Matches[2] -replace '\\', '/'
        return "/mnt/$drive/$rest"
    }

    throw "Path Windows tidak dikenali untuk WSL: $WindowsPath"
}

function Invoke-OpenrideWsl {
    param(
        [Parameter(Mandatory = $true)]
        [string] $Command,

        [switch] $InWorkspace
    )

    $repoRoot = Split-Path -Parent $PSScriptRoot
    $workspace = Join-Path $repoRoot "openride"
    $wslWorkspace = ConvertTo-WslPath -WindowsPath $workspace

    $pathSetup = 'export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$HOME/.local/share/solana/install/active_release/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"'
    $parts = @("#!/usr/bin/env bash", "set -e", $pathSetup)
    if ($InWorkspace) {
        $parts += "cd $(ConvertTo-BashSingleQuotedString $wslWorkspace)"
    }
    $parts += $Command
    $bashCommand = $parts -join "`n"

    if ($env:OPENRIDE_DEBUG_WSL) {
        Write-Host $bashCommand
    }

    $tempScript = Join-Path ([IO.Path]::GetTempPath()) ("openride-wsl-" + [Guid]::NewGuid().ToString("N") + ".sh")
    Set-Content -LiteralPath $tempScript -Value $bashCommand -NoNewline -Encoding ASCII

    try {
        $wslScript = ConvertTo-WslPath -WindowsPath $tempScript
        & wsl.exe -d $script:WslDistro -- bash $wslScript
        if ($LASTEXITCODE -ne 0) {
            throw "Command WSL gagal dengan exit code $LASTEXITCODE"
        }
    }
    finally {
        Remove-Item -LiteralPath $tempScript -Force -ErrorAction SilentlyContinue
    }
}
