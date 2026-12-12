/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: "/.well-known/oauth-authorization-server", destination: "/oauth/metadata" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/oauth/metadata" },
      { source: "/.well-known/openid-configuration", destination: "/oauth/metadata" },
      { source: "/.well-known/oauth-protected-resource", destination: "/oauth/resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/oauth/resource" },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" }, // SAMEORIGIN so the board can preview its own PDFs
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};
export default nextConfig;
