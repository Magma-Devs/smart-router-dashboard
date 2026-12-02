import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

/**
 * The client a deployment belongs to: the name and logos its top bar shows.
 * Read from the container at request time, never from the repository - one
 * published image serves every client.
 */
export interface Branding {
  name: string | null;
  /** Each a path under /api/branding, or null when the deployment has no such file. */
  logoLight: string | null;
  logoDark: string | null;
  icon: string | null;
}

export const BRANDING_FILES = ["logo-light", "logo-dark", "icon"] as const;
export type BrandingFile = (typeof BRANDING_FILES)[number];

export const BRANDING_MAX_BYTES = 256 * 1024;

const TYPES = [["svg", "image/svg+xml"], ["png", "image/png"]] as const;

const dir = (): string => process.env.BRANDING_DIR?.trim() || "/app/branding";

/** The file to serve and a version that changes with it; null when absent, empty or too big. */
async function locate(file: BrandingFile) {
  for (const [ext, type] of TYPES) {
    const path = join(dir(), `${file}.${ext}`);
    const found = await stat(path).catch(() => null);
    if (found?.isFile() && found.size > 0 && found.size <= BRANDING_MAX_BYTES) {
      return { path, type, version: `${Math.round(found.mtimeMs).toString(36)}-${found.size.toString(36)}` };
    }
  }
  return null;
}

export async function readBranding(): Promise<Branding> {
  const url = async (file: BrandingFile) => {
    const found = await locate(file);
    return found && `/api/branding/${file}?v=${found.version}`;
  };
  const [logoLight, logoDark, icon] = await Promise.all([url("logo-light"), url("logo-dark"), url("icon")]);
  return { name: process.env.CUSTOMER_NAME?.trim() || null, logoLight, logoDark, icon };
}

export async function readBrandingFile(name: string): Promise<{ body: Uint8Array<ArrayBuffer>; type: string } | null> {
  const file = BRANDING_FILES.find((f) => f === name);
  const found = file && (await locate(file));
  if (!found) return null;
  const body = await readFile(found.path).catch(() => null);
  return body && { body: new Uint8Array(body), type: found.type };
}
