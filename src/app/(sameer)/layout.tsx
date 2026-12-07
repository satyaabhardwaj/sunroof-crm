import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/backend-proxy";
import { SetupNotice } from "@/components/layout/setup-notice";
import { SameerShell } from "@/components/sales/sameer-shell";

export const dynamic = "force-dynamic";

/** Sameer's dashboard: the same sign-in check as every page, but his own frame (a top bar, no sidebar). */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await currentUser((await cookies()).toString());
  if (user.status === "offline") return <SetupNotice />;
  if (user.status === "signed-out") redirect("/login");
  if (user.me.mfa_enrollment_required) redirect("/security");
  return (
    <SameerShell email={user.me.email || user.me.id} role={user.me.role}>
      {children}
    </SameerShell>
  );
}
