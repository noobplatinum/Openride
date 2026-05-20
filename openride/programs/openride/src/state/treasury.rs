use anchor_lang::prelude::*;

#[account]
pub struct Treasury {
    pub dao_config: Pubkey,
    pub total_collected: u64,
    pub bump: u8,
}

impl Treasury {
    pub const SPACE: usize = 8 + 32 + 8 + 1;
}
