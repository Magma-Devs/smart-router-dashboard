import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRANDING_MAX_BYTES, readBranding, readBrandingFile } from "../branding";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "branding-"));
  vi.stubEnv("BRANDING_DIR", dir);
  vi.stubEnv("CUSTOMER_NAME", "");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true });
});

describe("branding", () => {
  it("is empty with no name and no files", async () => {
    expect(await readBranding()).toEqual({ name: null, logoLight: null, logoDark: null, icon: null });
  });

  it("lists the name and the files there are", async () => {
    vi.stubEnv("CUSTOMER_NAME", " Example Co ");
    await writeFile(join(dir, "logo-light.svg"), "<svg/>");
    await writeFile(join(dir, "icon.png"), "png");
    const b = await readBranding();
    expect(b.name).toBe("Example Co");
    expect(b.logoLight).toMatch(/^\/api\/branding\/logo-light\?v=/);
    expect(b.icon).toMatch(/^\/api\/branding\/icon\?v=/);
    expect(b.logoDark).toBeNull();
    expect((await readBrandingFile("logo-light"))?.type).toBe("image/svg+xml");
    expect((await readBrandingFile("icon"))?.type).toBe("image/png");
  });

  it("serves only the three names", async () => {
    await writeFile(join(dir, "secret.svg"), "<svg/>");
    for (const name of ["secret", "../icon", "logo-light.svg", ""]) expect(await readBrandingFile(name)).toBeNull();
  });

  it("leaves out an empty or oversized file", async () => {
    await writeFile(join(dir, "icon.png"), "");
    await writeFile(join(dir, "logo-dark.png"), Buffer.alloc(BRANDING_MAX_BYTES + 1));
    expect(await readBranding()).toMatchObject({ icon: null, logoDark: null });
  });
});
