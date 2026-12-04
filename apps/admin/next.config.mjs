/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@tannin/core', '@tannin/supabase', '@tannin/content'],
  // The v2 admin moved to / on 2026-12-05 and the original admin to /old.
  // Old bookmarks still land somewhere sensible.
  async redirects() {
    return [
      { source: '/v2', destination: '/', permanent: false },
      { source: '/v2/:path*', destination: '/:path*', permanent: false },
      { source: '/menu', destination: '/food', permanent: false },
      { source: '/staff', destination: '/people', permanent: false },
      { source: '/closures', destination: '/hours', permanent: false },
      { source: '/bookings', destination: '/old/bookings', permanent: false },
      { source: '/reservations', destination: '/old/reservations', permanent: false },
      { source: '/tables/:path*', destination: '/old/tables/:path*', permanent: false },
      { source: '/tables', destination: '/old/tables', permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // The admin should never be indexed, framed, or sniffed.
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
};

export default nextConfig;
