import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfkit"],
  // The PDF route reads font files from node_modules at runtime.
  outputFileTracingIncludes: { "/api/reports/pdf": ["./node_modules/@fontsource/{inter,space-grotesk,noto-sans-bengali}/files/*.woff"] },
  // E2E tests run a second dev server beside the normal one, so they build into their own folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
};

export default nextConfig;
