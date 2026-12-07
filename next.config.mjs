/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Image uploads. Next's default is 1 MB; Vercel allows 4.5 MB at most.
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  serverExternalPackages: ["@libsql/client", "bcryptjs", "bwip-js", "web-push"],
  // Nothing uses next/image. Its resizing endpoint is public, and has had remote
  // code execution holes, so it stays off.
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;
