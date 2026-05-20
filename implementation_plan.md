# OpenRide DAO Implementation Plan

## Background & Context

OpenRide is a P2P ride-hailing dApp on Solana with:
- **Smart contract** (Anchor/Rust): Escrow-based ride lifecycle — `request_ride` (passenger locks fare) → `complete_ride` (driver reveals preimage to claim)
- **P2P layer** (GunDB + WebRTC): Ride request broadcasting between peers
- **Mobile app** (React Native / Expo): Passenger & driver interfaces with QR code escrow flow

The final milestone is **DAO governance** — enabling the community (drivers + passengers) to collectively govern platform parameters, manage a shared treasury, and resolve disputes.

---

## What the DAO Should Do for OpenRide

Based on ride-hailing DAO best practices and the existing architecture:

| Capability | Description |
|:---|:---|
| **Platform fee governance** | Community votes on the platform commission percentage taken from each ride |
| **Treasury management** | A shared DAO treasury (funded by platform fees) that can only be spent via passed proposals |
| **Proposal & voting** | Any token-holder can create proposals; voting is token-weighted with time-bounded windows |
| **Parameter changes** | Govern min/max fare limits, dispute timeout durations, driver stake requirements |
| **Dispute resolution** | Passengers/drivers can escalate disputes to a DAO vote |

---

## User Review Required

> [!IMPORTANT]
> **Governance token strategy**: The plan below uses **SOL-based staking** (no custom SPL token) to keep the demo simple and testnet-friendly. If you want a custom governance token (e.g., `$RIDE`), the design changes significantly — we'd need a token mint, distribution, and token-weighted voting. Please confirm which approach you prefer.

> [!IMPORTANT]
> **Scope for demo vs production**: This plan is scoped for a **working testnet demo** that proves DAO governance on-chain. Production features like quadratic voting, delegation, and timelocks are noted but not implemented. Is this scope correct?

---

## Open Questions

1. **Custom token or SOL staking?** Using SOL staking is simpler for demo. A custom `$RIDE` SPL token is more realistic but adds minting/distribution complexity.
2. **Who can create proposals?** Anyone who has staked above a minimum threshold, or any wallet?
3. **Voting duration**: Should we use a fixed slot-based window (e.g., ~2 min on localnet for demo) or a timestamp-based duration?
4. **Should the DAO treasury collect fees from rides automatically?** This would require modifying the existing `complete_ride` instruction to skim a percentage into the treasury PDA.

---

## Architecture Overview

```mermaid
graph TB
    subgraph "On-Chain Program (Anchor)"
        DAO_CONFIG["DaoConfig PDA<br/>admin, fee_bps, min_fare,<br/>proposal_count, voting_period"]
        TREASURY["Treasury PDA<br/>DAO-controlled funds"]
        PROPOSAL["Proposal PDA<br/>title, description, votes,<br/>status, deadline"]
        VOTE_RECORD["VoteRecord PDA<br/>voter × proposal<br/>prevents double-voting"]
        RIDE["Ride PDA<br/>(existing escrow)"]
    end

    subgraph "Mobile App"
        GOV_SCREEN["Governance Screen<br/>proposals list, vote, create"]
        TREASURY_SCREEN["Treasury Screen<br/>balance, spending history"]
        RIDE_SCREEN["Ride Screen<br/>(existing)"]
    end

    GOV_SCREEN -->|create_proposal| PROPOSAL
    GOV_SCREEN -->|cast_vote| VOTE_RECORD
    GOV_SCREEN -->|execute_proposal| DAO_CONFIG
    TREASURY_SCREEN -->|view balance| TREASURY
    RIDE_SCREEN -->|complete_ride| RIDE
    RIDE -->|fee skim| TREASURY
    DAO_CONFIG -.->|governs| RIDE
```

---

## Proposed Changes

### On-Chain Program — `openride/programs/openride/src/`

This is the core of the DAO work. We add 6 new instructions and 4 new account types to the existing Anchor program.

---

#### [NEW] `state/dao_config.rs` — DAO Configuration Account

```rust
#[account]
pub struct DaoConfig {
    pub admin: Pubkey,           // 32 — initial deployer, later governed
    pub fee_basis_points: u16,   // 2  — platform fee (e.g., 250 = 2.5%)
    pub min_fare_lamports: u64,  // 8  — minimum ride fare
    pub proposal_count: u64,     // 8  — auto-increment proposal ID
    pub voting_period_slots: u64,// 8  — how many slots a vote stays open
    pub min_stake_to_propose: u64,// 8 — minimum SOL staked to create proposal
    pub bump: u8,                // 1
}
// Space: 8 + 32 + 2 + 8 + 8 + 8 + 8 + 1 = 75
```

#### [NEW] `state/treasury.rs` — DAO Treasury

```rust
#[account]
pub struct Treasury {
    pub dao_config: Pubkey,  // 32 — link back to config
    pub total_collected: u64,// 8  — cumulative fees collected
    pub bump: u8,            // 1
}
// Space: 8 + 32 + 8 + 1 = 49
```

#### [NEW] `state/proposal.rs` — Governance Proposal

```rust
#[account]
pub struct Proposal {
    pub id: u64,              // 8
    pub proposer: Pubkey,     // 32
    pub title: String,        // 4 + 64 max
    pub description: String,  // 4 + 256 max
    pub proposal_type: u8,    // 1 (0=fee_change, 1=treasury_spend, 2=param_change)
    pub proposed_value: u64,  // 8 — new fee_bps, spend amount, or param value
    pub recipient: Pubkey,    // 32 — for treasury_spend proposals
    pub votes_for: u64,       // 8
    pub votes_against: u64,   // 8
    pub deadline_slot: u64,   // 8
    pub status: u8,           // 1 (0=active, 1=passed, 2=rejected, 3=executed)
    pub bump: u8,             // 1
}
// Space: 8 + 8 + 32 + 68 + 260 + 1 + 8 + 32 + 8 + 8 + 8 + 1 + 1 = 443
```

#### [NEW] `state/vote_record.rs` — Double-Vote Prevention

```rust
#[account]
pub struct VoteRecord {
    pub voter: Pubkey,     // 32
    pub proposal: Pubkey,  // 32
    pub choice: bool,      // 1 (true = for, false = against)
    pub weight: u64,       // 8 — lamports staked at time of vote
    pub bump: u8,          // 1
}
// Space: 8 + 32 + 32 + 1 + 8 + 1 = 82
```

---

#### [NEW] `instructions/initialize_dao.rs`

Creates `DaoConfig` + `Treasury` PDAs. Called once by deployer.

```
Seeds: DaoConfig → [b"dao-config"], Treasury → [b"treasury"]
Signer: admin (deployer)
Args: fee_basis_points, voting_period_slots, min_stake_to_propose, min_fare_lamports
```

#### [NEW] `instructions/create_proposal.rs`

Creates a new `Proposal` PDA. Requires proposer to have SOL balance ≥ `min_stake_to_propose`.

```
Seeds: [b"proposal", proposal_id.to_le_bytes()]
Signer: proposer
Args: title, description, proposal_type, proposed_value, recipient
Side-effect: increments dao_config.proposal_count
```

#### [NEW] `instructions/cast_vote.rs`

Records a vote. Creates `VoteRecord` PDA to prevent double-voting. Vote weight = voter's SOL balance at time of voting.

```
Seeds VoteRecord: [b"vote", proposal_key, voter_key]
Signer: voter
Args: choice (bool)
Validation: proposal.status == Active, Clock::slot < proposal.deadline_slot
```

#### [NEW] `instructions/execute_proposal.rs`

After voting period ends, anyone can call this to finalize. If votes_for > votes_against, apply the change.

```
Signer: anyone (permissionless finalization)
Logic:
  - If proposal_type == 0 (fee_change): update dao_config.fee_basis_points
  - If proposal_type == 1 (treasury_spend): transfer lamports from Treasury PDA to recipient
  - If proposal_type == 2 (param_change): update dao_config.min_fare_lamports or voting_period
```

#### [MODIFY] `instructions/complete_ride.rs` (existing)

Add fee skimming: when a ride completes, `fee_basis_points` of the fare goes to the Treasury PDA, remainder to driver.

```diff
- **ride.to_account_info().try_borrow_mut_lamports()? -= fare;
- **ctx.accounts.driver.to_account_info().try_borrow_mut_lamports()? += fare;
+ let fee = fare * dao_config.fee_basis_points as u64 / 10_000;
+ let driver_amount = fare - fee;
+ **ride.to_account_info().try_borrow_mut_lamports()? -= fare;
+ **ctx.accounts.driver.to_account_info().try_borrow_mut_lamports()? += driver_amount;
+ **ctx.accounts.treasury.to_account_info().try_borrow_mut_lamports()? += fee;
```

#### [MODIFY] [lib.rs](file:///c:/Users/David%20P/Documents/VSC/Blockchain/openride/programs/openride/src/lib.rs)

Add the new instruction handlers to the `#[program]` module and wire up the new modules.

---

### Mobile App — `mobile-demo/`

#### [NEW] `src/dao.ts` — DAO client helpers

TypeScript functions to interact with the new DAO instructions:
- `initializeDao()` — one-time setup
- `createProposal()` — submit governance proposal
- `castVote()` — vote for/against
- `executeProposal()` — finalize after deadline
- `fetchDaoConfig()` — read DAO state
- `fetchProposals()` — list all proposals
- `fetchTreasuryBalance()` — read treasury

#### [MODIFY] [App.tsx](file:///c:/Users/David%20P/Documents/VSC/Blockchain/mobile-demo/App.tsx)

Add a **third tab** "DAO" alongside Passenger/Driver with:
- **DAO Dashboard**: Treasury balance, current fee %, active proposal count
- **Proposals List**: Cards showing title, votes for/against, status, time remaining
- **Create Proposal**: Form with type dropdown, value input, description
- **Vote Modal**: For/Against buttons with confirmation
- **Execute Button**: Appears when voting period has ended

#### [MODIFY] [solana.ts](file:///c:/Users/David%20P/Documents/VSC/Blockchain/mobile-demo/src/solana.ts)

Add PDA derivation helpers for DAO accounts and instruction discriminators.

---

### Tests — `openride/tests/`

#### [NEW] `tests/dao.ts`

Full test suite:
1. Initialize DAO with default config
2. Create a fee-change proposal
3. Cast votes (for and against)
4. Fail to double-vote (VoteRecord PDA collision)
5. Execute passed proposal → verify `fee_basis_points` changed
6. Create treasury-spend proposal → execute → verify lamport transfer
7. Complete a ride → verify fee skimmed to treasury
8. Reject proposal (votes_against > votes_for) → verify no state change

---

## File Summary

| Action | File | Purpose |
|:---:|:---|:---|
| NEW | `src/state/dao_config.rs` | DAO configuration account |
| NEW | `src/state/treasury.rs` | Treasury account |
| NEW | `src/state/proposal.rs` | Proposal account |
| NEW | `src/state/vote_record.rs` | Vote record (anti-double-vote) |
| NEW | `src/state/mod.rs` | State module barrel |
| NEW | `src/instructions/initialize_dao.rs` | Init DAO + treasury |
| NEW | `src/instructions/create_proposal.rs` | Create proposal |
| NEW | `src/instructions/cast_vote.rs` | Cast vote |
| NEW | `src/instructions/execute_proposal.rs` | Execute passed proposal |
| MODIFY | `src/instructions/mod.rs` | Wire new instructions |
| MODIFY | `src/lib.rs` | Add DAO handlers to program |
| MODIFY | `src/error.rs` | Add DAO-specific errors |
| NEW | `mobile-demo/src/dao.ts` | DAO client helpers |
| MODIFY | `mobile-demo/src/solana.ts` | PDA derivation for DAO |
| MODIFY | `mobile-demo/App.tsx` | DAO governance tab UI |
| NEW | `tests/dao.ts` | DAO test suite |

---

## Execution Order

```mermaid
gantt
    title DAO Implementation Phases
    dateFormat X
    axisFormat %s

    section Phase 1 — On-Chain
    State structs (4 files)          :a1, 0, 1
    Error codes                       :a2, 0, 1
    initialize_dao instruction        :a3, 1, 2
    create_proposal instruction       :a4, 2, 3
    cast_vote instruction             :a5, 3, 4
    execute_proposal instruction      :a6, 4, 5
    Modify complete_ride (fee skim)   :a7, 5, 6
    Wire lib.rs + mod.rs              :a8, 6, 7

    section Phase 2 — Tests
    DAO test suite                    :b1, 7, 9
    Build + anchor test              :b2, 9, 10

    section Phase 3 — Mobile
    dao.ts client helpers             :c1, 10, 11
    DAO tab UI in App.tsx             :c2, 11, 13
    Integration test on localnet      :c3, 13, 14
```

## Verification Plan

### Automated Tests
1. `anchor build` — ensure program compiles
2. `anchor test` — run full test suite including new `dao.ts` tests
3. Verify all 8 test cases pass (init, propose, vote, double-vote prevention, execute fee change, execute treasury spend, fee skim on ride, reject proposal)

### Manual Verification
1. Start localnet + relay + Expo web
2. Initialize DAO from the app
3. Create a fee change proposal
4. Vote from both passenger and driver wallets
5. Execute the proposal after voting period
6. Complete a ride and verify treasury receives the fee
7. Verify treasury balance updates in the DAO tab UI
