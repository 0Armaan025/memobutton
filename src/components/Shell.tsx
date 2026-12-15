// Responsive application shell: a persistent rail on large screens and a
// thumb-friendly bottom navigator on phones.
"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ScanEye, Brain, Wrench, Settings, ShieldCheck, Lightbulb } from "lucide-react";

const items = [
  { href: "/", label: "Today", mobileLabel: "Today", icon: Home },
  { href: "/analysis", label: "Live", mobileLabel: "Live", icon: ScanEye },
  { href: "/memory", label: "Memory", mobileLabel: "Memory", icon: Brain },
  { href: "/corrections", label: "Correct", mobileLabel: "Fix", icon: Wrench },
  { href: "/settings", label: "Settings", mobileLabel: "Setup", icon: Settings },
  { href: "/insights", label: "Insights", mobileLabel: "Trends", icon: Lightbulb },
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();

  return (
    <div className="min-h-dvh safe-x">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[17rem] flex-col border-r border-[var(--line)] bg-[var(--panel)]/92 backdrop-blur-xl lg:flex">
        <div className="border-b border-[var(--line)] px-6 py-7">
          <Link href="/" className="group inline-flex items-center gap-3 no-underline" aria-label="MEMOBUTTON home">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--line-strong)] bg-[var(--panel-2)] text-[var(--accent)] transition group-hover:border-[var(--accent)]/50" aria-hidden="true">
              <Brain className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-[var(--type-17)] font-black tracking-[-0.03em] text-[var(--text)]">MEMOBUTTON</span>
              <span className="mt-0.5 block text-[var(--type-12)] font-medium text-[var(--muted)]">Visual memory assistant</span>
            </span>
          </Link>
        </div>

        <nav className="flex-1 px-4 py-6" aria-label="Primary">
          <p className="eyebrow mb-3 px-3">Navigate</p>
          <ul className="space-y-1">
            {items.map(({ href, label, icon: Icon }) => {
              const active = path === href || (href !== "/" && path.startsWith(href));
              return (
                <li key={href}>
                  <Link
                    href={href}
                    className={
                      "group flex min-h-[48px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[var(--type-15)] font-semibold transition " +
                      (active
                        ? "border-[var(--accent)]/25 bg-[var(--accent)]/10 text-[var(--accent)]"
                        : "border-transparent text-[var(--muted)] hover:border-[var(--line)] hover:bg-white/[0.035] hover:text-[var(--text)]")
                    }
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon className={"h-5 w-5 shrink-0 " + (active ? "text-[var(--accent)]" : "text-[var(--muted-2)] group-hover:text-[var(--text)]")} aria-hidden="true" />
                    <span>{label}</span>
                    {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="border-t border-[var(--line)] px-6 py-5">
          <p className="flex items-center gap-2 text-[var(--type-12)] font-semibold leading-relaxed text-[var(--muted)]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" />
            Local-only by default. No account, telemetry, or automatic uploads.
          </p>
        </div>
      </aside>

      <main id="main-content" className="lg:pl-[17rem]">
        <div className="mx-auto w-full max-w-[84rem] px-3 pb-28 pt-4 sm:px-5 lg:px-8 lg:pb-12 lg:pt-8">
          {children}
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[var(--panel)]/94 shadow-[0_-14px_36px_rgba(0,0,0,0.42)] backdrop-blur-xl safe-bottom lg:hidden" aria-label="Primary">
        <div className="mx-auto flex max-w-lg items-stretch justify-between px-1 pt-1.5 pb-1">
          {items.map(({ href, label, mobileLabel, icon: Icon }) => {
            const active = path === href || (href !== "/" && path.startsWith(href));
            return (
              <Link
                key={href}
                href={href}
                className="flex min-h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1.5 text-center text-[var(--type-12)] font-bold leading-tight transition"
                aria-current={active ? "page" : undefined}
              >
                <span className={"flex h-8 w-14 items-center justify-center rounded-full transition " + (active ? "bg-[var(--accent)]/14 text-[var(--accent)]" : "text-[var(--muted)]")}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className={active ? "text-[var(--accent)]" : "text-[var(--muted-2)]"}>{mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
