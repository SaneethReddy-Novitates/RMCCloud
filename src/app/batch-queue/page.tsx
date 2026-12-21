"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, CheckCircle2, Lock, Truck, Clock, Minus, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatSiteStatus } from "@/lib/ui/labels";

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
  const [busy, setBusy] = useState(false);
  const prevDueCountRef = useRef(0);

  const loadQueue = useCallback(async () => {
    const res = await fetch("/api/batch-queue");
    const j = await res.json();
    if (res.ok) {
      const q = j.data?.queue ?? [];
      setQueue(q);
      setVehicles(j.data?.vehicles ?? []);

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

  function openConfirm(item: any) {
    setModalError(null);
    setConfirmLoad(item);
    setSelectedTruck(item.truckVehicleId ?? vehicles[0]?.id ?? "");
    setBatchedQty(item.plannedQtyM3);
  }

  async function confirmBatch() {
    if (!confirmLoad) return;
    setMsg(null);
    setModalError(null);
    setBusy(true);
    const res = await fetch(`/api/loads/${confirmLoad.id}/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        truckVehicleId: selectedTruck,
        batchedQtyM3: batchedQty,
      }),
    });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) {
      setModalError(`Blocked: ${j.error}`);
      return;
    }
    playBeep(660, 150);
    setMsg(
      `Batched ${confirmLoad.loadNo} (${batchedQty} m³). Stock deducted & timer started. Delivery OTP: ${j.data.deliveryOtp}`
    );
    setConfirmLoad(null);
    loadQueue();
  }

  const readyQueue = queue.filter((q) => !q.waitingForSite);
  const waitingQueue = queue.filter((q) => q.waitingForSite);
  const nextLoad = readyQueue[0] ?? null;
  const upcomingReady = readyQueue.slice(1);
  const dueNowCount = readyQueue.filter((q) => q.minutesUntilBatch <= 0).length;

  return (
    <AppShell onRefresh={loadQueue}>
      <div className="space-y-6">
        {/* Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">Plant Batch Queue</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Tap <b>Start Batch</b> when the concrete mixer is under the chute
            </p>
          </div>
          <button
            onClick={() => playBeep(880, 220)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 shadow-sm"
          >
            <Volume2 className="w-4 h-4 text-indigo-600" /> Test Buzzer
          </button>
        </div>

        {/* Simple 3-Stat Strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <div className="text-xs font-bold text-emerald-700">Ready Now</div>
            <div className="text-3xl font-black text-emerald-600 mt-1">{dueNowCount}</div>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <div className="text-xs font-bold text-slate-600">Scheduled Next</div>
            <div className="text-3xl font-black text-slate-900 mt-1">{Math.max(0, readyQueue.length - dueNowCount)}</div>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <div className="text-xs font-bold text-amber-700">Waiting for Site</div>
            <div className="text-3xl font-black text-amber-600 mt-1">{waitingQueue.length}</div>
          </div>
        </div>

        {msg && (
          <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 text-emerald-950 text-base font-bold flex items-center justify-between gap-3">
            <span>{msg}</span>
            <button onClick={() => setMsg(null)} className="text-xs underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* HERO CARD: NEXT LOAD TO BATCH */}
        {nextLoad ? (
          <div className="rounded-3xl bg-white border-2 border-emerald-500 p-6 shadow-md space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-extrabold uppercase tracking-wide">
                Next Load To Batch
              </span>
              {nextLoad.minutesUntilBatch <= 0 ? (
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-100 text-amber-900 text-sm font-extrabold">
                  <Clock className="w-4 h-4" /> Due Now ({Math.abs(nextLoad.minutesUntilBatch)} min ago)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-100 text-slate-700 text-sm font-bold">
                  <Clock className="w-4 h-4" /> Batch in {nextLoad.minutesUntilBatch} min
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="px-4 py-1.5 rounded-2xl bg-slate-900 text-white text-2xl font-black">
                    {nextLoad.order.grade.code}
                  </span>
                  <span className="px-4 py-1.5 rounded-2xl bg-indigo-50 text-indigo-900 text-2xl font-black border border-indigo-200">
                    {nextLoad.plannedQtyM3} m³
                  </span>
                  <span className="text-lg font-extrabold text-slate-500">{nextLoad.loadNo}</span>
                </div>
                <div className="text-lg font-extrabold text-slate-900">
                  {nextLoad.order.site.name} — <span className="text-slate-600 font-semibold">{nextLoad.order.customer.name}</span>
                </div>
                <div className="text-sm text-slate-600 flex items-center gap-2">
                  <Truck className="w-4 h-4 text-slate-400" />
                  Truck: <b className="text-slate-900">{nextLoad.truckVehicle?.registration ?? "Assign on confirm"}</b>
                  {" · "}Driver: <b className="text-slate-900">{nextLoad.driver?.name ?? "—"}</b>
                </div>
              </div>

              <button
                onClick={() => openConfirm(nextLoad)}
                className="w-full sm:w-auto min-h-[64px] px-8 py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-xl font-black flex items-center justify-center gap-2.5 shadow-lg"
              >
                <CheckCircle2 className="w-6 h-6" />
                START BATCH
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-base font-semibold">
            No ready loads waiting to batch right now.
          </div>
        )}

        {/* UPCOMING READY LOADS */}
        {upcomingReady.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-500">
              Next In Line ({upcomingReady.length})
            </h2>
            <div className="grid gap-3">
              {upcomingReady.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="px-3 py-1 rounded-xl bg-slate-900 text-white text-base font-black">
                        {item.order.grade.code} · {item.plannedQtyM3} m³
                      </span>
                      <span className="text-base font-bold text-slate-700">{item.loadNo}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-xs font-bold">
                        {item.minutesUntilBatch <= 0
                          ? `Due now`
                          : `In ${item.minutesUntilBatch} min`}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-800">
                      {item.order.site.name} ({item.order.customer.name})
                    </div>
                    <div className="text-xs text-slate-500">
                      Truck: <b>{item.truckVehicle?.registration ?? "Unassigned"}</b> · Driver: {item.driver?.name ?? "—"}
                    </div>
                  </div>

                  <button
                    onClick={() => openConfirm(item)}
                    className="px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-base font-extrabold flex items-center gap-2 shadow-sm"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    Mark Batched
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* WAITING FOR SITE (SEPARATED SO OPERATOR IS NOT CONFUSED) */}
        {waitingQueue.length > 0 && (
          <div className="space-y-3 pt-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
              <Lock className="w-4 h-4" /> Locked — Waiting for Site Confirmation ({waitingQueue.length})
            </h2>
            <div className="grid gap-2.5">
              {waitingQueue.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-slate-100 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 opacity-80"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-slate-700">{item.loadNo}</span>
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold">
                        {item.order.grade.code} · {item.plannedQtyM3} m³
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 text-xs font-bold">
                        {formatSiteStatus(item.order.siteStatus)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {item.order.site.name} — {item.order.customer.name}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-xs font-bold">
                    <Lock className="w-4 h-4" /> Wait for Site Ready
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Tablet-Friendly Batch Confirmation Modal */}
      {confirmLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl">
            <div>
              <h3 className="text-xl font-black text-slate-900">
                Confirm Batch — {confirmLoad.order.grade.code}
              </h3>
              <p className="text-sm text-slate-500 mt-0.5">
                {confirmLoad.loadNo} · {confirmLoad.order.site.name}
              </p>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-bold">
                {modalError}
              </div>
            )}

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">
                Select Transit Mixer Truck
              </label>
              <select
                value={selectedTruck}
                onChange={(e) => setSelectedTruck(e.target.value)}
                className="w-full rounded-xl border-2 border-slate-300 px-3.5 py-3 text-base font-bold text-slate-900"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration} ({v.capacityM3} m³)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">
                Actual Batched Quantity (m³)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBatchedQty((q) => Math.max(0.5, Math.round((q - 0.5) * 100) / 100))}
                  className="w-12 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800"
                >
                  <Minus className="w-5 h-5" />
                </button>
                <input
                  type="number"
                  step="0.5"
                  value={batchedQty}
                  onChange={(e) => setBatchedQty(Number(e.target.value))}
                  className="flex-1 h-12 rounded-xl border-2 border-slate-300 text-center text-xl font-black text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setBatchedQty((q) => Math.round((q + 0.5) * 100) / 100)}
                  className="w-12 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                onClick={() => {
                  setConfirmLoad(null);
                  setModalError(null);
                }}
                className="py-3.5 rounded-2xl bg-slate-100 text-slate-700 text-base font-bold"
              >
                Cancel
              </button>
              <button
                disabled={busy}
                onClick={confirmBatch}
                className="py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-base font-black shadow disabled:opacity-50"
              >
                Confirm &amp; Start
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
