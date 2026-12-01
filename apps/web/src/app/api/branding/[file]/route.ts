import { readBrandingFile } from "@/lib/branding";

export const dynamic = "force-dynamic";

/** The client's logo files, from the deployment's branding folder (lib/branding.ts). */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const found = await readBrandingFile((await params).file);
  if (!found) return new Response(null, { status: 404 });
  return new Response(found.body, {
    headers: {
      "Content-Type": found.type,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      // An SVG opened by its own address is a document: it may run nothing.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    },
  });
}
