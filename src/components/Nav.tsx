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
    <nav className="sticky bottom-0 z-40 mt-6 border-t border-[var(--line)] bg-[var(--panel)]/90 backdrop-blur-xl safe-bottom">
      <div className="mx-auto flex max-w-lg items-stretch justify-between px-2 pt-1.5 pb-2">
        {items.map(({ href, label, icon: Icon }) => {
          const active = path === href || (href !== "/" && path.startsWith(href));
          return (
            <Link
              key={href}
              href={href}
              className="flex flex-1 flex-col items-center gap-0.5 py-1.5"
              aria-current={active ? "page" : undefined}
            >
              <span className={"flex h-8 w-14 items-center justify-center rounded-full transition-colors " + (active ? "bg-[rgba(94,234,212,0.16)]" : "")}>
                <Icon className={"h-5 w-5 " + (active ? "text-[var(--accent)]" : "text-[var(--muted)]")} aria-hidden />
              </span>
              <span className={"text-[10px] font-bold tracking-wide " + (active ? "text-[var(--accent)]" : "text-[var(--muted-2)]")}>
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
