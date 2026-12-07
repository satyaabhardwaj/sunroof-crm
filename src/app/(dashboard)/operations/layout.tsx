import { OperationsFrame } from "@/components/operations/operations-frame";

/** Every /operations/<page> shares one frame (kept across pages), so switching pages is instant after the first load. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <OperationsFrame />
    </>
  );
}
