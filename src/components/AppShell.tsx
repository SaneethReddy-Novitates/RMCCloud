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
} from "lucide-react";
import { DemoDrawer } from "./DemoDrawer";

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
    { href: "/orders", label: "Orders", icon: ClipboardList, show: has("ADMIN", "DISPATCHER", "PLANT_MANAGER", "FIELD_OFFICER", "MD") },
    { href: "/batch-queue", label: "Batch Queue", icon: Factory, show: has("ADMIN", "DISPATCHER", "BATCHING_OPERATOR", "PLANT_MANAGER") },
    { href: "/stock", label: "Material Stock", icon: Boxes, show: has("ADMIN", "DISPATCHER", "PLANT_MANAGER", "PLANT_STORES", "QC", "MD") },
    { href: "/reports", label: "Reports & Exports", icon: BarChart3, show: has("ADMIN", "DISPATCHER", "PLANT_MANAGER", "PLANT_STORES", "QC", "MD") },
    { href: "/master-data", label: "Master Data", icon: Database, show: has("ADMIN", "PLANT_MANAGER", "QC") },
    { href: "/settings", label: "Settings", icon: Settings, show: has("ADMIN", "PLANT_MANAGER") },
    { href: "/m", label: "Mobile PWA", icon: Smartphone, show: true },
  ].filter((i) => i.show);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50">
      <aside className="w-full md:w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="px-5 py-4 border-b border-slate-800">
          <div className="text-lg font-extrabold tracking-tight text-white">RMC Cloud</div>
          <div className="text-xs text-slate-400 truncate mt-0.5">
            {user?.companyName ?? "Loading..."}
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-x-auto flex md:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition ${
                  active
                    ? "bg-indigo-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {user && (
          <div className="p-4 border-t border-slate-800 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-white">{user.name}</div>
                <div className="text-slate-400">{user.roles.join(", ")}</div>
              </div>
              <div className="flex items-center gap-1">
                <Link
                  href="/m?tab=alerts"
                  className="relative p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  title="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {unread > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] rounded-full px-1">
                      {unread}
                    </span>
                  )}
                </Link>
                <button
                  onClick={logout}
                  className="p-1.5 rounded hover:bg-slate-800 text-slate-300"
                  title="Logout"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>

      <main className="flex-1 min-w-0 p-4 md:p-6 overflow-x-hidden">{children}</main>

      <DemoDrawer
        currentUserId={user?.id}
        activeLoads={activeLoads}
        onActionComplete={onRefresh}
      />
    </div>
  );
}
