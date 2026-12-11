"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  CpuChipIcon,
  DocumentChartBarIcon,
  HomeIcon,
  UsersIcon,
} from "@heroicons/react/24/outline";
import { auth } from "@/lib/firebase";
import { navigationItems } from "@/lib/permissions";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeMQTT } from "@/components/realtime/MQTTProvider";
import ThemeToggle from "@/components/common/ThemeToggle";

const NAV_ICONS = {
  "/dashboard": HomeIcon,
  "/devices": CpuChipIcon,
  "/users": UsersIcon,
  "/reports": DocumentChartBarIcon,
} as const;

type Props = {
  children: ReactNode;
};

const INACTIVITY_TIMEOUT = 15 *60 * 1000;

export default function AppShell({ children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { permissions, profile } = useAuth();
  const { recordingStatuses, flushRecordings } = useRealtimeMQTT();
  const hasActiveRecordings = Object.values(recordingStatuses).some(
    (status) => status.isRecording
  );

  const items = navigationItems.filter(
    (item) => permissions?.[item.permission]
  );

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const startTimer = () => {
      clearTimer();
      if (hasActiveRecordings) return;

      timer = setTimeout(async () => {
        try {
          await signOut(auth);
          router.replace("/");
        } catch (error) {
          console.error("Failed to auto logout:", error);
        }
      }, INACTIVITY_TIMEOUT);
    };

    const handleActivity = () => {
      if (auth.currentUser) {
        startTimer();
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        startTimer();
      } else {
        clearTimer();
      }
    });

    const events = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
    ];

    events.forEach((event) => {
      window.addEventListener(event, handleActivity);
    });

    return () => {
      clearTimer();
      unsubscribe();

      events.forEach((event) => {
        window.removeEventListener(event, handleActivity);
      });
    };
  }, [hasActiveRecordings, router]);

  const handleSignOut = async () => {
    await flushRecordings();
    await signOut(auth);
    router.replace("/");
  };


  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)] transition-colors duration-200">
      <header className="border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 transition-colors duration-200 sm:px-6">
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:items-center">
          <div className="flex min-w-0 items-center gap-3 justify-self-start">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-emerald-500/30 bg-emerald-500/10">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="text-emerald-500"
              >
                <path
                  d="M2.5 12h4l1.6-4.2L11 18l2.2-7.2 1.5 1.2H21.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-[var(--foreground)]">
                ECG Live Monitor & MQTT Test Console
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                {profile?.displayName ?? "Authenticated user"}
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center justify-center gap-2 justify-self-center">
            {items.map((item) => {
              const active =
                pathname === item.href ||
                pathname.startsWith(`${item.href}/`);
              const Icon = NAV_ICONS[item.href as keyof typeof NAV_ICONS];

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors ${
                    active
                      ? "bg-[var(--primary)] text-white"
                      : "bg-[var(--surface-secondary)] text-[var(--foreground)] hover:opacity-80"
                  }`}
                >
                  {Icon ? <Icon className="h-4 w-4" /> : null}
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-2 justify-self-end">
            <ThemeToggle />

            <button
              onClick={handleSignOut}
              className="rounded-md border border-red-500/40 px-3 py-1.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      {children}
    </main>
  );
}