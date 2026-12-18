import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      /* The Colab notebook serves the studio through a Cloudflare quick
         tunnel; the browser's origin is then *.trycloudflare.com. */
      allowedOrigins: ["*.trycloudflare.com"],
    },
  },
};

export default nextConfig;
