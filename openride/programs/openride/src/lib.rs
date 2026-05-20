use anchor_lang::prelude::*;
use constant_time_eq::constant_time_eq;
use sha2::{Digest, Sha256};

mod constants;
mod error;
mod instructions;
mod state;

use crate::constants::{DAO_CONFIG_SEED, RIDE_SEED, TREASURY_SEED};
use crate::error::OpenRideError;
use crate::instructions::*;
use crate::state::{DaoConfig, Treasury};

declare_id!("7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE");

#[program]
pub mod openride {
    use super::*;

    pub fn initialize_dao(
        ctx: Context<InitializeDao>,
        fee_basis_points: u16,
        voting_period_slots: u64,
        min_stake_to_propose: u64,
        min_fare_lamports: u64,
    ) -> Result<()> {
        instructions::initialize_dao::handler(
            ctx,
            fee_basis_points,
            voting_period_slots,
            min_stake_to_propose,
            min_fare_lamports,
        )
    }

    pub fn create_proposal(
        ctx: Context<CreateProposal>,
        title: String,
        description: String,
        proposal_type: u8,
        proposed_value: u64,
        recipient: Pubkey,
    ) -> Result<()> {
        instructions::create_proposal::handler(
            ctx,
            title,
            description,
            proposal_type,
            proposed_value,
            recipient,
        )
    }

    pub fn cast_vote(ctx: Context<CastVote>, choice: bool) -> Result<()> {
        instructions::cast_vote::handler(ctx, choice)
    }

    pub fn execute_proposal(ctx: Context<ExecuteProposal>) -> Result<()> {
        instructions::execute_proposal::handler(ctx)
    }

    pub fn request_ride(ctx: Context<RequestRide>, hash_lock: [u8; 32], fare: u64) -> Result<()> {
        let ride = &mut ctx.accounts.ride_account;
        ride.passenger = *ctx.accounts.passenger.key;
        ride.hash_lock = hash_lock;
        ride.fare = fare;
        ride.is_completed = false;

        // Escrow funds: Transfer from passenger to Ride PDA
        let cpi_context = CpiContext::new(
            ctx.accounts.system_program.key(),
            anchor_lang::system_program::Transfer {
                from: ctx.accounts.passenger.to_account_info(),
                to: ride.to_account_info(),
            },
        );
        anchor_lang::system_program::transfer(cpi_context, fare)?;

        Ok(())
    }

    pub fn complete_ride(ctx: Context<CompleteRide>, preimage: String) -> Result<()> {
        let ride = &mut ctx.accounts.ride_account;
        
        // Hash the preimage
        let mut hasher = Sha256::new();
        hasher.update(preimage.as_bytes());
        let computed_hash: [u8; 32] = hasher.finalize().into();
        
        // Verify using constant time equation
        require!(
            constant_time_eq(&ride.hash_lock, &computed_hash),
            OpenRideError::InvalidSecret
        );
        require!(!ride.is_completed, OpenRideError::AlreadyCompleted);

        // Update state
        ride.is_completed = true;

        // Release Escrow: Transfer from PDA to Driver and DAO Treasury
        let fare = ride.fare;
        let fee = fare
            .checked_mul(u64::from(ctx.accounts.dao_config.fee_basis_points))
            .ok_or(OpenRideError::MathOverflow)?
            / 10_000;
        let driver_amount = fare.checked_sub(fee).ok_or(OpenRideError::MathOverflow)?;

        **ride.to_account_info().try_borrow_mut_lamports()? -= fare;
        **ctx.accounts.driver.to_account_info().try_borrow_mut_lamports()? += driver_amount;
        **ctx.accounts.treasury.to_account_info().try_borrow_mut_lamports()? += fee;
        ctx.accounts.treasury.total_collected = ctx
            .accounts
            .treasury
            .total_collected
            .checked_add(fee)
            .ok_or(OpenRideError::MathOverflow)?;
        msg!("DAO fee skimmed: {} lamports", fee);

        Ok(())
    }
}

#[derive(Accounts)]
pub struct RequestRide<'info> {
    #[account(
        init,
        payer = passenger,
        space = 8 + 32 + 32 + 8 + 1, // Discriminator + passenger_pk + hash_lock + fare + is_completed
        seeds = [RIDE_SEED, passenger.key().as_ref()],
        bump
    )]
    pub ride_account: Account<'info, Ride>,
    #[account(mut)]
    pub passenger: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(preimage: String)]
pub struct CompleteRide<'info> {
    #[account(mut)]
    pub driver: Signer<'info>,
    
    /// CHECK: The passenger public key is verified against the ride_account seeds securely.
    pub passenger: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [RIDE_SEED, passenger.key().as_ref()],
        bump,
        has_one = passenger
    )]
    pub ride_account: Account<'info, Ride>,

    #[account(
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
}

#[account]
pub struct Ride {
    pub passenger: Pubkey,  // 32 bytes
    pub hash_lock: [u8; 32], // 32 bytes
    pub fare: u64,           // 8 bytes
    pub is_completed: bool,  // 1 byte
}

