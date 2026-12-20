import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigAccessError, prepareConfigAccess } from "../services/config-access.js";

const dirs: string[] = [];
function fixture(dirMode = 0o700) {
  const dir = mkdtempSync(join(tmpdir(), "srdash-config-access-"));
  dirs.push(dir);
  chmodSync(dir, dirMode);
  const file = join(dir, "router.yml");
  writeFileSync(file, "routers: []\n", { mode: 0o600 });
  chmodSync(file, 0o600);
  return { dir, file };
}
afterEach(() => {
  while (dirs.length) {
    const dir = dirs.pop()!;
    chmodSync(dir, 0o700);
    rmSync(dir, { recursive: true, force: true });
  }
});

const mode = (path: string) => statSync(path).mode & 0o7777;
// A group this process may hand a file to: one of its own, another than the
// file's where it has one.
function groupFor(path: string): number {
  const current = statSync(path).gid;
  return process.getgroups!().find((g) => g !== current) ?? process.getgid!();
}

describe("prepareConfigAccess", () => {
  it("hands the file and its directory to the group, 0640 and group-searchable", () => {
    const { dir, file } = fixture();
    const gid = groupFor(file);
    const owner = statSync(file).uid;

    prepareConfigAccess(dir, "router.yml", gid);

    expect(statSync(file).gid).toBe(gid);
    expect(statSync(dir).gid).toBe(gid);
    expect(mode(file)).toBe(0o640);
    expect(mode(dir)).toBe(0o750);
    expect(statSync(file).uid).toBe(owner);
    expect(statSync(dir).uid).toBe(owner);
  });

  it("adds to the directory's permissions and takes none away", () => {
    const { dir, file } = fixture(0o711);
    prepareConfigAccess(dir, "router.yml", groupFor(file));
    expect(mode(dir)).toBe(0o751);
  });

  it("narrows a file that others could read", () => {
    const { dir, file } = fixture();
    chmodSync(file, 0o666);
    prepareConfigAccess(dir, "router.yml", groupFor(file));
    expect(mode(file)).toBe(0o640);
  });

  it.each([
    [
      "a symlink",
      (dir: string, file: string) => symlinkSync(file, join(dir, "link.yml")),
      "link.yml",
    ],
    ["a directory", (dir: string) => mkdirSync(join(dir, "folder.yml")), "folder.yml"],
    ["a missing file", () => undefined, "absent.yml"],
  ] as const)("refuses %s and changes nothing", (_what, arrange, name) => {
    const { dir, file } = fixture();
    arrange(dir, file);
    const before = { dir: statSync(dir), file: statSync(file) };

    expect(() => prepareConfigAccess(dir, name, groupFor(file))).toThrow(ConfigAccessError);

    expect(mode(dir)).toBe(before.dir.mode & 0o7777);
    expect(statSync(dir).gid).toBe(before.dir.gid);
    expect(mode(file)).toBe(0o600);
    expect(statSync(file).gid).toBe(before.file.gid);
  });
});
