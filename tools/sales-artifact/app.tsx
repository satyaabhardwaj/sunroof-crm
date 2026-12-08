import { useEffect } from "react";
import { toast } from "sonner";
import { Providers } from "@/components/layout/providers";
import { BinScreen } from "@/components/sales/bin-screen";
import { IncentiveScreen } from "@/components/sales/incentive-screen";
import { MasterData } from "@/components/sales/master-data";
import { SalesDashboard } from "@/components/sales/sales-dashboard";
import { SalesManagers } from "@/components/sales/sales-managers";
import { SameerShell } from "@/components/sales/sameer-shell";
import { SheetScreen } from "@/components/sales/sheet-screen";
import { SmDashboard } from "@/components/sales/sm-dashboard";
import { PERSONA } from "./persona";
import { usePathname } from "./shims/router";

const PAGES: Record<string, () => React.ReactElement> = {
  "/sales-head": () => <SheetScreen />, "/sales-head/data": () => <MasterData />, "/sales-head/sm": () => <SalesManagers />,
  "/sales-head/dashboard": () => <SalesDashboard />, "/sales-head/incentive": () => <IncentiveScreen />, "/sales-head/bin": () => <BinScreen />,
  "/my-sheet": () => <SmDashboard />,
};

export function App({ built }: { built: string }) {
  const path = usePathname();
  const head = PERSONA.kind === "head";
  const page = head ? PAGES[path] || PAGES["/sales-head"] : PAGES["/my-sheet"];
  useEffect(() => {
    const day = new Date(built + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long" });
    toast(`A working copy of the CRM, with the leads as of ${day}. What you change stays in this browser; nothing goes to the CRM or Zoho.`, { duration: 9000 });
  }, [built]);
  return (
    <Providers>
      <SameerShell email={head ? "Sameer" : PERSONA.sm} role={head ? "admin" : "assigned"}>
        {page()}
      </SameerShell>
    </Providers>
  );
}
