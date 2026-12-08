import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { STORE_PREFIX } from "../persona";

/** Who this copy is for; its menu holds Start over (forget the changes made in this copy, which stay in this browser only). */
export function ProfileMenu({ email }: { email: string; role: string; departmentLabel?: string }) {
  const [open, setOpen] = useState(false);
  const startOver = () => {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(STORE_PREFIX) || k.startsWith("sales-sheet:")) localStorage.removeItem(k);
    } catch {
      /* nothing kept */
    }
    location.reload();
  };
  return (
    <span className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Account: ${email}`} className="flex size-8 items-center justify-center rounded-full bg-[#f2c66d] text-callout font-semibold text-[#0f1733]">
        {(email.trim()[0] || "?").toUpperCase()}
      </button>
      {open && (
        <span className="absolute right-0 top-full z-50 mt-2 grid w-64 gap-1 rounded-2xl border border-border bg-surface p-2 text-foreground shadow-lg">
          <span className="px-2 py-1 text-callout font-semibold">{email}</span>
          <span className="px-2 pb-1 text-caption text-muted-foreground">A working copy of the CRM: changes stay in this browser.</span>
          <button type="button" onClick={startOver} className="flex items-center gap-2 rounded-xl px-2 py-2 text-left text-callout hover:bg-surface-2">
            <RotateCcw aria-hidden className="size-4" /> Start over (forget my changes)
          </button>
        </span>
      )}
    </span>
  );
}
export async function signOut() {}
