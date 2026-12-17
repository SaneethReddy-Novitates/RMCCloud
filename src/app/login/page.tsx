"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Factory, ShieldCheck, Smartphone } from "lucide-react";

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
      setError(j.error || "Failed to send OTP");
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
    const roles: string[] = j.data?.roles ?? [];
    if (roles.every((r) => r === "DRIVER" || r === "FIELD_OFFICER")) {
      router.push("/m");
    } else if (roles.length === 1 && roles[0] === "BATCHING_OPERATOR") {
      router.push("/batch-queue");
    } else {
      router.push("/dispatch");
    }
  }

  async function quickLogin(u: any) {
    setLoading(true);
    await fetch("/api/demo/switch-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: u.id }),
    });
    if (u.roles.every((r: string) => r === "DRIVER" || r === "FIELD_OFFICER")) {
      router.push("/m");
    } else if (u.roles.length === 1 && u.roles[0] === "BATCHING_OPERATOR") {
      router.push("/batch-queue");
    } else {
      router.push("/dispatch");
    }
  }

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-6 md:p-8 shadow-xl">
          <div className="flex items-center gap-2.5 mb-6">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white">
              <Factory className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">RMC Cloud</h1>
              <p className="text-xs text-slate-500">Dispatch · Shelf-Life Control · Material Stock</p>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              {error}
            </div>
          )}

          {step === "MOBILE" ? (
            <form onSubmit={requestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="9000000002"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Preferred Language
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["EN", "TE", "HI"] as const).map((lang) => (
                    <button
                      type="button"
                      key={lang}
                      onClick={() => setLanguage(lang)}
                      className={`py-2 rounded-lg text-xs font-semibold border ${
                        language === lang
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-700 border-slate-200"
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
                className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm transition disabled:opacity-50"
              >
                {loading ? "Sending OTP..." : "Send OTP"}
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-4">
              {demoOtp && (
                <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs">
                  Demo Mode OTP: <span className="font-bold">{demoOtp}</span> (or use <b>123456</b>)
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Enter 6-Digit OTP for {mobile}
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-center tracking-widest text-lg font-bold"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm"
              >
                {loading ? "Verifying..." : "Verify & Login"}
              </button>
              <button
                type="button"
                onClick={() => setStep("MOBILE")}
                className="w-full py-2 text-xs text-slate-500 hover:text-slate-700"
              >
                Change mobile number
              </button>
            </form>
          )}
        </div>

        <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-6 text-slate-100 flex flex-col">
          <div className="flex items-center gap-2 text-sm font-bold text-indigo-300 mb-2">
            <ShieldCheck className="w-4 h-4" />
            1-Click Demo Login (Seeded Phase 1 Roles)
          </div>
          <p className="text-xs text-slate-400 mb-4">
            Pre-loaded with Section 16.1 demo company (Deccan ReadyMix, HYD1) and Company B (Apex Concrete) for multi-tenant testing.
          </p>
          <div className="space-y-1.5 overflow-y-auto max-h-80 pr-1">
            {demoUsers.map((u) => (
              <button
                key={u.id}
                onClick={() => quickLogin(u)}
                className="w-full text-left px-3 py-2 rounded-lg bg-slate-900/70 hover:bg-indigo-600/30 border border-slate-700 hover:border-indigo-400 transition flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold text-white">{u.name}</div>
                  <div className="text-slate-400">
                    {u.roles.join(", ")} · {u.companyCode}
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 flex items-center gap-1">
                  <Smartphone className="w-3 h-3" /> {u.mobile}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
