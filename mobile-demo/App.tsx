import "react-native-get-random-values";
import { Buffer } from "buffer";

global.Buffer = global.Buffer || Buffer;

import { StatusBar } from "expo-status-bar";
import * as Crypto from "expo-crypto";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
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
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
} from "@solana/web3.js";
import { Ionicons } from "@expo/vector-icons";

import {
  DemoRide,
  demoRideFromGun,
  makeGun,
  publishRide,
  subscribeToRides,
} from "./src/p2p";
import {
  PROGRAM_ID,
  completeRide,
  deriveRidePda,
  fetchRideAccount,
  fundDemoWallet,
  requestRide,
  shortAddress,
} from "./src/solana";

type Role = "passenger" | "driver";

const DEFAULT_RPC_URL = "http://127.0.0.1:8899";
const DEFAULT_RELAY_URL = "http://127.0.0.1:8765/gun";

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

export default function App() {
  const [role, setRole] = useState<Role>("passenger");
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_RPC_URL);
  const [relayUrl, setRelayUrl] = useState(DEFAULT_RELAY_URL);
  const [passengerWallet, setPassengerWallet] = useState(() => Keypair.generate());
  const [driverWallet, setDriverWallet] = useState(() => Keypair.generate());
  const [passengerBalance, setPassengerBalance] = useState(0);
  const [driverBalance, setDriverBalance] = useState(0);
  const [pickup, setPickup] = useState("Kampus");
  const [destination, setDestination] = useState("Stasiun");
  const [fare, setFare] = useState("0.25");
  const [secret, setSecret] = useState("");
  const [activeRide, setActiveRide] = useState<DemoRide | null>(null);
  const [rides, setRides] = useState<DemoRide[]>([]);
  const [selectedRideId, setSelectedRideId] = useState("");
  const [scannedSecret, setScannedSecret] = useState("");
  const [busy, setBusy] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  const connection = useMemo(
    () => new Connection(rpcUrl.trim(), "confirmed"),
    [rpcUrl],
  );

  const gun = useMemo(() => makeGun(relayUrl.trim()), [relayUrl]);

  const selectedRide = useMemo(
    () => rides.find((ride) => ride.rideId === selectedRideId) ?? null,
    [rides, selectedRideId],
  );

  const pushLog = useCallback((message: string) => {
    const stamp = new Date().toLocaleTimeString();
    setLog((items) => [`${stamp} - ${message}`, ...items].slice(0, 8));
  }, []);

  const refreshBalances = useCallback(async () => {
    try {
      const [passengerLamports, driverLamports] = await Promise.all([
        connection.getBalance(passengerWallet.publicKey),
        connection.getBalance(driverWallet.publicKey),
      ]);
      setPassengerBalance(passengerLamports / LAMPORTS_PER_SOL);
      setDriverBalance(driverLamports / LAMPORTS_PER_SOL);
    } catch (error) {
      pushLog(`Gagal baca saldo: ${(error as Error).message}`);
    }
  }, [connection, driverWallet.publicKey, passengerWallet.publicKey, pushLog]);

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
    });
    return unsubscribe;
  }, [gun]);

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

  async function fundPassenger() {
    await runTask("Airdrop passenger", async () => {
      const sig = await fundDemoWallet(connection, passengerWallet.publicKey, 3);
      pushLog(`Passenger funded: ${sig.slice(0, 12)}...`);
    });
  }

  async function fundDriver() {
    await runTask("Airdrop driver", async () => {
      const sig = await fundDemoWallet(connection, driverWallet.publicKey, 1);
      pushLog(`Driver funded: ${sig.slice(0, 12)}...`);
    });
  }

  async function createRide() {
    await runTask("Create escrow", async () => {
      const newSecret = makeSecret();
      const lamports = solToLamports(fare);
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
        pickup: pickup.trim() || "Pickup",
        destination: destination.trim() || "Destination",
        fareSol: lamports / LAMPORTS_PER_SOL,
        status: "open",
        createdAt: Date.now(),
        tx: signature,
      };
      await publishRide(gun, ride);
      setSecret(newSecret);
      setActiveRide(ride);
      pushLog(`Escrow dibuat dan ride dipublish: ${signature.slice(0, 12)}...`);
    });
  }

  async function acceptRide(ride: DemoRide) {
    await runTask("Accept ride", async () => {
      const updated = {
        ...ride,
        status: "accepted" as const,
        driver: driverWallet.publicKey.toBase58(),
      };
      await publishRide(gun, updated);
      setSelectedRideId(ride.rideId);
      pushLog(`Driver accepted ${shortAddress(ride.ridePda)}`);
    });
  }

  async function completeSelectedRide() {
    if (!selectedRide) {
      Alert.alert("Pilih ride", "Pilih request passenger dulu.");
      return;
    }
    await runTask("Complete escrow", async () => {
      const passenger = new PublicKey(selectedRide.passenger);
      const { signature } = await completeRide({
        connection,
        driver: driverWallet,
        passenger,
        secret: scannedSecret.trim(),
      });
      await publishRide(gun, {
        ...selectedRide,
        status: "completed",
        driver: driverWallet.publicKey.toBase58(),
        completedTx: signature,
      });
      pushLog(`Escrow cair ke driver: ${signature.slice(0, 12)}...`);
      setScannedSecret("");
    });
  }

  async function inspectRide() {
    const ride = activeRide ?? selectedRide;
    if (!ride) return;
    await runTask("Inspect ride", async () => {
      const account = await fetchRideAccount(connection, new PublicKey(ride.ridePda));
      pushLog(
        `Ride ${shortAddress(ride.ridePda)} fare=${account.fareSol} completed=${account.isCompleted}`,
      );
    });
  }

  function resetWallets() {
    setPassengerWallet(Keypair.generate());
    setDriverWallet(Keypair.generate());
    setActiveRide(null);
    setSecret("");
    setScannedSecret("");
    setPassengerBalance(0);
    setDriverBalance(0);
    pushLog("Demo wallets diganti.");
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
      // Plain text secrets are also accepted.
    }
    setScannedSecret(data);
    pushLog("QR text berhasil discan.");
  }

  const qrPayload = activeRide
    ? JSON.stringify({
        type: "openride-secret-v1",
        rideId: activeRide.rideId,
        passenger: activeRide.passenger,
        secret,
      })
    : "";

  const wallet = role === "passenger" ? passengerWallet : driverWallet;
  const balance = role === "passenger" ? passengerBalance : driverBalance;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>OpenRide P2P Demo</Text>
            <Text style={styles.subtitle}>Local escrow, QR release, GunDB relay</Text>
          </View>
          <Pressable style={styles.iconButton} onPress={resetWallets}>
            <Ionicons name="refresh" size={20} color="#12211a" />
          </Pressable>
        </View>

        <View style={styles.segment}>
          <Pressable
            style={[styles.segmentItem, role === "passenger" && styles.segmentActive]}
            onPress={() => setRole("passenger")}
          >
            <Ionicons name="person" size={16} color={role === "passenger" ? "#fff" : "#32433a"} />
            <Text style={[styles.segmentText, role === "passenger" && styles.segmentTextActive]}>
              Passenger
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segmentItem, role === "driver" && styles.segmentActive]}
            onPress={() => setRole("driver")}
          >
            <Ionicons name="car-sport" size={16} color={role === "driver" ? "#fff" : "#32433a"} />
            <Text style={[styles.segmentText, role === "driver" && styles.segmentTextActive]}>
              Driver
            </Text>
          </Pressable>
        </View>

        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Local Network</Text>
          <TextInput value={rpcUrl} onChangeText={setRpcUrl} style={styles.input} placeholder="RPC URL" />
          <TextInput
            value={relayUrl}
            onChangeText={setRelayUrl}
            style={styles.input}
            placeholder="Gun relay URL"
          />
          <Text style={styles.meta}>Program {shortAddress(PROGRAM_ID.toBase58())}</Text>
        </View>

        <View style={styles.panel}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={styles.panelTitle}>{role === "passenger" ? "Passenger" : "Driver"} Wallet</Text>
              <Text style={styles.meta}>{shortAddress(wallet.publicKey.toBase58())}</Text>
            </View>
            <Text style={styles.balance}>{balance.toFixed(3)} SOL</Text>
          </View>
          <Pressable style={styles.secondaryButton} onPress={role === "passenger" ? fundPassenger : fundDriver}>
            <Ionicons name="water" size={18} color="#123b2a" />
            <Text style={styles.secondaryButtonText}>Airdrop demo SOL</Text>
          </Pressable>
        </View>

        {role === "passenger" ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Create Ride Escrow</Text>
            <View style={styles.twoCols}>
              <TextInput value={pickup} onChangeText={setPickup} style={styles.input} placeholder="Pickup" />
              <TextInput
                value={destination}
                onChangeText={setDestination}
                style={styles.input}
                placeholder="Destination"
              />
            </View>
            <TextInput
              value={fare}
              onChangeText={setFare}
              keyboardType="decimal-pad"
              style={styles.input}
              placeholder="Fare in SOL"
            />
            <Pressable style={styles.primaryButton} onPress={createRide} disabled={!!busy}>
              <Ionicons name="lock-closed" size={18} color="#fff" />
              <Text style={styles.primaryButtonText}>Lock fare + publish request</Text>
            </Pressable>

            {activeRide && secret ? (
              <View style={styles.qrBox}>
                <Text style={styles.panelTitle}>QR Secret for Driver</Text>
                <QRCode value={qrPayload} size={190} />
                <Text selectable style={styles.secretText}>{secret}</Text>
                <Text style={styles.meta}>Ride PDA {shortAddress(activeRide.ridePda)}</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Driver Ride Inbox</Text>
            {rides.length === 0 ? <Text style={styles.empty}>Belum ada request P2P.</Text> : null}
            {rides.map((ride) => (
              <Pressable
                key={ride.rideId}
                style={[styles.rideItem, selectedRideId === ride.rideId && styles.rideSelected]}
                onPress={() => setSelectedRideId(ride.rideId)}
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.rideRoute}>{ride.pickup} {"->"} {ride.destination}</Text>
                  <Text style={styles.badge}>{ride.status}</Text>
                </View>
                <Text style={styles.meta}>
                  {ride.fareSol} SOL | passenger {shortAddress(ride.passenger)}
                </Text>
                <Pressable style={styles.secondaryButton} onPress={() => acceptRide(ride)}>
                  <Ionicons name="checkmark" size={18} color="#123b2a" />
                  <Text style={styles.secondaryButtonText}>Accept</Text>
                </Pressable>
              </Pressable>
            ))}

            <TextInput
              value={scannedSecret}
              onChangeText={setScannedSecret}
              style={styles.input}
              placeholder="Secret dari QR passenger"
            />
            <View style={styles.twoCols}>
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
                <Ionicons name="qr-code" size={18} color="#123b2a" />
                <Text style={styles.secondaryButtonText}>Scan QR</Text>
              </Pressable>
              <Pressable style={styles.primaryButton} onPress={completeSelectedRide} disabled={!!busy}>
                <Ionicons name="cash" size={18} color="#fff" />
                <Text style={styles.primaryButtonText}>Complete escrow</Text>
              </Pressable>
            </View>
          </View>
        )}

        {scannerOpen ? (
          <View style={styles.scanner}>
            {Platform.OS === "web" ? (
              <View style={styles.webScannerFallback}>
                <Text style={styles.panelTitle}>Web fallback</Text>
                <Text style={styles.meta}>
                  Di web, paste secret dari QR/text passenger ke input. Untuk scan kamera, buka di Expo Go.
                </Text>
                <Pressable style={styles.secondaryButton} onPress={() => Linking.openURL("https://expo.dev/client")}>
                  <Text style={styles.secondaryButtonText}>Expo Go</Text>
                </Pressable>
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

        <View style={styles.panel}>
          <View style={styles.rowBetween}>
            <Text style={styles.panelTitle}>On-chain Inspector</Text>
            {busy ? <ActivityIndicator /> : null}
          </View>
          <Pressable style={styles.secondaryButton} onPress={inspectRide}>
            <Ionicons name="search" size={18} color="#123b2a" />
            <Text style={styles.secondaryButtonText}>Inspect active/selected ride</Text>
          </Pressable>
          {log.map((item) => (
            <Text key={item} style={styles.logLine}>{item}</Text>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#f6f3ec",
  },
  page: {
    gap: 14,
    padding: 16,
    paddingBottom: 40,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  title: {
    color: "#12211a",
    fontSize: 28,
    fontWeight: "800",
  },
  subtitle: {
    color: "#65766d",
    fontSize: 13,
    marginTop: 3,
  },
  iconButton: {
    alignItems: "center",
    backgroundColor: "#e3eee8",
    borderRadius: 8,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  segment: {
    backgroundColor: "#e7e1d3",
    borderRadius: 8,
    flexDirection: "row",
    padding: 4,
  },
  segmentItem: {
    alignItems: "center",
    borderRadius: 6,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    paddingVertical: 10,
  },
  segmentActive: {
    backgroundColor: "#1d6b4b",
  },
  segmentText: {
    color: "#32433a",
    fontWeight: "700",
  },
  segmentTextActive: {
    color: "#fff",
  },
  panel: {
    backgroundColor: "#fffdfa",
    borderColor: "#ded8ca",
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
    padding: 14,
  },
  panelTitle: {
    color: "#17231c",
    fontSize: 16,
    fontWeight: "800",
  },
  input: {
    backgroundColor: "#f9f7f1",
    borderColor: "#d8d0bf",
    borderRadius: 7,
    borderWidth: 1,
    color: "#17231c",
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  twoCols: {
    flexDirection: "row",
    gap: 10,
  },
  rowBetween: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
  },
  meta: {
    color: "#68786f",
    fontSize: 12,
  },
  balance: {
    color: "#1d6b4b",
    fontSize: 20,
    fontWeight: "800",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: "#1d6b4b",
    borderRadius: 7,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 12,
  },
  primaryButtonText: {
    color: "#fff",
    fontWeight: "800",
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: "#e3eee8",
    borderRadius: 7,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 40,
    paddingHorizontal: 12,
  },
  secondaryButtonText: {
    color: "#123b2a",
    fontWeight: "800",
  },
  qrBox: {
    alignItems: "center",
    backgroundColor: "#f4f7f5",
    borderRadius: 8,
    gap: 10,
    padding: 16,
  },
  secretText: {
    color: "#12211a",
    fontSize: 18,
    fontWeight: "900",
  },
  empty: {
    color: "#68786f",
  },
  rideItem: {
    borderColor: "#e0dacd",
    borderRadius: 8,
    borderWidth: 1,
    gap: 8,
    padding: 10,
  },
  rideSelected: {
    borderColor: "#1d6b4b",
    backgroundColor: "#f0f7f3",
  },
  rideRoute: {
    color: "#17231c",
    flex: 1,
    fontWeight: "800",
  },
  badge: {
    backgroundColor: "#eadcb5",
    borderRadius: 999,
    color: "#5a4211",
    fontSize: 12,
    fontWeight: "800",
    overflow: "hidden",
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  scanner: {
    backgroundColor: "#0f1914",
    borderRadius: 8,
    minHeight: 320,
    overflow: "hidden",
  },
  camera: {
    flex: 1,
    minHeight: 320,
  },
  webScannerFallback: {
    gap: 10,
    padding: 18,
  },
  closeButton: {
    alignItems: "center",
    backgroundColor: "#17231c",
    borderRadius: 20,
    height: 40,
    justifyContent: "center",
    position: "absolute",
    right: 12,
    top: 12,
    width: 40,
  },
  logLine: {
    color: "#314139",
    fontSize: 12,
  },
});
