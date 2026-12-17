"use client";

import { useEffect, useState } from "react";
import { Sliders, RefreshCw, Truck, Clock, Users, MessageSquare, X } from "lucide-react";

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

  async function switchUser(userId: string) {
    setBusy("switch");
    await fetch("/api/demo/switch-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    setBusy(null);
    window.location.reload();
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
        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-indigo-700 transition"
      >
        <Sliders className="w-4 h-4" />
        Demo Controls
      </button>

      {open && (
        <div className="fixed inset-y-0 right-0 z-50 w-96 max-w-full bg-white shadow-2xl border-l border-slate-200 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-indigo-600 text-white">
            <div className="font-semibold flex items-center gap-2">
              <Sliders className="w-4 h-4" />
              RMC Cloud Demo Control Drawer
            </div>
            <button onClick={() => setOpen(false)} className="p-1 hover:bg-indigo-500 rounded">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex border-b border-slate-200 text-xs font-semibold">
            <button
              onClick={() => setTab("roles")}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1 ${
                tab === "roles" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-500"
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Roles
            </button>
            <button
              onClick={() => setTab("sim")}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1 ${
                tab === "sim" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-500"
              }`}
            >
              <Truck className="w-3.5 h-3.5" /> GPS & Age
            </button>
            <button
              onClick={() => setTab("outbox")}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1 ${
                tab === "outbox" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-500"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Outbox ({outbox.length})
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {tab === "roles" && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  Switch instantly across all 9 roles or Company B (Apex Concrete) to test RBAC &amp; multi-tenant isolation (AC-29, AC-30).
                </p>
                {demoUsers.map((u) => (
                  <button
                    key={u.id}
                    disabled={busy !== null}
                    onClick={() => switchUser(u.id)}
                    className={`w-full text-left p-2.5 rounded-lg border text-xs transition ${
                      u.id === currentUserId
                        ? "border-indigo-500 bg-indigo-50"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>{u.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {u.companyCode} · {u.language}
                      </span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {u.roles.join(", ")} · {u.mobile}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {tab === "sim" && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Active Load to Simulate
                  </label>
                  <select
                    value={selectedLoadId}
                    onChange={(e) => setSelectedLoadId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {activeLoads.length === 0 && <option value="">No active batched loads</option>}
                    {activeLoads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.loadNo} ({l.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                    <Truck className="w-3.5 h-3.5" /> Geofence GPS Simulator
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "LEAVE_PLANT" })}
                      className="px-3 py-2 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50"
                    >
                      1. Leave Plant
                    </button>
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "MID_ROUTE" })}
                      className="px-3 py-2 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50"
                    >
                      2. Mid-Route
                    </button>
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "ENTER_SITE" })}
                      className="px-3 py-2 text-xs font-medium rounded-lg bg-emerald-100 text-emerald-900 hover:bg-emerald-200 disabled:opacity-50"
                    >
                      3. Enter Site
                    </button>
                    <button
                      disabled={!selectedLoadId || busy !== null}
                      onClick={() => simulate("SIMULATE_GPS_STEP", { step: "RETURN_PLANT" })}
                      className="px-3 py-2 text-xs font-medium rounded-lg bg-blue-100 text-blue-900 hover:bg-blue-200 disabled:opacity-50"
                    >
                      4. Back at Plant
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Fast-Forward Concrete Age
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[30, 60, 90].map((m) => (
                      <button
                        key={m}
                        disabled={!selectedLoadId || busy !== null}
                        onClick={() => simulate("FAST_FORWARD_AGE", { minutes: m })}
                        className="px-2 py-2 text-xs font-semibold rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 disabled:opacity-50"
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
                      if (confirm("Reset all demo data back to the clean Section 16.1 starting state?")) {
                        simulate("RESET_DEMO");
                      }
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg bg-red-50 text-red-700 hover:bg-red-100 border border-red-200"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reset Demo Data (Section 16.1)
                  </button>
                </div>
              </div>
            )}

            {tab === "outbox" && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">
                  Live preview of WhatsApp, SMS, Push &amp; Email messages sent in EN / TE / HI.
                </p>
                {outbox.length === 0 && (
                  <div className="text-xs text-slate-400 text-center py-6">No notifications yet.</div>
                )}
                {outbox.slice(0, 30).map((n) => (
                  <div key={n.id} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                    <div className="flex items-center justify-between font-semibold">
                      <span className="text-indigo-700">{n.channel}</span>
                      <span className="text-[10px] text-slate-500">
                        {n.language} · {new Date(n.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-900 mt-0.5">{n.title}</div>
                    <div className="text-slate-600 mt-0.5">{n.body}</div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      To: {n.recipientName ?? n.recipientPhone ?? "User"} ({n.status})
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
