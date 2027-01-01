/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=()' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
];

const nextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: '10mb' },
    // Keep the dev-only Turbopack cache in memory: the on-disk cache under .next/dev
    // grows into hundreds of MB, which is unnecessary for local previews.
    // Production builds (turbopackFileSystemCacheForBuild) are unaffected.
    turbopackFileSystemCacheForDev: false,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};
module.exports = nextConfig;
