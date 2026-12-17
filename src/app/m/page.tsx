"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCircle2, Navigation, Wifi, WifiOff, ArrowLeft } from "lucide-react";
import { AgeBadge } from "@/components/AgeBadge";
import { DemoDrawer } from "@/components/DemoDrawer";
import { MOBILE_UI_LABELS } from "@/lib/i18n/messages";

interface OfflineAction {
  clientEventId: string;
  url: string;
  body: Record<string, unknown>;
  createdAt: string;
}

const QUEUE_KEY = "rmc_offline_queue_v1";

export default function MobilePwaPage() {
  const [user, setUser] = useState<any>(null);
  const [loads, setLoads] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [tab, setTab] = useState<"trip" | "field" | "alerts">("trip");
  const [lang, setLang] = useState<"EN" | "TE" | "HI">("EN");
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<OfflineAction[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // e-POD modal state
  const [epodLoad, setEpodLoad] = useState<any>(null);
  const [epodForm, setEpodForm] = useState({
    receivedQtyM3: 7,
    receiverName: "Arjun Rao",
    otp: "",
    slumpMm: "100",
    useSignature: false,
  });

  const t = MOBILE_UI_LABELS[lang];

  const loadData = useCallback(async () => {
    try {
      const [meRes, lRes, oRes, nRes] = await Promise.all([
        fetch("/api/auth/me"),
        fetch("/api/loads/mine"),
        fetch("/api/orders"),
        fetch("/api/notifications"),
      ]);
      const [meJ, lJ, oJ, nJ] = await Promise.all([meRes.json(), lRes.json(), oRes.json(), nRes.json()]);
      if (meJ.data?.user) {
        setUser(meJ.data.user);
        setLang(meJ.data.user.language ?? "EN");
        if (meJ.data.user.roles.includes("FIELD_OFFICER") && !meJ.data.user.roles.includes("DRIVER")) {
          setTab("field");
        }
      }
      setLoads(lJ.data?.loads ?? []);
      setOrders(oJ.data?.orders ?? []);
      setAlerts(nJ.data?.notifications ?? []);
    } catch {}
  }, []);

  const flushQueue = useCallback(async () => {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return;
    const pending: OfflineAction[] = JSON.parse(raw);
    if (pending.length === 0) return;

    const remaining: OfflineAction[] = [];
    for (const item of pending) {
      try {
        const res = await fetch(item.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...item.body, clientEventId: item.clientEventId }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          setMsg(`Sync conflict: ${j.error ?? "Server state changed while offline (FR-TRP-11)."}`);
        }
      } catch {
        remaining.push(item);
      }
    }
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
    setQueue(remaining);
    if (remaining.length < pending.length) loadData();
  }, [loadData]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const saved = localStorage.getItem(QUEUE_KEY);
    if (saved) setQueue(JSON.parse(saved));

    const onOnline = () => {
      setOnline(true);
      flushQueue();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    loadData();
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [loadData, flushQueue]);

  async function sendAction(url: string, body: Record<string, unknown>) {
    const clientEventId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (!online) {
      const next = [...queue, { clientEventId, url, body, createdAt: new Date().toISOString() }];
      localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
      setQueue(next);
      setMsg("Saved offline — will sync automatically when network returns.");
      return;
    }

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, clientEventId }),
      });
      const j = await res.json();
      setMsg(res.ok ? "Updated successfully." : `Notice: ${j.error}`);
      loadData();
    } catch {
      const next = [...queue, { clientEventId, url, body, createdAt: new Date().toISOString() }];
      localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
      setQueue(next);
      setMsg("Network unavailable — action queued offline.");
    }
  }

  const activeTrip = loads.find((l) =>
    ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING", "POURED", "DELIVERED"].includes(l.status)
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center">
      <div className="w-full max-w-md min-h-screen bg-slate-900 flex flex-col shadow-2xl">
        {/* Top Bar with Offline Sync Indicator (FR-TRP-10) */}
        <header className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link href="/dispatch" className="p-1 rounded hover:bg-slate-800 text-slate-400">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <div className="text-sm font-extrabold">RMC Field App</div>
              <div className="text-[11px] text-slate-400">{user?.name ?? "Field User"}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value as any)}
              className="bg-slate-800 text-xs rounded px-2 py-1 border border-slate-700"
            >
              <option value="EN">EN</option>
              <option value="TE">తె</option>
              <option value="HI">हि</option>
            </select>
            <button
              onClick={() => setOnline(!online)}
              title="Toggle offline simulation"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-bold ${
                queue.length > 0
                  ? "bg-amber-500 text-slate-950"
                  : online
                  ? "bg-emerald-900/60 text-emerald-300"
                  : "bg-red-900 text-red-200"
              }`}
            >
              {online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {queue.length > 0 ? `${queue.length} ${t.actionsWaiting}` : t.allSynced}
            </button>
          </div>
        </header>

        {msg && (
          <div className="mx-4 mt-3 p-2.5 rounded-lg bg-indigo-900/70 border border-indigo-500 text-xs text-indigo-100">
            {msg}
          </div>
        )}

        {/* Main Mobile Content */}
        <div className="flex-1 p-4 space-y-4 overflow-y-auto pb-24">
          {tab === "trip" && (
            <>
              {!activeTrip ? (
                <div className="rounded-2xl bg-slate-800 p-8 text-center text-slate-400">
                  {t.noTrip}
                </div>
              ) : (
                <div className="space-y-4">
                  <AgeBadge
                    size="lg"
                    batchTime={activeTrip.batchTime}
                    ageFrozenAt={activeTrip.ageFrozenAt}
                    effectiveAmberMin={activeTrip.effectiveAmberMin}
                    effectiveRedMin={activeTrip.effectiveRedMin}
                    effectiveShelfLifeMin={activeTrip.effectiveShelfLifeMin}
                  />

                  {activeTrip.divertedFromOrderId && (
                    <div className="p-3 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs">
                      DIVERTED LOAD — New Destination: {activeTrip.order.site.name}
                    </div>
                  )}

                  <div className="rounded-2xl bg-slate-800 p-4 space-y-2 border border-slate-700">
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-black">{activeTrip.loadNo}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-600 text-xs font-bold">
                        {activeTrip.status}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-white">{activeTrip.order.site.name}</div>
                    <div className="text-xs text-slate-400">
                      {activeTrip.order.customer.name} · {activeTrip.order.grade.code} ·{" "}
                      {activeTrip.batchedQtyM3 ?? activeTrip.plannedQtyM3} m³ · {activeTrip.truckVehicle?.registration}
                    </div>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${activeTrip.order.site.lat},${activeTrip.order.site.lng}`}
                      target="_blank"
                      className="mt-2 w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2"
                    >
                      <Navigation className="w-4 h-4" /> {t.navigate}
                    </a>
                  </div>

                  {/* Large Single-Tap Stage Buttons (FR-TRP-03/05) */}
                  <div className="grid grid-cols-1 gap-2.5">
                    {activeTrip.status === "BATCHED" && (
                      <button
                        onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "LEFT_PLANT" })}
                        className="w-full py-4 rounded-xl bg-indigo-600 text-white font-extrabold text-base"
                      >
                        {t.leftPlant}
                      </button>
                    )}
                    {activeTrip.status === "IN_TRANSIT" && (
                      <button
                        onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "REACHED_SITE" })}
                        className="w-full py-4 rounded-xl bg-indigo-600 text-white font-extrabold text-base"
                      >
                        {t.reachedSite}
                      </button>
                    )}
                    {activeTrip.status === "AT_SITE" && (
                      <button
                        onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "POUR_STARTED" })}
                        className="w-full py-4 rounded-xl bg-emerald-600 text-white font-extrabold text-base"
                      >
                        {t.pourStarted}
                      </button>
                    )}
                    {activeTrip.status === "POURING" && (
                      <button
                        onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "POUR_ENDED" })}
                        className="w-full py-4 rounded-xl bg-emerald-600 text-white font-extrabold text-base"
                      >
                        {t.pourEnded}
                      </button>
                    )}
                    {activeTrip.status === "POURED" && (
                      <button
                        onClick={() => {
                          setEpodLoad(activeTrip);
                          setEpodForm({
                            receivedQtyM3: activeTrip.batchedQtyM3 ?? activeTrip.plannedQtyM3,
                            receiverName: "Arjun Rao",
                            otp: activeTrip.deliveryOtpPlain ?? "",
                            slumpMm: "100",
                            useSignature: false,
                          });
                        }}
                        className="w-full py-4 rounded-xl bg-amber-500 text-slate-950 font-extrabold text-base"
                      >
                        {t.captureEpod}
                      </button>
                    )}
                    {activeTrip.status === "DELIVERED" && (
                      <button
                        onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "BACK_AT_PLANT" })}
                        className="w-full py-4 rounded-xl bg-slate-700 text-white font-extrabold text-base"
                      >
                        {t.backAtPlant}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "field" && (
            <div className="space-y-3">
              {orders.map((o) => (
                <div key={o.id} className="rounded-2xl bg-slate-800 p-4 border border-slate-700 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">{o.orderNo}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-700 text-xs font-bold">{o.siteStatus}</span>
                  </div>
                  <div className="text-xs text-slate-300">{o.site.name} · {o.grade.code} · {o.orderedQtyM3} m³</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() =>
                        sendAction(`/api/orders/${o.id}/site-status`, {
                          siteStatus: "READY",
                          checks: { pumpReady: true, accessClear: true, labourPresent: true },
                        })
                      }
                      className="py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs"
                    >
                      {t.siteReady}
                    </button>
                    <button
                      onClick={() =>
                        sendAction(`/api/orders/${o.id}/site-status`, {
                          siteStatus: "HOLD",
                          reason: "PUMP_NOT_READY",
                        })
                      }
                      className="py-2.5 rounded-xl bg-red-600 text-white font-bold text-xs"
                    >
                      {t.reportHold}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "alerts" && (
            <div className="space-y-2">
              {alerts.length === 0 && (
                <div className="text-center text-xs text-slate-400 py-8">No notifications yet.</div>
              )}
              {alerts.map((n) => (
                <div key={n.id} className="rounded-xl bg-slate-800 p-3 border border-slate-700 text-xs">
                  <div className="font-bold text-indigo-300">{n.title}</div>
                  <div className="text-slate-200 mt-0.5">{n.body}</div>
                  <div className="text-[10px] text-slate-500 mt-1">{new Date(n.createdAt).toLocaleString()}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Mobile Nav */}
        <nav className="sticky bottom-0 bg-slate-950 border-t border-slate-800 grid grid-cols-3 text-xs font-bold">
          <button
            onClick={() => setTab("trip")}
            className={`py-3 ${tab === "trip" ? "text-indigo-400" : "text-slate-400"}`}
          >
            Driver Trip
          </button>
          <button
            onClick={() => setTab("field")}
            className={`py-3 ${tab === "field" ? "text-indigo-400" : "text-slate-400"}`}
          >
            Field Orders
          </button>
          <button
            onClick={() => setTab("alerts")}
            className={`py-3 flex items-center justify-center gap-1 ${tab === "alerts" ? "text-indigo-400" : "text-slate-400"}`}
          >
            <Bell className="w-3.5 h-3.5" /> Alerts ({alerts.length})
          </button>
        </nav>
      </div>

      {/* M4: e-POD Capture Modal */}
      {epodLoad && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-3 text-slate-100">
            <h3 className="font-extrabold text-base flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" /> Capture e-POD ({epodLoad.loadNo})
            </h3>
            <div className="space-y-2 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Received Qty (m³)</label>
                <input
                  type="number"
                  step="0.5"
                  value={epodForm.receivedQtyM3}
                  onChange={(e) => setEpodForm({ ...epodForm, receivedQtyM3: Number(e.target.value) })}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Receiver Name</label>
                <input
                  type="text"
                  value={epodForm.receiverName}
                  onChange={(e) => setEpodForm({ ...epodForm, receiverName: e.target.value })}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">
                  Delivery OTP {epodLoad.deliveryOtpPlain ? `(Demo: ${epodLoad.deliveryOtpPlain})` : ""}
                </label>
                <input
                  type="text"
                  value={epodForm.otp}
                  onChange={(e) => setEpodForm({ ...epodForm, otp: e.target.value })}
                  placeholder="4-digit OTP"
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 font-mono text-base tracking-widest"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Slump (mm, optional)</label>
                <input
                  type="number"
                  value={epodForm.slumpMm}
                  onChange={(e) => setEpodForm({ ...epodForm, slumpMm: e.target.value })}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setEpodLoad(null)} className="px-3 py-2 text-xs text-slate-400">
                Cancel
              </button>
              <button
                onClick={async () => {
                  await sendAction(`/api/loads/${epodLoad.id}/epod`, {
                    receivedQtyM3: epodForm.receivedQtyM3,
                    receiverName: epodForm.receiverName,
                    otp: epodForm.otp,
                    slumpMm: epodForm.slumpMm ? Number(epodForm.slumpMm) : null,
                  });
                  setEpodLoad(null);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold"
              >
                Submit e-POD
              </button>
            </div>
          </div>
        </div>
      )}

      <DemoDrawer currentUserId={user?.id} activeLoads={loads} onActionComplete={loadData} />
    </div>
  );
}
