"use client";
import { AdvancedMarker, APIProvider, Map, Pin, type MapMouseEvent } from "@vis.gl/react-google-maps";
import { publicEnv } from "@/lib/public-env";
import type { LatLng } from "@/modules/storyboard/geo";

interface Props {
  center: LatLng;
  /** Google place (target). */
  target: LatLng | null;
  /** User-chosen shooting position. */
  shoot: LatLng | null;
  onShoot?: (p: LatLng) => void;
  height?: number;
}

/** Google map with the target place and the shooting position. Google's attribution is built in. */
export function PlaceMap({ center, target, shoot, onShoot, height = 360 }: Props) {
  const key = publicEnv.googleMapsBrowserKey;
  if (!key) return null;
  const interactive = Boolean(onShoot);

  return (
    <APIProvider apiKey={key}>
      <div style={{ height, borderRadius: 8, overflow: "hidden", border: "1px solid var(--line)" }}>
        <Map
          mapId={publicEnv.googleMapId}
          defaultCenter={center}
          defaultZoom={18}
          gestureHandling="greedy"
          disableDefaultUI={!interactive}
          clickableIcons={false}
          onClick={(e: MapMouseEvent) => {
            const p = e.detail.latLng;
            if (p && onShoot) onShoot({ lat: p.lat, lng: p.lng });
          }}
        >
          {target && (
            <AdvancedMarker position={target} title="Place">
              <Pin background="#5cc8d8" borderColor="#14889b" glyphColor="#062027" />
            </AdvancedMarker>
          )}
          {shoot && (
            <AdvancedMarker
              position={shoot}
              title="Camera"
              draggable={interactive}
              onDragEnd={(e) => {
                const p = e.latLng;
                if (p && onShoot) onShoot({ lat: p.lat(), lng: p.lng() });
              }}
            >
              <Pin background="#f0a83a" borderColor="#b86f08" glyphColor="#1b1206" />
            </AdvancedMarker>
          )}
        </Map>
      </div>
    </APIProvider>
  );
}
