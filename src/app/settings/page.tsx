"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";

export default function SettingsPage() {
  const [data, setData] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<"company" | "rules" | "log" | "audit">("company");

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
          {(["company", "rules", "log", "audit"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-lg text-xs font-bold uppercase ${
                tab === t ? "bg-indigo-600 text-white" : "bg-white border border-slate-200 text-slate-700"
              }`}
            >
              {t === "company" ? "Thresholds & Defaults" : t === "rules" ? "Notification Rules" : t === "log" ? "Delivery Log" : "Audit Trail"}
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
