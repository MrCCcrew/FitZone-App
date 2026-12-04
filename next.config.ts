import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https:",
  "frame-ancestors 'self'",
].join("; ");

// Only our own storage hosts may feed the image optimizer (no wildcard *.r2.dev).
const r2PublicHost = (() => {
  try {
    return process.env.R2_PUBLIC_URL ? new URL(process.env.R2_PUBLIC_URL).hostname : "";
  } catch {
    return "";
  }
})();
const imageHosts = Array.from(
  new Set(["pub-0379158b967c4c599f9d754b82418d72.r2.dev", "fitzoneland.com", r2PublicHost].filter(Boolean)),
);

const nextConfig: NextConfig = {
  // Do not tell visitors which framework runs the site.
  poweredByHeader: false,
  // This intentionally exposes only a boolean build flag. It is used by the
  // client-side hydration diagnostic and never contains session data.
  env: {
    HYDRATION_AUTH_DEBUG: isProduction && process.env.HYDRATION_AUTH_DEBUG === "true" ? "true" : "false",
    NEXT_PUBLIC_AI_COACH_VOICE_ENABLED: process.env.AI_COACH_VOICE_ENABLED === "true" ? "true" : "false",
    NEXT_PUBLIC_AI_COACH_REALTIME_VOICE_ENABLED: process.env.AI_COACH_REALTIME_VOICE_ENABLED === "true" ? "true" : "false",
    NEXT_PUBLIC_AI_COACH_STT_ENABLED: process.env.AI_COACH_STT_ENABLED === "true" ? "true" : "false",
    NEXT_PUBLIC_AI_COACH_TTS_ENABLED: process.env.AI_COACH_TTS_ENABLED === "true" ? "true" : "false",
    NEXT_PUBLIC_AI_COACH_VOICE_DEBUG_ENABLED: !isProduction && process.env.AI_COACH_VOICE_DEBUG_ENABLED === "true" ? "true" : "false",
  },
  experimental: {
    cpus: 2,
    workerThreads: false,
    proxyClientMaxBodySize: "200mb",
  },
  images: {
    remotePatterns: imageHosts.map((hostname) => ({ protocol: "https" as const, hostname })),
    // WebP only: AVIF encoding is too heavy for the shared VPS.
    formats: ["image/webp"],
    // Uploaded files get unique names and never change, so a resized copy can be kept for 30 days.
    minimumCacheTTL: 2592000,
    // Cap the resized-image cache on disk (bytes).
    maximumDiskCacheSize: 512 * 1024 * 1024,
  },
  async headers() {
    return [
      {
        source: "/fonts/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(self), payment=(self)",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy,
          },
          ...(isProduction
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=15552000",
                },
              ]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
