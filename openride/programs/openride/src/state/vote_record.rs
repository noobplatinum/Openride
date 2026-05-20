use anchor_lang::prelude::*;

#[account]
pub struct VoteRecord {
    pub voter: Pubkey,
    pub proposal: Pubkey,
    pub choice: bool,
    pub weight: u64,
    pub bump: u8,
}

impl VoteRecord {
    pub const SPACE: usize = 8 + 32 + 32 + 1 + 8 + 1;
}
