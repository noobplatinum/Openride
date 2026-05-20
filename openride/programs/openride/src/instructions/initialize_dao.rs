use anchor_lang::prelude::*;

use crate::constants::{DAO_CONFIG_SEED, TREASURY_SEED};
use crate::error::OpenRideError;
use crate::state::{DaoConfig, Treasury};

#[derive(Accounts)]
pub struct InitializeDao<'info> {
    #[account(
        init,
        payer = admin,
        space = DaoConfig::SPACE,
        seeds = [DAO_CONFIG_SEED],
        bump
    )]
    pub dao_config: Account<'info, DaoConfig>,
    #[account(
        init,
        payer = admin,
        space = Treasury::SPACE,
        seeds = [TREASURY_SEED],
        bump
    )]
    pub treasury: Account<'info, Treasury>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<InitializeDao>,
    fee_basis_points: u16,
    voting_period_slots: u64,
    min_stake_to_propose: u64,
    min_fare_lamports: u64,
) -> Result<()> {
    require!(fee_basis_points <= 10_000, OpenRideError::InvalidFeeBps);

    let dao_config = &mut ctx.accounts.dao_config;
    dao_config.admin = ctx.accounts.admin.key();
    dao_config.fee_basis_points = fee_basis_points;
    dao_config.min_fare_lamports = min_fare_lamports;
    dao_config.proposal_count = 0;
    dao_config.voting_period_slots = voting_period_slots;
    dao_config.min_stake_to_propose = min_stake_to_propose;
    dao_config.bump = ctx.bumps.dao_config;

    let treasury = &mut ctx.accounts.treasury;
    treasury.dao_config = dao_config.key();
    treasury.total_collected = 0;
    treasury.bump = ctx.bumps.treasury;

    Ok(())
}
