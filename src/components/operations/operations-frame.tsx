"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { OPERATIONS_NAV } from "@/components/layout/nav";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/states";
import { Workflow } from "lucide-react";

/** Where the operations renders run (the prototype in _reference/prototype, `bash run.sh` there): NEXT_PUBLIC_OPERATIONS_URL. */
export const OPS = process.env.NEXT_PUBLIC_OPERATIONS_URL ?? "";

/**
 * The operations pages (Projects, Visits, Shipments…) inside Final CRM (8 Dec 2026). One frame for all of them, kept
 * by the /operations layout: moving between pages changes only the #/page part, so the prototype does not reload. The prototype draws it in its
 * embed mode (no sidebar or bars of its own), so Final CRM's sidebar does the navigating. Sample data until each page
 * is built here for real.
 */
export function OperationsFrame() {
  const path = usePathname() || "";
  const item = OPERATIONS_NAV.find((x) => path === x.href) ?? OPERATIONS_NAV[0];
  const page = item.id, label = item.label;
  const [state, setState] = useState<"checking" | "up" | "down">("checking");
  useEffect(() => {
    let live = true;
    // A no-cors request resolves when the server answers and rejects when nothing is listening.
    fetch(OPS + "/", { mode: "no-cors", cache: "no-store" })
      .then(() => live && setState("up"))
      .catch(() => live && setState("down"));
    return () => {
      live = false;
    };
  }, []);

  if (state === "checking") return <SkeletonList rows={6} label={"Opening " + label} />;
  if (state === "down")
    return (
      <EmptyState
        icon={Workflow}
        title="The operations pages are not running"
        description={
          <>
            They come from the operations prototype on this Mac. Start it once in a terminal, then reload:
            <code className="mt-2 block rounded-md bg-surface-2 px-3 py-2 text-left text-footnote">cd ~/Documents/final-crm/_reference/prototype && bash run.sh</code>
          </>
        }
      />
    );
  return (
    <div className="-mx-3 -mb-6 lg:-mx-6">
      <div className="flex items-center justify-between gap-3 px-3 pb-2 lg:px-6">
        <p className="text-footnote text-muted-foreground">Operations · sample data, as planned with Abhishek. Being built into Final CRM page by page.</p>
      </div>
      <iframe
        title={label}
        src={`${OPS}/sales/?embed=1#/${page}`}
        className="block h-[calc(100dvh-7.5rem)] w-full border-0 bg-transparent"
      />
    </div>
  );
}
