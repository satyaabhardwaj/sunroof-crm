import { RotateCcw } from "lucide-react";
import { STORE_PREFIX } from "../persona";

/** Who this copy is for, and Start over: changes made here stay in this browser only. */
export function ProfileMenu({ email }: { email: string; role: string; departmentLabel?: string }) {
  const startOver = () => {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(STORE_PREFIX) || k.startsWith("sales-sheet:")) localStorage.removeItem(k);
    } catch {
      /* nothing kept */
    }
    location.reload();
  };
  return (
    <span className="flex items-center gap-1">
      <button type="button" onClick={startOver} title="Start over: forget the changes made in this copy" className="grid size-9 place-items-center rounded-full text-white/80 hover:bg-white/[.08] hover:text-white">
        <RotateCcw aria-hidden className="size-[17px]" />
        <span className="sr-only">Start over</span>
      </button>
      <span title={email} className="flex size-8 items-center justify-center rounded-full bg-[#f2c66d] text-callout font-semibold text-[#0f1733]">
        {(email.trim()[0] || "?").toUpperCase()}
      </span>
    </span>
  );
}
export async function signOut() {}
