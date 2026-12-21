"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  ClipboardList,
  Factory,
  Boxes,
  BarChart3,
  Database,
  Settings,
  Smartphone,
  LogOut,
  Bell,
  Menu,
  X,
} from "lucide-react";
import { DemoDrawer } from "./DemoDrawer";
import { formatRoles } from "@/lib/ui/labels";

export interface ClientUser {
  id: string;
  companyId: string;
  companyName: string;
  name: string;
  mobile: string;
  language: "EN" | "TE" | "HI";
  roles: string[];
  plantIds: string[];
}

interface AppShellProps {
  children: React.ReactNode;
  activeLoads?: { id: string; loadNo: string; status: string }[];
  onRefresh?: () => void;
}

export function AppShell({ children, activeLoads, onRefresh }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<ClientUser | null>(null);
  const [unread, setUnread] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((j) => {
        if (!j.data?.user) {
          router.push("/login");
          return;
        }
        setUser(j.data.user);
      })
      .catch(() => router.push("/login"));

    fetch("/api/notifications")
      .then((r) => r.json())
      .then((j) => {
        const list = j.data?.notifications ?? [];
        setUnread(list.filter((n: any) => !n.readAt).length);
      })
      .catch(() => {});
  }, [router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  const roles = user?.roles ?? [];
  const has = (...allowed: string[]) => roles.some((r) => allowed.includes(r));

  const navItems = [
    { href: "/dispatch", label: "Dispatch Board", icon: LayoutDashboard, show: has("ADMIN", "DISPATCHER", "BATCHING_OPERATOR", "PLANT_MANAGER", "QC", "MD") },
    { href: "/batch-queue", label: "Batch Queue", icon: Factory, show: has("ADMIN", "DISPATCHER", "BATCHING_OPERATOR", "PLANT_MANAGER") },
    { href: "/orders", label: "Orders", icon: ClipboardList, show: has("ADMIN", "DISPATCHER", "PLANT_MANAGER", "FIELD_OFFICER", "MD") },
    { href: "/stock", label: "Material Stock", icon: Boxes, show: has("ADMIN", "DISPATCHER", "PLANT_MANAGER", "PLANT_STORES", "QC", "MD") },
    { href: "/reports", label: "Reports", icon: BarChart3, show: has("ADMIN", "DISPATCHER", "PLANT_MANAGER", "PLANT_STORES", "QC", "MD") },
    { href: "/master-data", label: "Master Data", icon: Database, show: has("ADMIN", "PLANT_MANAGER", "QC") },
    { href: "/settings", label: "Settings", icon: Settings, show: has("ADMIN", "PLANT_MANAGER") },
    { href: "/m", label: "Driver & Field App", icon: Smartphone, show: true },
  ].filter((i) => i.show);

  const navLinks = (
    <nav className="flex-1 p-3 space-y-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileNavOpen(false)}
            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition ${
              active
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Icon className="w-5 h-5 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50">
      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="p-2 rounded-xl bg-slate-100 text-slate-700"
            aria-label="Toggle Menu"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div>
            <div className="text-base font-extrabold text-slate-900 leading-tight">RMC Cloud</div>
            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
              {user?.companyName ?? ""}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            href="/m?tab=alerts"
            className="relative p-2 rounded-xl bg-slate-100 text-slate-700"
            title="Alerts"
          >
            <Bell className="w-5 h-5" />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 bg-red-600 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1">
                {unread}
              </span>
            )}
          </Link>
          <button
            onClick={logout}
            className="p-2 rounded-xl bg-slate-100 text-slate-700"
            title="Logout"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Slide-Down Nav */}
      {mobileNavOpen && (
        <div className="md:hidden bg-white border-b border-slate-200 shadow-lg z-20">
          {navLinks}
          {user && (
            <div className="px-4 py-3 border-t border-slate-100 text-xs text-slate-600">
              Signed in as <b className="text-slate-900">{user.name}</b> ({formatRoles(user.roles)})
            </div>
          )}
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 bg-white border-r border-slate-200 flex-col shrink-0 sticky top-0 h-screen">
        <div className="px-5 py-5 border-b border-slate-100 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Factory className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-lg font-extrabold tracking-tight text-slate-900 leading-tight">
              RMC Cloud
            </div>
            <div className="text-xs text-slate-500 truncate mt-0.5">
              {user?.companyName ?? "Loading..."}
            </div>
          </div>
        </div>

        {navLinks}

        {user && (
          <div className="p-4 border-t border-slate-100 bg-slate-50/70">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">{user.name}</div>
                <div className="text-xs text-slate-500 truncate">{formatRoles(user.roles)}</div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Link
                  href="/m?tab=alerts"
                  className="relative p-2 rounded-lg hover:bg-slate-200/70 text-slate-600"
                  title="Alerts"
                >
                  <Bell className="w-4 h-4" />
                  {unread > 0 && (
                    <span className="absolute top-0.5 right-0.5 bg-red-600 text-white text-[10px] font-bold rounded-full min-w-[16px] h-[16px] flex items-center justify-center px-1">
                      {unread}
                    </span>
                  )}
                </Link>
                <button
                  onClick={logout}
                  className="p-2 rounded-lg hover:bg-slate-200/70 text-slate-600"
                  title="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>

      <main className="flex-1 min-w-0 p-4 md:p-7 overflow-x-hidden max-w-[1440px] w-full mx-auto">
        {children}
      </main>

      <DemoDrawer
        currentUserId={user?.id}
        activeLoads={activeLoads}
        onActionComplete={onRefresh}
      />
    </div>
  );
}
