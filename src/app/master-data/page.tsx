"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { LiveMap } from "@/components/LiveMap";

export default function MasterDataPage() {
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<"plants" | "customers" | "mixes" | "vehicles" | "users">("plants");
  const [msg, setMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await fetch("/api/master-data");
    const j = await res.json();
    if (res.ok) setData(j.data);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function approveMix(id: string) {
    const res = await fetch("/api/master-data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entity: "APPROVE_MIX_DESIGN", id }),
    });
    const j = await res.json();
    setMsg(res.ok ? "Mix design approved and set as active version." : `Error: ${j.error}`);
    loadData();
  }

  const allSites = (data?.customers ?? []).flatMap((c: any) => c.sites ?? []);

  return (
    <AppShell onRefresh={loadData}>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Master Data &amp; Mix Designs</h1>
          <p className="text-xs text-slate-500">
            Plants, Customers &amp; Sites with geofence preview, Versioned Mix Designs (FR-SET-06), Vehicles &amp; Users
          </p>
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm">
            {msg}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(["plants", "customers", "mixes", "vehicles", "users"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-lg text-xs font-bold uppercase ${
                tab === t ? "bg-indigo-600 text-white" : "bg-white border border-slate-200 text-slate-700"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === "plants" && (
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h2 className="font-bold text-sm">Plants ({data?.plants?.length ?? 0})</h2>
              {(data?.plants ?? []).map((p: any) => (
                <div key={p.id} className="p-3 rounded-lg border border-slate-200 text-xs space-y-1">
                  <div className="font-bold text-sm">{p.code} — {p.name}</div>
                  <div className="text-slate-600">{p.address}</div>
                  <div className="text-slate-500">
                    Geofence: {p.geofenceRadiusM}m · Capacity: {p.capacityM3PerHr} m³/hr · ({p.lat}, {p.lng})
                  </div>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <h2 className="font-bold text-sm mb-2">Plant &amp; Site Geofence Preview</h2>
              <LiveMap plants={data?.plants ?? []} sites={allSites} height="300px" />
            </div>
          </div>
        )}

        {tab === "customers" && (
          <div className="space-y-3">
            {(data?.customers ?? []).map((c: any) => (
              <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="font-bold text-sm">
                  {c.name} <span className="text-xs font-normal text-slate-500">· {c.phone} · GSTIN {c.gstin ?? "—"}</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {c.sites.map((s: any) => (
                    <div key={s.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                      <div className="font-semibold">{s.name}</div>
                      <div className="text-slate-500">{s.address} · Travel {s.defaultTravelMin}m · Radius {s.geofenceRadiusM ?? 100}m</div>
                      <div className="text-slate-500 mt-1">
                        Contacts: {s.contacts.map((ct: any) => `${ct.name} (${ct.mobile})`).join(", ") || "None"}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "mixes" && (
          <div className="grid md:grid-cols-2 gap-4">
            {(data?.mixDesigns ?? []).map((m: any) => (
              <div key={m.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-sm">
                    {m.plant.code} · {m.grade.code} (v{m.version})
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                      m.status === "APPROVED"
                        ? "bg-emerald-100 text-emerald-800"
                        : m.status === "DRAFT"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {m.status}
                  </span>
                </div>
                <div className="text-xs space-y-1">
                  {m.lines.map((l: any) => (
                    <div key={l.id} className="flex justify-between py-0.5 border-b border-slate-100">
                      <span>{l.material.name}</span>
                      <span className="font-semibold">{l.qtyPerM3} {l.material.unit}/m³</span>
                    </div>
                  ))}
                </div>
                {m.status === "DRAFT" && (
                  <button
                    onClick={() => approveMix(m.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve Version
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === "vehicles" && (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-4 py-2.5">Registration</th>
                  <th className="text-left px-4 py-2.5">Type</th>
                  <th className="text-left px-4 py-2.5">Capacity</th>
                  <th className="text-left px-4 py-2.5">Home Plant</th>
                  <th className="text-left px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.vehicles ?? []).map((v: any) => (
                  <tr key={v.id}>
                    <td className="px-4 py-2.5 font-bold">{v.registration}</td>
                    <td className="px-4 py-2.5 text-xs">{v.type}</td>
                    <td className="px-4 py-2.5 text-xs">{v.capacityM3 ? `${v.capacityM3} m³` : "—"}</td>
                    <td className="px-4 py-2.5 text-xs">{v.homePlant.code}</td>
                    <td className="px-4 py-2.5 text-xs font-semibold">{v.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "users" && (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-4 py-2.5">Name</th>
                  <th className="text-left px-4 py-2.5">Mobile</th>
                  <th className="text-left px-4 py-2.5">Language</th>
                  <th className="text-left px-4 py-2.5">Roles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.users ?? []).map((u: any) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-bold">{u.name}</td>
                    <td className="px-4 py-2.5 text-xs">{u.mobile}</td>
                    <td className="px-4 py-2.5 text-xs">{u.language}</td>
                    <td className="px-4 py-2.5 text-xs">{u.roles.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
