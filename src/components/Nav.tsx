"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ScanEye, Brain, Wrench, Settings } from "lucide-react";

const items = [
  { href: "/", label: "Today", icon: Home },
  { href: "/analysis", label: "Live", icon: ScanEye },
  { href: "/memory", label: "Memory", icon: Brain },
  { href: "/corrections", label: "Correct", icon: Wrench },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="sticky bottom-0 z-40 border-t border-[var(--line)] bg-[var(--panel)]/95 backdrop-blur safe-bottom">
      <div className="mx-auto flex max-w-lg items-stretch justify-between px-2">
        {items.map(({ href, label, icon: Icon }) => {
          const active = path === href || (href !== "/" && path.startsWith(href));
          return (
            <Link
              key={href}
              href={href}
              className={"flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold " + (active ? "text-[var(--accent)]" : "text-[var(--muted)]")}
            >
              <Icon className="h-5 w-5" aria-hidden />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
