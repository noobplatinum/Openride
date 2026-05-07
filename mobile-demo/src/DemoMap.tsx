import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import { DemoRide } from "./p2p";

const FONT = {
  semiBold: "HKGrotesk-SemiBold",
  bold: "HKGrotesk-Bold",
};

export type MapPoint = {
  label: string;
  lat: number;
  lng: number;
  tone: "pickup" | "destination" | "driver";
};

const BOUNDS = {
  minLat: -6.3968,
  maxLat: -6.1554,
  minLng: 106.783,
  maxLng: 106.8516,
};

function pointPosition(point: MapPoint) {
  const left = ((point.lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * 82 + 9;
  const top = (1 - (point.lat - BOUNDS.minLat) / (BOUNDS.maxLat - BOUNDS.minLat)) * 72 + 12;
  return {
    left: `${Math.max(6, Math.min(88, left))}%` as `${number}%`,
    top: `${Math.max(8, Math.min(82, top))}%` as `${number}%`,
  };
}

export function DemoMap({
  points,
  selectedRide,
}: {
  points: MapPoint[];
  selectedRide?: DemoRide | null;
}) {
  return (
    <View style={styles.mapShell}>
      <View style={styles.mapGrid} />
      <View style={styles.mapRoadPrimary} />
      <View style={styles.mapRoadSecondary} />
      {selectedRide ? (
        <View
          style={[
            styles.routeRibbon,
            {
              left: "22%",
              top: "38%",
              width: "54%",
              transform: [{ rotate: "-12deg" }],
            },
          ]}
        />
      ) : null}
      {points.map((point) => {
        const pos = pointPosition(point);
        return (
          <View key={`${point.label}-${point.tone}`} style={[styles.mapPinWrap, pos]}>
            <View style={[styles.mapPin, styles[`${point.tone}Pin`]]}>
              <Ionicons
                name={point.tone === "driver" ? "car-sport" : point.tone === "pickup" ? "person" : "flag"}
                color="#fff"
                size={15}
              />
            </View>
            <Text numberOfLines={1} style={styles.mapPinLabel}>
              {point.label}
            </Text>
          </View>
        );
      })}
      <View style={styles.mapLegend}>
        <Text style={styles.mapLegendText}>Live local map</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
});
