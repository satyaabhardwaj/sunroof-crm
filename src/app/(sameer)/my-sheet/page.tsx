import { SmDashboard } from "@/components/sales/sm-dashboard";

export const metadata = { title: "Sunrooof · My sheet" };

/** A sales manager's own page: the server sends only their tab (backend/sales_sheet.py viewer). */
export default function Page() {
  return <SmDashboard />;
}
