"use client";

import { useTransition } from "react";
import { switchPersonaAction } from "@/app/actions";
import { ShieldCheck, ShieldAlert } from "lucide-react";

interface PersonaOption {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  title: string | null;
}

export function PersonaSwitcher({
  currentUserId,
  users,
}: {
  currentUserId: string;
  users: PersonaOption[];
}) {
  const [isPending, startTransition] = useTransition();
  const current = users.find((u) => u.id === currentUserId);

  return (
    <div className="flex items-center gap-2">
      {current?.status === "REVOKED" ? (
        <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
      ) : (
        <ShieldCheck className="h-4 w-4 text-teal-600 shrink-0" />
      )}
      <label className="text-xs font-medium text-slate-500 hidden sm:inline">
        Active Identity:
      </label>
      <select
        aria-label="Switch demo user persona"
        disabled={isPending}
        value={currentUserId}
        onChange={(e) => {
          const nextId = e.target.value;
          startTransition(async () => {
            await switchPersonaAction(nextId);
          });
        }}
        className="text-xs font-medium bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-800 shadow-xs focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
      >
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name} ({u.role}
            {u.status === "REVOKED" ? " · REVOKED" : ""})
          </option>
        ))}
      </select>
    </div>
  );
}
