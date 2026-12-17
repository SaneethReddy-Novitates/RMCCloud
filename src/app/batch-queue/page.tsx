"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, CheckCircle2, Lock } from "lucide-react";
import { AppShell } from "@/components/AppShell";

function playBeep(freq = 880, durationMs = 220) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, durationMs);
  } catch {}
}

export default function BatchQueuePage() {
  const [queue, setQueue] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [confirmLoad, setConfirmLoad] = useState<any>(null);
  const [selectedTruck, setSelectedTruck] = useState("");
  const [batchedQty, setBatchedQty] = useState(7);
  const [modalError, setModalError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const prevDueCountRef = useRef(0);

  const loadQueue = useCallback(async () => {
    const res = await fetch("/api/batch-queue");
    const j = await res.json();
    if (res.ok) {
      const q = j.data?.queue ?? [];
      setQueue(q);
      setVehicles(j.data?.vehicles ?? []);

      // FR-BAT-10: Sound alert when a new load becomes due
      const dueCount = q.filter((x: any) => x.siteAllowsBatch && x.minutesUntilBatch <= 0).length;
      if (dueCount > prevDueCountRef.current) {
        playBeep(880, 260);
      }
      prevDueCountRef.current = dueCount;
    }
  }, []);

  useEffect(() => {
    loadQueue();
    const id = setInterval(loadQueue, 5000);
    return () => clearInterval(id);
  }, [loadQueue]);

  async function confirmBatch() {
    if (!confirmLoad) return;
    setMsg(null);
    setModalError(null);
    const res = await fetch(`/api/loads/${confirmLoad.id}/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        truckVehicleId: selectedTruck,
        batchedQtyM3: batchedQty,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setModalError(`Blocked: ${j.error}`);
      return;
    }
    playBeep(660, 150);
    setMsg(`Batched ${confirmLoad.loadNo} (${batchedQty} m³). Material stock deducted & countdown started. Delivery OTP: ${j.data.deliveryOtp}`);
    setConfirmLoad(null);
    loadQueue();
  }

  return (
    <AppShell onRefresh={loadQueue}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Plant Batch Queue (Tablet Mode)</h1>
            <p className="text-xs text-slate-500">
              Ordered by recommended batch time (Rule 8.1) · Site-Ready gate enforced (FR-BAT-05)
            </p>
          </div>
          <button
            onClick={() => playBeep(880, 220)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold"
          >
            <Volume2 className="w-4 h-4" /> Test Plant Alert Sound
          </button>
        </div>

        {msg && (
          <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-sm font-medium">
            {msg}
          </div>
        )}

        <div className="grid gap-3">
          {queue.length === 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-400">
              No pending loads in today&apos;s batch queue.
            </div>
          )}
          {queue.map((item) => (
            <div
              key={item.id}
              className={`rounded-2xl border-2 p-5 flex flex-wrap items-center justify-between gap-4 ${
                item.waitingForSite
                  ? "bg-slate-100 border-slate-200 opacity-85"
                  : item.minutesUntilBatch <= 0
                  ? "bg-amber-50 border-amber-400"
                  : "bg-white border-emerald-300"
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-xl font-black text-slate-900">{item.loadNo}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-sm font-bold">
                    {item.order.grade.code} · {item.plannedQtyM3} m³
                  </span>
                  {item.waitingForSite ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 text-xs font-bold">
                      <Lock className="w-3.5 h-3.5" /> Waiting for site ({item.order.siteStatus})
                    </span>
                  ) : item.minutesUntilBatch <= 0 ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-xs font-bold">
                      Overdue by {Math.abs(item.minutesUntilBatch)} min
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                      Batch in {item.minutesUntilBatch} min
                    </span>
                  )}
                </div>
                <div className="text-sm font-semibold text-slate-700">
                  {item.order.customer.name} — {item.order.site.name}
                </div>
                <div className="text-xs text-slate-500">
                  Truck: <b>{item.truckVehicle?.registration ?? "Unassigned"}</b> · Driver:{" "}
                  {item.driver?.name ?? "—"}
                </div>
              </div>

              <button
                disabled={item.waitingForSite}
                onClick={() => {
                  setModalError(null);
                  setConfirmLoad(item);
                  setSelectedTruck(item.truckVehicleId ?? vehicles[0]?.id ?? "");
                  setBatchedQty(item.plannedQtyM3);
                }}
                className={`px-6 py-3.5 rounded-xl text-base font-extrabold flex items-center gap-2 transition ${
                  item.waitingForSite
                    ? "bg-slate-300 text-slate-500 cursor-not-allowed"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white shadow"
                }`}
              >
                <CheckCircle2 className="w-5 h-5" />
                Mark Batched
              </button>
            </div>
          ))}
        </div>
      </div>

      {confirmLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-extrabold text-slate-900">
              Confirm Batch — {confirmLoad.loadNo}
            </h3>
            {modalError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                {modalError}
              </div>
            )}
            <p className="text-xs text-slate-500">
              Confirming starts the shelf-life clock, deducts mix-design stock, and notifies driver, field officer &amp; customer.
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Confirm Transit Mixer</label>
              <select
                value={selectedTruck}
                onChange={(e) => setSelectedTruck(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration} ({v.capacityM3} m³)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Actual Batched Qty (m³)</label>
              <input
                type="number"
                step="0.5"
                value={batchedQty}
                onChange={(e) => setBatchedQty(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => { setConfirmLoad(null); setModalError(null); }} className="px-4 py-2 text-sm text-slate-600">
                Cancel
              </button>
              <button
                onClick={confirmBatch}
                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold"
              >
                Confirm &amp; Start Clock
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
