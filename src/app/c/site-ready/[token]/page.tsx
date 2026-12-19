"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, PauseCircle, Check } from "lucide-react";

export default function PublicSiteReadyPage() {
  const params = useParams();
  const token = String(params.token);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState({ pumpReady: false, accessClear: false, labourPresent: false });
  const [reason, setReason] = useState("PUMP_NOT_READY");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    fetch(`/api/public/site-ready/${token}`)
      .then((r) => r.json())
      .then((j) => {
        if (j.error) setError(j.error);
        else setData(j.data);
      })
      .catch(() => setError("Could not load order details."));
  }, [token]);

  async function submit(siteStatus: "READY" | "HOLD") {
    setMsg(null);
    const res = await fetch(`/api/public/site-ready/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(siteStatus === "READY" ? { siteStatus, checks } : { siteStatus, reason }),
    });
    const j = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: j.error || "Please check all 3 items first." });
      return;
    }
    setMsg({
      type: "ok",
      text:
        siteStatus === "READY"
          ? "Thank you! Site is confirmed Ready. The concrete plant has been notified."
          : "Delivery paused. The concrete plant has been notified.",
    });
    setData((prev: any) => ({ ...prev, siteStatus }));
  }

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-md border border-slate-200 max-w-md w-full p-6 space-y-5">
        {error ? (
          <div className="text-red-600 font-bold text-sm">{error}</div>
        ) : !data ? (
          <div className="text-slate-500 text-sm text-center py-6">Loading order details...</div>
        ) : (
          <>
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wide text-indigo-600">
                {data.companyName}
              </div>
              <h1 className="text-2xl font-black text-slate-900 mt-1">Is Your Site Ready?</h1>
              <p className="text-sm font-bold text-slate-700 mt-1">
                {data.siteName} · {data.grade} ({data.orderedQtyM3} m³)
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Order {data.orderNo}</p>
            </div>

            {msg && (
              <div
                className={`p-4 rounded-2xl border text-sm font-bold ${
                  msg.type === "ok"
                    ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                    : "bg-red-50 border-red-300 text-red-900"
                }`}
              >
                {msg.text}
              </div>
            )}

            <div className="space-y-3">
              <div className="text-sm font-extrabold text-slate-800">
                Tap all 3 checks to start concrete delivery:
              </div>
              {[
                { key: "pumpReady", label: "Concrete pump is set up (or not needed)" },
                { key: "accessClear", label: "Road is clear for the concrete truck" },
                { key: "labourPresent", label: "Pouring workers are present at site" },
              ].map((item) => {
                const checked = (checks as any)[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setChecks({ ...checks, [item.key]: !checked })}
                    className={`w-full p-4 rounded-2xl border-2 text-left flex items-center gap-3 text-sm font-bold transition ${
                      checked
                        ? "bg-emerald-50 border-emerald-500 text-emerald-950"
                        : "bg-slate-50 border-slate-200 text-slate-700"
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        checked ? "bg-emerald-600 text-white" : "bg-white border-2 border-slate-300"
                      }`}
                    >
                      {checked && <Check className="w-4 h-4" />}
                    </div>
                    {item.label}
                  </button>
                );
              })}

              <button
                onClick={() => submit("READY")}
                className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base flex items-center justify-center gap-2 shadow-sm"
              >
                <CheckCircle2 className="w-5 h-5" /> Confirm Site Ready
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 space-y-2.5">
              <div className="font-extrabold text-sm text-red-900">Need to pause delivery?</div>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-xl border border-red-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800"
              >
                <option value="PUMP_NOT_READY">Pump not ready</option>
                <option value="SLAB_NOT_READY">Slab not ready</option>
                <option value="LABOUR_UNAVAILABLE">Labour not available</option>
                <option value="ACCESS_BLOCKED">Road / access blocked</option>
                <option value="CUSTOMER_REQUEST">Customer request</option>
              </select>
              <button
                onClick={() => submit("HOLD")}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold flex items-center justify-center gap-2 text-sm"
              >
                <PauseCircle className="w-4 h-4" /> Pause Delivery (Site Hold)
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
