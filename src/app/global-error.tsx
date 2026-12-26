"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error boundary caught:", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="antialiased min-h-screen bg-[#F7F8FA] text-[#182321] flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-xl border border-[#E5E4DF] bg-white p-6 space-y-4">
          <div className="space-y-1">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#B45309]">
              Application Recovery
            </p>
            <h2 className="text-lg font-semibold text-[#141413]">
              Unable to load workspace
            </h2>
            <p className="text-[13px] text-[#5C5B55]">
              An unexpected error occurred while rendering the application.
            </p>
          </div>
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 rounded-lg bg-[#141413] text-white text-[13px] font-medium hover:bg-[#2A2926] cursor-pointer"
          >
            Reload Workspace
          </button>
        </div>
      </body>
    </html>
  );
}
