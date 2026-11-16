import { ServerOff } from "lucide-react";

/** Shown when Next.js cannot reach FastAPI. */
export function SetupNotice() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-lg place-content-center gap-4 p-6 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-warning-soft text-warning">
        <ServerOff className="size-6" aria-hidden />
      </span>
      <h1 className="text-title">The CRM backend is not running</h1>
      <p className="text-callout text-muted-foreground">
        Start the CRM backend, then reload this page. This screen reaches it at the address set in <code>CRM_BACKEND_URL</code>.
      </p>
    </main>
  );
}
