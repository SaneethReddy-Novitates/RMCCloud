"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";

export default function StockPage() {
  const [data, setData] = useState<any>(null);
  const [plantId, setPlantId] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const [receiptForm, setReceiptForm] = useState({
    materialId: "",
    supplier: "UltraTech Bulk Cement",
    vehicleNo: "TS09UC8844",
    challanQty: 25000,
    receivedQty: 25000,
  });
  const [activeCount, setActiveCount] = useState<any>(null);
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});

  const loadStock = useCallback(async () => {
    const qs = plantId ? `?plantId=${plantId}` : "";
    const res = await fetch(`/api/stock${qs}`);
    const j = await res.json();
    if (res.ok) {
      setData(j.data);
      if (!plantId && j.data.activePlantId) setPlantId(j.data.activePlantId);
      if (!receiptForm.materialId && j.data.items?.[0]) {
        setReceiptForm((prev) => ({ ...prev, materialId: j.data.items[0].materialId }));
      }
      const draft = (j.data.counts ?? []).find((c: any) => c.status === "DRAFT");
      if (draft) {
        setActiveCount(draft);
        const m: Record<string, string> = {};
        for (const l of draft.lines) {
          m[l.id] = l.countedQty != null ? String(l.countedQty) : String(l.systemQty);
        }
        setCountedMap(m);
      } else {
        setActiveCount(null);
      }
    }
  }, [plantId, receiptForm.materialId]);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  async function recordReceipt(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "RECORD_RECEIPT", plantId, ...receiptForm }),
    });
    const j = await res.json();
    setMsg(res.ok ? "Material receipt recorded and added to stock ledger." : `Error: ${j.error}`);
    setShowReceipt(false);
    loadStock();
  }

  async function startCount() {
    const res = await fetch("/api/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "START_COUNT", plantId }),
    });
    const j = await res.json();
    setMsg(res.ok ? "Stock count started with snapshot of system quantities." : `Error: ${j.error}`);
    loadStock();
  }

  async function saveCountLines() {
    if (!activeCount) return;
    const lines = activeCount.lines.map((l: any) => ({
      lineId: l.id,
      countedQty: Number(countedMap[l.id] ?? l.systemQty),
    }));
    const res = await fetch("/api/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "UPDATE_COUNT_LINES", countId: activeCount.id, lines }),
    });
    const j = await res.json();
    setMsg(res.ok ? "Counted quantities saved & variances calculated." : `Error: ${j.error}`);
    loadStock();
  }

  async function approveCount() {
    if (!activeCount) return;
    const res = await fetch("/api/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "APPROVE_COUNT", countId: activeCount.id }),
    });
    const j = await res.json();
    setMsg(res.ok ? "Stock count approved & variance adjustments posted to ledger." : `Error: ${j.error}`);
    loadStock();
  }

  return (
    <AppShell onRefresh={loadStock}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Material Stock &amp; Counts</h1>
            <p className="text-xs text-slate-500">
              Immutable ledger (FR-STK-10) · Auto-deducted on batch · Today + Tomorrow requirement forecast
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setShowReceipt(!showReceipt)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> Record Receipt
            </button>
            <button
              onClick={startCount}
              disabled={Boolean(activeCount)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-sm font-semibold disabled:opacity-50"
            >
              <ClipboardCheck className="w-4 h-4" /> New Stock Count
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm">
            {msg}
          </div>
        )}

        {showReceipt && (
          <form onSubmit={recordReceipt} className="bg-white rounded-xl border border-slate-200 p-4 grid sm:grid-cols-5 gap-3 text-sm">
            <select
              value={receiptForm.materialId}
              onChange={(e) => setReceiptForm({ ...receiptForm, materialId: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            >
              {(data?.items ?? []).map((it: any) => (
                <option key={it.materialId} value={it.materialId}>
                  {it.name} ({it.unit})
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Supplier"
              value={receiptForm.supplier}
              onChange={(e) => setReceiptForm({ ...receiptForm, supplier: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <input
              type="text"
              placeholder="Vehicle No"
              value={receiptForm.vehicleNo}
              onChange={(e) => setReceiptForm({ ...receiptForm, vehicleNo: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <input
              type="number"
              placeholder="Received Qty"
              value={receiptForm.receivedQty}
              onChange={(e) =>
                setReceiptForm({
                  ...receiptForm,
                  receivedQty: Number(e.target.value),
                  challanQty: Number(e.target.value),
                })
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <button type="submit" className="rounded-lg bg-emerald-600 text-white font-semibold px-3 py-2">
              Save Receipt
            </button>
          </form>
        )}

        {/* W9: Active Stock Count */}
        {activeCount && (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-amber-950">
                Draft Stock Count (FR-STK-08 — Variances &gt; 3% Flagged)
              </h2>
              <div className="flex gap-2">
                <button
                  onClick={saveCountLines}
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-400 text-xs font-semibold"
                >
                  Calculate Variance
                </button>
                <button
                  onClick={approveCount}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                >
                  Approve &amp; Post Adjustments
                </button>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {activeCount.lines.map((l: any) => (
                <div key={l.id} className="bg-white rounded-lg p-3 border border-amber-200 text-xs space-y-1.5">
                  <div className="font-bold">{l.material.name} ({l.material.unit})</div>
                  <div className="text-slate-500">System: {l.systemQty}</div>
                  <input
                    type="number"
                    value={countedMap[l.id] ?? ""}
                    onChange={(e) => setCountedMap({ ...countedMap, [l.id]: e.target.value })}
                    className="w-full rounded border border-slate-300 px-2 py-1"
                  />
                  {l.variancePct != null && (
                    <div className={l.flagged ? "text-red-700 font-bold" : "text-emerald-700"}>
                      Variance: {l.varianceQty} ({l.variancePct}%) {l.flagged ? "⚠ FLAGGED" : "OK"}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* W8: Stock Position Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-3">Material</th>
                <th className="text-right px-4 py-3">Current Stock</th>
                <th className="text-right px-4 py-3">Today Consumed</th>
                <th className="text-right px-4 py-3">Today Need</th>
                <th className="text-right px-4 py-3">Tomorrow Need</th>
                <th className="text-right px-4 py-3">Safety Buffer</th>
                <th className="text-right px-4 py-3">Days of Cover</th>
                <th className="text-left px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.items ?? []).map((it: any) => (
                <tr key={it.materialId}>
                  <td className="px-4 py-3">
                    <div className="font-bold">{it.name}</div>
                    <div className="text-xs text-slate-500">{it.code} · {it.storageLocation}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">
                    {it.currentStock.toLocaleString()} {it.unit}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{it.todayConsumption.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{it.todayReq.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{it.tomorrowReq.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{it.safetyBufferQty.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {it.daysOfCover != null ? `${it.daysOfCover} d` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {it.isShortage ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-xs font-bold">
                        <AlertTriangle className="w-3.5 h-3.5" /> Shortage (-{it.shortfall})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Healthy
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Movements Ledger Drill-down */}
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h2 className="font-bold text-sm mb-3">Recent Stock Movements (Immutable Ledger)</h2>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-3 py-2">Time</th>
                  <th className="text-left px-3 py-2">Material</th>
                  <th className="text-left px-3 py-2">Type</th>
                  <th className="text-right px-3 py-2">Delta</th>
                  <th className="text-left px-3 py-2">Reference / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.movements ?? []).slice(0, 40).map((m: any) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2">{new Date(m.createdAt).toLocaleString()}</td>
                    <td className="px-3 py-2 font-medium">{m.material.name}</td>
                    <td className="px-3 py-2 font-semibold">{m.type}</td>
                    <td className={`px-3 py-2 text-right font-bold ${m.qtyDelta < 0 ? "text-red-700" : "text-emerald-700"}`}>
                      {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta} {m.material.unit}
                    </td>
                    <td className="px-3 py-2 text-slate-500">
                      {m.referenceId ?? ""} {m.notes ?? ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
