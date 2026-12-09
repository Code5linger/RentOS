import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfkit"],
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
};

export default nextConfig;
