"use client";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { cn } from "@/lib/utils";
import { createPortal } from "react-dom";
import { useTopSlot } from "./top-slot";

const EXAMPLES = ["Mohan Chandigarh", '"price discussion"', "Delhi -lost"];

/**
 * The search bar pinned to the bottom of every sales page (8 Dec 2026; made bolder the same day at the owner's ask).
 * Dark frosted glass in the top bar's navy, so it stands out on the light page; a gold ring while typing; a soft fade
 * behind it so rows scrolling underneath never fight with it. Every word must match: "Mohan Chandigarh" = Mohans in
 * Chandigarh; quotes keep a phrase ("design discussion"); "-lost" leaves out. `/` or ⌘K focuses it, Esc clears.
 */
export function BottomSearch({ count, total, noun = "leads", placeholder, docked }: { count?: number; total?: number; noun?: string; placeholder?: string; docked?: boolean }) {
  const q = useSalesSearch((s) => s.q);
  const setQ = useSalesSearch((s) => s.setQ);
  const box = useRef<HTMLInputElement>(null);
  const top = useTopSlot("search");
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      // "/" or ⌘K anywhere; ⌘F too where the search is a screen's own find (the Master Sheet, as Google's ⌘F).
      if ((e.key === "/" && !typing) || ((e.key.toLowerCase() === "k" || (docked && e.key.toLowerCase() === "f")) && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        box.current?.focus();
        box.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [docked]);

  // In the sales top bar (owner, 9 Dec 2026: "the search bar at the top only"): the same search, docked in the bar.
  if (!docked && top) return createPortal(<BottomSearch docked count={count} total={total} noun={noun} placeholder={placeholder} />, top);
  return (
    // Docked: in a screen's own bar (the Master Sheet, which fills the screen); otherwise pinned to the bottom.
    <div className={docked ? "relative min-w-0 max-w-[560px] flex-1 sm:min-w-[220px] print:hidden" : "pointer-events-none fixed inset-x-0 bottom-0 z-40 print:hidden"}>
      {/* A soft fade of the page colour, so the bar sits on calm ground instead of on top of rows. */}
      {!docked && <div aria-hidden className="h-24 bg-gradient-to-t from-background via-background/80 to-transparent" />}
      <div className={docked ? "flex flex-col gap-2" : "absolute inset-x-0 bottom-5 flex flex-col items-center gap-2 px-4"}>
        {focused && !q && (
          <div className={cn("pointer-events-auto flex flex-wrap justify-center gap-1.5", docked && "absolute left-0 top-full z-50 mt-2 justify-start")} aria-label="Examples">
            {EXAMPLES.map((x) => (
              <button
                key={x}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setQ(x)}
                className="rounded-full border border-white/40 bg-[#0f1733]/70 px-3 py-1 text-footnote text-white/90 shadow-lg backdrop-blur-xl hover:bg-[#0f1733]/85"
              >
                {x}
              </button>
            ))}
          </div>
        )}
        <label
          className={cn(
            "pointer-events-auto relative flex w-full items-center gap-3 rounded-full pl-2 pr-3 text-white",
            docked ? "h-10 max-w-[560px] pl-1" : "h-14 max-w-[760px]",
            "border border-white/15 bg-[#0f1733]/80 backdrop-blur-2xl backdrop-saturate-150",
            "shadow-[0_18px_50px_-12px_rgba(15,23,51,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]",
            "transition-[box-shadow,transform] duration-200",
            focused && "scale-[1.01] shadow-[0_22px_60px_-12px_rgba(15,23,51,0.65),0_0_0_3px_rgba(242,198,109,0.55),inset_0_1px_0_rgba(255,255,255,0.18)]",
          )}
        >
          {/* light catching the top edge of the glass */}
          <span aria-hidden className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
          <span
            aria-hidden
            className={cn(
              "grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#f2c66d] to-[#d9a441] text-[#0f1733] shadow-[0_4px_14px_rgba(242,198,109,0.45)]",
              docked ? "size-8" : "size-10",
            )}
          >
            <Search className="size-[18px]" strokeWidth={2.5} />
          </span>
          <span className="sr-only">Search</span>
          <input
            ref={box}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (q) setQ("");
                else box.current?.blur();
              }
            }}
            placeholder={placeholder ?? "Search a name, city, phone or stage…"}
            className="h-full min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 shadow-none ring-0 focus:outline-none focus:ring-0 text-body font-medium text-white outline-none placeholder:font-normal placeholder:text-white/60"
            spellCheck={false}
            autoComplete="off"
          />
          {q && count != null && (
            <span className="tabular shrink-0 rounded-full bg-[#f2c66d] px-3 py-1 text-footnote font-semibold text-[#0f1733]" aria-live="polite">
              {count}
              {total != null ? ` of ${total}` : ""} {noun}
            </span>
          )}
          {q ? (
            <button type="button" onClick={() => setQ("")} aria-label="Clear the search" className="grid size-9 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white">
              <X aria-hidden className="size-[18px]" />
            </button>
          ) : (
            <kbd className="hidden shrink-0 rounded-md border border-white/25 bg-white/10 px-2 py-0.5 text-caption text-white/75 sm:inline">/</kbd>
          )}
        </label>
      </div>
    </div>
  );
}
