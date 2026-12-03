import type { Metadata } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import { AuthProvider } from "@/components/auth/auth-provider";
import "@/styles/globals.css";
import "@/styles/ask.css";

// The same two families the prototype uses — without them every metric number
// renders in system-ui and nothing is pixel-comparable.
//
// **Vendored, not fetched.** `next/font/google` downloads these at BUILD time
// from URLs baked into Next's own font metadata, and Google rotates the asset
// hashes: gstatic began 404ing the Inter v20 file this version asks for, which
// broke `next build` outright — an image build in CI, and then the dev server,
// with `Module not found: @vercel/turbopack-next/internal/font/google/font`.
// A build that reaches the public internet for an asset somebody else can
// rotate is a build that fails on somebody else's schedule.
//
// These are the latin-subset variable files (one per family, ~47 KB and ~39 KB),
// which cover every weight the design uses. Refresh them from
// fonts.googleapis.com/css2 if a new weight or subset is ever needed. Both are
// SIL OFL 1.1; the license travels with them in ./fonts/OFL.txt.
const inter = localFont({
  src: "./fonts/Inter-latin.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-inter",
});
const jbMono = localFont({
  src: "./fonts/JetBrainsMono-latin.woff2",
  weight: "100 800",
  display: "swap",
  variable: "--font-jbmono",
});

const TITLE = "Smart Router · by Magma Devs";
const DESCRIPTION = "Live status of your RPC traffic";

// The share preview (opengraph-image.png beside this file) needs an absolute
// URL, and one image serves every host, so the origin is the request's own.
async function requestOrigin(): Promise<URL | undefined> {
  const h = await headers();
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host");
  if (!host) return undefined;
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  try {
    return new URL(`${proto}://${host}`);
  } catch {
    return undefined;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: await requestOrigin(),
    title: TITLE,
    description: DESCRIPTION,
    icons: { icon: "/magma-mark.svg" },
    openGraph: { title: "Smart Router", description: DESCRIPTION, siteName: "Magma Devs", type: "website" },
    twitter: { card: "summary_large_image", title: "Smart Router", description: DESCRIPTION },
  };
}

// The whole tree renders per-request, never at build time. One published
// image must honour the RUNTIME container env (AUTH_MODE, DASHBOARD_*):
// static prerendering would bake the build-time env into the HTML — a
// container started with AUTH_MODE=enabled would serve a disabled-mode
// shell (no SessionProvider) and every data fetch would deadlock waiting
// for a token bridge that never mounts. All real data is client-fetched,
// so the SSR cost of dynamic shells is negligible.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Session plumbing (SessionProvider + token bridge) mounts ONLY when
  // AUTH_MODE=enabled — disabled mode stays session-free with zero
  // /api/auth traffic.
  const authEnabled = process.env.AUTH_MODE === "enabled";
  return (
    <html
      lang="en"
      data-theme="dark"
      data-density="default"
      className={`${inter.variable} ${jbMono.variable}`}
    >
      <body>
        {authEnabled ? <AuthProvider>{children}</AuthProvider> : children}
      </body>
    </html>
  );
}
