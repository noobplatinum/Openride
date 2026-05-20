use anchor_lang::prelude::*;

use crate::constants::{PROPOSAL_SEED, VOTE_RECORD_SEED};
use crate::error::OpenRideError;
use crate::state::{Proposal, VoteRecord};

#[derive(Accounts)]
pub struct CastVote<'info> {
    #[account(mut)]
    pub voter: Signer<'info>,
    #[account(
        mut,
        seeds = [PROPOSAL_SEED, &proposal.id.to_le_bytes()],
        bump = proposal.bump
    )]
    pub proposal: Account<'info, Proposal>,
    #[account(
        init,
        payer = voter,
        space = VoteRecord::SPACE,
        seeds = [VOTE_RECORD_SEED, proposal.key().as_ref(), voter.key().as_ref()],
        bump
    )]
    pub vote_record: Account<'info, VoteRecord>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<CastVote>, choice: bool) -> Result<()> {
    let proposal = &mut ctx.accounts.proposal;
    require!(proposal.status == Proposal::STATUS_ACTIVE, OpenRideError::ProposalNotActive);
    require!(
        Clock::get()?.slot < proposal.deadline_slot,
        OpenRideError::ProposalClosed
    );

    let weight = ctx.accounts.voter.to_account_info().lamports();
    if choice {
        proposal.votes_for = proposal
            .votes_for
            .checked_add(weight)
            .ok_or(OpenRideError::MathOverflow)?;
    } else {
        proposal.votes_against = proposal
            .votes_against
            .checked_add(weight)
            .ok_or(OpenRideError::MathOverflow)?;
    }

    let vote_record = &mut ctx.accounts.vote_record;
    vote_record.voter = ctx.accounts.voter.key();
    vote_record.proposal = proposal.key();
    vote_record.choice = choice;
    vote_record.weight = weight;
    vote_record.bump = ctx.bumps.vote_record;

    Ok(())
}
