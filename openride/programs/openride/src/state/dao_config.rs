use anchor_lang::prelude::*;

#[account]
pub struct DaoConfig {
    pub admin: Pubkey,
    pub fee_basis_points: u16,
    pub min_fare_lamports: u64,
    pub proposal_count: u64,
    pub voting_period_slots: u64,
    pub min_stake_to_propose: u64,
    pub bump: u8,
}

impl DaoConfig {
    pub const SPACE: usize = 8 + 32 + 2 + 8 + 8 + 8 + 8 + 1;
}
