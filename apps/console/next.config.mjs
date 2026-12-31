import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // As apps/web: nothing uses next/image, and the image carries no sharp.
  images: { unoptimized: true },
  // The sign-in screens, charts and styles are apps/web's, read from its
  // folder (`@/` in tsconfig.json), so both roots are the repository's.
  outputFileTracingRoot: root,
  turbopack: { root },
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000",
    // What makes those shared screens the console's (apps/web/src/lib/product.ts).
    NEXT_PUBLIC_PRODUCT: "console",
  },
};

export default nextConfig;
