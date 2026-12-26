"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Application error boundary caught:", error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-xl border border-[#E5E4DF] bg-white p-6 space-y-4">
        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#B45309]">
            Temporary Error
          </p>
          <h2 className="text-lg font-semibold text-[#141413]">
            Something interrupted this view
          </h2>
          <p className="text-[13px] text-[#5C5B55]">
            This can happen during a transient database or external API timeout. Your
            data is safe—try reloading this view.
          </p>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 rounded-lg bg-[#141413] text-white text-[13px] font-medium hover:bg-[#2A2926] cursor-pointer"
          >
            Try again
          </button>
          <Link
            href="/"
            className="px-4 py-2 rounded-lg border border-[#E5E4DF] text-[#141413] text-[13px] font-medium hover:bg-[#F7F6F2]"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
