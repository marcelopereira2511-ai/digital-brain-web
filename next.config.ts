import type { NextConfig } from "next";

// The app pages use Next's inline hydration scripts, so a script-src CSP would
// need per-request nonces; here only the directives that cannot break them.
const APP_CSP = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'";

// The password page has no JavaScript at all (a plain form with inline styles),
// so everything else can be shut off.
const AUTHORIZE_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'";

const COMMON_SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

// OAuth responses carry codes and tokens (RFC 6749 section 5.1), and /api/mcp
// responses carry private data: none of it may be cached.
const NO_STORE_HEADERS = [
  { key: "Cache-Control", value: "no-store" },
  { key: "Pragma", value: "no-cache" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Everything except the password page, which gets its own stricter CSP.
        source: "/((?!api/oauth/authorize$).*)",
        headers: [...COMMON_SECURITY_HEADERS, { key: "Content-Security-Policy", value: APP_CSP }],
      },
      {
        source: "/api/oauth/authorize",
        headers: [
          ...COMMON_SECURITY_HEADERS,
          { key: "Content-Security-Policy", value: AUTHORIZE_CSP },
          ...NO_STORE_HEADERS,
        ],
      },
      { source: "/api/oauth/:path((?!authorize$).*)", headers: NO_STORE_HEADERS },
      { source: "/api/mcp", headers: NO_STORE_HEADERS },
    ];
  },
};

export default nextConfig;
