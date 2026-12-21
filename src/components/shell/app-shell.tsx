"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  CalendarDays,
  Images,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { ALL_NAV_ITEMS, NAV_GROUPS } from "./nav";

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

const MOBILE_ITEMS = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/services", label: "Services", icon: CalendarDays },
  { href: "/production", label: "Production", icon: ListChecks },
  { href: "/media", label: "Media", icon: Images },
  { href: "/archive", label: "Archive", icon: Archive },
];

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function monogram(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function AppShell({ children, institution, user, roleLabel, today, storageNotice }: ShellProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const current = ALL_NAV_ITEMS.find((item) => isActive(pathname, item.href));
  const mobileActive = MOBILE_ITEMS.some((item) => isActive(pathname, item.href));

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = document.getElementById("mobile-navigation");
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, [open]);

  return (
    <div className="min-h-screen bg-ivory">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[272px] flex-col bg-forest-950 text-ivory-100 lg:flex">
        <SidebarContent
          institution={institution}
          user={user}
          roleLabel={roleLabel}
          pathname={pathname}
        />
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-white/10 bg-forest-950 px-4 py-3 text-ivory-100 lg:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-md border border-white/15 p-2 text-ivory-100 transition-colors hover:bg-white/10"
            aria-label="Open navigation"
            aria-expanded={open}
            aria-controls="mobile-navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate font-display text-base leading-none text-ivory-50">Church Media OS</p>
            <p className="mt-1 truncate text-[10px] uppercase tracking-label text-ivory-300/70">
              {current?.label ?? institution.name}
            </p>
          </div>
        </div>
        <Avatar name={user.displayName} size="sm" />
      </header>

      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden" id="mobile-navigation" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            className="absolute inset-0 bg-forest-950/70"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
            tabIndex={-1}
          />
          <div className="absolute inset-y-0 left-0 flex w-[88%] max-w-[330px] flex-col bg-forest-950 text-ivory-100 shadow-lift">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div>
                <p className="font-display text-lg text-ivory-50">Church Media OS</p>
                <p className="mt-0.5 text-[10px] uppercase tracking-label text-ivory-300/60">{institution.name}</p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md border border-white/15 p-2 hover:bg-white/10"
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

      <div className="lg:pl-[272px]">
        <div className="mx-auto w-full max-w-content px-4 pb-24 pt-5 md:px-8 md:pt-8 lg:pb-12">
          <div className="mb-5 hidden items-center justify-between border-b border-line/80 pb-3 text-xs text-ink-muted lg:flex">
            <p className="uppercase tracking-label">
              {institution.name} <span className="px-1.5 text-brass">·</span> {institution.location}
            </p>
            <div className="flex items-center gap-3">
              <span>{today}</span>
              <span className="h-3 w-px bg-line" aria-hidden />
              <span className="inline-flex items-center gap-1.5 font-medium text-forest">
                <span className="h-1.5 w-1.5 rounded-full bg-positive" aria-hidden />
                {roleLabel}
              </span>
            </div>
          </div>

          {institution.isDemo ? (
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg border border-brass/40 bg-brass/10 px-3 py-2 text-xs text-brass-700">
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

          <main id="main">{children}</main>
        </div>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ivory-50/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        aria-label="Primary"
      >
        <ul className="grid grid-cols-6">
          {MOBILE_ITEMS.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-1 px-1 py-2.5 text-[10px] font-medium transition-colors ${
                    active ? "text-forest" : "text-ink-soft hover:text-forest"
                  }`}
                >
                  <Icon className={`h-5 w-5 ${active ? "text-brass-600" : ""}`} />
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open navigation menu"
              className={`flex w-full flex-col items-center gap-1 px-1 py-2.5 text-[10px] font-medium transition-colors ${
                mobileActive ? "text-ink-soft hover:text-forest" : "text-forest"
              }`}
            >
              <Menu className={`h-5 w-5 ${mobileActive ? "" : "text-brass-600"}`} />
              Menu
            </button>
          </li>
        </ul>
      </nav>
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
          <Link href="/overview" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-md border border-brass/60 font-display text-sm tracking-wide text-brass-300">
              {monogram(institution.name) || "CM"}
            </span>
            <div>
              <p className="font-display text-lg leading-none text-ivory-50">Church Media OS</p>
              <p className="mt-1 text-[10px] uppercase tracking-label text-ivory-300/60">
                The media department operating system
              </p>
            </div>
          </Link>
          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="text-[10px] uppercase tracking-label text-ivory-300/55">Institution</p>
            <p className="mt-1 text-sm text-ivory-100">{institution.name}</p>
            <p className="text-xs text-ivory-300/60">
              {institution.departmentName} <span className="px-1 text-brass/70">·</span> {institution.location}
            </p>
          </div>
        </div>
      ) : null}

      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Sections">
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
                      className={`group relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors ${
                        active
                          ? "bg-white/[0.08] text-ivory-50"
                          : "text-ivory-300/75 hover:bg-white/[0.04] hover:text-ivory-100"
                      }`}
                      aria-current={active ? "page" : undefined}
                    >
                      <span
                        className={`absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full ${
                          active ? "bg-brass" : "bg-transparent"
                        }`}
                        aria-hidden
                      />
                      <Icon className={`h-4 w-4 ${active ? "text-brass-300" : "text-ivory-300/55"}`} />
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
              className="rounded-md border border-white/10 p-2 text-ivory-300/70 transition-colors hover:bg-white/10 hover:text-ivory-50"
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
