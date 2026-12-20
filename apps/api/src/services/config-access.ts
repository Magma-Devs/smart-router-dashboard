import { chmodSync, chownSync, lstatSync, statSync } from "node:fs";
import { join } from "node:path";

/** A refusal whose message is safe to print: it names no path and no content. */
export class ConfigAccessError extends Error {}

/**
 * Gives the group `gid` read access to one configuration file and the
 * directory that holds it: both join the group, the directory gains group
 * read and search, and the file becomes 0640. Owners and contents stay as
 * they are. A symlink, a directory or a missing file is refused before
 * anything changes.
 */
export function prepareConfigAccess(dir: string, filename: string, gid: number): void {
  const file = join(dir, filename);
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry?.isFile()) {
    throw new ConfigAccessError("Expected a regular configuration file (not a symlink).");
  }
  const folder = statSync(dir);
  chownSync(dir, folder.uid, gid);
  chownSync(file, entry.uid, gid);
  chmodSync(dir, (folder.mode & 0o7777) | 0o050);
  chmodSync(file, 0o640);
}
