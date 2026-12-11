"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import AccessDenied from "@/components/auth/AccessDenied";
import { useAuth } from "@/hooks/useAuth";
import { hasPermission, type PermissionKey } from "@/lib/permissions";

type Props = {
  permission: PermissionKey;
  children: ReactNode;
};

export default function ProtectedPage({ permission, children }: Props) {
  const router = useRouter();
  const { user, role, loading, error } = useAuth();

  useEffect(() => {
    // Only treat a missing user as a sign-out once authentication has settled
    // *and* there is no verification error to display. Redirecting while an
    // error is present hid the message behind a flash of the login page.
    if (!loading && !user && !error) {
      router.replace("/");
    }
  }, [error, loading, router, user]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white bg-black">
        Loading...
      </div>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <section className="w-full max-w-md rounded-lg border border-red-800/40 bg-gray-900 p-6 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-red-300">
            Account verification failed
          </p>
          <h1 className="mt-2 text-2xl font-bold text-white">
            Unable to verify access
          </h1>
          <p className="mt-2 text-sm text-gray-400">{error}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-85"
          >
            <ArrowPathIcon className="h-4 w-4" />
            Retry
          </button>
        </section>
      </main>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white bg-black">
        Loading...
      </div>
    );
  }

  if (!hasPermission(role, permission)) {
    return <AccessDenied />;
  }

  return children;
}
