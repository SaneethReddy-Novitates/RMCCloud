"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Plus, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";

export default function OrdersPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [master, setMaster] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    plantId: "",
    customerId: "",
    siteId: "",
    gradeId: "",
    orderedQtyM3: 60,
    pourDate: today,
    pourTime: "07:00",
    pourRateM3PerHr: 21,
    travelTimeMin: 20,
    pumpRequired: true,
    pumpVehicleId: "",
    fieldOfficerId: "",
    structure: "",
    instructions: "",
    buildRmcRef: "",
    proceedAnyway: false,
  });

  const [preview, setPreview] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [csvText, setCsvText] = useState(
    "plantCode,siteName,gradeCode,qtyM3,pourDate,pourTime,pourRate,buildRmcRef\nHYD1,S3,M30,35," +
      today +
      ",10:00,25,BRMC-9001"
  );
  const [importPreview, setImportPreview] = useState<any>(null);

  const loadData = useCallback(async () => {
    const [oRes, mRes] = await Promise.all([
      fetch(`/api/orders?search=${encodeURIComponent(search)}`),
      fetch("/api/master-data"),
    ]);
    const oJ = await oRes.json();
    const mJ = await mRes.json();
    setOrders(oJ.data?.orders ?? []);
    if (mJ.data) {
      setMaster(mJ.data);
      setForm((prev) => {
        if (prev.plantId) return prev;
        const firstCust = mJ.data.customers?.[0];
        const firstSite = firstCust?.sites?.[0];
        const firstFo = mJ.data.users?.find((u: any) => u.roles.includes("FIELD_OFFICER"));
        const firstPump = mJ.data.vehicles?.find((v: any) => v.type === "PUMP");
        return {
          ...prev,
          plantId: mJ.data.plants?.[0]?.id ?? "",
          customerId: firstCust?.id ?? "",
          siteId: firstSite?.id ?? "",
          travelTimeMin: firstSite?.defaultTravelMin ?? 20,
          gradeId: mJ.data.grades?.[1]?.id ?? mJ.data.grades?.[0]?.id ?? "",
          fieldOfficerId: firstFo?.id ?? mJ.data.users?.[0]?.id ?? "",
          pumpVehicleId: firstPump?.id ?? "",
        };
      });
    }
  }, [search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live feasibility & load plan preview (FR-SCH-04 & FR-SCH-06)
  useEffect(() => {
    if (!showForm || !form.plantId || !form.gradeId) return;
    const pourStartAt = new Date(`${form.pourDate}T${form.pourTime}:00+05:30`).toISOString();
    fetch("/api/orders/feasibility", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        plantId: form.plantId,
        siteId: form.siteId,
        gradeId: form.gradeId,
        orderedQtyM3: form.orderedQtyM3,
        pourStartAt,
        pourRateM3PerHr: form.pourRateM3PerHr,
        travelTimeMin: form.travelTimeMin,
      }),
    })
      .then((r) => r.json())
      .then((j) => setPreview(j.data))
      .catch(() => {});
  }, [showForm, form.plantId, form.siteId, form.gradeId, form.orderedQtyM3, form.pourDate, form.pourTime, form.pourRateM3PerHr, form.travelTimeMin]);

  const selectedCustomer = master?.customers?.find((c: any) => c.id === form.customerId);
  const sitesForCustomer = selectedCustomer?.sites ?? [];

  async function createOrder(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const pourStartAt = new Date(`${form.pourDate}T${form.pourTime}:00+05:30`).toISOString();
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, pourStartAt }),
    });
    const j = await res.json();
    if (!res.ok) {
      setMsg(`Error: ${j.error}`);
      return;
    }
    setMsg(`Created order ${j.data.order.orderNo} with ${j.data.order.loads.length} planned loads.`);
    setShowForm(false);
    loadData();
  }

  async function runImport(commit: boolean) {
    const res = await fetch("/api/orders/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csvText, commit }),
    });
    const j = await res.json();
    setImportPreview(j.data);
    if (commit && j.data?.importedCount) {
      setMsg(`Imported ${j.data.importedCount} orders from Build RMC export.`);
      setShowImport(false);
      loadData();
    }
  }

  return (
    <AppShell onRefresh={loadData}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Orders &amp; Load Planning</h1>
            <p className="text-xs text-slate-500">
              Live shelf-life feasibility check (Rule 7.1), automatic load plans (Rule 7.2) &amp; Build RMC import
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setShowImport(!showImport)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm font-semibold hover:bg-slate-50"
            >
              <Upload className="w-4 h-4" /> Import Build RMC CSV
            </button>
            <button
              onClick={() => setShowForm(!showForm)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"
            >
              <Plus className="w-4 h-4" /> Create Order
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm">
            {msg}
          </div>
        )}

        {showImport && (
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h2 className="font-bold text-sm">Build RMC Order Import (FR-SCH-02)</h2>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={4}
              className="w-full font-mono text-xs rounded-lg border border-slate-300 p-2.5"
            />
            <div className="flex gap-2">
              <button
                onClick={() => runImport(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
              >
                Validate Rows
              </button>
              {importPreview?.errors?.length === 0 && importPreview?.validCount > 0 && (
                <button
                  onClick={() => runImport(true)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                >
                  Confirm &amp; Import {importPreview.validCount} Order(s)
                </button>
              )}
            </div>
            {importPreview && (
              <div className="text-xs space-y-1">
                <div>
                  Valid rows: <b>{importPreview.validCount}</b> / {importPreview.totalRows}
                </div>
                {importPreview.errors?.map((e: any, i: number) => (
                  <div key={i} className="text-red-600">
                    Row {e.row} ({e.column}): {e.problem}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {showForm && (
          <form onSubmit={createOrder} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-bold text-base">Schedule New Order (FR-SCH-01)</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <div>
                <label className="block text-xs font-semibold mb-1">Plant</label>
                <select
                  value={form.plantId}
                  onChange={(e) => setForm({ ...form, plantId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {(master?.plants ?? []).map((p: any) => (
                    <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Customer</label>
                <select
                  value={form.customerId}
                  onChange={(e) => {
                    const c = master?.customers?.find((x: any) => x.id === e.target.value);
                    const s = c?.sites?.[0];
                    setForm({
                      ...form,
                      customerId: e.target.value,
                      siteId: s?.id ?? "",
                      travelTimeMin: s?.defaultTravelMin ?? 25,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {(master?.customers ?? []).map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Site</label>
                <select
                  value={form.siteId}
                  onChange={(e) => {
                    const s = sitesForCustomer.find((x: any) => x.id === e.target.value);
                    setForm({
                      ...form,
                      siteId: e.target.value,
                      travelTimeMin: s?.defaultTravelMin ?? 25,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {sitesForCustomer.map((s: any) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.defaultTravelMin}m)</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Grade</label>
                <select
                  value={form.gradeId}
                  onChange={(e) => setForm({ ...form, gradeId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {(master?.grades ?? []).map((g: any) => (
                    <option key={g.id} value={g.id}>{g.code} — {g.description}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Quantity (m³)</label>
                <input
                  type="number"
                  step="0.5"
                  value={form.orderedQtyM3}
                  onChange={(e) => setForm({ ...form, orderedQtyM3: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Pour Date &amp; Start</label>
                <div className="flex gap-1">
                  <input
                    type="date"
                    value={form.pourDate}
                    onChange={(e) => setForm({ ...form, pourDate: e.target.value })}
                    className="w-3/5 rounded-lg border border-slate-300 px-2 py-2 text-xs"
                  />
                  <input
                    type="time"
                    value={form.pourTime}
                    onChange={(e) => setForm({ ...form, pourTime: e.target.value })}
                    className="w-2/5 rounded-lg border border-slate-300 px-2 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Pour Rate (m³/hr)</label>
                <input
                  type="number"
                  value={form.pourRateM3PerHr}
                  onChange={(e) => setForm({ ...form, pourRateM3PerHr: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Travel Time (min)</label>
                <input
                  type="number"
                  value={form.travelTimeMin}
                  onChange={(e) => setForm({ ...form, travelTimeMin: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Field Officer</label>
                <select
                  value={form.fieldOfficerId}
                  onChange={(e) => setForm({ ...form, fieldOfficerId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {(master?.users ?? [])
                    .filter((u: any) => u.roles.includes("FIELD_OFFICER") || u.roles.includes("ADMIN"))
                    .map((u: any) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Build RMC Ref (optional)</label>
                <input
                  type="text"
                  value={form.buildRmcRef}
                  onChange={(e) => setForm({ ...form, buildRmcRef: e.target.value })}
                  placeholder="BRMC-2026-..."
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Structure / Instructions</label>
                <input
                  type="text"
                  value={form.structure}
                  onChange={(e) => setForm({ ...form, structure: e.target.value })}
                  placeholder="e.g. Tower C 5th Floor Slab"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>

            {preview && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                  preview.feasibility.status === "FEASIBLE"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-amber-50 border-amber-300 text-amber-900"
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span className="flex items-center gap-1.5">
                    {preview.feasibility.status === "FEASIBLE" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                    )}
                    Feasibility: {preview.feasibility.status} — Needed {preview.feasibility.neededMin} min vs Shelf Life {preview.feasibility.shelfLifeMin} min
                  </span>
                  <span>{preview.loadPlan.length} loads planned</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {preview.loadPlan.slice(0, 12).map((l: any) => (
                    <span key={l.sequenceNo} className="px-2 py-0.5 rounded bg-white border border-slate-200 font-medium">
                      L{l.sequenceNo}: {l.plannedQtyM3}m³ @ {new Date(l.plannedBatchAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                    </span>
                  ))}
                </div>
                {preview.feasibility.status === "WARNING" && (
                  <label className="flex items-center gap-2 font-semibold pt-1">
                    <input
                      type="checkbox"
                      checked={form.proceedAnyway}
                      onChange={(e) => setForm({ ...form, proceedAnyway: e.target.checked })}
                    />
                    Proceed anyway (warning will appear on this order everywhere — FR-SCH-05)
                  </label>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-slate-600">
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">
                Save Order &amp; Create Load Plan
              </button>
            </div>
          </form>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order no, customer, site, or Build RMC ref..."
            className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm"
          />
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-3">Order No</th>
                <th className="text-left px-4 py-3">Customer / Site</th>
                <th className="text-left px-4 py-3">Grade &amp; Qty</th>
                <th className="text-left px-4 py-3">Pour Date</th>
                <th className="text-left px-4 py-3">Site Status</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-left px-4 py-3">Loads</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link href={`/orders/${o.id}`} className="font-bold text-indigo-700 hover:underline">
                      {o.orderNo}
                    </Link>
                    {o.buildRmcRef && <div className="text-[11px] text-slate-400">{o.buildRmcRef}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{o.customer.name}</div>
                    <div className="text-xs text-slate-500">{o.site.name}</div>
                  </td>
                  <td className="px-4 py-3">
                    <b>{o.grade.code}</b> · {o.orderedQtyM3} m³
                  </td>
                  <td className="px-4 py-3 text-xs">{o.pourDate}</td>
                  <td className="px-4 py-3">
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100">
                      {o.siteStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">{o.status}</td>
                  <td className="px-4 py-3 text-xs">{o.loads.length} loads</td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-400 text-sm">
                    No orders match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
