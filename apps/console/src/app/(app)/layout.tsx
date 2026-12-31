import { EnrolmentVerdictProvider } from "@/components/auth/two-factor-gate";
import { AuthModeProvider } from "@/components/gateway/auth-mode";
import { readEnrolmentVerdict } from "@/lib/enrolment-verdict";
import { ConsoleShell } from "~/components/ConsoleShell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Read before anything is drawn, so staff who must set up a second factor see
  // that screen first. A customer never must.
  const verdict = await readEnrolmentVerdict();
  return (
    <AuthModeProvider enabled>
      <EnrolmentVerdictProvider verdict={verdict}>
        <ConsoleShell>{children}</ConsoleShell>
      </EnrolmentVerdictProvider>
    </AuthModeProvider>
  );
}
