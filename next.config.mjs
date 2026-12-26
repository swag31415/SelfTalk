const isDev = process.env.NODE_ENV === "development";

// Next.js puts inline scripts in every page. Allowing them by nonce would need a proxy on every
// request, so 'unsafe-inline' stays; the rest limits where scripts and data can come from or go.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  // Google profile pictures, and the emoji picker's images.
  "img-src 'self' data: blob: https://*.googleusercontent.com https://cdn.jsdelivr.net",
  "connect-src 'self'",
  "form-action 'self' https://accounts.google.com",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { cpus: 1, agentUpgrade: false },
  // Nothing uses the image optimizer, so keep its endpoint off.
  images: { unoptimized: true },
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ],
  }],
};
export default nextConfig;
