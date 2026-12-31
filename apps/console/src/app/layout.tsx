import type { Metadata } from "next";
import localFont from "next/font/local";
import { AuthProvider } from "@/components/auth/auth-provider";
import { PRODUCT_NAME } from "@/lib/product";
import "@/styles/globals.css";
import "~/console.css";

const inter = localFont({
  src: "../../../web/src/app/fonts/Inter-latin.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-inter",
});
const jbMono = localFont({
  src: "../../../web/src/app/fonts/JetBrainsMono-latin.woff2",
  weight: "100 800",
  display: "swap",
  variable: "--font-jbmono",
});

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: "Your apps, keys and usage",
  icons: { icon: "/magma-mark.svg" },
  // An invitation or a reset link is in the address of its page.
  referrer: "no-referrer",
};

// Rendered per request, so one image honours the environment it runs in.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" data-density="default" className={`${inter.variable} ${jbMono.variable}`}>
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
