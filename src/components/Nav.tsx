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
    <nav className="sticky bottom-0 z-40 mt-6 border-t border-[var(--line)] bg-[var(--panel)]/94 backdrop-blur-xl safe-bottom" aria-label="Primary">
      <div className="mx-auto flex max-w-lg items-stretch justify-between px-1 pt-1.5 pb-1">
        {items.map(({ href, label, icon: Icon }) => {
          const active = path === href || (href !== "/" && path.startsWith(href));
          return (
            <Link
              key={href}
              href={href}
              className="flex min-h-[54px] flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-[var(--type-12)] font-bold transition"
              aria-current={active ? "page" : undefined}
            >
              <span className={"flex h-8 w-14 items-center justify-center rounded-full transition " + (active ? "bg-[var(--accent)]/14 text-[var(--accent)]" : "text-[var(--muted)]")}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className={active ? "text-[var(--accent)]" : "text-[var(--muted-2)]"}>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
