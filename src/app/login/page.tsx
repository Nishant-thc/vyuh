import Link from "next/link";
import { signInAction } from "@/app/connect/actions";
import { LogIn } from "lucide-react";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const sp = await searchParams;
  const safeNext =
    sp.next && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "";

  return (
    <div className="max-w-md mx-auto mt-10 bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 text-teal-700 text-xs font-semibold">
          <LogIn className="h-4 w-4" /> O+ SEO Hub — Sign In
        </div>
        <h1 className="text-xl font-semibold text-slate-900">Welcome back</h1>
        <p className="text-xs text-slate-500">
          Sign in to access your connected GSC, GA4, Bing, CrUX, and server log data.
        </p>
      </div>

      {sp.error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {sp.error}
        </div>
      )}

      <a
        href="/api/auth/google?mode=signup"
        className="flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 transition-colors"
      >
        Continue with Google
      </a>

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200" />
        <span className="shrink mx-3 text-[11px] text-slate-400 uppercase">
          or email &amp; password
        </span>
        <div className="flex-grow border-t border-slate-200" />
      </div>

      <form action={signInAction} className="space-y-3.5 text-xs">
        {safeNext && <input type="hidden" name="next" value={safeNext} />}
        <div>
          <label className="block font-medium text-slate-700 mb-1">Email</label>
          <input
            name="email"
            type="email"
            required
            className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Password</label>
          <input
            name="password"
            type="password"
            required
            className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>
        <button
          type="submit"
          className="w-full py-2.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
        >
          Sign In
        </button>
      </form>

      <div className="text-xs text-slate-500 text-center pt-2 border-t border-slate-100">
        New to O+ SEO Hub?{" "}
        <Link href="/signup" className="text-teal-700 font-medium hover:underline">
          Create a workspace
        </Link>
      </div>
    </div>
  );
}
