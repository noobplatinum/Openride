import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { Openride } from "../target/types/openride";
import { assert } from "chai";
import * as crypto from "crypto";

describe("openride", () => {
  // Configure the client to use the local cluster.
  anchor.setProvider(anchor.AnchorProvider.env());

  const program = anchor.workspace.Openride as Program<Openride>;
  const provider = anchor.getProvider() as anchor.AnchorProvider;
  
  // Passenger and Driver Test Accounts
  const passenger = anchor.web3.Keypair.generate();
  const driver = anchor.web3.Keypair.generate();

  // Test inputs
  const fare = new anchor.BN(1 * anchor.web3.LAMPORTS_PER_SOL);
  const preimage = "my_secret_ride_code_123";
  let hashLock: number[];
  const [daoConfigPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("dao-config")],
    program.programId,
  );
  const [treasuryPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("treasury")],
    program.programId,
  );

  before(async () => {
    // Airdrop SOL to passenger and driver to cover fees and fare
    const rx1 = await provider.connection.requestAirdrop(passenger.publicKey, 2 * anchor.web3.LAMPORTS_PER_SOL);
    const rx2 = await provider.connection.requestAirdrop(driver.publicKey, 1 * anchor.web3.LAMPORTS_PER_SOL);
    
    // Wait for airdrops to confirm
    const latestBlockHash1 = await provider.connection.getLatestBlockhash();
    await provider.connection.confirmTransaction({
      blockhash: latestBlockHash1.blockhash,
      lastValidBlockHeight: latestBlockHash1.lastValidBlockHeight,
      signature: rx1,
    });
    
    const latestBlockHash2 = await provider.connection.getLatestBlockhash();
    await provider.connection.confirmTransaction({
      blockhash: latestBlockHash2.blockhash,
      lastValidBlockHeight: latestBlockHash2.lastValidBlockHeight,
      signature: rx2,
    });

    try {
      await program.account.daoConfig.fetch(daoConfigPda);
    } catch {
      await program.methods
        .initializeDao(250, new anchor.BN(40), new anchor.BN(0), new anchor.BN(0))
        .accounts({
          daoConfig: daoConfigPda,
          treasury: treasuryPda,
          admin: provider.wallet.publicKey,
          systemProgram: anchor.web3.SystemProgram.programId,
        })
        .rpc();
    }
  });

  it("Requests a Ride (Passenger escrows fare and creates Hash-Lock)", async () => {
    // 1. Client-side hashing of the preimage using SHA-256
    const hash = crypto.createHash("sha256").update(preimage).digest();
    hashLock = Array.from(hash); // Convert buffer to array of numbers for Anchor

    // 2. Derive PDA for the Ride account
    const [ridePda] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("ride"), passenger.publicKey.toBuffer()],
      program.programId
    );

    // 3. Make the RPC call to Request Ride
    await program.methods
      .requestRide(hashLock, fare)
      .accounts({
        rideAccount: ridePda,
        passenger: passenger.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    // 4. Verify the Escrow State
    const rideState = await program.account.ride.fetch(ridePda);
    assert.ok(rideState.passenger.equals(passenger.publicKey));
    assert.ok(rideState.fare.eq(fare));
    assert.deepEqual(rideState.hashLock, hashLock);
    assert.isFalse(rideState.isCompleted);
    
    // Verify Escrow PDA balance matches fare
    const pdaBalance = await provider.connection.getBalance(ridePda);
    // Actually PDA will hold fare + rent exemption, so pdaBalance > fare
    assert.ok(pdaBalance > fare.toNumber());
  });

  it("Fails if driver tries to complete with WRONG preimage", async () => {
    const wrongPreimage = "some_random_wrong_secret";

    const [ridePda] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("ride"), passenger.publicKey.toBuffer()],
      program.programId
    );

    try {
      await program.methods
        .completeRide(wrongPreimage)
        .accounts({
          rideAccount: ridePda,
          driver: driver.publicKey,
          passenger: passenger.publicKey,
          daoConfig: daoConfigPda,
          treasury: treasuryPda,
        })
        .signers([driver])
        .rpc();
      // Should not reach here
      assert.fail("Transaction should have failed with InvalidSecret.");
    } catch (err: any) {
      if (err.message && err.message.includes("assert.fail")) throw err;
      // Expect InvalidSecret Error Code (either parsed by anchor or raw)
      assert.include(err.message, "InvalidSecret", "Did not fail with expected InvalidSecret error code");
    }
  });

  it("Completes a Ride successfully (Driver unlocks Escrow with correct preimage)", async () => {
    const [ridePda] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("ride"), passenger.publicKey.toBuffer()],
      program.programId
    );

    const driverInitialBalance = await provider.connection.getBalance(driver.publicKey);

    // Call completeRide
    await program.methods
      .completeRide(preimage)
      .accounts({
        rideAccount: ridePda,
        driver: driver.publicKey,
        passenger: passenger.publicKey,
        daoConfig: daoConfigPda,
        treasury: treasuryPda,
      })
      .signers([driver])
      .rpc();

    // Verify Completion State
    const rideState = await program.account.ride.fetch(ridePda);
    assert.isTrue(rideState.isCompleted);

    // Verify Driver received the funds
    const driverFinalBalance = await provider.connection.getBalance(driver.publicKey);
    assert.ok(
      driverFinalBalance > driverInitialBalance,
      "Driver balance did not increase after completing ride."
    );
  });
});