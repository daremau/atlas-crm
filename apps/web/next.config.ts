import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  headers() {
    // Invitation tokens travel in the `/invite?token=...` URL (and in `next` on the auth pages
    // while an invitee signs in), so these pages must never leak their URL through a Referer
    // header (D-036).
    const noReferrer = [{ key: "Referrer-Policy", value: "no-referrer" }];
    return Promise.resolve([
      { source: "/invite", headers: noReferrer },
      { source: "/sign-in", headers: noReferrer },
      { source: "/sign-up", headers: noReferrer },
    ]);
  },
};

export default nextConfig;
