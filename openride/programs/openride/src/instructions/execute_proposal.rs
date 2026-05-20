use anchor_lang::prelude::*;

use crate::constants::{DAO_CONFIG_SEED, PROPOSAL_SEED, TREASURY_SEED};
use crate::error::OpenRideError;
use crate::state::{DaoConfig, Proposal, Treasury};

#[derive(Accounts)]
pub struct ExecuteProposal<'info> {
    #[account(
        mut,
        seeds = [DAO_CONFIG_SEED],
        bump = dao_config.bump
    )]
    pub dao_config: Account<'info, DaoConfig>,
    #[account(
        mut,
        seeds = [TREASURY_SEED],
        bump = treasury.bump,
        has_one = dao_config
    )]
    pub treasury: Account<'info, Treasury>,
    #[account(
        mut,
        seeds = [PROPOSAL_SEED, &proposal.id.to_le_bytes()],
        bump = proposal.bump
    )]
    pub proposal: Account<'info, Proposal>,
    /// CHECK: The recipient address is strictly enforced by the proposal.recipient constraint.
    #[account(mut, address = proposal.recipient)]
    pub recipient: UncheckedAccount<'info>,
}

pub fn handler(ctx: Context<ExecuteProposal>) -> Result<()> {
    let proposal = &mut ctx.accounts.proposal;
    require!(proposal.status == Proposal::STATUS_ACTIVE, OpenRideError::ProposalNotActive);
    require!(
        Clock::get()?.slot >= proposal.deadline_slot,
        OpenRideError::ProposalStillActive
    );

    if proposal.votes_for <= proposal.votes_against {
        proposal.status = Proposal::STATUS_REJECTED;
        return Ok(());
    }

    let dao_config = &mut ctx.accounts.dao_config;
    match proposal.proposal_type {
        Proposal::TYPE_FEE_CHANGE => {
            require!(proposal.proposed_value <= 10_000, OpenRideError::InvalidFeeBps);
            dao_config.fee_basis_points = proposal.proposed_value as u16;
        }
        Proposal::TYPE_TREASURY_SPEND => {
            let treasury_info = ctx.accounts.treasury.to_account_info();
            let recipient_info = ctx.accounts.recipient.to_account_info();
            require!(
                treasury_info.lamports() >= proposal.proposed_value,
                OpenRideError::TreasuryInsufficientFunds
            );
            **treasury_info.try_borrow_mut_lamports()? -= proposal.proposed_value;
            **recipient_info.try_borrow_mut_lamports()? += proposal.proposed_value;
        }
        Proposal::TYPE_MIN_FARE_CHANGE => {
            dao_config.min_fare_lamports = proposal.proposed_value;
        }
        Proposal::TYPE_VOTING_PERIOD_CHANGE => {
            dao_config.voting_period_slots = proposal.proposed_value;
        }
        _ => return err!(OpenRideError::InvalidProposalType),
    }

    proposal.status = Proposal::STATUS_EXECUTED;

    Ok(())
}
