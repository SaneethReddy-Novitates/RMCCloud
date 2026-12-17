"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { LiveMap } from "@/components/LiveMap";

export default function PublicTrackTruckPage() {
  const params = useParams();
  const token = String(params.token);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/public/track/${token}`);
    const j = await res.json();
    if (!res.ok) setError(j.error || "Invalid tracking link");
    else setData(j.data);
  }, [token]);

  // P2: Auto-refreshes every 30 seconds
  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100 text-red-600 font-semibold">
        {error}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100 text-slate-500">
        Loading live concrete delivery tracker...
      </div>
    );
  }

  const trucks = (data.loads ?? [])
    .filter((l: any) => l.lat && l.lng)
    .map((l: any) => ({
      loadNo: l.loadNo,
      registration: l.truck ?? "TM",
      lat: l.lat,
      lng: l.lng,
      ageState: l.ageState,
      ageMin: l.ageMin,
      status: l.status,
      siteName: data.site.name,
    }));

  return (
    <div className="min-h-screen bg-slate-100 p-4 flex justify-center">
      <div className="max-w-2xl w-full space-y-4">
        <div className="bg-white rounded-2xl p-5 shadow border border-slate-200">
          <div className="text-xs font-bold uppercase text-indigo-600">{data.companyName}</div>
          <h1 className="text-xl font-extrabold text-slate-900 mt-0.5">
            Live Delivery Tracker — {data.orderNo}
          </h1>
          <p className="text-xs text-slate-500">
            {data.site.name} · {data.grade} ({data.orderedQtyM3} m³) · Auto-refreshes every 30s
          </p>
        </div>

        <div className="bg-white rounded-2xl p-4 shadow border border-slate-200">
          <LiveMap
            plants={[{ id: "p", code: "PLANT", name: data.plant.name, lat: data.plant.lat, lng: data.plant.lng }]}
            sites={[{ id: "s", name: data.site.name, lat: data.site.lat, lng: data.site.lng }]}
            trucks={trucks}
            height="300px"
          />
        </div>

        <div className="space-y-2.5">
          {data.loads.map((l: any) => (
            <div key={l.loadNo} className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-sm text-slate-900">
                  {l.loadNo} · {l.qtyM3} m³ · {l.truck ?? "Pending Truck"}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Status: <b>{l.status}</b>
                  {l.liveEtaMin != null && l.status === "IN_TRANSIT" ? ` · ETA ${l.liveEtaMin} min` : ""}
                  {l.ageMin > 0 ? ` · Concrete Age: ${l.ageMin} min (${l.ageState})` : ""}
                </div>
              </div>
              {l.deliveryOtp && (
                <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-center">
                  <div className="text-[10px] font-bold uppercase text-emerald-700">Delivery OTP</div>
                  <div className="text-lg font-black font-mono tracking-widest text-emerald-900">
                    {l.deliveryOtp}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
