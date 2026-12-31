import { oauthProviderFlags } from "@/auth.config";
import { AccountPage } from "~/components/AccountPage";

/** A server component to read which sign-in providers are set up: their
 *  credentials stay in the container and only the booleans reach the browser. */
export default function Account() {
  return <AccountPage providers={oauthProviderFlags} />;
}
