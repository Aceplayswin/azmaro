import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Product imagery is hosted locally under /public/images. Remote hosts are
    // intentionally not whitelisted: images must be reviewed and downloaded first.
    formats: ["image/avif", "image/webp"],
  },
  poweredByHeader: false,
  // Hide the Next.js "N" dev-tools badge shown in development.
  devIndicators: false,
};

export default nextConfig;
