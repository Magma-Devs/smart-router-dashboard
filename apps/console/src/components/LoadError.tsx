import { ApiError } from "@/lib/api-client";

/** The api's own sentence when it gave one: it says what to do next. */
export function LoadError({ error }: { error: unknown }) {
  const text = error instanceof ApiError ? error.message : "The console could not be reached. Trying again.";
  return <div className="cn-notice" role="alert">{text}</div>;
}
