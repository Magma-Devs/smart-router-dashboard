"use client";

import { ConnectedAccounts } from "@/app/(app)/account/connected-accounts";
import { ChangePasswordCard } from "@/components/account/ChangePasswordCard";
import { SessionsCard } from "@/components/account/SessionsCard";
import { TwoFactorCard } from "@/components/account/TwoFactorCard";
import type { ProviderFlags } from "@/components/auth/oauth-providers";
import { useMe } from "@/hooks/use-me";

export function AccountPage({ providers }: { providers: ProviderFlags }) {
  const { me } = useMe();
  return (
    <div className="gw-page" style={{ maxWidth: 720 }}>
      <h1 style={{ marginBottom: 20 }}>Account</h1>
      <ConnectedAccounts offered={providers} linked={me?.linkedProviders} email={me?.email} />
      <TwoFactorCard />
      <ChangePasswordCard />
      <SessionsCard />
    </div>
  );
}
