"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "@/components/ui/icons";
import { Logo } from "@/components/ui/logo";

interface AdminNavProps {
  siteName: string;
  sessionExpiresAt: number;
}

const LINKS: { href: string; label: string; icon: IconName; exact?: boolean }[] = [
  { href: "/admin", label: "概览", icon: "dashboard", exact: true },
  { href: "/admin/keys", label: "API Keys", icon: "key" },
  { href: "/admin/engines", label: "搜索引擎", icon: "sliders" },
  { href: "/docs", label: "接口文档", icon: "book" },
];

export function AdminNav({ siteName, sessionExpiresAt }: AdminNavProps) {
  const pathname = usePathname();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  }

  const expires = new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(sessionExpiresAt));

  return (
    <aside className="border-b border-line bg-canvas-2/60 backdrop-blur-xl lg:sticky lg:top-0 lg:h-dvh lg:border-b-0 lg:border-r">
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2.5 px-4 py-4 lg:px-5 lg:py-6">
          <Logo size={34} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight">{siteName}</p>
            <p className="text-[10px] uppercase tracking-[0.16em] text-muted/70">Admin Console</p>
          </div>
        </div>

        <nav className="no-scrollbar flex items-center gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:items-stretch lg:gap-1 lg:px-3 lg:pb-0">
          {LINKS.map((link) => {
            const active = link.exact ? pathname === link.href : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition ${
                  active
                    ? "bg-accent/15 text-ink shadow-[inset_0_0_0_1px_rgba(91,140,255,0.28)]"
                    : "text-muted hover:bg-white/[0.03] hover:text-ink"
                }`}
              >
                <Icon name={link.icon} size={16} className={active ? "text-accent" : ""} />
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto hidden space-y-3 px-3 pb-5 lg:block">
          <div className="rounded-xl border border-line bg-white/[0.02] p-3">
            <div className="flex items-center gap-2 text-[11px] text-muted">
              <Icon name="database" size={13} className="text-accent-2" />
              环境变量模式
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-muted/60">
              API Key 与引擎开关来自环境变量，修改后需 Redeploy
            </p>
          </div>

          <div className="flex items-center justify-between px-1 text-[10px] text-muted/50">
            <span suppressHydrationWarning>会话至 {expires}</span>
          </div>

          <div className="flex gap-2">
            <Link href="/" className="btn btn-ghost btn-sm flex-1">
              <Icon name="search" size={13} />
              搜索
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="btn btn-ghost btn-sm flex-1"
              disabled={loggingOut}
            >
              <Icon name="logout" size={13} />
              退出
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-line px-4 py-3 lg:hidden">
          <span className="text-[10px] text-muted/60" suppressHydrationWarning>
            会话至 {expires}
          </span>
          <button type="button" onClick={handleLogout} className="btn btn-ghost btn-sm" disabled={loggingOut}>
            <Icon name="logout" size={13} />
            退出
          </button>
        </div>
      </div>
    </aside>
  );
}
