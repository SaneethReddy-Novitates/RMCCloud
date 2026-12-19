"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCircle2,
  Navigation,
  Wifi,
  WifiOff,
  ArrowLeft,
  Truck,
  MapPin,
  ClipboardCheck,
  PauseCircle,
  Check,
  Minus,
  Plus,
  AlertTriangle,
  LogOut,
} from "lucide-react";
import { AgeBadge } from "@/components/AgeBadge";
import { DemoDrawer } from "@/components/DemoDrawer";
import { MOBILE_UI_LABELS } from "@/lib/i18n/messages";
import { formatLoadStatus, formatSiteStatus, formatHoldReason } from "@/lib/ui/labels";

interface OfflineAction {
  clientEventId: string;
  url: string;
  body: Record<string, unknown>;
  createdAt: string;
}

const QUEUE_KEY = "rmc_offline_queue_v1";

const TRIP_STEPS = [
  { key: "BATCHED", label: "Batched" },
  { key: "IN_TRANSIT", label: "On Way" },
  { key: "AT_SITE", label: "At Site" },
  { key: "POURING", label: "Pouring" },
  { key: "POURED", label: "Slip" },
  { key: "DELIVERED", label: "Return" },
];

const HOLD_REASONS = [
  { value: "PUMP_NOT_READY", label: "Pump Not Ready" },
  { value: "SLAB_NOT_READY", label: "Slab Not Ready" },
  { value: "ACCESS_BLOCKED", label: "Road / Access Blocked" },
  { value: "LABOUR_UNAVAILABLE", label: "Labour Unavailable" },
];

export default function MobilePwaPage() {
  const [user, setUser] = useState<any>(null);
  const [loads, setLoads] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [tab, setTab] = useState<"trip" | "field" | "alerts">("trip");
  const [lang, setLang] = useState<"EN" | "TE" | "HI">("EN");
  const initAppliedRef = useRef(false);
  const flushingRef = useRef(false);
  const pendingFlushRef = useRef(false);
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<OfflineAction[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // e-POD modal state
  const [epodLoad, setEpodLoad] = useState<any>(null);
  const [epodForm, setEpodForm] = useState({
    receivedQtyM3: 7,
    receiverName: "Arjun Rao",
    otp: "",
    slumpMm: "",
  });

  // Field Officer Ready / Hold modal state
  const [readyOrder, setReadyOrder] = useState<any>(null);
  const [readyChecks, setReadyChecks] = useState({
    pumpReady: true,
    accessClear: true,
    labourPresent: true,
  });
  const [holdOrder, setHoldOrder] = useState<any>(null);

  const t = MOBILE_UI_LABELS[lang];
  const queueKey = user?.id ? `${QUEUE_KEY}:${user.id}` : null;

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
        if (!initAppliedRef.current) {
          initAppliedRef.current = true;
          if (meJ.data.user.language) setLang(meJ.data.user.language);
          const roles: string[] = meJ.data.user.roles ?? [];
          if (roles.includes("FIELD_OFFICER") && !roles.includes("DRIVER")) {
            setTab("field");
          }
        }
      }
      setLoads(lJ.data?.loads ?? []);
      setOrders(oJ.data?.orders ?? []);
      setAlerts(nJ.data?.notifications ?? []);
    } catch {}
  }, []);

  const flushQueue = useCallback(
    async (explicitKey?: string | null) => {
      const key = explicitKey ?? queueKey;
      if (!key) return;
      if (flushingRef.current) {
        pendingFlushRef.current = true;
        return;
      }
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const pending: OfflineAction[] = JSON.parse(raw);
      if (pending.length === 0) return;

      flushingRef.current = true;
      try {
        const processedIds = new Set<string>();
        let hadError = false;
        for (const item of pending) {
          try {
            const res = await fetch(item.url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...item.body, clientEventId: item.clientEventId }),
            });
            processedIds.add(item.clientEventId);
            if (!res.ok) {
              hadError = true;
              const j = await res.json().catch(() => ({}));
              setMsg({ type: "err", text: j.error ?? "Status changed on server while offline." });
            }
          } catch {
            // Leave unprocessed in storage for the next retry
          }
        }
        const latestRaw = localStorage.getItem(key);
        const latest: OfflineAction[] = latestRaw ? JSON.parse(latestRaw) : [];
        const remaining = latest.filter((item) => !processedIds.has(item.clientEventId));
        localStorage.setItem(key, JSON.stringify(remaining));
        setQueue(remaining);
        if (processedIds.size > 0) {
          if (!hadError) {
            const syncedCount = processedIds.size;
            setMsg({
              type: "ok",
              text: `Synced ${syncedCount} offline ${syncedCount === 1 ? "action" : "actions"}!`,
            });
          }
          loadData();
        }
      } finally {
        flushingRef.current = false;
        if (pendingFlushRef.current) {
          pendingFlushRef.current = false;
          void flushQueue(key);
        }
      }
    },
    [loadData, queueKey]
  );

  useEffect(() => {
    if (!queueKey) {
      setQueue([]);
      return;
    }
    const saved = localStorage.getItem(queueKey);
    setQueue(saved ? JSON.parse(saved) : []);
  }, [queueKey]);

  useEffect(() => {
    setOnline(navigator.onLine);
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

  function enqueueOfflineAction(action: OfflineAction) {
    if (!queueKey) {
      setQueue((prev) => [...prev, action]);
      return;
    }
    const existingRaw = localStorage.getItem(queueKey);
    const existing: OfflineAction[] = existingRaw ? JSON.parse(existingRaw) : [];
    const next = [...existing, action];
    localStorage.setItem(queueKey, JSON.stringify(next));
    setQueue(next);
  }

  async function sendAction(url: string, body: Record<string, unknown>, successText = "Done! Updated.") {
    const clientEventId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (!online) {
      enqueueOfflineAction({ clientEventId, url, body, createdAt: new Date().toISOString() });
      setMsg({ type: "ok", text: "Saved offline. It will send automatically when internet returns." });
      return true;
    }

    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, clientEventId }),
      });
      const j = await res.json();
      setBusy(false);
      if (!res.ok) {
        const errText = j.error || "Could not update. Please try again.";
        setMsg({ type: "err", text: errText });
        setModalError(errText);
        return false;
      }
      setModalError(null);
      setMsg({ type: "ok", text: successText });
      loadData();
      return true;
    } catch {
      setBusy(false);
      enqueueOfflineAction({ clientEventId, url, body, createdAt: new Date().toISOString() });
      setMsg({ type: "ok", text: "No internet — saved on phone. Will send automatically." });
      return true;
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const roles: string[] = user?.roles ?? [];
  const isOnlyDriver = roles.includes("DRIVER") && !roles.some((r) => ["FIELD_OFFICER", "ADMIN", "DISPATCHER", "PLANT_MANAGER"].includes(r));
  const isOnlyField = roles.includes("FIELD_OFFICER") && !roles.some((r) => ["DRIVER", "ADMIN", "DISPATCHER", "PLANT_MANAGER"].includes(r));
  const canOpenPortal = roles.some((r) => ["ADMIN", "DISPATCHER", "BATCHING_OPERATOR", "PLANT_MANAGER", "QC", "MD", "PLANT_STORES"].includes(r));

  const activeTrip =
    (isOnlyField
      ? loads.find((l) => ["AT_SITE", "POURING", "POURED"].includes(l.status))
      : undefined) ??
    loads.find((l) =>
      ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING", "POURED", "DELIVERED"].includes(l.status)
    );
  const currentStepIdx = activeTrip ? TRIP_STEPS.findIndex((s) => s.key === activeTrip.status) : -1;

  return (
    <div className="min-h-screen bg-slate-200 flex flex-col items-center">
      <div className="w-full max-w-md min-h-screen bg-slate-50 flex flex-col shadow-xl">
        {/* Clean High-Contrast Top Header */}
        <header className="bg-white border-b border-slate-200 px-4 pt-3.5 pb-3 space-y-2.5 sticky top-0 z-20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {canOpenPortal && (
                <Link
                  href="/dispatch"
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                  title="Back to Office Portal"
                >
                  <ArrowLeft className="w-5 h-5" />
                </Link>
              )}
              <div>
                <div className="text-base font-extrabold text-slate-900 leading-tight">
                  {user?.name ?? "RMC Field App"}
                </div>
                <div className="text-xs text-slate-500">
                  {isOnlyDriver ? "Driver Trip Screen" : isOnlyField ? "Site Officer Screen" : "Driver & Field App"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  const nextOnline = !online;
                  setOnline(nextOnline);
                  if (nextOnline) flushQueue();
                }}
                title="Tap to test offline mode"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-bold border ${
                  queue.length > 0
                    ? "bg-amber-100 text-amber-900 border-amber-300"
                    : online
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-red-100 text-red-800 border-red-300"
                }`}
              >
                {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                {queue.length > 0 ? `${queue.length} ${t.actionsWaiting}` : t.allSynced}
              </button>
              <button
                onClick={logout}
                className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200"
                title="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* One-Tap Language Pills */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
            {(
              [
                { code: "EN", label: "English" },
                { code: "TE", label: "తెలుగు" },
                { code: "HI", label: "हिन्दी" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.code}
                onClick={() => setLang(opt.code)}
                className={`py-1.5 rounded-lg text-xs font-bold transition ${
                  lang === opt.code
                    ? "bg-white text-indigo-700 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </header>

        {/* Feedback Toast */}
        {msg && (
          <div
            className={`mx-4 mt-3 p-3.5 rounded-2xl border text-sm font-bold flex items-center justify-between gap-2 ${
              msg.type === "ok"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-red-50 border-red-300 text-red-900"
            }`}
          >
            <span>{msg.text}</span>
            <button onClick={() => setMsg(null)} className="text-xs underline shrink-0">
              OK
            </button>
          </div>
        )}

        {/* Main Content */}
        <div className="flex-1 p-4 space-y-4 overflow-y-auto pb-28">
          {/* DRIVER TRIP TAB */}
          {tab === "trip" && (
            <>
              {!activeTrip ? (
                <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-3 shadow-sm">
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <Truck className="w-8 h-8" />
                  </div>
                  <div className="text-lg font-extrabold text-slate-800">{t.noTrip}</div>
                  <p className="text-sm text-slate-500">
                    When the plant batches your next concrete load, it will appear right here automatically.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Diverted Alert Banner */}
                  {activeTrip.divertedFromOrderId && (
                    <div className="p-4 rounded-2xl bg-amber-400 text-slate-950 font-extrabold text-sm flex items-start gap-2.5 shadow">
                      <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                      <div>
                        <div>NEW DESTINATION (DIVERTED)</div>
                        <div className="font-bold text-base mt-0.5">{activeTrip.order.site.name}</div>
                      </div>
                    </div>
                  )}

                  {/* Concrete Freshness Clock */}
                  <AgeBadge
                    size="lg"
                    batchTime={activeTrip.batchTime}
                    ageFrozenAt={activeTrip.ageFrozenAt}
                    effectiveAmberMin={activeTrip.effectiveAmberMin}
                    effectiveRedMin={activeTrip.effectiveRedMin}
                    effectiveShelfLifeMin={activeTrip.effectiveShelfLifeMin}
                  />

                  {/* Visual Step Progress */}
                  <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-3">
                      Trip Progress · {formatLoadStatus(activeTrip.status)}
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {TRIP_STEPS.map((step, idx) => {
                        const done = idx < currentStepIdx;
                        const active = idx === currentStepIdx;
                        return (
                          <div key={step.key} className="flex flex-col items-center text-center">
                            <div
                              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold ${
                                done
                                  ? "bg-emerald-600 text-white"
                                  : active
                                  ? "bg-indigo-600 text-white ring-4 ring-indigo-100"
                                  : "bg-slate-200 text-slate-500"
                              }`}
                            >
                              {done ? <Check className="w-4 h-4" /> : idx + 1}
                            </div>
                            <span
                              className={`text-[10px] mt-1 font-bold leading-tight ${
                                active ? "text-indigo-700" : done ? "text-emerald-700" : "text-slate-400"
                              }`}
                            >
                              {step.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Destination & Truck Details Card */}
                  <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-sm space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold uppercase text-slate-400">Deliver To</div>
                        <div className="text-xl font-black text-slate-900 mt-0.5 leading-snug">
                          {activeTrip.order.site.name}
                        </div>
                        <div className="text-sm text-slate-600 font-medium">
                          {activeTrip.order.customer.name}
                        </div>
                      </div>
                      <span className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-sm font-black shrink-0">
                        {activeTrip.order.grade.code} · {activeTrip.batchedQtyM3 ?? activeTrip.plannedQtyM3} m³
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-600">
                      <span>Load: <b className="text-slate-900">{activeTrip.loadNo}</b></span>
                      <span>Truck: <b className="text-slate-900">{activeTrip.truckVehicle?.registration ?? "—"}</b></span>
                    </div>

                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${activeTrip.order.site.lat},${activeTrip.order.site.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-base flex items-center justify-center gap-2 shadow-sm"
                    >
                      <Navigation className="w-5 h-5" /> {t.navigate}
                    </a>
                  </div>

                  {/* ONE GIANT NEXT-STEP THUMB BUTTON */}
                  <div className="pt-1">
                    {activeTrip.status === "BATCHED" &&
                      (isOnlyField ? (
                        <div className="rounded-2xl bg-slate-100 border border-slate-200 p-4 text-center text-sm font-bold text-slate-600">
                          Load batched at plant — waiting for driver to depart.
                        </div>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "LEFT_PLANT" }, "Marked: Left Plant")}
                          className="w-full min-h-[68px] py-4 px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white font-black text-xl shadow-lg flex items-center justify-center gap-2.5 disabled:opacity-50"
                        >
                          <Truck className="w-6 h-6" /> {t.leftPlant}
                        </button>
                      ))}
                    {activeTrip.status === "IN_TRANSIT" &&
                      (isOnlyField ? (
                        <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-4 text-center text-sm font-bold text-indigo-800">
                          Truck is on the way — pour controls will appear once it reaches site.
                        </div>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "REACHED_SITE" }, "Marked: Reached Site")}
                          className="w-full min-h-[68px] py-4 px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white font-black text-xl shadow-lg flex items-center justify-center gap-2.5 disabled:opacity-50"
                        >
                          <MapPin className="w-6 h-6" /> {t.reachedSite}
                        </button>
                      ))}
                    {activeTrip.status === "AT_SITE" && (
                      <button
                        disabled={busy}
                        onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "POUR_STARTED" }, "Marked: Pour Started")}
                        className="w-full min-h-[68px] py-4 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-black text-xl shadow-lg flex items-center justify-center gap-2.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-6 h-6" /> {t.pourStarted}
                      </button>
                    )}
                    {activeTrip.status === "POURING" && (
                      <button
                        disabled={busy}
                        onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "POUR_ENDED" }, "Marked: Pour Finished")}
                        className="w-full min-h-[68px] py-4 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-black text-xl shadow-lg flex items-center justify-center gap-2.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-6 h-6" /> {t.pourEnded}
                      </button>
                    )}
                    {activeTrip.status === "POURED" && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          setModalError(null);
                          setEpodLoad(activeTrip);
                          setEpodForm({
                            receivedQtyM3: activeTrip.batchedQtyM3 ?? activeTrip.plannedQtyM3,
                            receiverName: "Arjun Rao",
                            otp: activeTrip.deliveryOtpPlain ?? "",
                            slumpMm: "",
                          });
                        }}
                        className="w-full min-h-[68px] py-4 px-5 rounded-2xl bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-slate-950 font-black text-xl shadow-lg flex items-center justify-center gap-2.5 disabled:opacity-50"
                      >
                        <ClipboardCheck className="w-6 h-6" /> {t.captureEpod}
                      </button>
                    )}
                    {activeTrip.status === "DELIVERED" &&
                      (isOnlyField ? (
                        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-center text-sm font-bold text-emerald-800">
                          Delivery slip confirmed — waiting for driver to return to plant.
                        </div>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => sendAction(`/api/loads/${activeTrip.id}/stage`, { stage: "BACK_AT_PLANT" }, "Trip complete — back at plant!")}
                          className="w-full min-h-[68px] py-4 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-black text-xl shadow-lg flex items-center justify-center gap-2.5 disabled:opacity-50"
                        >
                          <Truck className="w-6 h-6" /> {t.backAtPlant}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* FIELD OFFICER SITES TAB */}
          {tab === "field" && (
            <div className="space-y-3">
              {orders.length === 0 && (
                <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-slate-500 text-sm">
                  No orders assigned for today.
                </div>
              )}
              {orders.map((o) => {
                const isReady = o.siteStatus === "READY";
                const isHold = o.siteStatus === "HOLD";
                return (
                  <div
                    key={o.id}
                    className="rounded-2xl bg-white p-5 border border-slate-200 shadow-sm space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-lg font-black text-slate-900 leading-snug">
                          {o.site.name}
                        </div>
                        <div className="text-sm text-slate-600 font-medium">{o.customer.name}</div>
                        <div className="text-xs text-slate-500 mt-1">
                          {o.orderNo} · <b>{o.grade.code}</b> · <b>{o.orderedQtyM3} m³</b>
                        </div>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-extrabold shrink-0 ${
                          isReady
                            ? "bg-emerald-100 text-emerald-800"
                            : isHold
                            ? "bg-red-100 text-red-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {formatSiteStatus(o.siteStatus)}
                      </span>
                    </div>

                    {isHold && o.siteHoldReason && (
                      <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-800">
                        Hold Reason: {formatHoldReason(o.siteHoldReason)}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        onClick={() => {
                          setReadyOrder(o);
                          setReadyChecks({ pumpReady: true, accessClear: true, labourPresent: true });
                        }}
                        className="py-3.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        <CheckCircle2 className="w-5 h-5" /> {t.siteReady}
                      </button>
                      <button
                        onClick={() => setHoldOrder(o)}
                        className="py-3.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        <PauseCircle className="w-5 h-5" /> {t.reportHold}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ALERTS TAB */}
          {tab === "alerts" && (
            <div className="space-y-2.5">
              {alerts.length === 0 && (
                <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-slate-400 text-sm">
                  No alerts yet.
                </div>
              )}
              {alerts.map((n) => (
                <div key={n.id} className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
                  <div className="font-extrabold text-sm text-slate-900">{n.title}</div>
                  <div className="text-sm text-slate-600 mt-1">{n.body}</div>
                  <div className="text-[11px] text-slate-400 mt-2">
                    {new Date(n.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Clean Role-Smart Bottom Nav */}
        <nav className="sticky bottom-0 bg-white border-t border-slate-200 flex text-xs font-extrabold shadow-[0_-4px_12px_rgba(0,0,0,0.05)]">
          <button
            onClick={() => setTab("trip")}
            className={`flex-1 py-3.5 flex flex-col items-center gap-1 ${
              tab === "trip" ? "text-indigo-600 bg-indigo-50/50" : "text-slate-500"
            }`}
          >
            <Truck className="w-5 h-5" />
            {isOnlyField ? "Active Load" : "My Trip"}
          </button>
          {!isOnlyDriver && (
            <button
              onClick={() => setTab("field")}
              className={`flex-1 py-3.5 flex flex-col items-center gap-1 ${
                tab === "field" ? "text-indigo-600 bg-indigo-50/50" : "text-slate-500"
              }`}
            >
              <ClipboardCheck className="w-5 h-5" />
              My Sites
            </button>
          )}
          <button
            onClick={() => setTab("alerts")}
            className={`flex-1 py-3.5 flex flex-col items-center gap-1 ${
              tab === "alerts" ? "text-indigo-600 bg-indigo-50/50" : "text-slate-500"
            }`}
          >
            <Bell className="w-5 h-5" />
            Alerts {alerts.length > 0 ? `(${alerts.length})` : ""}
          </button>
        </nav>
      </div>

      {/* Simple 3-Check Site Ready Confirmation Modal */}
      {readyOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div>
              <h3 className="text-lg font-black text-slate-900">Confirm Site Ready</h3>
              <p className="text-sm text-slate-500 mt-0.5">{readyOrder.site.name}</p>
            </div>
            <div className="space-y-2.5">
              {[
                { key: "pumpReady", label: "Pump is set up (or not needed)" },
                { key: "accessClear", label: "Road is clear for concrete truck" },
                { key: "labourPresent", label: "Pouring workers are at site" },
              ].map((chk) => {
                const checked = (readyChecks as any)[chk.key];
                return (
                  <button
                    key={chk.key}
                    type="button"
                    onClick={() => setReadyChecks({ ...readyChecks, [chk.key]: !checked })}
                    className={`w-full p-4 rounded-2xl border-2 text-left flex items-center gap-3 font-bold text-sm transition ${
                      checked
                        ? "bg-emerald-50 border-emerald-500 text-emerald-950"
                        : "bg-slate-50 border-slate-200 text-slate-600"
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        checked ? "bg-emerald-600 text-white" : "bg-white border-2 border-slate-300"
                      }`}
                    >
                      {checked && <Check className="w-4 h-4" />}
                    </div>
                    {chk.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                onClick={() => setReadyOrder(null)}
                className="py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                Cancel
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  const ok = await sendAction(
                    `/api/orders/${readyOrder.id}/site-status`,
                    { siteStatus: "READY", checks: readyChecks },
                    `${readyOrder.site.name} marked Site Ready!`
                  );
                  if (ok) setReadyOrder(null);
                }}
                className="py-3.5 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm shadow"
              >
                Confirm Ready
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Tap Site Hold Reason Modal */}
      {holdOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div>
              <h3 className="text-lg font-black text-red-700">Put Site On Hold</h3>
              <p className="text-sm text-slate-500 mt-0.5">
                Tap why {holdOrder.site.name} needs to pause:
              </p>
            </div>
            <div className="space-y-2">
              {HOLD_REASONS.map((r) => (
                <button
                  key={r.value}
                  disabled={busy}
                  onClick={async () => {
                    const ok = await sendAction(
                      `/api/orders/${holdOrder.id}/site-status`,
                      { siteStatus: "HOLD", reason: r.value },
                      `${holdOrder.site.name} put On Hold (${r.label})`
                    );
                    if (ok) setHoldOrder(null);
                  }}
                  className="w-full p-4 rounded-2xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-900 font-extrabold text-base text-left"
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setHoldOrder(null)}
              className="w-full py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Big-Button Delivery Slip (e-POD) Modal */}
      {epodLoad && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-black text-xl text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-600" /> Delivery Slip
            </h3>

            {modalError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-bold">
                {modalError}
              </div>
            )}

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  Concrete Delivered (m³)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setEpodForm((f) => ({
                        ...f,
                        receivedQtyM3: Math.max(0.5, Math.round((f.receivedQtyM3 - 0.5) * 100) / 100),
                      }))
                    }
                    className="w-12 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center font-bold text-slate-800"
                  >
                    <Minus className="w-5 h-5" />
                  </button>
                  <input
                    type="number"
                    step="0.5"
                    value={epodForm.receivedQtyM3}
                    onChange={(e) => setEpodForm({ ...epodForm, receivedQtyM3: Number(e.target.value) })}
                    className="flex-1 h-12 rounded-xl border border-slate-300 text-center text-xl font-black text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEpodForm((f) => ({
                        ...f,
                        receivedQtyM3: Math.round((f.receivedQtyM3 + 0.5) * 100) / 100,
                      }))
                    }
                    className="w-12 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center font-bold text-slate-800"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Customer OTP Code {epodLoad.deliveryOtpPlain ? `(Demo: ${epodLoad.deliveryOtpPlain})` : ""}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={epodForm.otp}
                  onChange={(e) => setEpodForm({ ...epodForm, otp: e.target.value })}
                  placeholder="Enter 4-digit OTP"
                  className="w-full rounded-xl border-2 border-indigo-300 px-4 py-3 font-mono text-2xl font-black text-center tracking-[0.35em] text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Site Receiver Name</label>
                <input
                  type="text"
                  value={epodForm.receiverName}
                  onChange={(e) => setEpodForm({ ...epodForm, receiverName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Slump Measurement in mm (optional)
                </label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  inputMode="numeric"
                  placeholder="Leave blank if not measured"
                  value={epodForm.slumpMm}
                  onChange={(e) => setEpodForm({ ...epodForm, slumpMm: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base font-semibold text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                onClick={() => {
                  setEpodLoad(null);
                  setModalError(null);
                }}
                className="py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                Cancel
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  const trimmedReceiver = epodForm.receiverName.trim();
                  const parsedSlump = epodForm.slumpMm.trim() !== "" ? Number(epodForm.slumpMm) : null;
                  if (!trimmedReceiver) {
                    setModalError("Site receiver name is required.");
                    return;
                  }
                  if (!Number.isFinite(epodForm.receivedQtyM3) || epodForm.receivedQtyM3 <= 0) {
                    setModalError("Delivered quantity must be greater than 0.");
                    return;
                  }
                  if (parsedSlump !== null && (!Number.isFinite(parsedSlump) || parsedSlump < 0 || parsedSlump > 300)) {
                    setModalError("Slump measurement must be between 0 and 300 mm.");
                    return;
                  }
                  setModalError(null);
                  const ok = await sendAction(
                    `/api/loads/${epodLoad.id}/epod`,
                    {
                      receivedQtyM3: epodForm.receivedQtyM3,
                      receiverName: trimmedReceiver,
                      otp: epodForm.otp.trim(),
                      slumpMm: parsedSlump,
                    },
                    "Delivery Slip Confirmed!"
                  );
                  if (ok) setEpodLoad(null);
                }}
                className="py-3.5 rounded-2xl bg-emerald-600 text-white text-base font-extrabold shadow"
              >
                Confirm Delivery
              </button>
            </div>
          </div>
        </div>
      )}

      <DemoDrawer currentUserId={user?.id} activeLoads={loads} onActionComplete={loadData} />
    </div>
  );
}
