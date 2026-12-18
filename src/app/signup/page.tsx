import Link from "next/link";
import { signUpAction } from "@/app/connect/actions";
import { UserPlus } from "lucide-react";

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const sp = await searchParams;

  return (
    <div className="max-w-md mx-auto mt-10 bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 text-teal-700 text-xs font-semibold">
          <UserPlus className="h-4 w-4" /> O+ SEO Hub — Create Account
        </div>
        <h1 className="text-xl font-semibold text-slate-900">
          Start connecting your SEO data
        </h1>
        <p className="text-xs text-slate-500">
          Create your own isolated workspace, then connect GSC, GA4, Bing Webmaster,
          CrUX, and your server logs.
        </p>
      </div>

      {sp.error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {sp.error}
        </div>
      )}

      {/* 1-Click Google Sign-Up + GSC & GA4 Connect (<20 sec) */}
      <div className="space-y-2">
        <a
          href="/api/auth/google?mode=signup"
          className="flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
        >
          Continue with Google (Sign Up + Connect GSC &amp; GA4)
        </a>
        <p className="text-[11px] text-center text-slate-400">
          Fastest path (&lt;2 min): creates your workspace and discovers all your GSC &amp;
          GA4 properties in one step.
        </p>
      </div>

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200" />
        <span className="shrink mx-3 text-[11px] text-slate-400 uppercase">
          or use work email
        </span>
        <div className="flex-grow border-t border-slate-200" />
      </div>

      <form action={signUpAction} className="space-y-3.5 text-xs">
        <div>
          <label className="block font-medium text-slate-700 mb-1">Full Name</label>
          <input
            name="name"
            type="text"
            required
            placeholder="e.g. Riya Sharma"
            className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">
            Agency / Workspace Name
          </label>
          <input
            name="agencyName"
            type="text"
            required
            placeholder="e.g. O Positive SEO"
            className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Work Email</label>
          <input
            name="email"
            type="email"
            required
            placeholder="you@agency.com"
            className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">
            Password (min 8 characters)
          </label>
          <input
            name="password"
            type="password"
            minLength={8}
            required
            className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>

        <button
          type="submit"
          className="w-full py-2.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer"
        >
          Create Workspace & Connect Sources →
        </button>
      </form>

      <div className="text-xs text-slate-500 text-center pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
        <span>
          Already have an account?{" "}
          <Link href="/login" className="text-teal-700 font-medium hover:underline">
            Sign in
          </Link>
        </span>
        <Link href="/demo" className="text-slate-700 font-semibold hover:text-teal-700 hover:underline">
          View Live Demo →
        </Link>
      </div>
    </div>
  );
}
