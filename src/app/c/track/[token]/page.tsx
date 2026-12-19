"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { LiveMap } from "@/components/LiveMap";
import { formatLoadStatus } from "@/lib/ui/labels";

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

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100 text-red-600 font-bold">
        {error}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100 text-slate-500">
        Loading live delivery map...
      </div>
    );
  }

  const trucks = (data.loads ?? [])
    .filter((l: any) => l.lat && l.lng)
    .map((l: any) => ({
      loadNo: l.loadNo,
      registration: l.truck ?? "Truck",
      lat: l.lat,
      lng: l.lng,
      ageState: l.ageState,
      ageMin: l.ageMin,
      status: formatLoadStatus(l.status),
      siteName: data.site.name,
    }));

  return (
    <div className="min-h-screen bg-slate-100 p-4 flex justify-center">
      <div className="max-w-2xl w-full space-y-4">
        <div className="bg-white rounded-3xl p-5 shadow-sm border border-slate-200">
          <div className="text-xs font-extrabold uppercase tracking-wide text-indigo-600">
            {data.companyName}
          </div>
          <h1 className="text-2xl font-black text-slate-900 mt-0.5">
            Live Concrete Delivery
          </h1>
          <p className="text-sm font-semibold text-slate-600 mt-1">
            {data.site.name} · {data.grade} ({data.orderedQtyM3} m³)
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Order {data.orderNo} · Updates automatically every 30 seconds
          </p>
        </div>

        <div className="bg-white rounded-3xl p-3 shadow-sm border border-slate-200">
          <LiveMap
            plants={[{ id: "p", code: "PLANT", name: data.plant.name, lat: data.plant.lat, lng: data.plant.lng }]}
            sites={[{ id: "s", name: data.site.name, lat: data.site.lat, lng: data.site.lng }]}
            trucks={trucks}
            height="300px"
          />
        </div>

        <div className="space-y-3">
          {data.loads.map((l: any) => (
            <div
              key={l.loadNo}
              className="bg-white rounded-2xl p-4 shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <div className="font-extrabold text-base text-slate-900">
                  {l.truck ?? "Truck Assigned Soon"} · {l.qtyM3} m³
                </div>
                <div className="text-sm text-slate-600 mt-0.5">
                  <span className="font-bold text-indigo-700">{formatLoadStatus(l.status)}</span>
                  {l.liveEtaMin != null && l.status === "IN_TRANSIT" ? ` · Arriving in ~${l.liveEtaMin} min` : ""}
                  {l.ageMin > 0 ? ` · Concrete Age: ${l.ageMin} min` : ""}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">Load {l.loadNo}</div>
              </div>
              {l.deliveryOtp && (
                <div className="px-4 py-2.5 rounded-2xl bg-emerald-50 border-2 border-emerald-300 text-center">
                  <div className="text-[10px] font-extrabold uppercase text-emerald-700">
                    Share OTP with Driver
                  </div>
                  <div className="text-xl font-black font-mono tracking-widest text-emerald-900">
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
