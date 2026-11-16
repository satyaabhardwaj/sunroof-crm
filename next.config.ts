import type { NextConfig } from "next";

/**
 * Security headers for every response Next.js sends (pages and proxied routes).
 * frame-ancestors / X-Frame-Options stop other sites from framing the CRM or the client approval page.
 * Scripts are not restricted further here because Next.js streams inline scripts; tighten with nonces later.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=()" },
];

const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default config;
