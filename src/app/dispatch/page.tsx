"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ExternalLink, RefreshCw, ShieldAlert, ArrowRightLeft, Clock, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AgeBadge } from "@/components/AgeBadge";
import { LiveMap } from "@/components/LiveMap";

export default function DispatchBoardPage() {
  const [data, setData] = useState<any>(null);
  const [plantId, setPlantId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  // Dialog states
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

  // FR-RPT-01: Updates within 5 seconds without page refresh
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
    setActionMsg(`Diverted ${divertLoad.loadNo}; replacement load created on original order.`);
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
    setActionMsg(`Approved +${retarderMin} min retarder extension on ${retarderLoad.loadNo}.`);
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
    setActionMsg(`Rejected ${rejectLoad.loadNo}; cost recorded & replacement load queued.`);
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
      registration: l.truckVehicle?.registration ?? "TM",
      lat: l.lastLat,
      lng: l.lastLng,
      ageState: l.ageState,
      ageMin: l.ageMin,
      status: l.status,
      siteName: l.order.site.name,
    }));

  return (
    <AppShell activeLoads={activeLoads} onRefresh={loadBoard}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Live Dispatch Board</h1>
            <p className="text-xs text-slate-500">
              Auto-refreshes every 4s · Live shelf-life countdown &amp; at-risk control
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={plantId}
              onChange={(e) => setPlantId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-sm font-medium hover:bg-slate-50"
            >
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
            <Link
              href="/orders"
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"
            >
              + New Order
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}
        {actionMsg && (
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm flex justify-between items-center">
            <span>{actionMsg}</span>
            <button onClick={() => setActionMsg(null)} className="text-xs font-bold">Dismiss</button>
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white rounded-xl p-3.5 border border-slate-200">
            <div className="text-xs font-semibold text-emerald-700">Green Loads</div>
            <div className="text-2xl font-black text-emerald-600 mt-1">{counts.GREEN}</div>
          </div>
          <div className="bg-white rounded-xl p-3.5 border border-slate-200">
            <div className="text-xs font-semibold text-amber-700">Amber (90m+)</div>
            <div className="text-2xl font-black text-amber-600 mt-1">{counts.AMBER}</div>
          </div>
          <div className="bg-white rounded-xl p-3.5 border border-slate-200">
            <div className="text-xs font-semibold text-red-700">Red (105m+)</div>
            <div className="text-2xl font-black text-red-600 mt-1">{counts.RED}</div>
          </div>
          <div className="bg-white rounded-xl p-3.5 border border-slate-200">
            <div className="text-xs font-semibold text-red-950">Expired (120m+)</div>
            <div className="text-2xl font-black text-red-900 mt-1">{counts.EXPIRED}</div>
          </div>
          <div className="bg-red-50 rounded-xl p-3.5 border border-red-200">
            <div className="text-xs font-semibold text-red-800">At Risk</div>
            <div className="text-2xl font-black text-red-700 mt-1">{counts.AT_RISK}</div>
          </div>
          <div className="bg-amber-50 rounded-xl p-3.5 border border-amber-200">
            <div className="text-xs font-semibold text-amber-800">Orders On Hold</div>
            <div className="text-2xl font-black text-amber-700 mt-1">{counts.ON_HOLD}</div>
          </div>
        </div>

        {/* At-Risk Priority Section (FR-SLF-03/04) */}
        {atRiskLoads.length > 0 && (
          <div className="bg-red-50 border-2 border-red-300 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-red-900 font-bold text-sm">
              <ShieldAlert className="w-5 h-5 text-red-600" />
              At-Risk / Expired Loads Requiring Immediate Action ({atRiskLoads.length})
            </div>
            <div className="space-y-2">
              {atRiskLoads.map((l: any) => (
                <div
                  key={l.id}
                  className="bg-white rounded-lg p-3 border border-red-200 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900">{l.loadNo}</span>
                      <AgeBadge
                        batchTime={l.batchTime}
                        ageFrozenAt={l.ageFrozenAt}
                        effectiveAmberMin={l.effectiveAmberMin}
                        effectiveRedMin={l.effectiveRedMin}
                        effectiveShelfLifeMin={l.effectiveShelfLifeMin}
                      />
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-100 font-medium">
                        {l.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1">
                      {l.order.customer.name} · {l.order.site.name} · {l.order.grade.code} ·{" "}
                      {l.batchedQtyM3 ?? l.plannedQtyM3} m³ · Truck {l.truckVehicle?.registration ?? "—"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openDivert(l)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" /> Divert
                    </button>
                    <button
                      onClick={() => {
                        setRetarderLoad(l);
                        setRetarderMin(30);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-600"
                    >
                      <Clock className="w-3.5 h-3.5" /> Retarder
                    </button>
                    <button
                      onClick={() => {
                        setRejectLoad(l);
                        setRejectForm({
                          reason: "SHELF_LIFE_EXPIRED",
                          responsibleParty: "CUSTOMER_SITE",
                          quantityM3: l.batchedQtyM3 ?? l.plannedQtyM3,
                          notes: "",
                        });
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Map + Active Loads */}
        <div className="grid lg:grid-cols-5 gap-4">
          <div className="lg:col-span-3 bg-white rounded-xl p-4 border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-bold text-sm text-slate-900">Live Plant, Sites &amp; Truck Map</h2>
              <span className="text-xs text-slate-500">
                Blue = Plant · White = Site · Coloured = Truck Age
              </span>
            </div>
            <LiveMap plants={data?.plants ?? []} sites={mapSites} trucks={mapTrucks} height="330px" />
          </div>

          <div className="lg:col-span-2 bg-white rounded-xl p-4 border border-slate-200 flex flex-col">
            <h2 className="font-bold text-sm text-slate-900 mb-3">
              Active Loads in Flight ({activeLoads.length})
            </h2>
            <div className="space-y-2 overflow-y-auto max-h-80 pr-1">
              {activeLoads.length === 0 && (
                <div className="text-xs text-slate-400 text-center py-10">
                  No active batched loads right now. Batch a load from Batch Queue.
                </div>
              )}
              {activeLoads.map((l: any) => (
                <div key={l.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/orders/${l.orderId}`} className="font-bold text-indigo-700 hover:underline">
                      {l.loadNo}
                    </Link>
                    <AgeBadge
                      batchTime={l.batchTime}
                      ageFrozenAt={l.ageFrozenAt}
                      effectiveAmberMin={l.effectiveAmberMin}
                      effectiveRedMin={l.effectiveRedMin}
                      effectiveShelfLifeMin={l.effectiveShelfLifeMin}
                    />
                  </div>
                  <div className="text-slate-700 mt-1 font-medium">{l.order.site.name}</div>
                  <div className="flex items-center justify-between text-slate-500 mt-1">
                    <span>
                      {l.truckVehicle?.registration ?? "—"} · {l.status}
                    </span>
                    <span>{l.liveEtaMin != null ? `ETA ${l.liveEtaMin}m` : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Today's Orders Grid */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-bold text-sm text-slate-900">Orders &amp; Load Progress ({orders.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5">Order</th>
                  <th className="text-left px-4 py-2.5">Customer &amp; Site</th>
                  <th className="text-left px-4 py-2.5">Grade / Qty</th>
                  <th className="text-left px-4 py-2.5">Site Status</th>
                  <th className="text-left px-4 py-2.5">Loads</th>
                  <th className="text-left px-4 py-2.5">Customer Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o: any) => {
                  const delivered = o.loads.reduce((s: number, l: any) => s + (l.deliveredQtyM3 ?? 0), 0);
                  const readyTok = o.siteTokens?.find((t: any) => t.purpose === "SITE_READY")?.token;
                  const trackTok = o.siteTokens?.find((t: any) => t.purpose === "TRACK_TRUCK")?.token;
                  return (
                    <tr key={o.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link href={`/orders/${o.id}`} className="font-bold text-indigo-700 hover:underline">
                          {o.orderNo}
                        </Link>
                        <div className="text-xs text-slate-500">{o.status}</div>
                        {o.feasibilityStatus === "WARNING" && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 font-semibold">
                            <AlertTriangle className="w-3 h-3" /> Feasibility Warning
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{o.customer.name}</div>
                        <div className="text-xs text-slate-500">{o.site.name}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{o.grade.code}</div>
                        <div className="text-xs text-slate-500">
                          {delivered} / {o.orderedQtyM3} m³
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                            o.siteStatus === "READY"
                              ? "bg-emerald-100 text-emerald-800"
                              : o.siteStatus === "HOLD"
                              ? "bg-red-100 text-red-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {o.siteStatus}
                        </span>
                        {o.siteHoldReason && (
                          <div className="text-[11px] text-red-600 mt-0.5">{o.siteHoldReason}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {o.loads.map((l: any) => (
                            <span
                              key={l.id}
                              title={`${l.loadNo}: ${l.status}`}
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                l.status === "DELIVERED" || l.status === "RETURNED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : l.isAtRisk
                                  ? "bg-red-600 text-white"
                                  : ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING"].includes(l.status)
                                  ? "bg-indigo-100 text-indigo-800"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              #{l.sequenceNo} {l.status.slice(0, 3)}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs space-x-2 whitespace-nowrap">
                        {readyTok && (
                          <Link
                            href={`/c/site-ready/${readyTok}`}
                            target="_blank"
                            className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
                          >
                            P1 Ready <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                        {trackTok && (
                          <Link
                            href={`/c/track/${trackTok}`}
                            target="_blank"
                            className="inline-flex items-center gap-0.5 text-emerald-700 hover:underline"
                          >
                            P2 Track <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* W6: Divert Dialog */}
      {divertLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4">
            <h3 className="font-bold text-lg text-slate-900">Divert Load {divertLoad.loadNo}</h3>
            {modalError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                {modalError}
              </div>
            )}
            <p className="text-xs text-slate-500">
              Showing up to 5 active today&apos;s orders for {divertLoad.order.grade.code} with Site Ready reachable within remaining shelf life (Rule 10.2).
            </p>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {divertCandidates.length === 0 && (
                <div className="text-sm text-slate-500 py-4 text-center">
                  No feasible same-grade ready orders found within remaining shelf life.
                </div>
              )}
              {divertCandidates.map((c) => (
                <div
                  key={c.orderId}
                  className="p-3 rounded-lg border border-slate-200 flex items-center justify-between"
                >
                  <div>
                    <div className="font-bold text-sm">{c.orderNo} — {c.siteName}</div>
                    <div className="text-xs text-slate-500">
                      {c.customerName} · ETA {c.etaMin} min · {c.shelfLifeLeftOnArrivalMin} min left on arrival
                    </div>
                  </div>
                  <button
                    onClick={() => executeDivert(c.orderId)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                  >
                    Divert Here
                  </button>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button onClick={() => { setDivertLoad(null); setModalError(null); }} className="px-4 py-1.5 text-sm text-slate-600">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Retarder Dialog */}
      {retarderLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="font-bold text-lg text-slate-900">Approve Retarder — {retarderLoad.loadNo}</h3>
            {modalError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                {modalError}
              </div>
            )}
            <p className="text-xs text-slate-500">
              Only Plant Manager or QC can approve. Default +30 min (max cumulative +60 min).
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Extension (minutes)</label>
              <input
                type="number"
                min={5}
                max={60}
                value={retarderMin}
                onChange={(e) => setRetarderMin(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => { setRetarderLoad(null); setModalError(null); }} className="px-4 py-1.5 text-sm text-slate-600">
                Cancel
              </button>
              <button
                onClick={executeRetarder}
                className="px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm"
              >
                Approve +{retarderMin} min
              </button>
            </div>
          </div>
        </div>
      )}

      {/* W7: Reject Dialog */}
      {rejectLoad && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3">
            <h3 className="font-bold text-lg text-slate-900">Reject Load {rejectLoad.loadNo}</h3>
            {modalError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Reason</label>
                <select
                  value={rejectForm.reason}
                  onChange={(e) => setRejectForm({ ...rejectForm, reason: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="SHELF_LIFE_EXPIRED">Shelf life expired</option>
                  <option value="SITE_NOT_READY">Site not ready</option>
                  <option value="QUALITY_COMPLAINT">Quality complaint</option>
                  <option value="PUMP_BREAKDOWN">Pump breakdown</option>
                  <option value="TRAFFIC">Traffic</option>
                  <option value="PLANT_DELAY">Plant delay</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Responsible Party</label>
                <select
                  value={rejectForm.responsibleParty}
                  onChange={(e) => setRejectForm({ ...rejectForm, responsibleParty: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="CUSTOMER_SITE">Customer site</option>
                  <option value="PLANT">Plant</option>
                  <option value="TRANSPORT">Transport</option>
                  <option value="UNKNOWN">Unknown</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Rejected Quantity (m³)</label>
              <input
                type="number"
                step="0.5"
                value={rejectForm.quantityM3}
                onChange={(e) => setRejectForm({ ...rejectForm, quantityM3: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="text-xs text-red-700 font-semibold mt-1">
                Estimated Material Cost: INR{" "}
                {(rejectForm.quantityM3 * (rejectLoad.order.grade.materialCostPerM3 ?? 4000)).toLocaleString("en-IN")}{" "}
                + Trip Cost
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Notes</label>
              <textarea
                value={rejectForm.notes}
                onChange={(e) => setRejectForm({ ...rejectForm, notes: e.target.value })}
                rows={2}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => { setRejectLoad(null); setModalError(null); }} className="px-4 py-1.5 text-sm text-slate-600">
                Cancel
              </button>
              <button
                onClick={executeReject}
                className="px-4 py-1.5 rounded-lg bg-red-600 text-white font-semibold text-sm"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
