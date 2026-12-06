import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  /* config options here */
  // Set only by playwright.config.ts on a non-default E2E_PORT, so parallel e2e runs build into
  // their own folder. Unset everywhere else: .next/ and tsconfig.json as usual.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  ...(process.env.NEXT_TSCONFIG_PATH ? { typescript: { tsconfigPath: process.env.NEXT_TSCONFIG_PATH } } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // A stray lockfile in the home folder confuses root detection.
    root: path.resolve(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
