// Responsive shell — sidebar on desktop, bottom nav on mobile.
"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ScanEye, Brain, Wrench, Settings, ShieldCheck } from "lucide-react";

const items = [
  { href: "/", label: "Today", icon: Home },
  { href: "/analysis", label: "Live", icon: ScanEye },
  { href: "/memory", label: "Memory", icon: Brain },
  { href: "/corrections", label: "Correct", icon: Wrench },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <div className="min-h-dvh">
      {/* ============ DESKTOP SIDEBAR ============ */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-[var(--line)] bg-[var(--panel)]/80 backdrop-blur-xl lg:flex">
        <div className="border-b border-[var(--line)] px-6 py-6">
          <p className="bg-gradient-to-r from-[#5eead4] via-[#a7f3d0] to-[#818cf8] bg-clip-text text-2xl font-black tracking-tight text-transparent">MEMOBUTTON</p>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">Visual memory assistant · on-device only</p>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-5" aria-label="Primary">
          {items.map(({ href, label, icon: Icon }) => {
            const active = path === href || (href !== "/" && path.startsWith(href));
            return (
              <Link
                key={href}
                href={href}
                className={"group flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold transition-all " + (active ? "bg-[rgba(94,234,212,0.13)] text-[var(--accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]" : "text-[var(--muted)] hover:bg-white/[0.045] hover:text-[var(--text)]")}
                aria-current={active ? "page" : undefined}
              >
                <Icon className={"h-5 w-5 shrink-0 " + (active ? "text-[var(--accent)]" : "text-[var(--muted-2)] group-hover:text-[var(--text)]")} />
                {label}
                {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[var(--line)] px-6 py-4">
          <p className="flex items-center gap-2 text-[11px] font-semibold text-[var(--muted)]">
            <ShieldCheck className="h-4 w-4 text-[#34d399]" /> Local-only · no uploads
          </p>
        </div>
      </aside>

      {/* ============ MAIN ============ */}
      <main className="lg:pl-64">
        <div className="mx-auto w-full max-w-[1400px] px-3 pb-28 pt-4 sm:px-5 lg:px-8 lg:pb-10 lg:pt-8">
          {children}
        </div>
      </main>

      {/* ============ MOBILE BOTTOM NAV ============ */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[var(--panel)]/92 shadow-[0_-12px_32px_rgba(0,0,0,0.35)] backdrop-blur-xl safe-bottom lg:hidden">
        <div className="mx-auto flex max-w-lg items-stretch justify-between px-2 pt-1.5 pb-2">
          {items.map(({ href, label, icon: Icon }) => {
            const active = path === href || (href !== "/" && path.startsWith(href));
            return (
              <Link key={href} href={href} className="flex flex-1 flex-col items-center gap-0.5 py-1.5" aria-current={active ? "page" : undefined}>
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
    </div>
  );
}
