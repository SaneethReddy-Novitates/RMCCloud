"use client";

import { useEffect, useState } from "react";
import { Sliders, RefreshCw, Truck, Clock, Users, MessageSquare, X } from "lucide-react";
import { formatRoles, formatLoadStatus } from "@/lib/ui/labels";

interface DemoUser {
  id: string;
  name: string;
  mobile: string;
  roles: string[];
  language: string;
  companyName: string;
  companyCode: string;
}

interface DemoDrawerProps {
  currentUserId?: string;
  activeLoads?: { id: string; loadNo: string; status: string }[];
  onActionComplete?: () => void;
}

export function DemoDrawer({ currentUserId, activeLoads = [], onActionComplete }: DemoDrawerProps) {
  const [open, setOpen] = useState(false);
  const [demoUsers, setDemoUsers] = useState<DemoUser[]>([]);
  const [outbox, setOutbox] = useState<any[]>([]);
  const [selectedLoadId, setSelectedLoadId] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<"roles" | "sim" | "outbox">("roles");

  const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE !== "false";

  useEffect(() => {
    if (!open || !isDemo) return;
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((j) => setDemoUsers(j.data?.demoUsers ?? []))
      .catch(() => {});
    fetch("/api/notifications?outbox=true")
      .then((r) => r.json())
      .then((j) => setOutbox(j.data?.notifications ?? []))
      .catch(() => {});
  }, [open, isDemo, tab]);

  useEffect(() => {
    if (activeLoads.length > 0 && !selectedLoadId) {
      setSelectedLoadId(activeLoads[0].id);
    }
  }, [activeLoads, selectedLoadId]);

  if (!isDemo) return null;

  async function switchUser(u: DemoUser) {
    setBusy("switch");
    await fetch("/api/demo/switch-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: u.id }),
    });
    setBusy(null);
    if (u.roles.every((r) => r === "DRIVER" || r === "FIELD_OFFICER")) {
      window.location.href = "/m";
    } else if (u.roles.length === 1 && u.roles[0] === "BATCHING_OPERATOR") {
      window.location.href = "/batch-queue";
    } else if (u.roles.length === 1 && u.roles[0] === "PLANT_STORES") {
      window.location.href = "/stock";
    } else {
      window.location.href = "/dispatch";
    }
  }

  async function simulate(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    await fetch("/api/demo/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, loadId: selectedLoadId, ...extra }),
    });
    setBusy(null);
    if (action === "RESET_DEMO") {
      window.location.reload();
      return;
    }
    onActionComplete?.();
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-20 right-4 md:bottom-5 md:right-5 z-40 flex items-center gap-2 rounded-full bg-slate-900/90 backdrop-blur px-4 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-slate-800 border border-slate-700 transition"
      >
        <Sliders className="w-3.5 h-3.5" />
        Demo Controls
      </button>

      {open && (
        <div className="fixed inset-y-0 right-0 z-50 w-96 max-w-full bg-white shadow-2xl border-l border-slate-200 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3.5 bg-slate-900 text-white">
            <div className="font-bold text-sm flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-400" />
              Demo Controls
            </div>
            <button onClick={() => setOpen(false)} className="p-1 hover:bg-slate-800 rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex border-b border-slate-200 text-xs font-bold">
            <button
              onClick={() => setTab("roles")}
              className={`flex-1 py-3 flex items-center justify-center gap-1.5 ${
                tab === "roles" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-500"
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Switch User
            </button>
            <button
              onClick={() => setTab("sim")}
              className={`flex-1 py-3 flex items-center justify-center gap-1.5 ${
                tab === "sim" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-500"
              }`}
            >
              <Truck className="w-3.5 h-3.5" /> Simulator
            </button>
            <button
              onClick={() => setTab("outbox")}
              className={`flex-1 py-3 flex items-center justify-center gap-1.5 ${
                tab === "outbox" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-500"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Messages ({outbox.length})
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {tab === "roles" && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  Tap any staff member to open their exact screen (Driver, Field Officer, Batching Operator, Dispatcher, or Manager).
                </p>
                {demoUsers.map((u) => (
                  <button
                    key={u.id}
                    disabled={busy !== null}
                    onClick={() => switchUser(u)}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition ${
                      u.id === currentUserId
                        ? "border-indigo-500 bg-indigo-50"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-slate-900">
                      <span>{u.name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {u.companyCode}
                      </span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {formatRoles(u.roles)}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {tab === "sim" && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Select Active Truck Load
                  </label>
                  <select
                    value={selectedLoadId}
                    onChange={(e) => setSelectedLoadId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  >
                    {activeLoads.length === 0 && <option value="">No active batched loads</option>}
                    {activeLoads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.loadNo} — {formatLoadStatus(l.status)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-indigo-600" /> Move Truck GPS
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "LEAVE_PLANT" })}
                      className="px-3 py-2.5 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50"
                    >
                      1. Leave Plant
                    </button>
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "MID_ROUTE" })}
                      className="px-3 py-2.5 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50"
                    >
                      2. On the Road
                    </button>
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "ENTER_SITE" })}
                      className="px-3 py-2.5 text-xs font-semibold rounded-xl bg-emerald-100 text-emerald-900 hover:bg-emerald-200 disabled:opacity-50"
                    >
                      3. Arrive at Site
                    </button>
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "RETURN_PLANT" })}
                      className="px-3 py-2.5 text-xs font-semibold rounded-xl bg-blue-100 text-blue-900 hover:bg-blue-200 disabled:opacity-50"
                    >
                      4. Back at Plant
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-600" /> Fast-Forward Concrete Age
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[30, 60, 90].map((m) => (
                      <button
                        key={m}
                        disabled={!selectedLoadId || busy !== null}
                        onClick={() => simulate("FAST_FORWARD_AGE", { minutes: m })}
                        className="px-2 py-2.5 text-xs font-bold rounded-xl bg-amber-100 text-amber-900 hover:bg-amber-200 disabled:opacity-50"
                      >
                        +{m} min
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200">
                  <button
                    disabled={busy !== null}
                    onClick={() => {
                      if (confirm("Reset all demo data back to the clean starting state?")) {
                        simulate("RESET_DEMO");
                      }
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold rounded-xl bg-red-50 text-red-700 hover:bg-red-100 border border-red-200"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reset Demo Data
                  </button>
                </div>
              </div>
            )}

            {tab === "outbox" && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  Live preview of WhatsApp, SMS &amp; Push alerts sent to drivers, site officers, and customers.
                </p>
                {outbox.length === 0 && (
                  <div className="text-xs text-slate-400 text-center py-6">No messages yet.</div>
                )}
                {outbox.slice(0, 30).map((n) => (
                  <div key={n.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                    <div className="flex items-center justify-between font-bold">
                      <span className="text-indigo-700">{n.channel}</span>
                      <span className="text-[10px] text-slate-500">
                        {n.language} · {new Date(n.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 mt-1">{n.title}</div>
                    <div className="text-slate-600 mt-0.5">{n.body}</div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      To: {n.recipientName ?? n.recipientPhone ?? "User"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
