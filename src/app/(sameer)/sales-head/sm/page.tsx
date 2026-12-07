import { Suspense } from "react";
import { SalesManagers } from "@/components/sales/sales-managers";

export const metadata = { title: "Sunrooof · Sales managers" };

export default function Page() {
  return (
    <Suspense>
      <SalesManagers />
    </Suspense>
  );
}
