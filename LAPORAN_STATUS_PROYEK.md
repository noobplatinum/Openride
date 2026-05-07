# Laporan Status Proyek OpenRide P2P Escrow

Tanggal: 7 Mei 2026  
Branch kerja: `daffa/windows`  
Mode demo saat ini: local demo, tanpa IPFS

## Ringkasan

Proyek ini sudah berisi smart contract Solana untuk escrow ride-hailing sederhana dan aplikasi demo mobile-first berbasis Expo. Konsep yang bisa didemokan saat ini adalah penumpang membuat ride request, dana fare masuk ke escrow PDA di Solana local validator, driver menerima request lewat sinkronisasi P2P GunDB, lalu driver menyelesaikan ride memakai secret dari QR penumpang. Setelah secret valid, escrow dicairkan ke wallet driver.

Demo saat ini berjalan lokal dengan tiga service:

- Solana local validator: `http://127.0.0.1:8899`
- GunDB relay: `http://127.0.0.1:8765/gun`
- Expo web app: `http://localhost:8082`

## Teknologi Yang Dipakai

| Area | Teknologi | Keterangan |
| --- | --- | --- |
| Smart contract | Rust + Anchor | Program Solana ditulis dengan Anchor macro `#[program]`, `#[account]`, `#[derive(Accounts)]`. |
| Blockchain local | Solana local validator | Program OpenRide dideploy ke validator lokal lewat `--bpf-program`. |
| Mobile app | Expo SDK 54, React Native, TypeScript | UI mobile-first, bisa jalan di web dan Expo Go. |
| Solana client | `@solana/web3.js` | App membuat instruction manual ke program Anchor. |
| P2P sync | GunDB | Dipakai untuk menyebarkan ride request antar role passenger dan driver. |
| Map | `react-native-maps` native, custom fallback web | Native memakai MapView; web memakai map visual lokal agar tidak crash di browser. |
| QR | `react-native-qrcode-svg`, `expo-camera` | Passenger menampilkan QR secret; driver bisa scan di native atau paste di web. |
| Font | HK Grotesk + `expo-font` | Font dibundel lokal di `mobile-demo/assets/fonts`. |

## Struktur Penting

```text
Openride/
+- openride/
|  +- Anchor.toml
|  +- programs/openride/src/lib.rs
+- mobile-demo/
|  +- App.tsx
|  +- src/solana.ts
|  +- src/p2p.ts
|  +- src/DemoMap.tsx
|  +- src/DemoMap.native.tsx
|  +- scripts/relay.cjs
+- windows-scripts/
```

## Smart Contract Rust / Anchor

Smart contract berada di:

```text
openride/programs/openride/src/lib.rs
```

Program ID:

```rust
declare_id!("7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE");
```

Proyek ini sudah memakai Anchor. Tanda utamanya:

```rust
#[program]
pub mod openride {
    use super::*;

    pub fn request_ride(ctx: Context<RequestRide>, hash_lock: [u8; 32], fare: u64) -> Result<()> {
        // ...
    }

    pub fn complete_ride(ctx: Context<CompleteRide>, preimage: String) -> Result<()> {
        // ...
    }
}
```

### Instruction `request_ride`

Fungsi ini membuat akun escrow ride berbentuk PDA, menyimpan hash lock, menyimpan fare, lalu mentransfer dana dari passenger ke PDA.

Kode penting:

```rust
pub fn request_ride(ctx: Context<RequestRide>, hash_lock: [u8; 32], fare: u64) -> Result<()> {
    let ride = &mut ctx.accounts.ride_account;
    ride.passenger = *ctx.accounts.passenger.key;
    ride.hash_lock = hash_lock;
    ride.fare = fare;
    ride.is_completed = false;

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
```

PDA ride dibuat dari seed:

```rust
seeds = [b"ride", passenger.key().as_ref()]
```

Artinya satu passenger wallet hanya bisa punya satu ride PDA aktif untuk seed tersebut. Di demo, jika PDA lama terdeteksi, app membuat wallet passenger baru agar ride baru tetap bisa dibuat.

### Instruction `complete_ride`

Fungsi ini menerima `preimage` atau secret dari QR. Contract menghitung SHA-256 dari secret, membandingkannya dengan `hash_lock`, lalu mencairkan fare dari PDA ke driver.

Kode penting:

```rust
pub fn complete_ride(ctx: Context<CompleteRide>, preimage: String) -> Result<()> {
    let ride = &mut ctx.accounts.ride_account;

    let mut hasher = Sha256::new();
    hasher.update(preimage.as_bytes());
    let computed_hash: [u8; 32] = hasher.finalize().into();

    require!(
        constant_time_eq(&ride.hash_lock, &computed_hash),
        RideError::InvalidSecret
    );
    require!(!ride.is_completed, RideError::AlreadyCompleted);

    ride.is_completed = true;

    let fare = ride.fare;
    **ride.to_account_info().try_borrow_mut_lamports()? -= fare;
    **ctx.accounts.driver.to_account_info().try_borrow_mut_lamports()? += fare;

    Ok(())
}
```

### Data Account `Ride`

```rust
#[account]
pub struct Ride {
    pub passenger: Pubkey,
    pub hash_lock: [u8; 32],
    pub fare: u64,
    pub is_completed: bool,
}
```

Account ini menyimpan status escrow minimal:

- `passenger`: pemilik request
- `hash_lock`: SHA-256 dari secret
- `fare`: jumlah lamports yang dikunci
- `is_completed`: apakah escrow sudah dicairkan

## Anchor Configuration

File:

```text
openride/Anchor.toml
```

Bagian penting:

```toml
[programs.localnet]
openride = "7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE"

[provider]
cluster = "localnet"
wallet = "~/.config/solana/id.json"
```

Kesimpulan: smart contract memang proyek Anchor, tetapi aplikasi demo mobile tidak memakai Anchor client. Demo mobile memakai `@solana/web3.js` dan meng-encode instruction secara manual.

## Solana Client Di Expo

File:

```text
mobile-demo/src/solana.ts
```

Client memakai `@solana/web3.js`:

```ts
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
```

Program ID yang dipakai app sama dengan contract:

```ts
export const PROGRAM_ID = new PublicKey("7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE");
```

Karena tidak memakai Anchor client, instruction discriminator ditulis manual:

```ts
const REQUEST_RIDE_DISCRIMINATOR = Buffer.from([132, 255, 110, 219, 127, 95, 101, 135]);
const COMPLETE_RIDE_DISCRIMINATOR = Buffer.from([196, 120, 0, 113, 17, 178, 79, 225]);
```

### Membuat Ride / Escrow

```ts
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
```

### Menyelesaikan Ride / Mencairkan Escrow

```ts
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
```

### Verifikasi Signature Lewat RPC

Fitur terbaru di app: signature transaksi request dan release ditampilkan lengkap, bisa disalin, dan bisa diverifikasi lewat Solana RPC.

```ts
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
```

## GunDB

GunDB dipakai sebagai layer sinkronisasi P2P untuk data ride request antar client. Dalam demo lokal, GunDB tidak menyimpan dana dan tidak menggantikan blockchain. GunDB hanya menyimpan metadata ride agar driver bisa melihat request passenger.

File client:

```text
mobile-demo/src/p2p.ts
```

Data yang disebar:

```ts
export type DemoRide = {
  rideId: string;
  passenger: string;
  ridePda: string;
  pickup: string;
  destination: string;
  pickupLat: number;
  pickupLng: number;
  destinationLat: number;
  destinationLng: number;
  fareSol: number;
  status: "open" | "accepted" | "completed";
  createdAt: number;
  tx?: string;
  completedTx?: string;
  driver?: string;
};
```

Koneksi ke relay:

```ts
export function makeGun(relayUrl: string) {
  return Gun({
    peers: [relayUrl],
    localStorage: false,
    radisk: false,
  });
}
```

Publish ride:

```ts
export function publishRide(gun: any, ride: DemoRide) {
  const payload = Object.fromEntries(
    Object.entries(ride).filter(([, value]) => value !== undefined),
  );

  return new Promise<void>((resolve, reject) => {
    gun
      .get(RIDES_KEY)
      .get(ride.rideId)
      .put(payload, (ack: { err?: string }) => {
        if (ack?.err) reject(new Error(ack.err));
        else resolve();
      });
  });
}
```

Catatan penting: field `undefined` dibuang sebelum `gun.put()`, karena GunDB menolak nilai `undefined`.

Relay GunDB:

```text
mobile-demo/scripts/relay.cjs
```

Kode penting:

```js
const http = require("http");
const os = require("os");
const Gun = require("gun");

const port = Number(process.env.OPENRIDE_RELAY_PORT || 8765);

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "openride-gun-relay" }));
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("OpenRide GunDB relay is running. Use /gun as the peer endpoint.");
});

Gun({ web: server, file: "relay-data", radisk: true });
```

## Expo Mobile Demo

File utama:

```text
mobile-demo/App.tsx
```

Fitur yang ada:

- Role switch `Passenger` / `Driver`
- Passenger memilih pickup dan destination
- Passenger bisa memakai lokasi device lewat `expo-location`
- Fare otomatis dihitung dari jarak sederhana
- Passenger membuat ride request dan escrow di Solana
- Driver melihat request dari GunDB
- Driver accept request
- Passenger menampilkan QR berisi secret
- Driver scan/paste secret
- Driver complete ride
- Smart contract memverifikasi secret dan mencairkan escrow
- Signature request dan release tampil lengkap
- Signature bisa dicopy
- Signature bisa diverifikasi lewat Solana RPC lokal
- Inspect escrow account untuk melihat fare dan status completed

## Map

Native app memakai `react-native-maps`:

```text
mobile-demo/src/DemoMap.native.tsx
```

Kode penting:

```tsx
<MapView
  style={styles.nativeMap}
  initialRegion={{
    latitude: first.lat,
    longitude: first.lng,
    latitudeDelta: 0.08,
    longitudeDelta: 0.08,
  }}
>
  {points.map((point) => (
    <Marker
      coordinate={{ latitude: point.lat, longitude: point.lng }}
      title={point.label}
      pinColor={point.tone === "pickup" ? "#6d28d9" : point.tone === "driver" ? "#10b981" : "#f59e0b"}
    />
  ))}
</MapView>
```

Web memakai fallback map custom:

```text
mobile-demo/src/DemoMap.tsx
```

Alasan fallback web: `react-native-maps` adalah native module dan dapat membuat Metro web error jika langsung dipakai di browser.

## Alur Demo Saat Ini

1. Jalankan Solana local validator.
2. Jalankan GunDB relay.
3. Jalankan Expo web.
4. Buka `http://localhost:8082`.
5. Role Passenger:
   - pilih pickup
   - pilih destination
   - klik `Find nearby driver`
   - app membuat escrow di Solana
   - app publish ride ke GunDB
   - signature `Escrow request tx` tampil
6. Role Driver:
   - lihat request di daftar passenger
   - klik `Accept`
   - paste/scan QR secret
   - klik `Complete`
   - app memanggil `complete_ride`
   - signature `Escrow release tx` tampil
7. Klik `Verify RPC` pada signature untuk membuktikan transaksi ada di Solana local validator.

## Perintah Menjalankan

Dari folder:

```powershell
cd C:\Users\daffa\OneDrive\Documents\Kuliah\BLOCKCHAIN\Openride\mobile-demo
```

Jalankan relay:

```powershell
npm run relay
```

Jalankan Expo:

```powershell
npm run web
```

Jalankan localnet melalui script:

```powershell
npm run localnet
```

Jika Anchor tidak tersedia setelah restart laptop, validator tetap bisa dijalankan langsung dari artifact `.so` yang sudah ada:

```bash
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
cd /mnt/c/Users/daffa/OneDrive/Documents/Kuliah/BLOCKCHAIN/Openride/openride
solana-test-validator --reset \
  --ledger .anchor/mobile-demo-ledger \
  --bind-address 127.0.0.1 \
  --rpc-port 8899 \
  --bpf-program 7eUPAm4fwYFfE7iAHZWdpZdJ9CGPvpwJGuV8NjaDeGFE \
  target/deploy/openride.so
```

## Verifikasi Manual Solana

Cek validator:

```bash
curl -s http://127.0.0.1:8899 \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}'
```

Cek slot:

```bash
curl -s http://127.0.0.1:8899 \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getSlot"}'
```

Verifikasi signature:

```bash
curl -s http://127.0.0.1:8899 \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getSignatureStatuses","params":[["SIGNATURE_DI_SINI"],{"searchTransactionHistory":true}]}'
```

Atau memakai Solana CLI:

```bash
solana confirm -v SIGNATURE_DI_SINI --url http://127.0.0.1:8899
```

## Kondisi Yang Sudah Bisa Dibuktikan

Sudah bisa:

- Menjalankan smart contract Solana lokal.
- Membuat escrow dari passenger.
- Mengunci fare di PDA ride.
- Menyebarkan ride request ke driver via GunDB.
- Driver menerima request.
- Passenger memberi secret lewat QR.
- Driver menyelesaikan ride dengan secret.
- Contract memvalidasi SHA-256 preimage.
- Fare dicairkan ke driver.
- Signature request dan release ditampilkan penuh.
- Signature diverifikasi melalui RPC Solana lokal.
- Airdrop dan transfer manual berhasil diverifikasi di localnet.

Belum dibuat / sengaja tidak dibuat:

- IPFS belum diimplementasikan.
- Backend terpusat belum ada.
- Auth user sungguhan belum ada.
- Wallet eksternal seperti Phantom belum diintegrasikan.
- Matching driver masih sederhana, belum algoritma produksi.
- Payment masih memakai SOL localnet untuk demo.
- Data GunDB belum diberi skema keamanan produksi.

## Catatan Keamanan Dan Batasan

Demo ini cukup untuk proof-of-concept lokal, tetapi belum produksi. Beberapa batasan:

- Secret QR harus dijaga karena siapa pun yang memiliki secret dapat mencoba menyelesaikan escrow sebagai driver jika account driver signer valid.
- Satu passenger wallet hanya punya satu PDA ride untuk seed saat ini.
- GunDB dipakai untuk metadata, bukan sumber kebenaran dana.
- Sumber kebenaran escrow tetap Solana account.
- Local validator dengan `--reset` akan menghapus ledger lama, sehingga signature lama tidak bisa diverifikasi setelah restart/reset.
- App saat ini membuat keypair demo di runtime, belum memakai wallet provider nyata.

## Kesimpulan

Proyek saat ini sudah berhasil menunjukkan konsep ride-hailing P2P escrow secara lokal:

- Rust/Anchor untuk logika escrow on-chain.
- Expo React Native untuk aplikasi mobile-first.
- GunDB untuk sinkronisasi request antar client.
- QR secret untuk unlock escrow.
- Solana RPC untuk verifikasi transaksi.

Dengan kondisi ini, demo sudah cukup untuk membuktikan konsep dasar: passenger mengunci fare, driver menerima order, lalu escrow hanya cair ketika secret QR yang benar diberikan.
