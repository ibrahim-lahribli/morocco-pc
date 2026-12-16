import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // This package has its own lockfile by design; without this Next infers the
  // repository root and traces the wrong tree for `next start`.
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  // The e2e suite builds into `.next-e2e` so it never shares build output with
  // a running dev server.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
};

export default nextConfig;
