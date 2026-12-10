import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // exceljs (the Appointment Excel export) is loaded with Node's own require, not bundled:
  // its unzipper dependency has an optional '@aws-sdk/client-s3' require the bundler cannot resolve.
  serverExternalPackages: ['exceljs'],
  // The PDF exports read their fonts from disk, which the server trace cannot see on its own.
  outputFileTracingIncludes: {
    '/api/v1/audit-log/**': ['./app/api/lib/export/fonts/*.ttf'],
  },
  images: {
    // Marketing imagery is served from the Unsplash CDN.
    remotePatterns: [{ protocol: 'https', hostname: 'images.unsplash.com' }],
  },
};

export default nextConfig;
