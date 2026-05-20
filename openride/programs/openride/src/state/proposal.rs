use anchor_lang::prelude::*;

#[account]
pub struct Proposal {
    pub id: u64,
    pub proposer: Pubkey,
    pub title: String,
    pub description: String,
    pub proposal_type: u8,
    pub proposed_value: u64,
    pub recipient: Pubkey,
    pub votes_for: u64,
    pub votes_against: u64,
    pub deadline_slot: u64,
    pub status: u8,
    pub bump: u8,
}

impl Proposal {
    pub const TITLE_MAX_LEN: usize = 64;
    pub const DESCRIPTION_MAX_LEN: usize = 256;

    pub const TYPE_FEE_CHANGE: u8 = 0;
    pub const TYPE_TREASURY_SPEND: u8 = 1;
    pub const TYPE_MIN_FARE_CHANGE: u8 = 2;
    pub const TYPE_VOTING_PERIOD_CHANGE: u8 = 3;

    pub const STATUS_ACTIVE: u8 = 0;
    pub const STATUS_PASSED: u8 = 1;
    pub const STATUS_REJECTED: u8 = 2;
    pub const STATUS_EXECUTED: u8 = 3;

    pub const SPACE: usize =
        8 + 8 + 32 + 4 + Self::TITLE_MAX_LEN + 4 + Self::DESCRIPTION_MAX_LEN + 1 + 8 + 32 + 8
            + 8 + 8 + 1 + 1;
}
