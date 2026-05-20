import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { Buffer } from "buffer";

import { PROGRAM_ID, deriveDaoConfigPda, deriveTreasuryPda } from "./solana";

const INITIALIZE_DAO_DISCRIMINATOR = Buffer.from([128, 226, 96, 90, 39, 56, 24, 196]);
const CREATE_PROPOSAL_DISCRIMINATOR = Buffer.from([132, 116, 68, 174, 216, 160, 198, 22]);
const CAST_VOTE_DISCRIMINATOR = Buffer.from([20, 212, 15, 189, 69, 180, 69, 151]);
const EXECUTE_PROPOSAL_DISCRIMINATOR = Buffer.from([186, 60, 116, 133, 108, 128, 111, 28]);

const PROPOSAL_ACCOUNT_SIZE = 443;

export type DaoConfigView = {
  address: PublicKey;
  admin: PublicKey;
  feeBasisPoints: number;
  minFareLamports: number;
  proposalCount: number;
  votingPeriodSlots: number;
  minStakeToPropose: number;
  bump: number;
};

export type TreasuryView = {
  address: PublicKey;
  daoConfig: PublicKey;
  totalCollectedLamports: number;
  balanceLamports: number;
  bump: number;
};

export type ProposalView = {
  address: PublicKey;
  id: number;
  proposer: PublicKey;
  title: string;
  description: string;
  proposalType: number;
  proposedValue: number;
  recipient: PublicKey;
  votesFor: number;
  votesAgainst: number;
  deadlineSlot: number;
  status: number;
  bump: number;
};

function writeU64Le(value: number) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value), 0);
  return buffer;
}

function writeU16Le(value: number) {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value, 0);
  return buffer;
}

function encodeAnchorString(value: string) {
  const encoded = Buffer.from(value, "utf8");
  const length = Buffer.alloc(4);
  length.writeUInt32LE(encoded.length, 0);
  return Buffer.concat([length, encoded]);
}

function readAnchorString(data: Buffer, offset: number) {
  const length = data.readUInt32LE(offset);
  const start = offset + 4;
  const end = start + length;
  return { value: data.subarray(start, end).toString("utf8"), offset: end };
}

function deriveProposalPda(id: number) {
  const idBuffer = Buffer.alloc(8);
  idBuffer.writeBigUInt64LE(BigInt(id), 0);
  return PublicKey.findProgramAddressSync([Buffer.from("proposal"), idBuffer], PROGRAM_ID)[0];
}

function deriveVoteRecordPda(proposal: PublicKey, voter: PublicKey) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vote"), proposal.toBuffer(), voter.toBuffer()],
    PROGRAM_ID,
  )[0];
}

function parseDaoConfig(address: PublicKey, data: Buffer): DaoConfigView {
  let offset = 8;
  const admin = new PublicKey(data.subarray(offset, offset + 32));
  offset += 32;
  const feeBasisPoints = data.readUInt16LE(offset);
  offset += 2;
  const minFareLamports = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const proposalCount = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const votingPeriodSlots = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const minStakeToPropose = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const bump = data.readUInt8(offset);

  return {
    address,
    admin,
    feeBasisPoints,
    minFareLamports,
    proposalCount,
    votingPeriodSlots,
    minStakeToPropose,
    bump,
  };
}

function parseTreasury(address: PublicKey, data: Buffer, balanceLamports: number): TreasuryView {
  let offset = 8;
  const daoConfig = new PublicKey(data.subarray(offset, offset + 32));
  offset += 32;
  const totalCollectedLamports = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const bump = data.readUInt8(offset);

  return { address, daoConfig, totalCollectedLamports, balanceLamports, bump };
}

function parseProposal(address: PublicKey, data: Buffer): ProposalView {
  let offset = 8;
  const id = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const proposer = new PublicKey(data.subarray(offset, offset + 32));
  offset += 32;
  const titleResult = readAnchorString(data, offset);
  const title = titleResult.value;
  offset = titleResult.offset;
  const descriptionResult = readAnchorString(data, offset);
  const description = descriptionResult.value;
  offset = descriptionResult.offset;
  const proposalType = data.readUInt8(offset);
  offset += 1;
  const proposedValue = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const recipient = new PublicKey(data.subarray(offset, offset + 32));
  offset += 32;
  const votesFor = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const votesAgainst = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const deadlineSlot = Number(data.readBigUInt64LE(offset));
  offset += 8;
  const status = data.readUInt8(offset);
  offset += 1;
  const bump = data.readUInt8(offset);

  return {
    address,
    id,
    proposer,
    title,
    description,
    proposalType,
    proposedValue,
    recipient,
    votesFor,
    votesAgainst,
    deadlineSlot,
    status,
    bump,
  };
}

export async function fetchDaoConfig(connection: Connection) {
  const address = deriveDaoConfigPda();
  const account = await connection.getAccountInfo(address, "confirmed");
  if (!account) throw new Error("DAO config belum diinisialisasi.");
  return parseDaoConfig(address, Buffer.from(account.data));
}

export async function fetchTreasuryBalance(connection: Connection) {
  const address = deriveTreasuryPda();
  const [account, balanceLamports] = await Promise.all([
    connection.getAccountInfo(address, "confirmed"),
    connection.getBalance(address, "confirmed"),
  ]);
  if (!account) throw new Error("Treasury belum diinisialisasi.");
  return parseTreasury(address, Buffer.from(account.data), balanceLamports);
}

export async function fetchProposals(connection: Connection) {
  const accounts = await connection.getProgramAccounts(PROGRAM_ID, {
    filters: [{ dataSize: PROPOSAL_ACCOUNT_SIZE }],
  });
  return accounts
    .map((account) => parseProposal(account.pubkey, Buffer.from(account.account.data)))
    .sort((a, b) => b.id - a.id);
}

export async function initializeDao({
  connection,
  admin,
  feeBasisPoints,
  votingPeriodSlots,
  minStakeToPropose,
  minFareLamports,
}: {
  connection: Connection;
  admin: Keypair;
  feeBasisPoints: number;
  votingPeriodSlots: number;
  minStakeToPropose: number;
  minFareLamports: number;
}) {
  const daoConfig = deriveDaoConfigPda();
  const treasury = deriveTreasuryPda();
  const data = Buffer.concat([
    INITIALIZE_DAO_DISCRIMINATOR,
    writeU16Le(feeBasisPoints),
    writeU64Le(votingPeriodSlots),
    writeU64Le(minStakeToPropose),
    writeU64Le(minFareLamports),
  ]);

  const instruction = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: daoConfig, isSigner: false, isWritable: true },
      { pubkey: treasury, isSigner: false, isWritable: true },
      { pubkey: admin.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(instruction), [admin], {
    commitment: "confirmed",
  });

  return { signature, daoConfig, treasury };
}

export async function createProposal({
  connection,
  proposer,
  title,
  description,
  proposalType,
  proposedValue,
  recipient,
}: {
  connection: Connection;
  proposer: Keypair;
  title: string;
  description: string;
  proposalType: number;
  proposedValue: number;
  recipient: PublicKey;
}) {
  const daoConfig = await fetchDaoConfig(connection);
  const proposal = deriveProposalPda(daoConfig.proposalCount);

  const data = Buffer.concat([
    CREATE_PROPOSAL_DISCRIMINATOR,
    encodeAnchorString(title),
    encodeAnchorString(description),
    Buffer.from([proposalType]),
    writeU64Le(proposedValue),
    recipient.toBuffer(),
  ]);

  const instruction = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: daoConfig.address, isSigner: false, isWritable: true },
      { pubkey: proposal, isSigner: false, isWritable: true },
      { pubkey: proposer.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(instruction), [proposer], {
    commitment: "confirmed",
  });

  return { signature, proposal };
}

export async function castVote({
  connection,
  voter,
  proposal,
  choice,
}: {
  connection: Connection;
  voter: Keypair;
  proposal: PublicKey;
  choice: boolean;
}) {
  const voteRecord = deriveVoteRecordPda(proposal, voter.publicKey);
  const data = Buffer.concat([CAST_VOTE_DISCRIMINATOR, Buffer.from([choice ? 1 : 0])]);

  const instruction = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: voter.publicKey, isSigner: true, isWritable: true },
      { pubkey: proposal, isSigner: false, isWritable: true },
      { pubkey: voteRecord, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(instruction), [voter], {
    commitment: "confirmed",
  });

  return { signature, voteRecord };
}

export async function executeProposal({
  connection,
  executor,
  proposal,
}: {
  connection: Connection;
  executor: Keypair;
  proposal: PublicKey;
}) {
  const [daoConfig, treasury, proposalAccount] = await Promise.all([
    fetchDaoConfig(connection),
    fetchTreasuryBalance(connection),
    connection.getAccountInfo(proposal, "confirmed"),
  ]);
  if (!proposalAccount) throw new Error("Proposal account tidak ditemukan.");
  const parsedProposal = parseProposal(proposal, Buffer.from(proposalAccount.data));

  const data = Buffer.from(EXECUTE_PROPOSAL_DISCRIMINATOR);
  const instruction = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: daoConfig.address, isSigner: false, isWritable: true },
      { pubkey: treasury.address, isSigner: false, isWritable: true },
      { pubkey: proposal, isSigner: false, isWritable: true },
      { pubkey: parsedProposal.recipient, isSigner: false, isWritable: true },
    ],
    data,
  });

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(instruction), [executor], {
    commitment: "confirmed",
  });

  return { signature, recipient: parsedProposal.recipient };
}
