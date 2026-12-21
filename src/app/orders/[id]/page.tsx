"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, PauseCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AgeBadge } from "@/components/AgeBadge";

export default function OrderDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const [order, setOrder] = useState<any>(null);
  const [master, setMaster] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [checks, setChecks] = useState({ pumpReady: true, accessClear: true, labourPresent: true });
  const [holdReason, setHoldReason] = useState("PUMP_NOT_READY");

  const loadData = useCallback(async () => {
    const [oRes, mRes] = await Promise.all([
      fetch(`/api/orders/${id}`),
      fetch("/api/master-data"),
    ]);
    const oJ = await oRes.json();
    const mJ = await mRes.json();
    setOrder(oJ.data?.order ?? null);
    setMaster(mJ.data ?? null);
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function setSiteStatus(siteStatus: "READY" | "HOLD") {
    const res = await fetch(`/api/orders/${id}/site-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(siteStatus === "READY" ? { siteStatus, checks } : { siteStatus, reason: holdReason }),
    });
    const j = await res.json();
    setMsg(res.ok ? `Site status updated to ${siteStatus}.` : `Error: ${j.error}`);
    loadData();
  }

  async function assignLoad(loadId: string, truckVehicleId: string, driverId: string) {
    const res = await fetch(`/api/loads/${loadId}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ truckVehicleId: truckVehicleId || null, driverId: driverId || null }),
    });
    const j = await res.json();
    setMsg(res.ok ? (j.data.overlapWarning || "Resources assigned.") : `Error: ${j.error}`);
    loadData();
  }

  async function recordStage(loadId: string, stage: string) {
    const res = await fetch(`/api/loads/${loadId}/stage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage }),
    });
    const j = await res.json();
    setMsg(res.ok ? `Recorded ${stage}.` : `Error: ${j.error}`);
    loadData();
  }

  async function overrideBatch(load: any) {
    const reason = prompt("Enter mandatory override reason (FR-BAT-06):");
    if (!reason) return;
    const res = await fetch(`/api/loads/${load.id}/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ override: true, overrideReason: reason, truckVehicleId: load.truckVehicleId }),
    });
    const j = await res.json();
    setMsg(res.ok ? `Batch override succeeded (OTP: ${j.data.deliveryOtp}).` : `Error: ${j.error}`);
    loadData();
  }

  async function closeOrder(action: "CANCEL" | "SHORT_CLOSE") {
    const reason = prompt(`Enter mandatory reason to ${action}:`);
    if (!reason) return;
    const res = await fetch(`/api/orders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason }),
    });
    const j = await res.json();
    setMsg(res.ok ? `Order ${action} completed.` : `Error: ${j.error}`);
    loadData();
  }

  if (!order) {
    return (
      <AppShell>
        <div className="p-8 text-sm text-slate-500">Loading order details...</div>
      </AppShell>
    );
  }

  const trucks = (master?.vehicles ?? []).filter((v: any) => v.type === "TRANSIT_MIXER" && v.status === "AVAILABLE");
  const drivers = (master?.users ?? []).filter((u: any) => u.roles.includes("DRIVER"));

  return (
    <AppShell activeLoads={order.loads} onRefresh={loadData}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link href="/orders" className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline mb-1">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Orders
            </Link>
            <h1 className="text-2xl font-extrabold text-slate-900">
              {order.orderNo} — {order.customer.name}
            </h1>
            <p className="text-xs text-slate-500">
              {order.site.name} · {order.grade.code} · {order.orderedQtyM3} m³ · {order.status}
            </p>
          </div>
          <div className="flex gap-2">
            {order.status === "IN_PROGRESS" && (
              <button
                onClick={() => closeOrder("SHORT_CLOSE")}
                className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-semibold"
              >
                Short-Close
              </button>
            )}
            {order.status === "SCHEDULED" && (
              <button
                onClick={() => closeOrder("CANCEL")}
                className="px-3 py-1.5 rounded-lg bg-red-100 text-red-800 text-xs font-semibold"
              >
                Cancel Order
              </button>
            )}
          </div>
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm">
            {msg}
          </div>
        )}

        {/* Site Ready Gate Control */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 grid md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="text-sm font-bold flex items-center gap-2">
              Site Status:{" "}
              <span
                className={`px-2 py-0.5 rounded text-xs ${
                  order.siteStatus === "READY"
                    ? "bg-emerald-100 text-emerald-800"
                    : order.siteStatus === "HOLD"
                    ? "bg-red-100 text-red-800"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {order.siteStatus}
              </span>
            </div>
            <div className="space-y-1 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={checks.pumpReady}
                  onChange={(e) => setChecks({ ...checks, pumpReady: e.target.checked })}
                />
                Pump set up (or not required)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={checks.accessClear}
                  onChange={(e) => setChecks({ ...checks, accessClear: e.target.checked })}
                />
                Site access clear
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={checks.labourPresent}
                  onChange={(e) => setChecks({ ...checks, labourPresent: e.target.checked })}
                />
                Labour present
              </label>
            </div>
            <button
              onClick={() => setSiteStatus("READY")}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
            >
              <CheckCircle2 className="w-4 h-4" /> Confirm Site Ready
            </button>
          </div>

          <div className="space-y-2 border-t md:border-t-0 md:border-l border-slate-200 pt-3 md:pt-0 md:pl-4">
            <div className="text-sm font-bold text-red-800">Report Site Hold (FR-BAT-02)</div>
            <select
              value={holdReason}
              onChange={(e) => setHoldReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="PUMP_NOT_READY">Pump not ready</option>
              <option value="SLAB_NOT_READY">Slab not ready</option>
              <option value="LABOUR_UNAVAILABLE">Labour not available</option>
              <option value="ACCESS_BLOCKED">Access blocked</option>
              <option value="CUSTOMER_REQUEST">Customer request</option>
            </select>
            <button
              onClick={() => setSiteStatus("HOLD")}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
            >
              <PauseCircle className="w-4 h-4" /> Put Site On Hold
            </button>
          </div>
        </div>

        {/* Loads Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
              <tr>
                <th className="text-left px-3 py-2.5">Load / Challan</th>
                <th className="text-left px-3 py-2.5">Qty</th>
                <th className="text-left px-3 py-2.5">Status &amp; Age</th>
                <th className="text-left px-3 py-2.5">Truck &amp; Driver</th>
                <th className="text-left px-3 py-2.5">Waiting / OTP</th>
                <th className="text-left px-3 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {order.loads.map((l: any) => (
                <tr key={l.id}>
                  <td className="px-3 py-2.5 font-bold">{l.loadNo}</td>
                  <td className="px-3 py-2.5">{l.batchedQtyM3 ?? l.plannedQtyM3} m³</td>
                  <td className="px-3 py-2.5 space-y-1">
                    <div className="font-semibold">{l.status}</div>
                    {l.batchTime && (
                      <AgeBadge
                        batchTime={l.batchTime}
                        ageFrozenAt={l.ageFrozenAt}
                        effectiveAmberMin={l.effectiveAmberMin}
                        effectiveRedMin={l.effectiveRedMin}
                        effectiveShelfLifeMin={l.effectiveShelfLifeMin}
                      />
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {["PLANNED", "QUEUED"].includes(l.status) ? (
                      <div className="flex gap-1">
                        <select
                          defaultValue={l.truckVehicleId ?? ""}
                          onChange={(e) => assignLoad(l.id, e.target.value, l.driverId ?? "")}
                          className="rounded border border-slate-300 px-1.5 py-1 text-xs"
                        >
                          <option value="">Truck...</option>
                          {trucks.map((t: any) => (
                            <option key={t.id} value={t.id}>
                              {t.registration} ({t.capacityM3}m³)
                            </option>
                          ))}
                        </select>
                        <select
                          defaultValue={l.driverId ?? ""}
                          onChange={(e) => assignLoad(l.id, l.truckVehicleId ?? "", e.target.value)}
                          className="rounded border border-slate-300 px-1.5 py-1 text-xs"
                        >
                          <option value="">Driver...</option>
                          {drivers.map((d: any) => (
                            <option key={d.id} value={d.id}>{d.name}</option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <span>
                        {l.truckVehicle?.registration ?? "—"} / {l.driver?.name ?? "—"}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {l.waitingMin != null && <div>Wait: {l.waitingMin}m (Bill: {l.billableWaitingMin}m)</div>}
                    {l.deliveryOtpPlain && <div className="font-mono text-indigo-700">OTP: {l.deliveryOtpPlain}</div>}
                  </td>
                  <td className="px-3 py-2.5 space-x-1">
                    {["PLANNED", "QUEUED"].includes(l.status) && order.siteStatus !== "READY" && (
                      <button
                        onClick={() => overrideBatch(l)}
                        className="px-2 py-1 rounded bg-amber-100 text-amber-900 font-semibold"
                      >
                        Override Batch
                      </button>
                    )}
                    {l.status === "BATCHED" && (
                      <button onClick={() => recordStage(l.id, "LEFT_PLANT")} className="px-2 py-1 rounded bg-indigo-100 text-indigo-800 font-semibold">
                        Left Plant
                      </button>
                    )}
                    {l.status === "IN_TRANSIT" && (
                      <button onClick={() => recordStage(l.id, "REACHED_SITE")} className="px-2 py-1 rounded bg-indigo-100 text-indigo-800 font-semibold">
                        Reached Site
                      </button>
                    )}
                    {l.status === "AT_SITE" && (
                      <button onClick={() => recordStage(l.id, "POUR_STARTED")} className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 font-semibold">
                        Pour Started
                      </button>
                    )}
                    {l.status === "POURING" && (
                      <button onClick={() => recordStage(l.id, "POUR_ENDED")} className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 font-semibold">
                        Pour Ended
                      </button>
                    )}
                    {l.status === "DELIVERED" && (
                      <button onClick={() => recordStage(l.id, "BACK_AT_PLANT")} className="px-2 py-1 rounded bg-slate-200 text-slate-800 font-semibold">
                        Back at Plant
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
