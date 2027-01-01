import type { LucideIcon } from "lucide-react";
import {
  Archive,
  BarChart3,
  CalendarClock,
  CalendarDays,
  Clapperboard,
  Images,
  LayoutDashboard,
  ListChecks,
  Send,
  Settings,
  SlidersHorizontal,
  ShieldCheck,
  Users,
  Video,
  Wallet,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operations",
    items: [
      { href: "/overview", label: "Overview", shortLabel: "Overview", icon: LayoutDashboard },
      { href: "/services", label: "Services", shortLabel: "Services", icon: CalendarDays },
      { href: "/production", label: "Production", shortLabel: "Production", icon: ListChecks },
      { href: "/projects", label: "Projects", shortLabel: "Projects", icon: Clapperboard },
      { href: "/post-production", label: "Post-production", shortLabel: "Post", icon: SlidersHorizontal },
      { href: "/calendar", label: "Editorial Calendar", shortLabel: "Calendar", icon: CalendarClock },
      { href: "/distribution", label: "Distribution", shortLabel: "Delivery", icon: Send },
      { href: "/equipment", label: "Equipment", shortLabel: "Equipment", icon: Video },
      { href: "/volunteers", label: "Volunteers", shortLabel: "Volunteers", icon: Users },
    ],
  },
  {
    label: "Library",
    items: [
      { href: "/media", label: "Media Library", shortLabel: "Media", icon: Images },
      { href: "/archive", label: "Institutional Archive", shortLabel: "Archive", icon: Archive },
    ],
  },
  {
    label: "Insight",
    items: [
      { href: "/reports", label: "Reports", shortLabel: "Reports", icon: BarChart3 },
      { href: "/finance", label: "Finance", shortLabel: "Finance", icon: Wallet },
      { href: "/data-protection", label: "Data protection", shortLabel: "Data", icon: ShieldCheck },
      { href: "/settings", label: "Settings", shortLabel: "Settings", icon: Settings },
    ],
  },
];

export const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);
