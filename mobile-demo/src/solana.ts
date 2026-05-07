import * as Crypto from "expo-crypto";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { Buffer } from "buffer";

export const PROGRAM_ID = new PublicKey("7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE");

const REQUEST_RIDE_DISCRIMINATOR = Buffer.from([132, 255, 110, 219, 127, 95, 101, 135]);
const COMPLETE_RIDE_DISCRIMINATOR = Buffer.from([196, 120, 0, 113, 17, 178, 79, 225]);

export function shortAddress(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

export function deriveRidePda(passenger: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("ride"), passenger.toBuffer()], PROGRAM_ID)[0];
}

function writeU64Le(value: number) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value), 0);
  return buffer;
}

function encodeAnchorString(value: string) {
  const encoded = Buffer.from(value, "utf8");
  const length = Buffer.alloc(4);
  length.writeUInt32LE(encoded.length, 0);
  return Buffer.concat([length, encoded]);
}

async function sha256Bytes(value: string) {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value, {
    encoding: Crypto.CryptoEncoding.HEX,
  });
  return Buffer.from(digest, "hex");
}

async function latestConfirmation(connection: Connection, signature: string) {
  const latest = await connection.getLatestBlockhash();
  await connection.confirmTransaction(
    {
      blockhash: latest.blockhash,
      lastValidBlockHeight: latest.lastValidBlockHeight,
      signature,
    },
    "confirmed",
  );
}

export async function fundDemoWallet(connection: Connection, publicKey: PublicKey, sol: number) {
  const signature = await connection.requestAirdrop(publicKey, sol * LAMPORTS_PER_SOL);
  await latestConfirmation(connection, signature);
  return signature;
}

export async function requestRide({
  connection,
  passenger,
  secret,
  fareLamports,
}: {
  connection: Connection;
  passenger: Keypair;
  secret: string;
  fareLamports: number;
}) {
  const hashLock = await sha256Bytes(secret);
  const ridePda = deriveRidePda(passenger.publicKey);
  const data = Buffer.concat([REQUEST_RIDE_DISCRIMINATOR, hashLock, writeU64Le(fareLamports)]);

  const instruction = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: ridePda, isSigner: false, isWritable: true },
      { pubkey: passenger.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(instruction), [passenger], {
    commitment: "confirmed",
  });

  return { signature, ridePda };
}

export async function completeRide({
  connection,
  driver,
  passenger,
  secret,
}: {
  connection: Connection;
  driver: Keypair;
  passenger: PublicKey;
  secret: string;
}) {
  if (!secret) throw new Error("Secret kosong. Scan QR atau paste secret passenger dulu.");

  const ridePda = deriveRidePda(passenger);
  const data = Buffer.concat([COMPLETE_RIDE_DISCRIMINATOR, encodeAnchorString(secret)]);

  const instruction = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: driver.publicKey, isSigner: true, isWritable: true },
      { pubkey: passenger, isSigner: false, isWritable: false },
      { pubkey: ridePda, isSigner: false, isWritable: true },
    ],
    data,
  });

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(instruction), [driver], {
    commitment: "confirmed",
  });

  return { signature, ridePda };
}

export async function fetchRideAccount(connection: Connection, ridePda: PublicKey) {
  const account = await connection.getAccountInfo(ridePda, "confirmed");
  if (!account) throw new Error("Ride account tidak ditemukan.");

  const data = Buffer.from(account.data);
  const passenger = new PublicKey(data.subarray(8, 40));
  const hashLock = Array.from(data.subarray(40, 72));
  const fareLamports = Number(data.readBigUInt64LE(72));
  const isCompleted = data[80] === 1;

  return {
    passenger,
    hashLock,
    fareLamports,
    fareSol: fareLamports / LAMPORTS_PER_SOL,
    isCompleted,
  };
}

export async function verifySignature(connection: Connection, signature: string) {
  const status = await connection.getSignatureStatus(signature, { searchTransactionHistory: true });
  const value = status.value;
  if (!value) {
    return {
      found: false,
      message: "Signature tidak ditemukan di ledger localnet saat ini.",
    };
  }

  return {
    found: true,
    slot: value.slot,
    confirmationStatus: value.confirmationStatus ?? "processed",
    err: value.err,
    message: value.err
      ? `Tx ditemukan slot ${value.slot}, error: ${JSON.stringify(value.err)}`
      : `Tx valid di slot ${value.slot}, status ${value.confirmationStatus ?? "processed"}.`,
  };
}
