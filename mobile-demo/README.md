# OpenRide Mobile P2P Demo

Demo ini membuktikan konsep laporan tanpa IPFS:

- Passenger membuat ride request dan mengunci fare ke escrow Solana.
- Request ride disebarkan lewat GunDB relay lokal sebagai lapisan P2P/hot-data.
- Passenger menampilkan QR berisi secret/preimage.
- Driver menerima request, scan atau paste secret, lalu mencairkan escrow lewat smart contract.

## Jalankan Demo Lokal

Buka 3 terminal dari root repo `Openride`.

Terminal 1, local Solana validator:

```powershell
.\mobile-demo\scripts\start-localnet.ps1
```

Alternatif dari folder `mobile-demo`:

```powershell
npm run localnet
```

Terminal 2, GunDB relay:

```powershell
cd .\mobile-demo
npm run relay
```

Terminal 3, Expo app:

```powershell
cd .\mobile-demo
npm run web
```

Untuk demo paling mudah, buka dua tab browser dari Expo:

- Tab 1 pilih `Passenger`.
- Tab 2 pilih `Driver`.

Gunakan nilai default:

- RPC URL: `http://127.0.0.1:8899`
- Gun relay URL: `http://127.0.0.1:8765/gun`

## Alur Demo

1. Di Passenger, tekan `Airdrop demo SOL`.
2. Isi pickup, destination, dan fare.
3. Tekan `Lock fare + publish request`.
4. Di Driver, tekan `Airdrop demo SOL`.
5. Pilih ride request yang muncul, lalu tekan `Accept`.
6. Ambil secret dari QR Passenger. Di web, paste secret text ke input Driver. Di Expo Go, gunakan `Scan QR`.
7. Tekan `Complete escrow`.
8. Cek saldo Driver naik dan status ride menjadi `completed`.

## Catatan

- IPFS sengaja tidak digunakan di demo ini.
- Smart contract saat ini belum mengikat driver tertentu di akun ride. Untuk demo QR escrow lokal ini cukup, tetapi production harus menambah instruksi `accept_ride`, field `driver`, cancel/refund, dan timeout.
- Kalau ingin demo di HP fisik, gunakan URL LAN yang dicetak oleh relay. Untuk RPC Solana dari WSL ke HP biasanya perlu port forwarding Windows tambahan; untuk demo kelas paling stabil gunakan dua tab web di laptop.
