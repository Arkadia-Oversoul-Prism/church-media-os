"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LogOut, Menu, ShieldCheck, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { NAV_GROUPS } from "./nav";

type ShellProps = {
  children: ReactNode;
  institution: {
    name: string;
    location: string;
    isDemo: boolean;
    departmentName: string;
  };
  user: { displayName: string; email: string };
  roleLabel: string;
  today: string;
  storageNotice?: string | null;
};

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children, institution, user, roleLabel, today, storageNotice }: ShellProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="min-h-screen bg-ivory">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[268px] flex-col bg-midnight text-ivory-100 lg:flex">
        <SidebarContent
          institution={institution}
          user={user}
          roleLabel={roleLabel}
          pathname={pathname}
        />
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-midnight-700 bg-midnight px-4 py-3 text-ivory-100 lg:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-lg border border-white/15 p-2 text-ivory-100 hover:bg-white/10"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <p className="font-display text-base leading-none">Church Media OS</p>
            <p className="mt-1 text-[10px] uppercase tracking-label text-ivory-300/70">{institution.name}</p>
          </div>
        </div>
        <Avatar name={user.displayName} size="sm" />
      </header>

      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-midnight-950/60"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-[86%] max-w-[320px] flex-col bg-midnight text-ivory-100 shadow-lift">
            <div className="flex items-center justify-between px-5 py-4">
              <p className="font-display text-lg">Church Media OS</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-white/15 p-2 hover:bg-white/10"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <SidebarContent
              institution={institution}
              user={user}
              roleLabel={roleLabel}
              pathname={pathname}
              compact
            />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[268px]">
        <div className="mx-auto w-full max-w-content px-4 py-6 md:px-8 md:py-10">
          <div className="mb-6 hidden items-center justify-between border-b border-line pb-3 text-xs text-ink-muted lg:flex">
            <p className="uppercase tracking-label">
              {institution.name} · {institution.location}
            </p>
            <p>{today}</p>
          </div>

          {institution.isDemo ? (
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold-700">
              <ShieldCheck className="h-4 w-4" />
              <span className="font-medium">Demonstration institution.</span>
              <span>
                Records created here are labelled as demonstration data. Do not enter real personal information.
              </span>
            </div>
          ) : null}

          {storageNotice ? (
            <div className="mb-5 rounded-lg border border-caution/30 bg-caution/5 px-3 py-2 text-xs text-caution">
              {storageNotice}
            </div>
          ) : null}

          {children}
        </div>
      </div>
    </div>
  );
}

function SidebarContent({
  institution,
  user,
  roleLabel,
  pathname,
  compact = false,
}: {
  institution: ShellProps["institution"];
  user: ShellProps["user"];
  roleLabel: string;
  pathname: string;
  compact?: boolean;
}) {
  return (
    <div className="flex h-full flex-col">
      {!compact ? (
        <div className="px-5 pb-5 pt-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-gold/60 font-display text-sm text-gold">
              CM
            </span>
            <div>
              <p className="font-display text-lg leading-none text-ivory-50">Church Media OS</p>
              <p className="mt-1 text-[10px] uppercase tracking-label text-ivory-300/60">Operations system</p>
            </div>
          </div>
          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="text-[10px] uppercase tracking-label text-ivory-300/60">Institution</p>
            <p className="mt-1 text-sm text-ivory-100">{institution.name}</p>
            <p className="text-xs text-ivory-300/60">
              {institution.departmentName} · {institution.location}
            </p>
          </div>
        </div>
      ) : null}

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mb-4">
            <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-label text-ivory-300/45">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                        active
                          ? "bg-white/[0.07] text-ivory-50"
                          : "text-ivory-300/75 hover:bg-white/[0.04] hover:text-ivory-100"
                      }`}
                      aria-current={active ? "page" : undefined}
                    >
                      <span
                        className={`absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full ${
                          active ? "bg-gold" : "bg-transparent"
                        }`}
                      />
                      <Icon className={`h-4 w-4 ${active ? "text-gold" : "text-ivory-300/60"}`} />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 px-4 py-4">
        <div className="flex items-center gap-3">
          <Avatar name={user.displayName} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-ivory-100">{user.displayName}</p>
            <p className="truncate text-[11px] text-ivory-300/60">{roleLabel}</p>
          </div>
          <form action="/api/auth/sign-out" method="post">
            <button
              type="submit"
              className="rounded-lg border border-white/10 p-2 text-ivory-300/70 hover:bg-white/10 hover:text-ivory-50"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
