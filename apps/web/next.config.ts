import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  headers() {
    // Invitation tokens travel in the `/invite?token=...` URL (and in `next` on the auth pages
    // while an invitee signs in), so these pages must never leak their URL through a Referer
    // header (D-036).
    const noReferrer = [{ key: "Referrer-Policy", value: "no-referrer" }];
    // Global hardening (CRM-057, D-098): no embedding (clickjacking would abuse the session
    // cookie), no MIME sniffing, and a script/style-free CSP — only frame/object/base/form
    // directives, so Next.js hydration is untouched. Script nonces would need middleware
    // plumbing and are future work.
    const global = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      {
        key: "Content-Security-Policy",
        value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
      },
    ];
    return Promise.resolve([
      { source: "/:path*", headers: global },
      { source: "/invite", headers: noReferrer },
      { source: "/sign-in", headers: noReferrer },
      { source: "/sign-up", headers: noReferrer },
    ]);
  },
};

export default nextConfig;
