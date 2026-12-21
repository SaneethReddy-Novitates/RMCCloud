"use client";

import { useEffect, useRef } from "react";

export interface MapPlant {
  id: string;
  name: string;
  code: string;
  lat: number;
  lng: number;
  geofenceRadiusM?: number;
}

export interface MapSite {
  id: string;
  name: string;
  lat: number;
  lng: number;
  geofenceRadiusM?: number | null;
}

export interface MapTruck {
  loadNo: string;
  registration: string;
  lat: number;
  lng: number;
  ageState: "GREEN" | "AMBER" | "RED" | "EXPIRED";
  ageMin: number;
  status: string;
  siteName: string;
}

interface LiveMapProps {
  plants?: MapPlant[];
  sites?: MapSite[];
  trucks?: MapTruck[];
  height?: string;
}

const AGE_HEX: Record<string, string> = {
  GREEN: "#16a34a",
  AMBER: "#d97706",
  RED: "#dc2626",
  EXPIRED: "#7f1d1d",
};

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function LiveMap({
  plants = [],
  sites = [],
  trucks = [],
  height = "340px",
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;

      if (!mapRef.current) {
        const centerLat = plants[0]?.lat ?? sites[0]?.lat ?? 17.505;
        const centerLng = plants[0]?.lng ?? sites[0]?.lng ?? 78.44;
        mapRef.current = L.map(containerRef.current).setView([centerLat, centerLng], 12);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap contributors",
        }).addTo(mapRef.current);
        layerRef.current = L.layerGroup().addTo(mapRef.current);
      }

      const group = layerRef.current;
      group.clearLayers();

      const bounds: [number, number][] = [];

      for (const p of plants) {
        bounds.push([p.lat, p.lng]);
        L.circle([p.lat, p.lng], {
          radius: p.geofenceRadiusM ?? 150,
          color: "#1d4ed8",
          fillColor: "#3b82f6",
          fillOpacity: 0.15,
        }).addTo(group);

        L.circleMarker([p.lat, p.lng], {
          radius: 9,
          color: "#1e3a8a",
          fillColor: "#2563eb",
          fillOpacity: 1,
          weight: 2,
        })
          .bindPopup(`<b>Plant: ${escapeHtml(p.code)}</b><br/>${escapeHtml(p.name)}`)
          .addTo(group);
      }

      for (const s of sites) {
        bounds.push([s.lat, s.lng]);
        L.circle([s.lat, s.lng], {
          radius: s.geofenceRadiusM ?? 100,
          color: "#475569",
          fillColor: "#94a3b8",
          fillOpacity: 0.15,
        }).addTo(group);

        L.circleMarker([s.lat, s.lng], {
          radius: 7,
          color: "#0f172a",
          fillColor: "#f8fafc",
          fillOpacity: 1,
          weight: 2,
        })
          .bindPopup(`<b>Site:</b> ${escapeHtml(s.name)}`)
          .addTo(group);
      }

      for (const t of trucks) {
        if (!t.lat || !t.lng) continue;
        bounds.push([t.lat, t.lng]);
        const hex = AGE_HEX[t.ageState] ?? "#16a34a";
        L.circleMarker([t.lat, t.lng], {
          radius: 10,
          color: "#ffffff",
          fillColor: hex,
          fillOpacity: 1,
          weight: 3,
        })
          .bindPopup(
            `<b>${escapeHtml(t.registration)}</b> (${escapeHtml(t.loadNo)})<br/>Status: ${escapeHtml(t.status)}<br/>Age: <b>${Number(t.ageMin)} min</b> (${escapeHtml(t.ageState)})<br/>To: ${escapeHtml(t.siteName)}`
          )
          .addTo(group);
      }

      if (bounds.length > 1) {
        mapRef.current.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [plants, sites, trucks]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return <div ref={containerRef} style={{ height }} className="w-full border border-slate-200 rounded-xl" />;
}
