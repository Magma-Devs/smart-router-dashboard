import { PRODUCT_NAME } from "@/lib/product";
import { redirect } from "next/navigation";
import { HOME_PATH } from "@/lib/home-path";
import { ForgotForm } from "@/components/auth/forgot-form";
import { fetchBootstrap } from "@/lib/bootstrap";

export const metadata = { title: `Reset password · ${PRODUCT_NAME}` };
export const dynamic = "force-dynamic";

/**
 * Asking for a reset link (AUTH_MODE=enabled only).
 *
 * Reachable in both deployment shapes on purpose, even though only managed can
 * send anything. On-prem the api answers 404 — there is nowhere to send it —
 * and the form says so and points at an administrator. Hiding the page there
 * would leave somebody who followed a bookmark staring at a redirect with no
 * explanation, which is the failure this ticket has hit repeatedly.
 */
export default async function ForgotPasswordPage() {
  if (process.env.AUTH_MODE !== "enabled") redirect(HOME_PATH);
  // The bot check's site key, where the deployment has one.
  const state = await fetchBootstrap();
  return <ForgotForm turnstileSiteKey={state?.turnstileSiteKey ?? null} />;
}
