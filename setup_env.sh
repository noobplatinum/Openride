#!/bin/bash
set -e

# Setup PATH
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"

# Add to bashrc if not already there
if ! grep -q '.cargo/bin' "$HOME/.bashrc" 2>/dev/null; then
    echo 'export PATH="$HOME/.cargo/bin:$PATH"' >> "$HOME/.bashrc"
fi
if ! grep -q 'solana/install' "$HOME/.bashrc" 2>/dev/null; then
    echo 'export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"' >> "$HOME/.bashrc"
fi

echo "=== Checking Rust ==="
rustc --version
cargo --version

echo "=== Checking Solana ==="
solana --version

echo "=== All tools verified ==="
