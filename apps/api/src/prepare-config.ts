import { ConfigAccessError, prepareConfigAccess } from "./services/config-access.js";

// Run as root by the compose `config-prepare` service, with the configuration
// directory mounted at /config. Never print source YAML or a host path.
const filename = process.env.SR_CONFIG_FILENAME ?? "";
const gid = Number(process.env.SR_CONFIG_GID);
if (!/^[A-Za-z0-9._-]+$/.test(filename) || !Number.isInteger(gid) || gid <= 0) {
  console.error(
    "Set SR_CONFIG_FILENAME to a file name and SR_CONFIG_GID to a nonzero numeric group ID.",
  );
  process.exitCode = 2;
} else {
  try {
    prepareConfigAccess("/config", filename, gid);
    console.log("Configuration read access prepared. File owner UID and contents are unchanged.");
  } catch (error) {
    const reason =
      error instanceof ConfigAccessError
        ? error.message
        : `Could not prepare configuration read access (${(error as NodeJS.ErrnoException).code ?? "error"}).`;
    console.error(reason);
    process.exitCode = 1;
  }
}
