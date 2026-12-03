import type { NextConfig } from "next";

// BASE_PATH=/agent serves the whole app under that sub-path (set before building)
const basePath = (process.env.BASE_PATH ?? "").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  // SFTP's library builds a native add-on on Linux, which cannot be bundled: load it with plain require
  serverExternalPackages: ["ssh2", "ssh2-sftp-client", "cpu-features"],
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
