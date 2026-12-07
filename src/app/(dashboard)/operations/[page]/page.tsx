import { notFound } from "next/navigation";
import { OPERATIONS_NAV } from "@/components/layout/nav";

export async function generateMetadata({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  const item = OPERATIONS_NAV.find((x) => x.id === page);
  return { title: "Sunrooof · " + (item?.label ?? "Operations") };
}

/** /operations/<page>: checks the page exists; the operations layout shows it (one shared frame, see OperationsFrame). */
export default async function Page({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  const item = OPERATIONS_NAV.find((x) => x.id === page);
  if (!item) notFound();
  return null; // the frame itself lives in the operations layout, shared by every page
}
