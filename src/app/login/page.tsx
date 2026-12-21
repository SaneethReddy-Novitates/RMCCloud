"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Factory, ShieldCheck, Smartphone, Truck, ClipboardCheck, Building2 } from "lucide-react";
import { formatRoles } from "@/lib/ui/labels";

export default function LoginPage() {
  const router = useRouter();
  const [mobile, setMobile] = useState("9000000002");
  const [otp, setOtp] = useState("123456");
  const [language, setLanguage] = useState<"EN" | "TE" | "HI">("EN");
  const [step, setStep] = useState<"MOBILE" | "OTP">("MOBILE");
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [demoUsers, setDemoUsers] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((j) => setDemoUsers(j.data?.demoUsers ?? []))
      .catch(() => {});
  }, []);

  function routeForRoles(roles: string[]) {
    if (roles.every((r) => r === "DRIVER" || r === "FIELD_OFFICER")) {
      router.push("/m");
    } else if (roles.length === 1 && roles[0] === "BATCHING_OPERATOR") {
      router.push("/batch-queue");
    } else if (roles.length === 1 && roles[0] === "PLANT_STORES") {
      router.push("/stock");
    } else {
      router.push("/dispatch");
    }
  }

  async function requestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await fetch("/api/auth/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile }),
    });
    const j = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(j.error || "Could not send login code");
      return;
    }
    setDemoOtp(j.data?.demoOtp ?? null);
    if (j.data?.demoOtp) setOtp(j.data.demoOtp);
    setStep("OTP");
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await fetch("/api/auth/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile, otp, language }),
    });
    const j = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(j.error || "Verification failed");
      return;
    }
    routeForRoles(j.data?.roles ?? []);
  }

  async function quickLogin(u: any) {
    setLoading(true);
    await fetch("/api/demo/switch-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: u.id }),
    });
    routeForRoles(u.roles ?? []);
  }

  const fieldUsers = demoUsers.filter(
    (u) => u.companyCode === "DECCAN" && u.roles.some((r: string) => r === "DRIVER" || r === "FIELD_OFFICER")
  );
  const plantUsers = demoUsers.filter(
    (u) =>
      u.companyCode === "DECCAN" &&
      !u.roles.some((r: string) => r === "DRIVER" || r === "FIELD_OFFICER")
  );
  const otherCompanyUsers = demoUsers.filter((u) => u.companyCode !== "DECCAN");

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl grid md:grid-cols-12 gap-6 items-start">
        {/* Main Mobile OTP Login Card */}
        <div className="md:col-span-5 bg-white rounded-3xl p-7 md:p-8 shadow-sm border border-slate-200">
          <div className="flex items-center gap-3 mb-7">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Factory className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900 leading-tight">RMC Cloud</h1>
              <p className="text-xs text-slate-500">Concrete Plant &amp; Delivery App</p>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
              {error}
            </div>
          )}

          {step === "MOBILE" ? (
            <form onSubmit={requestOtp} className="space-y-5">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="Enter 10-digit mobile"
                  className="w-full rounded-xl border-2 border-slate-200 px-4 py-3.5 text-base font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Choose Language
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["EN", "TE", "HI"] as const).map((lang) => (
                    <button
                      type="button"
                      key={lang}
                      onClick={() => setLanguage(lang)}
                      className={`py-3 rounded-xl text-sm font-bold border-2 transition ${
                        language === lang
                          ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                          : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {lang === "EN" ? "English" : lang === "TE" ? "తెలుగు" : "हिन्दी"}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-base transition shadow-sm disabled:opacity-50"
              >
                {loading ? "Sending Code..." : "Send Login Code (OTP)"}
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-5">
              {demoOtp && (
                <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-sm font-semibold">
                  Demo OTP: <span className="font-black">{demoOtp}</span> (or <b>123456</b>)
                </div>
              )}
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Enter 6-Digit Code sent to {mobile}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  className="w-full rounded-xl border-2 border-indigo-300 px-4 py-3.5 text-center tracking-[0.35em] text-2xl font-black text-slate-900"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-base shadow-sm"
              >
                {loading ? "Signing In..." : "Verify & Sign In"}
              </button>
              <button
                type="button"
                onClick={() => setStep("MOBILE")}
                className="w-full py-2 text-sm font-semibold text-slate-500 hover:text-slate-800"
              >
                Change mobile number
              </button>
            </form>
          )}
        </div>

        {/* Clean Categorized 1-Click Demo Login */}
        <div className="md:col-span-7 bg-white rounded-3xl p-6 md:p-7 shadow-sm border border-slate-200 space-y-5">
          <div>
            <div className="flex items-center gap-2 text-base font-black text-slate-900">
              <ShieldCheck className="w-5 h-5 text-indigo-600" />
              1-Click Demo Login
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Tap any role below to open their exact screen — no password needed.
            </p>
          </div>

          {fieldUsers.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wide text-emerald-700 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5" /> Drivers &amp; Field Officers (Mobile App)
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {fieldUsers.map((u) => (
                  <button
                    key={u.id}
                    disabled={loading}
                    onClick={() => quickLogin(u)}
                    className="text-left p-3.5 rounded-2xl bg-emerald-50/70 hover:bg-emerald-100/80 border border-emerald-200 transition flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-extrabold text-sm text-slate-900">{u.name}</div>
                      <div className="text-xs text-emerald-800 font-semibold">{formatRoles(u.roles)}</div>
                    </div>
                    <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {plantUsers.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wide text-indigo-700 flex items-center gap-1.5">
                <ClipboardCheck className="w-3.5 h-3.5" /> Plant &amp; Dispatch Staff (Deccan ReadyMix)
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {plantUsers.map((u) => (
                  <button
                    key={u.id}
                    disabled={loading}
                    onClick={() => quickLogin(u)}
                    className="text-left p-3.5 rounded-2xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 transition"
                  >
                    <div className="font-extrabold text-sm text-slate-900">{u.name}</div>
                    <div className="text-xs text-slate-600 font-medium">{formatRoles(u.roles)}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {otherCompanyUsers.length > 0 && (
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <div className="text-xs font-extrabold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" /> Second Company (Multi-Tenant Demo)
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {otherCompanyUsers.map((u) => (
                  <button
                    key={u.id}
                    disabled={loading}
                    onClick={() => quickLogin(u)}
                    className="text-left p-3 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 transition"
                  >
                    <div className="font-bold text-sm text-slate-900">{u.name}</div>
                    <div className="text-xs text-slate-500">
                      {formatRoles(u.roles)} · {u.companyName}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
