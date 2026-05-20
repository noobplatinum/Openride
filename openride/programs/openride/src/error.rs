use anchor_lang::prelude::*;

#[error_code]
pub enum OpenRideError {
    #[msg("The provided secret preimage is invalid.")]
    InvalidSecret,
    #[msg("The ride is already completed.")]
    AlreadyCompleted,
    #[msg("DAO fee basis points must be <= 10,000.")]
    InvalidFeeBps,
    #[msg("Proposal title is too long.")]
    TitleTooLong,
    #[msg("Proposal description is too long.")]
    DescriptionTooLong,
    #[msg("Insufficient stake to create proposal.")]
    InsufficientStake,
    #[msg("Proposal is not active.")]
    ProposalNotActive,
    #[msg("Proposal voting window has closed.")]
    ProposalClosed,
    #[msg("Proposal voting window is still active.")]
    ProposalStillActive,
    #[msg("Invalid proposal type.")]
    InvalidProposalType,
    #[msg("Treasury does not have enough funds.")]
    TreasuryInsufficientFunds,
    #[msg("Math overflow.")]
    MathOverflow,
}
