"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { AppShell } from "@/components/AppShell";

export default function ReportsPage() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    fetch(`/api/reports?date=${date}`)
      .then((r) => r.json())
      .then((j) => setData(j.data))
      .catch(() => {});
  }, [date]);

  const d = data?.daily;

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Daily Report, Trends &amp; Build RMC Exports</h1>
            <p className="text-xs text-slate-500">
              FR-RPT-02 Daily KPIs · FR-RPT-03 Trends vs Baseline · FR-RPT-04/05 Excel Exports
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
            <a
              href={`/api/exports?type=loads&from=${date}&to=${date}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
            >
              <Download className="w-4 h-4" /> Export Loads (.xlsx)
            </a>
            <a
              href="/api/exports?type=stock"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
            >
              <Download className="w-4 h-4" /> Export Stock (.xlsx)
            </a>
          </div>
        </div>

        {d && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs text-slate-500 font-semibold">Delivered Volume</div>
                <div className="text-2xl font-black text-slate-900 mt-1">{d.m3Delivered} m³</div>
                <div className="text-xs text-slate-400">{d.loadsDelivered} / {d.totalLoads} loads</div>
              </div>
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs text-slate-500 font-semibold">Avg Batch-to-Pour</div>
                <div className="text-2xl font-black text-indigo-700 mt-1">{d.avgBatchToPourMin} min</div>
                <div className="text-xs text-slate-400">Baseline: {data?.baselines?.avgBatchToPourMin ?? 72} min</div>
              </div>
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs text-slate-500 font-semibold">Amber / Red / Expired</div>
                <div className="text-2xl font-black mt-1">
                  <span className="text-amber-600">{d.amberCount}</span> /{" "}
                  <span className="text-red-600">{d.redCount}</span> /{" "}
                  <span className="text-red-950">{d.expiredCount}</span>
                </div>
              </div>
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs text-slate-500 font-semibold">Override Batches</div>
                <div className="text-2xl font-black text-amber-700 mt-1">{d.overrideBatches}</div>
                <div className="text-xs text-slate-400">Rejections/Diversions: {d.rejections.length}</div>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <h2 className="font-bold text-sm mb-3">Waiting Time by Site</h2>
                {d.waitingBySite.length === 0 ? (
                  <p className="text-xs text-slate-400">No pours recorded for {date}.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="text-left px-2 py-1.5">Site</th>
                        <th className="text-right px-2 py-1.5">Avg Wait</th>
                        <th className="text-right px-2 py-1.5">Billable Wait</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {d.waitingBySite.map((w: any) => (
                        <tr key={w.site}>
                          <td className="px-2 py-1.5 font-medium">{w.site}</td>
                          <td className="px-2 py-1.5 text-right">{w.avgWaitingMin} min</td>
                          <td className="px-2 py-1.5 text-right font-bold text-amber-700">{w.totalBillableWaitingMin} min</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <h2 className="font-bold text-sm mb-3">Trips per Truck</h2>
                {d.tripsPerTruck.length === 0 ? (
                  <p className="text-xs text-slate-400">No truck trips batched for {date}.</p>
                ) : (
                  <div className="space-y-2">
                    {d.tripsPerTruck.map((t: any) => (
                      <div key={t.truck} className="flex items-center justify-between text-xs p-2 rounded bg-slate-50">
                        <span className="font-bold">{t.truck}</span>
                        <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold">{t.trips} trip(s)</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <h2 className="font-bold text-sm mb-3">Rejections &amp; Diversions Cost Breakdown (Rule 10.3)</h2>
              {d.rejections.length === 0 ? (
                <p className="text-xs text-slate-400">No rejections or diversions recorded on {date}.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="text-left px-2 py-2">Load</th>
                      <th className="text-left px-2 py-2">Type</th>
                      <th className="text-left px-2 py-2">Reason</th>
                      <th className="text-left px-2 py-2">Responsible</th>
                      <th className="text-right px-2 py-2">Qty</th>
                      <th className="text-right px-2 py-2">Total Cost (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {d.rejections.map((r: any) => (
                      <tr key={r.id}>
                        <td className="px-2 py-2 font-bold">{r.load.loadNo}</td>
                        <td className="px-2 py-2">{r.type}</td>
                        <td className="px-2 py-2">{r.reason}</td>
                        <td className="px-2 py-2">{r.responsibleParty}</td>
                        <td className="px-2 py-2 text-right">{r.quantityM3} m³</td>
                        <td className="px-2 py-2 text-right font-bold text-red-700">
                          ₹{(r.materialCostInr + r.tripCostInr).toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
