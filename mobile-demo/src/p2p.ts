import Gun from "gun/gun";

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

const RIDES_KEY = "openride-demo-rides-v1";

export function makeGun(relayUrl: string) {
  return Gun({
    peers: [relayUrl],
    localStorage: false,
    radisk: false,
    rtc: {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
      ],
    },
  });
}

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

export function subscribeToRides(gun: any, onRide: (ride: unknown) => void) {
  const node = gun.get(RIDES_KEY).map();
  node.on(onRide);
  return () => node.off();
}

export function demoRideFromGun(value: any): DemoRide | null {
  if (!value || typeof value !== "object") return null;
  if (!value.rideId || !value.passenger || !value.ridePda) return null;
  return {
    rideId: String(value.rideId),
    passenger: String(value.passenger),
    ridePda: String(value.ridePda),
    pickup: String(value.pickup ?? "Pickup"),
    destination: String(value.destination ?? "Destination"),
    pickupLat: Number(value.pickupLat ?? -6.3628),
    pickupLng: Number(value.pickupLng ?? 106.8249),
    destinationLat: Number(value.destinationLat ?? -6.1754),
    destinationLng: Number(value.destinationLng ?? 106.8272),
    fareSol: Number(value.fareSol ?? 0),
    status: value.status === "completed" || value.status === "accepted" ? value.status : "open",
    createdAt: Number(value.createdAt ?? Date.now()),
    tx: value.tx ? String(value.tx) : undefined,
    completedTx: value.completedTx ? String(value.completedTx) : undefined,
    driver: value.driver ? String(value.driver) : undefined,
  };
}
