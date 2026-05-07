import "react-native-get-random-values";
import { Buffer } from "buffer";

global.Buffer = global.Buffer || Buffer;

import { Ionicons } from "@expo/vector-icons";
import { PublicKey, Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Crypto from "expo-crypto";
import { useFonts } from "expo-font";
import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";

import {
  DemoRide,
  demoRideFromGun,
  makeGun,
  publishRide,
  subscribeToRides,
} from "./src/p2p";
import { DemoMap, MapPoint } from "./src/DemoMap";
import {
  PROGRAM_ID,
  completeRide,
  deriveRidePda,
  fetchRideAccount,
  fundDemoWallet,
  requestRide,
  shortAddress,
  verifySignature,
} from "./src/solana";

type Role = "passenger" | "driver";

type Place = {
  id: string;
  name: string;
  detail: string;
  lat: number;
  lng: number;
};

const DEFAULT_RPC_URL = "http://127.0.0.1:8899";
const DEFAULT_RELAY_URL = "http://127.0.0.1:8765/gun";
const FONT = {
  regular: "HKGrotesk-Regular",
  medium: "HKGrotesk-Medium",
  semiBold: "HKGrotesk-SemiBold",
  bold: "HKGrotesk-Bold",
};
const DRIVER_POINT: Place = {
  id: "driver",
  name: "Driver standby",
  detail: "Dekat titik ramai",
  lat: -6.3655,
  lng: 106.829,
};

const PLACES: Place[] = [
  {
    id: "ui",
    name: "Kampus UI",
    detail: "Gerbang utama",
    lat: -6.3628,
    lng: 106.8249,
  },
  {
    id: "stasiun-ui",
    name: "Stasiun UI",
    detail: "Area drop-off",
    lat: -6.3604,
    lng: 106.8316,
  },
  {
    id: "margonda",
    name: "Margonda",
    detail: "Mall dan kuliner",
    lat: -6.3768,
    lng: 106.8307,
  },
  {
    id: "fx",
    name: "FX Sudirman",
    detail: "Jakarta Selatan",
    lat: -6.2241,
    lng: 106.803,
  },
  {
    id: "monas",
    name: "Monas",
    detail: "Jakarta Pusat",
    lat: -6.1754,
    lng: 106.8272,
  },
];

function makeSecret() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = Crypto.getRandomBytes(16);
  return Array.from(bytes)
    .map((byte) => alphabet[byte % alphabet.length])
    .join("");
}

function solToLamports(sol: string) {
  const normalized = Number(sol || "0");
  if (!Number.isFinite(normalized) || normalized <= 0) {
    throw new Error("Fare harus lebih besar dari 0 SOL.");
  }
  return Math.round(normalized * LAMPORTS_PER_SOL);
}

function distanceKm(a: Pick<Place, "lat" | "lng">, b: Pick<Place, "lat" | "lng">) {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * r * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function recommendedFareSol(pickup: Place, destination: Place) {
  const km = distanceKm(pickup, destination);
  return Math.max(0.05, Math.round((0.08 + km * 0.035) * 100) / 100).toFixed(2);
}

function PlacePicker({
  label,
  selected,
  onSelect,
  onUseCurrent,
}: {
  label: string;
  selected: Place;
  onSelect: (place: Place) => void;
  onUseCurrent?: () => void;
}) {
  return (
    <View style={styles.pickerBlock}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionLabel}>{label}</Text>
        {onUseCurrent ? (
          <Pressable style={styles.textButton} onPress={onUseCurrent}>
            <Ionicons name="locate" size={14} color="#6d28d9" />
            <Text style={styles.textButtonText}>Use current</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.placeList}>
        {PLACES.map((place) => (
          <Pressable
            key={place.id}
            style={[styles.placeChip, selected.id === place.id && styles.placeChipActive]}
            onPress={() => onSelect(place)}
          >
            <Text style={[styles.placeName, selected.id === place.id && styles.placeNameActive]}>
              {place.name}
            </Text>
            <Text style={[styles.placeDetail, selected.id === place.id && styles.placeDetailActive]}>
              {place.detail}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function SignatureProof({
  label,
  signature,
  onCopy,
  onVerify,
}: {
  label: string;
  signature?: string;
  onCopy: (signature: string) => void;
  onVerify: (signature: string, label: string) => void;
}) {
  if (!signature) return null;

  return (
    <View style={styles.signatureBox}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionLabel}>{label}</Text>
        <View style={styles.signatureActions}>
          <Pressable style={styles.iconTextButton} onPress={() => onCopy(signature)}>
            <Ionicons name="copy" size={14} color="#6d28d9" />
            <Text style={styles.iconTextButtonText}>Copy</Text>
          </Pressable>
          <Pressable style={styles.iconTextButton} onPress={() => onVerify(signature, label)}>
            <Ionicons name="shield-checkmark" size={14} color="#6d28d9" />
            <Text style={styles.iconTextButtonText}>Verify RPC</Text>
          </Pressable>
        </View>
      </View>
      <Text selectable style={styles.signatureText}>
        {signature}
      </Text>
    </View>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    [FONT.regular]: require("./assets/fonts/HKGrotesk-Regular.ttf"),
    [FONT.medium]: require("./assets/fonts/HKGrotesk-Medium.ttf"),
    [FONT.semiBold]: require("./assets/fonts/HKGrotesk-SemiBold.ttf"),
    [FONT.bold]: require("./assets/fonts/HKGrotesk-Bold.ttf"),
  });
  const [role, setRole] = useState<Role>("passenger");
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_RPC_URL);
  const [relayUrl, setRelayUrl] = useState(DEFAULT_RELAY_URL);
  const [passengerWallet, setPassengerWallet] = useState(() => Keypair.generate());
  const [driverWallet, setDriverWallet] = useState(() => Keypair.generate());
  const [passengerBalance, setPassengerBalance] = useState(0);
  const [driverBalance, setDriverBalance] = useState(0);
  const [pickupPlace, setPickupPlace] = useState<Place>(PLACES[0]);
  const [destinationPlace, setDestinationPlace] = useState<Place>(PLACES[2]);
  const [fare, setFare] = useState(recommendedFareSol(PLACES[0], PLACES[2]));
  const [secret, setSecret] = useState("");
  const [activeRide, setActiveRide] = useState<DemoRide | null>(null);
  const [rides, setRides] = useState<DemoRide[]>([]);
  const [selectedRideId, setSelectedRideId] = useState("");
  const [scannedSecret, setScannedSecret] = useState("");
  const [busy, setBusy] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [walletReady, setWalletReady] = useState(false);

  // Max age for ride requests (10 minutes) — older rides are considered stale
  const RIDE_MAX_AGE_MS = 10 * 60 * 1000;

  const connection = useMemo(() => new Connection(rpcUrl.trim(), "confirmed"), [rpcUrl]);
  const gun = useMemo(() => makeGun(relayUrl.trim()), [relayUrl]);
  const selectedRide = useMemo(
    () => rides.find((ride) => ride.rideId === selectedRideId) ?? null,
    [rides, selectedRideId],
  );

  const wallet = role === "passenger" ? passengerWallet : driverWallet;
  const balance = role === "passenger" ? passengerBalance : driverBalance;
  // Filter out completed rides AND stale rides (older than RIDE_MAX_AGE_MS)
  const openRides = rides.filter((ride) => {
    if (ride.status === "completed") return false;
    if (Date.now() - ride.createdAt > RIDE_MAX_AGE_MS) return false;
    return true;
  });
  const routeKm = distanceKm(pickupPlace, destinationPlace);
  const driverDistance = selectedRide
    ? distanceKm(DRIVER_POINT, { lat: selectedRide.pickupLat, lng: selectedRide.pickupLng })
    : 0;

  const pushLog = useCallback((message: string) => {
    const stamp = new Date().toLocaleTimeString();
    setLog((items) => [`${stamp} - ${message}`, ...items].slice(0, 7));
  }, []);

  const refreshBalances = useCallback(async () => {
    try {
      const [passengerLamports, driverLamports] = await Promise.all([
        connection.getBalance(passengerWallet.publicKey),
        connection.getBalance(driverWallet.publicKey),
      ]);
      setPassengerBalance(passengerLamports / LAMPORTS_PER_SOL);
      setDriverBalance(driverLamports / LAMPORTS_PER_SOL);
    } catch {
      // RPC can be offline before localnet starts; keep the UI usable.
    }
  }, [connection, driverWallet.publicKey, passengerWallet.publicKey]);

  // Auto-airdrop both wallets on first mount so transactions don't fail
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        // Airdrop passenger (3 SOL) and driver (1 SOL) in parallel
        await Promise.all([
          fundDemoWallet(connection, passengerWallet.publicKey, 3),
          fundDemoWallet(connection, driverWallet.publicKey, 1),
        ]);
        if (!cancelled) {
          pushLog("Auto-airdrop: passenger 3 SOL, driver 1 SOL.");
          setWalletReady(true);
          await refreshBalances();
        }
      } catch {
        // RPC offline — user can manually airdrop later
        if (!cancelled) {
          pushLog("Auto-airdrop gagal (RPC offline?). Airdrop manual.");
          setWalletReady(true);
          await refreshBalances();
        }
      }
    }
    bootstrap();
    return () => { cancelled = true; };
  }, []); // Run once on mount

  useEffect(() => {
    refreshBalances();
  }, [refreshBalances]);

  useEffect(() => {
    const unsubscribe = subscribeToRides(gun, (rawRide) => {
      const ride = demoRideFromGun(rawRide);
      if (!ride) return;
      setRides((current) => {
        const rest = current.filter((item) => item.rideId !== ride.rideId);
        return [ride, ...rest].sort((a, b) => b.createdAt - a.createdAt);
      });
      setActiveRide((current) => {
        if (!current || current.rideId !== ride.rideId) return current;
        return ride;
      });
    });
    return unsubscribe;
  }, [gun]);

  useEffect(() => {
    setFare(recommendedFareSol(pickupPlace, destinationPlace));
  }, [pickupPlace, destinationPlace]);

  async function runTask(label: string, task: () => Promise<void>) {
    try {
      setBusy(label);
      await task();
    } catch (error) {
      const message = (error as Error).message;
      pushLog(`${label} gagal: ${message}`);
      Alert.alert(label, message);
    } finally {
      setBusy("");
      await refreshBalances();
    }
  }

  async function fundCurrentWallet() {
    await runTask("Airdrop wallet", async () => {
      const sig = await fundDemoWallet(connection, wallet.publicKey, role === "passenger" ? 3 : 1);
      pushLog(`${role} funded: ${sig.slice(0, 10)}...`);
    });
  }

  async function useCurrentLocation() {
    await runTask("Set current location", async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") throw new Error("Izin lokasi tidak diberikan.");
      const location = await Location.getCurrentPositionAsync({});
      setPickupPlace({
        id: "current",
        name: "Lokasi saya",
        detail: `${location.coords.latitude.toFixed(5)}, ${location.coords.longitude.toFixed(5)}`,
        lat: location.coords.latitude,
        lng: location.coords.longitude,
      });
      pushLog("Pickup diset ke lokasi device.");
    });
  }

  async function createRide() {
    await runTask("Find driver", async () => {
      // Preflight: check that passenger wallet has enough balance
      const currentBalance = await connection.getBalance(passengerWallet.publicKey);
      const lamports = solToLamports(fare);
      // Need fare + ~0.01 SOL for rent & tx fees
      const requiredLamports = lamports + 0.01 * LAMPORTS_PER_SOL;
      if (currentBalance < requiredLamports) {
        // Try auto-airdrop before failing
        pushLog("Saldo kurang, mencoba airdrop otomatis...");
        await fundDemoWallet(connection, passengerWallet.publicKey, 3);
        await refreshBalances();
        const newBalance = await connection.getBalance(passengerWallet.publicKey);
        if (newBalance < requiredLamports) {
          throw new Error(
            `Saldo tidak cukup. Butuh ~${(requiredLamports / LAMPORTS_PER_SOL).toFixed(3)} SOL, ` +
            `tersedia ${(newBalance / LAMPORTS_PER_SOL).toFixed(3)} SOL. Tekan Airdrop dulu.`
          );
        }
      }

      // Check if a ride PDA already exists for this wallet (can only init once per wallet)
      const ridePdaCheck = deriveRidePda(passengerWallet.publicKey);
      const existingAccount = await connection.getAccountInfo(ridePdaCheck);
      if (existingAccount) {
        // A previous ride PDA exists — need to generate a new wallet
        pushLog("PDA lama terdeteksi, membuat wallet baru...");
        const newWallet = Keypair.generate();
        // Fund the new wallet
        await fundDemoWallet(connection, newWallet.publicKey, 3);
        setPassengerWallet(newWallet);
        await refreshBalances();
        // Re-derive with new wallet and proceed
        const newSecret = makeSecret();
        const { signature, ridePda } = await requestRide({
          connection,
          passenger: newWallet,
          secret: newSecret,
          fareLamports: lamports,
        });
        const ride: DemoRide = {
          rideId: ridePda.toBase58(),
          passenger: newWallet.publicKey.toBase58(),
          ridePda: ridePda.toBase58(),
          pickup: pickupPlace.name,
          destination: destinationPlace.name,
          pickupLat: pickupPlace.lat,
          pickupLng: pickupPlace.lng,
          destinationLat: destinationPlace.lat,
          destinationLng: destinationPlace.lng,
          fareSol: lamports / LAMPORTS_PER_SOL,
          status: "open",
          createdAt: Date.now(),
          tx: signature,
        };
        await publishRide(gun, ride);
        setSecret(newSecret);
        setActiveRide(ride);
        pushLog(`Ride dipublish (wallet baru): ${signature.slice(0, 10)}...`);
        return;
      }

      const newSecret = makeSecret();
      const { signature, ridePda } = await requestRide({
        connection,
        passenger: passengerWallet,
        secret: newSecret,
        fareLamports: lamports,
      });
      const ride: DemoRide = {
        rideId: ridePda.toBase58(),
        passenger: passengerWallet.publicKey.toBase58(),
        ridePda: ridePda.toBase58(),
        pickup: pickupPlace.name,
        destination: destinationPlace.name,
        pickupLat: pickupPlace.lat,
        pickupLng: pickupPlace.lng,
        destinationLat: destinationPlace.lat,
        destinationLng: destinationPlace.lng,
        fareSol: lamports / LAMPORTS_PER_SOL,
        status: "open",
        createdAt: Date.now(),
        tx: signature,
      };
      await publishRide(gun, ride);
      setSecret(newSecret);
      setActiveRide(ride);
      pushLog(`Ride dipublish ke P2P: ${signature.slice(0, 10)}...`);
    });
  }

  async function acceptRide(ride: DemoRide) {
    await runTask("Accept passenger", async () => {
      const updated = {
        ...ride,
        status: "accepted" as const,
        driver: driverWallet.publicKey.toBase58(),
      };
      await publishRide(gun, updated);
      setSelectedRideId(ride.rideId);
      pushLog(`Accepted ${ride.pickup} -> ${ride.destination}`);
    });
  }

  async function completeSelectedRide() {
    if (!selectedRide) {
      Alert.alert("Pilih penumpang", "Pilih ride request dulu.");
      return;
    }
    await runTask("Complete ride", async () => {
      const { signature } = await completeRide({
        connection,
        driver: driverWallet,
        passenger: new PublicKey(selectedRide.passenger),
        secret: scannedSecret.trim(),
      });
      await publishRide(gun, {
        ...selectedRide,
        status: "completed",
        driver: driverWallet.publicKey.toBase58(),
        completedTx: signature,
      });
      pushLog(`Escrow cair: ${signature.slice(0, 10)}...`);
      setScannedSecret("");
    });
  }

  async function inspectRide() {
    const ride = activeRide ?? selectedRide;
    if (!ride) return;
    await runTask("Inspect escrow", async () => {
      const account = await fetchRideAccount(connection, new PublicKey(ride.ridePda));
      pushLog(`${shortAddress(ride.ridePda)} fare=${account.fareSol} completed=${account.isCompleted}`);
    });
  }

  function copySignature(signature: string) {
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard
        .writeText(signature)
        .then(() => pushLog(`Signature disalin: ${signature.slice(0, 10)}...`))
        .catch(() => Alert.alert("Signature lengkap", signature));
      return;
    }
    Alert.alert("Signature lengkap", signature);
  }

  async function verifySignatureFromRpc(signature: string, label: string) {
    await runTask(`Verify ${label}`, async () => {
      const result = await verifySignature(connection, signature);
      pushLog(result.message);
      Alert.alert(`Verify ${label}`, result.message);
    });
  }

  function resetDemo() {
    const newPassenger = Keypair.generate();
    const newDriver = Keypair.generate();
    setPassengerWallet(newPassenger);
    setDriverWallet(newDriver);
    setActiveRide(null);
    setSecret("");
    setScannedSecret("");
    setSelectedRideId("");
    setRides([]);
    setPassengerBalance(0);
    setDriverBalance(0);
    setWalletReady(false);
    pushLog("Wallet & rides direset.");
    // Auto-airdrop new wallets
    (async () => {
      try {
        await Promise.all([
          fundDemoWallet(connection, newPassenger.publicKey, 3),
          fundDemoWallet(connection, newDriver.publicKey, 1),
        ]);
        const [pBal, dBal] = await Promise.all([
          connection.getBalance(newPassenger.publicKey),
          connection.getBalance(newDriver.publicKey),
        ]);
        setPassengerBalance(pBal / LAMPORTS_PER_SOL);
        setDriverBalance(dBal / LAMPORTS_PER_SOL);
        setWalletReady(true);
        pushLog("Wallet baru sudah di-airdrop.");
      } catch {
        setWalletReady(true);
        pushLog("Auto-airdrop gagal. Airdrop manual.");
      }
    })();
  }

  function clearStaleRides() {
    setRides([]);
    setSelectedRideId("");
    pushLog("Ride list dibersihkan.");
  }

  function handleScan(data: string) {
    setScannerOpen(false);
    try {
      const parsed = JSON.parse(data);
      if (parsed.secret) {
        setScannedSecret(String(parsed.secret));
        if (parsed.rideId) setSelectedRideId(String(parsed.rideId));
        pushLog("QR secret berhasil discan.");
        return;
      }
    } catch {
      // Accept plain text QR values.
    }
    setScannedSecret(data);
    pushLog("QR text berhasil discan.");
  }

  const activeMapPoints: MapPoint[] =
    role === "passenger"
      ? [
          { label: pickupPlace.name, lat: pickupPlace.lat, lng: pickupPlace.lng, tone: "pickup" },
          {
            label: destinationPlace.name,
            lat: destinationPlace.lat,
            lng: destinationPlace.lng,
            tone: "destination",
          },
          { label: DRIVER_POINT.name, lat: DRIVER_POINT.lat, lng: DRIVER_POINT.lng, tone: "driver" },
        ]
      : selectedRide
        ? [
            { label: selectedRide.pickup, lat: selectedRide.pickupLat, lng: selectedRide.pickupLng, tone: "pickup" },
            {
              label: selectedRide.destination,
              lat: selectedRide.destinationLat,
              lng: selectedRide.destinationLng,
              tone: "destination",
            },
            { label: "You", lat: DRIVER_POINT.lat, lng: DRIVER_POINT.lng, tone: "driver" },
          ]
        : [
            { label: "You", lat: DRIVER_POINT.lat, lng: DRIVER_POINT.lng, tone: "driver" },
            ...openRides.slice(0, 3).map((ride) => ({
              label: ride.pickup,
              lat: ride.pickupLat,
              lng: ride.pickupLng,
              tone: "pickup" as const,
            })),
          ];

  const qrPayload = activeRide
    ? JSON.stringify({
        type: "openride-secret-v1",
        rideId: activeRide.rideId,
        passenger: activeRide.passenger,
        secret,
      })
    : "";

  if (!fontsLoaded) {
    return (
      <SafeAreaView style={[styles.safeArea, styles.loadingScreen]}>
        <ActivityIndicator color="#fff" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.brandHeader}>
        <View>
          <Text style={styles.brandName}>OpenRide</Text>
          <Text style={styles.brandTagline}>P2P ride-hailing escrow demo</Text>
        </View>
        <Pressable accessibilityLabel="Reset demo wallets" style={styles.headerIcon} onPress={resetDemo}>
          <Ionicons name="refresh" size={20} color="#fff" />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <View style={styles.roleSwitch}>
          <Pressable
            style={[styles.roleButton, role === "passenger" && styles.roleActive]}
            onPress={() => setRole("passenger")}
          >
            <Ionicons name="person" size={17} color={role === "passenger" ? "#6d28d9" : "#fff"} />
            <Text style={[styles.roleText, role === "passenger" && styles.roleTextActive]}>Passenger</Text>
          </Pressable>
          <Pressable
            style={[styles.roleButton, role === "driver" && styles.roleActive]}
            onPress={() => setRole("driver")}
          >
            <Ionicons name="car-sport" size={17} color={role === "driver" ? "#6d28d9" : "#fff"} />
            <Text style={[styles.roleText, role === "driver" && styles.roleTextActive]}>Driver</Text>
          </Pressable>
        </View>

        <View style={styles.mapSection}>
          <DemoMap points={activeMapPoints} selectedRide={role === "driver" ? selectedRide : activeRide} />
          <View style={styles.walletPill}>
            <Text style={styles.walletLabel}>{role === "passenger" ? "Passenger" : "Driver"} wallet</Text>
            <Text style={styles.walletBalance}>{balance.toFixed(3)} SOL</Text>
          </View>
        </View>

        <View style={styles.quickActions}>
          <Pressable style={styles.flatAction} onPress={fundCurrentWallet}>
            <Ionicons name="water" size={18} color="#6d28d9" />
            <Text style={styles.flatActionText}>Airdrop</Text>
          </Pressable>
          <Pressable style={styles.flatAction} onPress={() => setNetworkOpen((value) => !value)}>
            <Ionicons name="server" size={18} color="#6d28d9" />
            <Text style={styles.flatActionText}>Network</Text>
          </Pressable>
          <Pressable style={styles.flatAction} onPress={inspectRide}>
            <Ionicons name="search" size={18} color="#6d28d9" />
            <Text style={styles.flatActionText}>Inspect</Text>
          </Pressable>
        </View>

        {networkOpen ? (
          <View style={styles.configPanel}>
            <Text style={styles.sectionLabel}>Local demo endpoints</Text>
            <TextInput value={rpcUrl} onChangeText={setRpcUrl} style={styles.input} placeholder="RPC URL" />
            <TextInput value={relayUrl} onChangeText={setRelayUrl} style={styles.input} placeholder="Gun relay URL" />
            <Text style={styles.mutedText}>Program {shortAddress(PROGRAM_ID.toBase58())}</Text>
          </View>
        ) : null}

        {role === "passenger" ? (
          <View style={styles.mainPanel}>
            <View style={styles.panelHeading}>
              <View>
                <Text style={styles.panelTitle}>Book a ride</Text>
                <Text style={styles.mutedText}>Set pickup and destination before finding drivers.</Text>
              </View>
              <View style={styles.fareBadge}>
                <Text style={styles.fareBadgeText}>{fare} SOL</Text>
              </View>
            </View>

            <PlacePicker
              label="Your current place"
              selected={pickupPlace}
              onSelect={setPickupPlace}
              onUseCurrent={useCurrentLocation}
            />
            <PlacePicker label="Destination" selected={destinationPlace} onSelect={setDestinationPlace} />

            <View style={styles.routeSummary}>
              <View style={styles.routeMetric}>
                <Text style={styles.metricValue}>{routeKm.toFixed(1)} km</Text>
                <Text style={styles.metricLabel}>estimated route</Text>
              </View>
              <View style={styles.routeMetric}>
                <TextInput
                  value={fare}
                  onChangeText={setFare}
                  keyboardType="decimal-pad"
                  style={styles.fareInput}
                />
                <Text style={styles.metricLabel}>escrow fare</Text>
              </View>
            </View>

            <Pressable style={styles.primaryButton} onPress={createRide} disabled={!!busy}>
              {busy === "Find driver" ? <ActivityIndicator color="#fff" /> : <Ionicons name="navigate" size={20} color="#fff" />}
              <Text style={styles.primaryButtonText}>
                {activeRide?.status === "accepted" ? "Driver accepted" : "Find nearby driver"}
              </Text>
            </Pressable>

            {activeRide && secret ? (
              <View style={styles.tripTicket}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.ticketTitle}>
                      {activeRide.status === "open" ? "Searching driver" : activeRide.status === "accepted" ? "Driver on the way" : "Ride completed"}
                    </Text>
                    <Text style={styles.mutedText}>Show this QR to release escrow at drop-off.</Text>
                  </View>
                  <View style={styles.statusDot} />
                </View>
                <View style={styles.qrWrap}>
                  <QRCode value={qrPayload} size={184} />
                </View>
                <Text selectable style={styles.secretText}>{secret}</Text>
                <SignatureProof
                  label="Escrow request tx"
                  signature={activeRide.tx}
                  onCopy={copySignature}
                  onVerify={verifySignatureFromRpc}
                />
                <SignatureProof
                  label="Escrow release tx"
                  signature={activeRide.completedTx}
                  onCopy={copySignature}
                  onVerify={verifySignatureFromRpc}
                />
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.mainPanel}>
            <View style={styles.panelHeading}>
              <View>
                <Text style={styles.panelTitle}>Nearby passengers</Text>
                <Text style={styles.mutedText}>Requests are synced from GunDB relay. Only last 10 min shown.</Text>
              </View>
              <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                <Pressable style={styles.flatAction} onPress={clearStaleRides}>
                  <Ionicons name="trash" size={14} color="#6d28d9" />
                  <Text style={[styles.flatActionText, { fontSize: 11 }]}>Clear</Text>
                </Pressable>
                <View style={styles.fareBadge}>
                  <Text style={styles.fareBadgeText}>{openRides.length} live</Text>
                </View>
              </View>
            </View>

            {openRides.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="radio" size={24} color="#8b5cf6" />
                <Text style={styles.emptyTitle}>No passenger requests yet</Text>
                <Text style={styles.mutedText}>Open another tab as Passenger and create a ride.</Text>
              </View>
            ) : null}

            {openRides.map((ride) => (
              <Pressable
                key={ride.rideId}
                style={[styles.rideRow, selectedRideId === ride.rideId && styles.rideRowSelected]}
                onPress={() => setSelectedRideId(ride.rideId)}
              >
                <View style={styles.rideIcon}>
                  <Ionicons name={ride.status === "accepted" ? "checkmark" : "person"} size={18} color="#fff" />
                </View>
                <View style={styles.rideInfo}>
                  <Text style={styles.rideTitle}>{ride.pickup}</Text>
                  <Text style={styles.mutedText}>to {ride.destination}</Text>
                  <Text style={styles.coordText}>
                    pickup {ride.pickupLat.toFixed(4)}, {ride.pickupLng.toFixed(4)}
                  </Text>
                </View>
                <View style={styles.rideAside}>
                  <Text style={styles.rideFare}>{ride.fareSol} SOL</Text>
                  <Text style={styles.mutedText}>
                    {distanceKm(DRIVER_POINT, { lat: ride.pickupLat, lng: ride.pickupLng }).toFixed(1)} km
                  </Text>
                </View>
                <Pressable style={styles.acceptButton} onPress={() => acceptRide(ride)}>
                  <Text style={styles.acceptButtonText}>{ride.status === "accepted" ? "Accepted" : "Accept"}</Text>
                </Pressable>
              </Pressable>
            ))}

            {selectedRide ? (
              <View style={styles.driverSheet}>
                <Text style={styles.panelTitle}>Pickup passenger</Text>
                <Text style={styles.mutedText}>
                  {driverDistance.toFixed(1)} km from your standby point. Ask passenger for QR secret after drop-off.
                </Text>
                <SignatureProof
                  label="Escrow request tx"
                  signature={selectedRide.tx}
                  onCopy={copySignature}
                  onVerify={verifySignatureFromRpc}
                />
                <SignatureProof
                  label="Escrow release tx"
                  signature={selectedRide.completedTx}
                  onCopy={copySignature}
                  onVerify={verifySignatureFromRpc}
                />
                <TextInput
                  value={scannedSecret}
                  onChangeText={setScannedSecret}
                  style={styles.input}
                  placeholder="Paste or scan passenger QR secret"
                  placeholderTextColor="#a78bfa"
                />
                <View style={styles.buttonRow}>
                  <Pressable
                    style={styles.secondaryButton}
                    onPress={async () => {
                      if (Platform.OS !== "web" && !permission?.granted) {
                        const result = await requestPermission();
                        if (!result.granted) {
                          Alert.alert("Camera permission", "Izin kamera dibutuhkan untuk scan QR.");
                          return;
                        }
                      }
                      setScannerOpen(true);
                    }}
                  >
                    <Ionicons name="qr-code" size={18} color="#6d28d9" />
                    <Text style={styles.secondaryButtonText}>Scan QR</Text>
                  </Pressable>
                  <Pressable style={styles.primaryButton} onPress={completeSelectedRide} disabled={!!busy}>
                    <Ionicons name="cash" size={19} color="#fff" />
                    <Text style={styles.primaryButtonText}>Complete</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        )}

        {scannerOpen ? (
          <View style={styles.scanner}>
            {Platform.OS === "web" ? (
              <View style={styles.webScannerFallback}>
                <Text style={styles.panelTitle}>QR scanner is native</Text>
                <Text style={styles.mutedText}>For web demo, paste the passenger secret into the input.</Text>
              </View>
            ) : (
              <CameraView
                style={styles.camera}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => handleScan(data)}
              />
            )}
            <Pressable style={styles.closeButton} onPress={() => setScannerOpen(false)}>
              <Ionicons name="close" size={20} color="#fff" />
            </Pressable>
          </View>
        ) : null}

        {log.length ? (
          <View style={styles.logPanel}>
            {log.map((item) => (
              <Text key={item} style={styles.logLine}>{item}</Text>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#6d28d9",
  },
  loadingScreen: {
    alignItems: "center",
    justifyContent: "center",
  },
  brandHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 12,
  },
  brandName: {
    color: "#fff",
    fontFamily: FONT.bold,
    fontSize: 30,
    fontWeight: "900",
  },
  brandTagline: {
    color: "#ede9fe",
    fontFamily: FONT.regular,
    fontSize: 13,
    marginTop: 2,
  },
  headerIcon: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
    borderRadius: 8,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  page: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    gap: 14,
    minHeight: "100%",
    padding: 16,
    paddingBottom: 42,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  roleSwitch: {
    backgroundColor: "#7c3aed",
    borderRadius: 8,
    flexDirection: "row",
    padding: 4,
  },
  roleButton: {
    alignItems: "center",
    borderRadius: 7,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 42,
  },
  roleActive: {
    backgroundColor: "#fff",
  },
  roleText: {
    color: "#fff",
    fontFamily: FONT.bold,
    fontWeight: "900",
  },
  roleTextActive: {
    color: "#6d28d9",
  },
  mapSection: {
    borderRadius: 8,
    minHeight: 280,
    overflow: "hidden",
  },
  nativeMap: {
    height: 280,
    width: "100%",
  },
  mapShell: {
    backgroundColor: "#f5f3ff",
    height: 280,
    overflow: "hidden",
    position: "relative",
    width: "100%",
  },
  mapGrid: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#f5f3ff",
    borderColor: "#ddd6fe",
    borderWidth: 1,
  },
  mapRoadPrimary: {
    backgroundColor: "#ddd6fe",
    height: 22,
    left: "-10%",
    position: "absolute",
    top: "48%",
    transform: [{ rotate: "-16deg" }],
    width: "130%",
  },
  mapRoadSecondary: {
    backgroundColor: "#ede9fe",
    height: 18,
    left: "25%",
    position: "absolute",
    top: "-5%",
    transform: [{ rotate: "22deg" }],
    width: "28%",
  },
  routeRibbon: {
    backgroundColor: "#7c3aed",
    borderRadius: 999,
    height: 7,
    position: "absolute",
  },
  mapPinWrap: {
    alignItems: "center",
    gap: 3,
    position: "absolute",
    width: 90,
  },
  mapPin: {
    alignItems: "center",
    borderColor: "#fff",
    borderRadius: 999,
    borderWidth: 3,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  pickupPin: {
    backgroundColor: "#6d28d9",
  },
  destinationPin: {
    backgroundColor: "#f59e0b",
  },
  driverPin: {
    backgroundColor: "#10b981",
  },
  mapPinLabel: {
    backgroundColor: "#fff",
    borderRadius: 999,
    color: "#4c1d95",
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: "800",
    maxWidth: 86,
    overflow: "hidden",
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  mapLegend: {
    backgroundColor: "#fff",
    borderRadius: 999,
    bottom: 12,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    position: "absolute",
  },
  mapLegendText: {
    color: "#6d28d9",
    fontFamily: FONT.bold,
    fontSize: 12,
    fontWeight: "900",
  },
  walletPill: {
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    left: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    position: "absolute",
    right: 12,
    top: 12,
  },
  walletLabel: {
    color: "#6b7280",
    fontFamily: FONT.semiBold,
    fontSize: 12,
    fontWeight: "800",
  },
  walletBalance: {
    color: "#6d28d9",
    fontFamily: FONT.bold,
    fontSize: 18,
    fontWeight: "900",
  },
  quickActions: {
    flexDirection: "row",
    gap: 10,
  },
  flatAction: {
    alignItems: "center",
    backgroundColor: "#f5f3ff",
    borderRadius: 8,
    flex: 1,
    flexDirection: "row",
    gap: 7,
    justifyContent: "center",
    minHeight: 42,
  },
  flatActionText: {
    color: "#6d28d9",
    fontFamily: FONT.bold,
    fontWeight: "900",
  },
  configPanel: {
    backgroundColor: "#fafafa",
    borderColor: "#ede9fe",
    borderRadius: 8,
    borderWidth: 1,
    gap: 9,
    padding: 12,
  },
  mainPanel: {
    gap: 14,
  },
  panelHeading: {
    alignItems: "flex-start",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  panelTitle: {
    color: "#111827",
    fontFamily: FONT.bold,
    fontSize: 20,
    fontWeight: "900",
  },
  sectionLabel: {
    color: "#4c1d95",
    fontFamily: FONT.bold,
    fontSize: 13,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  mutedText: {
    color: "#6b7280",
    fontFamily: FONT.regular,
    fontSize: 12,
  },
  fareBadge: {
    backgroundColor: "#6d28d9",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  fareBadgeText: {
    color: "#fff",
    fontFamily: FONT.bold,
    fontWeight: "900",
  },
  pickerBlock: {
    gap: 8,
  },
  rowBetween: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
  },
  textButton: {
    alignItems: "center",
    flexDirection: "row",
    gap: 4,
  },
  textButtonText: {
    color: "#6d28d9",
    fontFamily: FONT.bold,
    fontSize: 12,
    fontWeight: "900",
  },
  placeList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  placeChip: {
    backgroundColor: "#f5f3ff",
    borderColor: "#ede9fe",
    borderRadius: 8,
    borderWidth: 1,
    minWidth: "47%",
    padding: 10,
  },
  placeChipActive: {
    backgroundColor: "#6d28d9",
    borderColor: "#6d28d9",
  },
  placeName: {
    color: "#4c1d95",
    fontFamily: FONT.bold,
    fontWeight: "900",
  },
  placeNameActive: {
    color: "#fff",
  },
  placeDetail: {
    color: "#7c3aed",
    fontFamily: FONT.regular,
    fontSize: 12,
    marginTop: 2,
  },
  placeDetailActive: {
    color: "#ddd6fe",
  },
  routeSummary: {
    flexDirection: "row",
    gap: 10,
  },
  routeMetric: {
    backgroundColor: "#fafafa",
    borderRadius: 8,
    flex: 1,
    padding: 12,
  },
  metricValue: {
    color: "#111827",
    fontFamily: FONT.bold,
    fontSize: 20,
    fontWeight: "900",
  },
  metricLabel: {
    color: "#6b7280",
    fontFamily: FONT.regular,
    fontSize: 12,
    marginTop: 2,
  },
  fareInput: {
    color: "#111827",
    fontFamily: FONT.bold,
    fontSize: 20,
    fontWeight: "900",
    padding: 0,
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: "#6d28d9",
    borderRadius: 8,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    color: "#fff",
    fontFamily: FONT.bold,
    fontWeight: "900",
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: "#f5f3ff",
    borderRadius: 8,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: 12,
  },
  secondaryButtonText: {
    color: "#6d28d9",
    fontFamily: FONT.bold,
    fontWeight: "900",
  },
  tripTicket: {
    backgroundColor: "#f5f3ff",
    borderRadius: 8,
    gap: 12,
    padding: 14,
  },
  signatureBox: {
    backgroundColor: "#fff",
    borderColor: "#ede9fe",
    borderRadius: 8,
    borderWidth: 1,
    gap: 8,
    padding: 10,
  },
  signatureActions: {
    alignItems: "center",
    flexDirection: "row",
    flexShrink: 0,
    gap: 8,
  },
  iconTextButton: {
    alignItems: "center",
    backgroundColor: "#f5f3ff",
    borderRadius: 8,
    flexDirection: "row",
    gap: 4,
    minHeight: 30,
    paddingHorizontal: 8,
  },
  iconTextButtonText: {
    color: "#6d28d9",
    fontFamily: FONT.bold,
    fontSize: 11,
    fontWeight: "900",
  },
  signatureText: {
    color: "#4b5563",
    fontFamily: FONT.medium,
    fontSize: 11,
    lineHeight: 16,
  },
  ticketTitle: {
    color: "#4c1d95",
    fontFamily: FONT.bold,
    fontSize: 18,
    fontWeight: "900",
  },
  statusDot: {
    backgroundColor: "#10b981",
    borderRadius: 999,
    height: 14,
    width: 14,
  },
  qrWrap: {
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 16,
  },
  secretText: {
    color: "#4c1d95",
    fontFamily: FONT.bold,
    fontSize: 17,
    fontWeight: "900",
    textAlign: "center",
  },
  emptyState: {
    alignItems: "center",
    backgroundColor: "#f5f3ff",
    borderRadius: 8,
    gap: 6,
    padding: 18,
  },
  emptyTitle: {
    color: "#4c1d95",
    fontFamily: FONT.bold,
    fontSize: 16,
    fontWeight: "900",
  },
  rideRow: {
    alignItems: "center",
    backgroundColor: "#fff",
    borderColor: "#ede9fe",
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 10,
  },
  rideRowSelected: {
    backgroundColor: "#f5f3ff",
    borderColor: "#8b5cf6",
  },
  rideIcon: {
    alignItems: "center",
    backgroundColor: "#8b5cf6",
    borderRadius: 999,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  rideInfo: {
    flex: 1,
    gap: 2,
  },
  rideTitle: {
    color: "#111827",
    fontFamily: FONT.bold,
    fontSize: 15,
    fontWeight: "900",
  },
  coordText: {
    color: "#8b5cf6",
    fontFamily: FONT.medium,
    fontSize: 11,
    fontWeight: "700",
  },
  rideAside: {
    alignItems: "flex-end",
  },
  rideFare: {
    color: "#6d28d9",
    fontFamily: FONT.bold,
    fontWeight: "900",
  },
  acceptButton: {
    backgroundColor: "#6d28d9",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  acceptButtonText: {
    color: "#fff",
    fontFamily: FONT.bold,
    fontSize: 12,
    fontWeight: "900",
  },
  driverSheet: {
    backgroundColor: "#fafafa",
    borderRadius: 8,
    gap: 10,
    padding: 12,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 10,
  },
  input: {
    backgroundColor: "#fff",
    borderColor: "#ddd6fe",
    borderRadius: 8,
    borderWidth: 1,
    color: "#111827",
    fontFamily: FONT.regular,
    minHeight: 46,
    paddingHorizontal: 12,
  },
  scanner: {
    backgroundColor: "#111827",
    borderRadius: 8,
    minHeight: 320,
    overflow: "hidden",
  },
  camera: {
    flex: 1,
    minHeight: 320,
  },
  webScannerFallback: {
    gap: 8,
    padding: 18,
  },
  closeButton: {
    alignItems: "center",
    backgroundColor: "#6d28d9",
    borderRadius: 20,
    height: 40,
    justifyContent: "center",
    position: "absolute",
    right: 12,
    top: 12,
    width: 40,
  },
  logPanel: {
    backgroundColor: "#fafafa",
    borderRadius: 8,
    gap: 5,
    padding: 12,
  },
  logLine: {
    color: "#4b5563",
    fontFamily: FONT.regular,
    fontSize: 12,
  },
});
