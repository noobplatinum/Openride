use anchor_lang::prelude::*;

use crate::constants::{DAO_CONFIG_SEED, PROPOSAL_SEED};
use crate::error::OpenRideError;
use crate::state::{DaoConfig, Proposal};

#[derive(Accounts)]
pub struct CreateProposal<'info> {
    #[account(
        mut,
        seeds = [DAO_CONFIG_SEED],
        bump = dao_config.bump
    )]
    pub dao_config: Account<'info, DaoConfig>,
    #[account(
        init,
        payer = proposer,
        space = Proposal::SPACE,
        seeds = [PROPOSAL_SEED, &dao_config.proposal_count.to_le_bytes()],
        bump
    )]
    pub proposal: Account<'info, Proposal>,
    #[account(mut)]
    pub proposer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<CreateProposal>,
    title: String,
    description: String,
    proposal_type: u8,
    proposed_value: u64,
    recipient: Pubkey,
) -> Result<()> {
    require!(title.len() <= Proposal::TITLE_MAX_LEN, OpenRideError::TitleTooLong);
    require!(
        description.len() <= Proposal::DESCRIPTION_MAX_LEN,
        OpenRideError::DescriptionTooLong
    );

    let dao_config = &mut ctx.accounts.dao_config;
    require!(
        ctx.accounts.proposer.to_account_info().lamports() >= dao_config.min_stake_to_propose,
        OpenRideError::InsufficientStake
    );

    require!(
        proposal_type == Proposal::TYPE_FEE_CHANGE
            || proposal_type == Proposal::TYPE_TREASURY_SPEND
            || proposal_type == Proposal::TYPE_MIN_FARE_CHANGE
            || proposal_type == Proposal::TYPE_VOTING_PERIOD_CHANGE,
        OpenRideError::InvalidProposalType
    );

    let proposal = &mut ctx.accounts.proposal;
    let proposal_id = dao_config.proposal_count;
    proposal.id = proposal_id;
    proposal.proposer = ctx.accounts.proposer.key();
    proposal.title = title;
    proposal.description = description;
    proposal.proposal_type = proposal_type;
    proposal.proposed_value = proposed_value;
    proposal.recipient = if proposal_type == Proposal::TYPE_TREASURY_SPEND {
        recipient
    } else {
        ctx.accounts.proposer.key()
    };
    proposal.votes_for = 0;
    proposal.votes_against = 0;
    proposal.deadline_slot = Clock::get()?.slot.saturating_add(dao_config.voting_period_slots);
    proposal.status = Proposal::STATUS_ACTIVE;
    proposal.bump = ctx.bumps.proposal;

    dao_config.proposal_count = dao_config
        .proposal_count
        .checked_add(1)
        .ok_or(OpenRideError::MathOverflow)?;

    Ok(())
}
