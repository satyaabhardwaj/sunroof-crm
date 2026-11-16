import { Providers } from "@/components/layout/providers";
import "./globals.css";
export const metadata = {
  title: "Sunrooof CRM",
  description: "Post-design to dispatch",
};
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
