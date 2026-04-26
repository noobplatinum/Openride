use anchor_lang::prelude::*;
use constant_time_eq::constant_time_eq;
use sha2::{Sha256, Digest};

declare_id!("7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE");

#[program]
pub mod openride {
    use super::*;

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
            RideError::InvalidSecret
        );
        require!(!ride.is_completed, RideError::AlreadyCompleted);

        // Update state
        ride.is_completed = true;

        // Release Escrow: Transfer from PDA to Driver
        let fare = ride.fare;
        // Decrease Ride PDA lamports and increase driver lamports directly
        **ride.to_account_info().try_borrow_mut_lamports()? -= fare;
        **ctx.accounts.driver.to_account_info().try_borrow_mut_lamports()? += fare;

        Ok(())
    }
}

#[derive(Accounts)]
pub struct RequestRide<'info> {
    #[account(
        init,
        payer = passenger,
        space = 8 + 32 + 32 + 8 + 1, // Discriminator + passenger_pk + hash_lock + fare + is_completed
        seeds = [b"ride", passenger.key().as_ref()], 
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
        seeds = [b"ride", passenger.key().as_ref()],
        bump,
        has_one = passenger
    )]
    pub ride_account: Account<'info, Ride>,
}

#[account]
pub struct Ride {
    pub passenger: Pubkey,  // 32 bytes
    pub hash_lock: [u8; 32], // 32 bytes
    pub fare: u64,           // 8 bytes
    pub is_completed: bool,  // 1 byte
}

#[error_code]
pub enum RideError {
    #[msg("The provided secret preimage is invalid.")]
    InvalidSecret,
    #[msg("The ride is already completed.")]
    AlreadyCompleted,
}
