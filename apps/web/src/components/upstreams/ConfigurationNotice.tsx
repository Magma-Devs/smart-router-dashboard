"use client";

import type { RouterConfigurationState } from "@sr/shared";

/** Why the page has no topology to draw: the api's own reading of the mounted
 *  config, or `request-error` when the api did not answer. */
export type ConfigurationProblem =
  Exclude<RouterConfigurationState["status"], "ready" | "empty"> | "request-error";

const notices: Record<ConfigurationProblem, { title: string; message: string }> = {
  missing: {
    title: "Router configuration is missing",
    message:
      "The dashboard cannot find the router configuration. Connect the same configuration your router uses, then try again.",
  },
  unreadable: {
    title: "Router configuration is not readable",
    message:
      "The dashboard does not have permission to read the router configuration. Your router may still be serving requests. Grant the dashboard read access, then try again.",
  },
  invalid: {
    title: "Router configuration is invalid",
    message:
      "The configuration must be a valid YAML file containing router or Helm values. Correct the file, then try again.",
  },
  unsupported: {
    title: "Router configuration format is unsupported",
    message:
      "The dashboard supports Smart Router configuration and Helm values. Connect a configuration in one of these formats, then try again.",
  },
  error: {
    title: "Unable to read router configuration",
    message:
      "The dashboard could not load the configured chains and providers. Check the configuration connection, then try again.",
  },
  "request-error": {
    title: "Unable to load router configuration",
    message:
      "The dashboard could not retrieve the configuration from its API. Check the connection, then try again.",
  },
};

export function ConfigurationNotice({
  status,
  onRetry,
  busy,
}: {
  status: ConfigurationProblem;
  onRetry: () => void;
  busy: boolean;
}) {
  const notice = notices[status];
  return (
    <div className="gw-empty" role="alert">
      <h2>{notice.title}</h2>
      <p>{notice.message}</p>
      <button data-track="upstreams.config_retry" type="button" className="gw-btn gw-btn--ghost" onClick={onRetry} disabled={busy}>
        {busy ? "Checking configuration…" : "Try again"}
      </button>
    </div>
  );
}
