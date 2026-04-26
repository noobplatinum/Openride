#!/bin/bash
set -e

# Setup PATH
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"

echo "=== Installing AVM (Anchor Version Manager) ==="
cargo install --git https://github.com/coral-xyz/anchor avm --force 2>&1

echo "=== Installing Anchor (latest) ==="
avm install latest 2>&1
avm use latest 2>&1

echo "=== Verifying Anchor ==="
anchor --version

echo "=== Anchor installation complete ==="
