"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SLA_STAGE_KEYS, STAGE_SLA_LABELS } from "@/lib/domain/sla";

export default function SettingsPage() {
  const [data, setData] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<"company" | "sla" | "rules" | "log" | "audit">("company");

  const loadData = useCallback(async () => {
    const res = await fetch("/api/settings");
    const j = await res.json();
    if (res.ok) {
      setData(j.data);
      setSettings(j.data.company?.settings ?? null);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function saveCompanySettings(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ level: "COMPANY", settings }),
    });
    const j = await res.json();
    setMsg(res.ok ? "Company settings saved & audited (applies to future batched loads)." : `Validation Error: ${j.error}`);
    if (res.ok) loadData();
  }

  return (
    <AppShell onRefresh={loadData}>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Configurable Settings &amp; Audit Trail</h1>
          <p className="text-xs text-slate-500">
            FR-CFG-01..06 · 0 &lt; Amber &lt; Red &lt; Shelf Life ≤ 360 · Notification Rules · Delivery Log
          </p>
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm">
            {msg}
          </div>
        )}

        <div className="flex gap-2 flex-wrap">
          {(["company", "sla", "rules", "log", "audit"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-lg text-xs font-bold uppercase ${
                tab === t ? "bg-indigo-600 text-white" : "bg-white border border-slate-200 text-slate-700"
              }`}
            >
              {t === "company"
                ? "Thresholds & Defaults"
                : t === "sla"
                ? "Stage SLAs & Escalations"
                : t === "rules"
                ? "Notification Rules"
                : t === "log"
                ? "Delivery Log"
                : "Audit Trail"}
            </button>
          ))}
        </div>

        {tab === "company" && settings && (
          <form onSubmit={saveCompanySettings} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              {[
                ["shelfLifeMin", "Shelf Life (min)"],
                ["amberThresholdMin", "Amber Threshold (min)"],
                ["redThresholdMin", "Red Threshold (min)"],
                ["atRiskSafetyMarginMin", "At-Risk Margin (min)"],
                ["batchToDepartureMin", "Batch-to-Departure (min)"],
                ["siteSetupAllowanceMin", "Site Setup Allowance (min)"],
                ["defaultTruckCapacityM3", "Default Truck Capacity (m³)"],
                ["freeWaitingTimeMin", "Free Waiting Time (min)"],
                ["retarderExtensionMin", "Retarder Default Ext (min)"],
                ["smsFallbackDelaySec", "SMS Fallback Delay (sec)"],
                ["tripCostInr", "Trip Cost (INR)"],
                ["stockCountVarianceAlertPct", "Stock Variance Alert (%)"],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
                  <input
                    type="number"
                    value={settings[key] ?? 0}
                    onChange={(e) => setSettings({ ...settings, [key]: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              ))}
            </div>
            <button type="submit" className="px-5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">
              Save Company Defaults
            </button>
          </form>
        )}

        {tab === "sla" && settings && (
          <form onSubmit={saveCompanySettings} className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Per-Stage SLA Targets &amp; 2-Level Escalation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatic notifications fire when a truck stays in a stage longer than its SLA target.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                <div className="font-extrabold uppercase tracking-wide">Level 1 Escalation (At SLA Breach)</div>
                <div className="mt-1">
                  Automatically notifies <b>Plant Officer (Plant Manager)</b> &amp; <b>Field Officer</b> via Push, SMS &amp; In-App.
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900">
                <div className="font-extrabold uppercase tracking-wide">
                  Level 2 Escalation (+{settings.stageSlaL2GraceMin ?? 15} min After SLA)
                </div>
                <div className="mt-1">
                  Automatically escalates to <b>MD (Managing Director)</b> via Push, SMS &amp; In-App if still unresolved.
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
              {SLA_STAGE_KEYS.map((stageKey) => (
                <div key={stageKey}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {STAGE_SLA_LABELS[stageKey]} (min)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={480}
                    value={settings.stageSlas?.[stageKey] ?? 15}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        stageSlas: {
                          ...(settings.stageSlas ?? {}),
                          [stageKey]: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              ))}
              <div>
                <label className="block text-xs font-semibold text-red-700 mb-1">
                  Level 2 (MD) Escalation Delay after SLA (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={settings.stageSlaL2GraceMin ?? 15}
                  onChange={(e) =>
                    setSettings({ ...settings, stageSlaL2GraceMin: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-red-300 px-3 py-2"
                />
              </div>
            </div>

            <button type="submit" className="px-5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">
              Save Stage SLAs &amp; Escalation Policy
            </button>
          </form>
        )}

        {tab === "rules" && (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-3 py-2.5">Event</th>
                  <th className="text-left px-3 py-2.5">Recipient Roles</th>
                  <th className="text-left px-3 py-2.5">Site Contacts</th>
                  <th className="text-left px-3 py-2.5">Channels</th>
                  <th className="text-left px-3 py-2.5">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.rules ?? []).map((r: any) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-bold">{r.eventType}</td>
                    <td className="px-3 py-2">{r.recipientRoles.join(", ") || "—"}</td>
                    <td className="px-3 py-2">{r.includeSiteContacts ? "Yes" : "No"}</td>
                    <td className="px-3 py-2">{r.channels.join(", ")}</td>
                    <td className="px-3 py-2">{r.isActive ? "Active" : "Muted"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "log" && (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-3 py-2">Time</th>
                  <th className="text-left px-3 py-2">Channel</th>
                  <th className="text-left px-3 py-2">Recipient</th>
                  <th className="text-left px-3 py-2">Message</th>
                  <th className="text-left px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.deliveryLog ?? []).map((n: any) => (
                  <tr key={n.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{new Date(n.createdAt).toLocaleTimeString()}</td>
                    <td className="px-3 py-2 font-bold">{n.channel} ({n.language})</td>
                    <td className="px-3 py-2">{n.recipientName ?? n.recipientPhone}</td>
                    <td className="px-3 py-2">
                      <b>{n.title}:</b> {n.body}
                    </td>
                    <td className="px-3 py-2 font-semibold">{n.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "audit" && (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-3 py-2">Time</th>
                  <th className="text-left px-3 py-2">Actor</th>
                  <th className="text-left px-3 py-2">Action</th>
                  <th className="text-left px-3 py-2">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.auditEntries ?? []).map((a: any) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{new Date(a.createdAt).toLocaleString()}</td>
                    <td className="px-3 py-2 font-semibold">{a.actorLabel}</td>
                    <td className="px-3 py-2 font-bold text-indigo-700">{a.action}</td>
                    <td className="px-3 py-2 text-slate-500">{a.entityType} ({a.entityId.slice(0, 10)})</td>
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
