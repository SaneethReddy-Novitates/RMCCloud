"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ExternalLink, RefreshCw, ShieldAlert, ArrowRightLeft, Clock, XCircle, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AgeBadge } from "@/components/AgeBadge";
import { LiveMap } from "@/components/LiveMap";
import { formatLoadStatus, formatSiteStatus, formatHoldReason } from "@/lib/ui/labels";

export default function DispatchBoardPage() {
  const [data, setData] = useState<any>(null);
  const [plantId, setPlantId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const [divertLoad, setDivertLoad] = useState<any>(null);
  const [divertCandidates, setDivertCandidates] = useState<any[]>([]);
  const [rejectLoad, setRejectLoad] = useState<any>(null);
  const [rejectForm, setRejectForm] = useState({
    reason: "SHELF_LIFE_EXPIRED",
    responsibleParty: "CUSTOMER_SITE",
    quantityM3: 7,
    notes: "",
  });
  const [retarderLoad, setRetarderLoad] = useState<any>(null);
  const [retarderMin, setRetarderMin] = useState(30);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadBoard = useCallback(async () => {
    try {
      const qs = plantId ? `?plantId=${plantId}` : "";
      const res = await fetch(`/api/dispatch/board${qs}`);
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Failed to load dispatch board");
        return;
      }
      setError(null);
      setData(j.data);
    } catch {
      setError("Network error loading dispatch board");
    }
  }, [plantId]);

  useEffect(() => {
    loadBoard();
    const id = setInterval(loadBoard, 4000);
    return () => clearInterval(id);
  }, [loadBoard]);

  async function openDivert(load: any) {
    setModalError(null);
    setDivertLoad(load);
    setDivertCandidates([]);
    const res = await fetch(`/api/loads/${load.id}/divert`);
    const j = await res.json();
    if (res.ok) setDivertCandidates(j.data?.candidates ?? []);
  }

  async function executeDivert(targetOrderId: string) {
    setModalError(null);
    const res = await fetch(`/api/loads/${divertLoad.id}/divert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetOrderId }),
    });
    const j = await res.json();
    if (!res.ok) {
      setModalError(`Divert failed: ${j.error}`);
      return;
    }
    setActionMsg(`Truck diverted (${divertLoad.loadNo}). A replacement load was queued for the original site.`);
    setDivertLoad(null);
    loadBoard();
  }

  async function executeRetarder() {
    setModalError(null);
    const res = await fetch(`/api/loads/${retarderLoad.id}/retarder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ extensionMin: retarderMin }),
    });
    const j = await res.json();
    if (!res.ok) {
      setModalError(`Retarder failed: ${j.error}`);
      return;
    }
    setActionMsg(`Approved +${retarderMin} min shelf-life extension on ${retarderLoad.loadNo}.`);
    setRetarderLoad(null);
    loadBoard();
  }

  async function executeReject() {
    setModalError(null);
    const res = await fetch(`/api/loads/${rejectLoad.id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rejectForm),
    });
    const j = await res.json();
    if (!res.ok) {
      setModalError(`Reject failed: ${j.error}`);
      return;
    }
    setActionMsg(`Load ${rejectLoad.loadNo} rejected; replacement load queued.`);
    setRejectLoad(null);
    loadBoard();
  }

  const counts = data?.counts ?? { GREEN: 0, AMBER: 0, RED: 0, EXPIRED: 0, AT_RISK: 0, ON_HOLD: 0 };
  const activeLoads = data?.activeLoads ?? [];
  const atRiskLoads = data?.atRiskLoads ?? [];
  const orders = data?.orders ?? [];

  const mapSites = Array.from(
    new Map(orders.map((o: any) => [o.site.id, o.site])).values()
  ) as any[];

  const mapTrucks = activeLoads
    .filter((l: any) => l.lastLat && l.lastLng)
    .map((l: any) => ({
      loadNo: l.loadNo,
      registration: l.truckVehicle?.registration ?? "Truck",
      lat: l.lastLat,
      lng: l.lastLng,
      ageState: l.ageState,
      ageMin: l.ageMin,
      status: formatLoadStatus(l.status),
      siteName: l.order.site.name,
    }));

  return (
    <AppShell activeLoads={activeLoads} onRefresh={loadBoard}>
      <div className="space-y-6">
        {/* Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">Dispatch Board</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Live truck status, concrete freshness &amp; today&apos;s orders
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={plantId}
              onChange={(e) => setPlantId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm"
            >
              <option value="">All Plants</option>
              {(data?.plants ?? []).map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
            <button
              onClick={loadBoard}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 shadow-sm"
            >
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
            <Link
              href="/orders"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-extrabold hover:bg-indigo-700 shadow-sm"
            >
              <Plus className="w-4 h-4" /> New Order
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
            {error}
          </div>
        )}
        {actionMsg && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-bold flex justify-between items-center gap-3">
            <span>{actionMsg}</span>
            <button onClick={() => setActionMsg(null)} className="text-xs underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Simplified 4-Card KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <div className="text-xs font-bold text-slate-500">Active Trucks</div>
            <div className="text-3xl font-black text-slate-900 mt-1">{activeLoads.length}</div>
            <div className="flex items-center gap-1.5 mt-2 flex-wrap text-[11px] font-bold">
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">{counts.GREEN} Fresh</span>
              {counts.AMBER > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">{counts.AMBER} Aging</span>
              )}
              {counts.RED + counts.EXPIRED > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800">{counts.RED + counts.EXPIRED} Urgent</span>
              )}
            </div>
          </div>

          <div
            className={`rounded-2xl p-4 border shadow-sm ${
              counts.AT_RISK > 0 ? "bg-red-50 border-red-300" : "bg-white border-slate-200"
            }`}
          >
            <div className={`text-xs font-bold ${counts.AT_RISK > 0 ? "text-red-700" : "text-slate-500"}`}>
              Needs Action Now
            </div>
            <div className={`text-3xl font-black mt-1 ${counts.AT_RISK > 0 ? "text-red-700" : "text-slate-900"}`}>
              {counts.AT_RISK}
            </div>
            <div className="text-[11px] text-slate-500 mt-2">
              {counts.AT_RISK > 0 ? "Divert or extend shelf life" : "All trucks on schedule"}
            </div>
          </div>

          <div
            className={`rounded-2xl p-4 border shadow-sm ${
              counts.ON_HOLD > 0 ? "bg-amber-50 border-amber-300" : "bg-white border-slate-200"
            }`}
          >
            <div className={`text-xs font-bold ${counts.ON_HOLD > 0 ? "text-amber-800" : "text-slate-500"}`}>
              Sites On Hold
            </div>
            <div className={`text-3xl font-black mt-1 ${counts.ON_HOLD > 0 ? "text-amber-700" : "text-slate-900"}`}>
              {counts.ON_HOLD}
            </div>
            <div className="text-[11px] text-slate-500 mt-2">Paused at customer site</div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <div className="text-xs font-bold text-slate-500">Orders Today</div>
            <div className="text-3xl font-black text-slate-900 mt-1">{orders.length}</div>
            <div className="text-[11px] text-slate-500 mt-2">Across active plants</div>
          </div>
        </div>

        {/* Urgent Attention Panel */}
        {atRiskLoads.length > 0 && (
          <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-red-900 font-extrabold text-base">
              <ShieldAlert className="w-5 h-5 text-red-600" />
              Trucks Needing Immediate Action ({atRiskLoads.length})
            </div>
            <div className="space-y-2.5">
              {atRiskLoads.map((l: any) => (
                <div
                  key={l.id}
                  className="bg-white rounded-2xl p-4 border border-red-200 flex flex-wrap items-center justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-black text-base text-slate-900">
                        {l.truckVehicle?.registration ?? l.loadNo}
                      </span>
                      <AgeBadge
                        batchTime={l.batchTime}
                        ageFrozenAt={l.ageFrozenAt}
                        effectiveAmberMin={l.effectiveAmberMin}
                        effectiveRedMin={l.effectiveRedMin}
                        effectiveShelfLifeMin={l.effectiveShelfLifeMin}
                      />
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold">
                        {formatLoadStatus(l.status)}
                      </span>
                    </div>
                    <div className="text-sm text-slate-700 font-medium">
                      {l.order.site.name} ({l.order.customer.name}) · <b>{l.order.grade.code}</b> ·{" "}
                      {l.batchedQtyM3 ?? l.plannedQtyM3} m³
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={() => openDivert(l)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold hover:bg-indigo-700 shadow-sm"
                    >
                      <ArrowRightLeft className="w-4 h-4" /> Divert Truck
                    </button>
                    <button
                      onClick={() => {
                        setModalError(null);
                        setRetarderLoad(l);
                        setRetarderMin(30);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold hover:bg-amber-600 shadow-sm"
                    >
                      <Clock className="w-4 h-4" /> Add Retarder
                    </button>
                    <button
                      onClick={() => {
                        setModalError(null);
                        setRejectLoad(l);
                        setRejectForm({
                          reason: "SHELF_LIFE_EXPIRED",
                          responsibleParty: "CUSTOMER_SITE",
                          quantityM3: l.batchedQtyM3 ?? l.plannedQtyM3,
                          notes: "",
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-extrabold hover:bg-red-700 shadow-sm"
                    >
                      <XCircle className="w-4 h-4" /> Reject Load
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Map + Active Trucks */}
        <div className="grid lg:grid-cols-5 gap-4">
          <div className="lg:col-span-3 bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-extrabold text-sm text-slate-900">Live Truck Map</h2>
              <span className="text-xs text-slate-500">
                Blue = Plant · White = Site · Colored = Truck
              </span>
            </div>
            <LiveMap plants={data?.plants ?? []} sites={mapSites} trucks={mapTrucks} height="330px" />
          </div>

          <div className="lg:col-span-2 bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-col">
            <h2 className="font-extrabold text-sm text-slate-900 mb-3">
              Trucks Out for Delivery ({activeLoads.length})
            </h2>
            <div className="space-y-2.5 overflow-y-auto max-h-80 pr-1">
              {activeLoads.length === 0 && (
                <div className="text-sm text-slate-400 text-center py-10">
                  No trucks currently out. Start a batch from Batch Queue.
                </div>
              )}
              {activeLoads.map((l: any) => (
                <Link
                  key={l.id}
                  href={`/orders/${l.orderId}`}
                  className="block p-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-indigo-50/40 hover:border-indigo-200 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-sm text-slate-900">
                      {l.truckVehicle?.registration ?? l.loadNo}
                    </span>
                    <AgeBadge
                      batchTime={l.batchTime}
                      ageFrozenAt={l.ageFrozenAt}
                      effectiveAmberMin={l.effectiveAmberMin}
                      effectiveRedMin={l.effectiveRedMin}
                      effectiveShelfLifeMin={l.effectiveShelfLifeMin}
                    />
                  </div>
                  <div className="text-sm text-slate-700 font-semibold mt-1">{l.order.site.name}</div>
                  <div className="flex items-center justify-between text-xs text-slate-500 mt-1">
                    <span>{formatLoadStatus(l.status)}</span>
                    <span className="font-semibold text-indigo-700">
                      {l.liveEtaMin != null ? `ETA ${l.liveEtaMin} min` : l.loadNo}
                    </span>
                  </div>
                  {l.sla && l.sla.level !== "OK" && (
                    <div
                      className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        l.sla.level === "LEVEL_2"
                          ? "bg-red-100 text-red-800 border border-red-200"
                          : "bg-amber-100 text-amber-800 border border-amber-200"
                      }`}
                    >
                      {l.sla.level === "LEVEL_2"
                        ? `SLA L2 · MD Escalated (+${l.sla.overdueMin}m)`
                        : `SLA L1 · Plant & Field (+${l.sla.overdueMin}m)`}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* Clean Today's Orders Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-extrabold text-base text-slate-900">Today&apos;s Orders ({orders.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 font-bold border-b border-slate-200">
                <tr>
                  <th className="text-left px-5 py-3">Customer &amp; Site</th>
                  <th className="text-left px-4 py-3">Grade</th>
                  <th className="text-left px-4 py-3">Delivery Progress</th>
                  <th className="text-left px-4 py-3">Site Status</th>
                  <th className="text-left px-5 py-3">Customer Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o: any) => {
                  const delivered = o.loads.reduce((s: number, l: any) => s + (l.deliveredQtyM3 ?? 0), 0);
                  const pct = o.orderedQtyM3 > 0 ? Math.min(100, Math.round((delivered / o.orderedQtyM3) * 100)) : 0;
                  const readyTok = o.siteTokens?.find((t: any) => t.purpose === "SITE_READY")?.token;
                  const trackTok = o.siteTokens?.find((t: any) => t.purpose === "TRACK_TRUCK")?.token;
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <Link href={`/orders/${o.id}`} className="font-extrabold text-slate-900 hover:text-indigo-700">
                          {o.site.name}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {o.customer.name} · {o.orderNo}
                        </div>
                        {o.feasibilityStatus === "WARNING" && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-bold mt-0.5">
                            <AlertTriangle className="w-3 h-3" /> Check capacity / stock
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 font-extrabold text-slate-800 text-xs">
                          {o.grade.code}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 min-w-[180px]">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1">
                          <span>{delivered} / {o.orderedQtyM3} m³</span>
                          <span className="text-slate-400">{o.loads.length} loads</span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${
                            o.siteStatus === "READY"
                              ? "bg-emerald-100 text-emerald-800"
                              : o.siteStatus === "HOLD"
                              ? "bg-red-100 text-red-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {formatSiteStatus(o.siteStatus)}
                        </span>
                        {o.siteHoldReason && (
                          <div className="text-[11px] text-red-600 font-semibold mt-0.5">
                            {formatHoldReason(o.siteHoldReason)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {readyTok && (
                            <Link
                              href={`/c/site-ready/${readyTok}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-bold hover:bg-indigo-100"
                            >
                              Site Check <ExternalLink className="w-3 h-3" />
                            </Link>
                          )}
                          {trackTok && (
                            <Link
                              href={`/c/track/${trackTok}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 font-bold hover:bg-emerald-100"
                            >
                              Track Link <ExternalLink className="w-3 h-3" />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Divert Truck Modal */}
      {divertLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-black text-xl text-slate-900">Divert Truck ({divertLoad.loadNo})</h3>
            {modalError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold">
                {modalError}
              </div>
            )}
            <p className="text-sm text-slate-500">
              Pick a ready <b>{divertLoad.order.grade.code}</b> site this truck can reach before concrete expires:
            </p>
            <div className="space-y-2.5 max-h-64 overflow-y-auto">
              {divertCandidates.length === 0 && (
                <div className="text-sm text-slate-500 py-6 text-center">
                  No matching ready sites found within remaining concrete shelf life.
                </div>
              )}
              {divertCandidates.map((c) => (
                <div
                  key={c.orderId}
                  className="p-4 rounded-2xl border border-slate-200 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-extrabold text-sm text-slate-900">{c.siteName}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {c.customerName} · {c.orderNo} · ~{c.etaMin} min drive ({c.shelfLifeLeftOnArrivalMin} min left)
                    </div>
                  </div>
                  <button
                    onClick={() => executeDivert(c.orderId)}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold hover:bg-indigo-700 shrink-0"
                  >
                    Send Here
                  </button>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => {
                  setDivertLoad(null);
                  setModalError(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 text-sm font-bold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Retarder Extension Modal */}
      {retarderLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-black text-xl text-slate-900">Add Retarder ({retarderLoad.loadNo})</h3>
            {modalError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold">
                {modalError}
              </div>
            )}
            <p className="text-sm text-slate-500">
              Approved by Plant Manager or Quality Control. Adds extra workability time (max 60 min total).
            </p>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">Extra Minutes</label>
              <input
                type="number"
                min={5}
                max={60}
                value={retarderMin}
                onChange={(e) => setRetarderMin(Number(e.target.value))}
                className="w-full rounded-xl border-2 border-slate-300 px-4 py-3 text-base font-bold"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                onClick={() => {
                  setRetarderLoad(null);
                  setModalError(null);
                }}
                className="py-3 rounded-xl bg-slate-100 text-sm font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={executeRetarder}
                className="py-3 rounded-xl bg-amber-500 text-slate-950 font-extrabold text-sm"
              >
                Approve +{retarderMin} min
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Load Modal */}
      {rejectLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-black text-xl text-slate-900">Reject Load ({rejectLoad.loadNo})</h3>
            {modalError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Reason</label>
                <select
                  value={rejectForm.reason}
                  onChange={(e) => setRejectForm({ ...rejectForm, reason: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold"
                >
                  <option value="SHELF_LIFE_EXPIRED">Concrete expired</option>
                  <option value="SITE_NOT_READY">Site not ready</option>
                  <option value="QUALITY_COMPLAINT">Quality issue</option>
                  <option value="PUMP_BREAKDOWN">Pump breakdown</option>
                  <option value="TRAFFIC">Traffic delay</option>
                  <option value="PLANT_DELAY">Plant delay</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Responsible</label>
                <select
                  value={rejectForm.responsibleParty}
                  onChange={(e) => setRejectForm({ ...rejectForm, responsibleParty: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold"
                >
                  <option value="CUSTOMER_SITE">Customer site</option>
                  <option value="PLANT">Plant</option>
                  <option value="TRANSPORT">Transport</option>
                  <option value="UNKNOWN">Unknown</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Rejected Quantity (m³)</label>
              <input
                type="number"
                step="0.5"
                value={rejectForm.quantityM3}
                onChange={(e) => setRejectForm({ ...rejectForm, quantityM3: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold"
              />
              <div className="text-xs text-red-700 font-bold mt-1.5">
                Estimated Cost: ₹{" "}
                {(rejectForm.quantityM3 * (rejectLoad.order.grade.materialCostPerM3 ?? 4000)).toLocaleString("en-IN")}{" "}
                + Trip Cost
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Notes (optional)</label>
              <textarea
                value={rejectForm.notes}
                onChange={(e) => setRejectForm({ ...rejectForm, notes: e.target.value })}
                rows={2}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                onClick={() => {
                  setRejectLoad(null);
                  setModalError(null);
                }}
                className="py-3 rounded-xl bg-slate-100 text-sm font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={executeReject}
                className="py-3 rounded-xl bg-red-600 text-white font-extrabold text-sm"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
