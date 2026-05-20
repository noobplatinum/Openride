import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { Openride } from "../target/types/openride";
import { assert } from "chai";
import * as crypto from "crypto";

function proposalPda(programId: anchor.web3.PublicKey, id: number) {
  const idBuffer = Buffer.alloc(8);
  idBuffer.writeBigUInt64LE(BigInt(id), 0);
  return anchor.web3.PublicKey.findProgramAddressSync([Buffer.from("proposal"), idBuffer], programId)[0];
}

function voteRecordPda(programId: anchor.web3.PublicKey, proposal: anchor.web3.PublicKey, voter: anchor.web3.PublicKey) {
  return anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("vote"), proposal.toBuffer(), voter.toBuffer()],
    programId,
  )[0];
}

async function waitForSlot(connection: anchor.web3.Connection, target: number) {
  while ((await connection.getSlot("confirmed")) < target) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

describe("openride-dao", () => {
  anchor.setProvider(anchor.AnchorProvider.env());

  const program = anchor.workspace.Openride as Program<Openride>;
  const provider = anchor.getProvider() as anchor.AnchorProvider;

  const passenger = anchor.web3.Keypair.generate();
  const driver = anchor.web3.Keypair.generate();

  const [daoConfigPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("dao-config")],
    program.programId,
  );
  const [treasuryPda] = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from("treasury")],
    program.programId,
  );

  let feeProposalPda: anchor.web3.PublicKey;
  let treasurySpendProposalPda: anchor.web3.PublicKey;
  let rejectProposalPda: anchor.web3.PublicKey;

  async function ensureDaoInitialized() {
    try {
      await program.account.daoConfig.fetch(daoConfigPda);
      return;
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
  }

  before(async () => {
    const rx1 = await provider.connection.requestAirdrop(passenger.publicKey, 3 * anchor.web3.LAMPORTS_PER_SOL);
    const rx2 = await provider.connection.requestAirdrop(driver.publicKey, 2 * anchor.web3.LAMPORTS_PER_SOL);

    const latestBlockHash = await provider.connection.getLatestBlockhash();
    await provider.connection.confirmTransaction({
      blockhash: latestBlockHash.blockhash,
      lastValidBlockHeight: latestBlockHash.lastValidBlockHeight,
      signature: rx1,
    });
    await provider.connection.confirmTransaction({
      blockhash: latestBlockHash.blockhash,
      lastValidBlockHeight: latestBlockHash.lastValidBlockHeight,
      signature: rx2,
    });

    await ensureDaoInitialized();
  });

  it("Initializes DAO config", async () => {
    const daoConfig = await program.account.daoConfig.fetch(daoConfigPda);
    assert.equal(daoConfig.feeBasisPoints, 250);
    assert.equal(daoConfig.minStakeToPropose.toNumber(), 0);
  });

  it("Creates a fee-change proposal", async () => {
    const daoConfig = await program.account.daoConfig.fetch(daoConfigPda);
    const proposalId = daoConfig.proposalCount.toNumber();
    feeProposalPda = proposalPda(program.programId, proposalId);

    await program.methods
      .createProposal(
        "Adjust platform fee",
        "Update the DAO fee to 3%",
        0,
        new anchor.BN(300),
        passenger.publicKey,
      )
      .accounts({
        daoConfig: daoConfigPda,
        proposal: feeProposalPda,
        proposer: passenger.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    const proposal = await program.account.proposal.fetch(feeProposalPda);
    assert.equal(proposal.proposalType, 0);
    assert.equal(proposal.proposedValue.toNumber(), 300);
    assert.equal(proposal.status, 0);
  });

  it("Casts votes and blocks double voting", async () => {
    const passengerVote = voteRecordPda(program.programId, feeProposalPda, passenger.publicKey);
    const driverVote = voteRecordPda(program.programId, feeProposalPda, driver.publicKey);

    await program.methods
      .castVote(true)
      .accounts({
        voter: passenger.publicKey,
        proposal: feeProposalPda,
        voteRecord: passengerVote,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    await program.methods
      .castVote(false)
      .accounts({
        voter: driver.publicKey,
        proposal: feeProposalPda,
        voteRecord: driverVote,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([driver])
      .rpc();

    try {
      await program.methods
        .castVote(true)
        .accounts({
          voter: passenger.publicKey,
          proposal: feeProposalPda,
          voteRecord: passengerVote,
          systemProgram: anchor.web3.SystemProgram.programId,
        })
        .signers([passenger])
        .rpc();
      assert.fail("Double voting should fail.");
    } catch (error: any) {
      assert.include(error.message, "already in use");
    }
  });

  it("Executes a passed fee-change proposal", async () => {
    const proposal = await program.account.proposal.fetch(feeProposalPda);
    await waitForSlot(provider.connection, proposal.deadlineSlot.toNumber() + 1);

    await program.methods
      .executeProposal()
      .accounts({
        daoConfig: daoConfigPda,
        treasury: treasuryPda,
        proposal: feeProposalPda,
        recipient: passenger.publicKey,
      })
      .rpc();

    const daoConfig = await program.account.daoConfig.fetch(daoConfigPda);
    assert.equal(daoConfig.feeBasisPoints, 300);
  });

  it("Executes a treasury spend proposal", async () => {
    const fundingIx = anchor.web3.SystemProgram.transfer({
      fromPubkey: provider.wallet.publicKey,
      toPubkey: treasuryPda,
      lamports: 0.5 * anchor.web3.LAMPORTS_PER_SOL,
    });
    await provider.sendAndConfirm(new anchor.web3.Transaction().add(fundingIx));

    const daoConfig = await program.account.daoConfig.fetch(daoConfigPda);
    const proposalId = daoConfig.proposalCount.toNumber();
    treasurySpendProposalPda = proposalPda(program.programId, proposalId);

    await program.methods
      .createProposal(
        "Treasury grant",
        "Send 0.1 SOL to driver",
        1,
        new anchor.BN(0.1 * anchor.web3.LAMPORTS_PER_SOL),
        driver.publicKey,
      )
      .accounts({
        daoConfig: daoConfigPda,
        proposal: treasurySpendProposalPda,
        proposer: passenger.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    const passengerVote = voteRecordPda(program.programId, treasurySpendProposalPda, passenger.publicKey);
    const driverVote = voteRecordPda(program.programId, treasurySpendProposalPda, driver.publicKey);

    await program.methods
      .castVote(true)
      .accounts({
        voter: passenger.publicKey,
        proposal: treasurySpendProposalPda,
        voteRecord: passengerVote,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    await program.methods
      .castVote(true)
      .accounts({
        voter: driver.publicKey,
        proposal: treasurySpendProposalPda,
        voteRecord: driverVote,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([driver])
      .rpc();

    const proposal = await program.account.proposal.fetch(treasurySpendProposalPda);
    await waitForSlot(provider.connection, proposal.deadlineSlot.toNumber() + 1);

    const driverBalanceBefore = await provider.connection.getBalance(driver.publicKey);

    await program.methods
      .executeProposal()
      .accounts({
        daoConfig: daoConfigPda,
        treasury: treasuryPda,
        proposal: treasurySpendProposalPda,
        recipient: driver.publicKey,
      })
      .rpc();

    const driverBalanceAfter = await provider.connection.getBalance(driver.publicKey);
    assert.isAbove(driverBalanceAfter, driverBalanceBefore);
  });

  it("Skims fees into the treasury on ride completion", async () => {
    const fare = new anchor.BN(1 * anchor.web3.LAMPORTS_PER_SOL);
    const preimage = "dao_fee_test";
    const hash = crypto.createHash("sha256").update(preimage).digest();
    const hashLock = Array.from(hash);

    const [ridePda] = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("ride"), passenger.publicKey.toBuffer()],
      program.programId,
    );

    await program.methods
      .requestRide(hashLock, fare)
      .accounts({
        rideAccount: ridePda,
        passenger: passenger.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    const treasuryBalanceBefore = await provider.connection.getBalance(treasuryPda);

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

    const daoConfig = await program.account.daoConfig.fetch(daoConfigPda);
    const expectedFee = Math.floor((fare.toNumber() * daoConfig.feeBasisPoints) / 10_000);
    const treasuryBalanceAfter = await provider.connection.getBalance(treasuryPda);

    assert.equal(treasuryBalanceAfter - treasuryBalanceBefore, expectedFee);
  });

  it("Rejects proposals with more against votes", async () => {
    const daoConfig = await program.account.daoConfig.fetch(daoConfigPda);
    const proposalId = daoConfig.proposalCount.toNumber();
    rejectProposalPda = proposalPda(program.programId, proposalId);

    await program.methods
      .createProposal(
        "Reject fee change",
        "Should not pass",
        0,
        new anchor.BN(150),
        passenger.publicKey,
      )
      .accounts({
        daoConfig: daoConfigPda,
        proposal: rejectProposalPda,
        proposer: passenger.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    const passengerVote = voteRecordPda(program.programId, rejectProposalPda, passenger.publicKey);
    const driverVote = voteRecordPda(program.programId, rejectProposalPda, driver.publicKey);

    await program.methods
      .castVote(false)
      .accounts({
        voter: passenger.publicKey,
        proposal: rejectProposalPda,
        voteRecord: passengerVote,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([passenger])
      .rpc();

    await program.methods
      .castVote(false)
      .accounts({
        voter: driver.publicKey,
        proposal: rejectProposalPda,
        voteRecord: driverVote,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .signers([driver])
      .rpc();

    const proposal = await program.account.proposal.fetch(rejectProposalPda);
    await waitForSlot(provider.connection, proposal.deadlineSlot.toNumber() + 1);

    await program.methods
      .executeProposal()
      .accounts({
        daoConfig: daoConfigPda,
        treasury: treasuryPda,
        proposal: rejectProposalPda,
        recipient: passenger.publicKey,
      })
      .rpc();

    const updatedProposal = await program.account.proposal.fetch(rejectProposalPda);
    const updatedConfig = await program.account.daoConfig.fetch(daoConfigPda);
    assert.equal(updatedProposal.status, 2);
    assert.equal(updatedConfig.feeBasisPoints, 300);
  });
});
