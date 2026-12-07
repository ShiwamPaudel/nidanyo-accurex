/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Image uploads. Next's default is 1 MB; Vercel allows 4.5 MB at most.
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  serverExternalPackages: ["@libsql/client", "bcryptjs", "bwip-js", "web-push"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
    ],
  },
};

export default nextConfig;
