import MapView, { Marker, Polyline } from "react-native-maps";
import { StyleSheet } from "react-native";

import { DemoRide } from "./p2p";
import type { MapPoint } from "./DemoMap";

export function DemoMap({
  points,
  selectedRide,
}: {
  points: MapPoint[];
  selectedRide?: DemoRide | null;
}) {
  const first = points[0] ?? { lat: -6.3628, lng: 106.8249 };
  return (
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
          key={`${point.label}-${point.tone}`}
          coordinate={{ latitude: point.lat, longitude: point.lng }}
          title={point.label}
          pinColor={point.tone === "pickup" ? "#6d28d9" : point.tone === "driver" ? "#10b981" : "#f59e0b"}
        />
      ))}
      {selectedRide ? (
        <Polyline
          strokeColor="#7c3aed"
          strokeWidth={4}
          coordinates={[
            { latitude: selectedRide.pickupLat, longitude: selectedRide.pickupLng },
            { latitude: selectedRide.destinationLat, longitude: selectedRide.destinationLng },
          ]}
        />
      ) : null}
    </MapView>
  );
}

const styles = StyleSheet.create({
  nativeMap: {
    height: 280,
    width: "100%",
  },
});
