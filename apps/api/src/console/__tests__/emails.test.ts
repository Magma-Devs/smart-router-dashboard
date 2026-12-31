import { afterEach, describe, expect, it } from "vitest";
import {
  renderInvitationEmail,
  renderPasswordChangedEmail,
  renderPasswordResetEmail,
  renderTwoFactorResetEmail,
  sendEmailsAs,
} from "../../services/email-templates.js";

const at = new Date("2026-12-31T10:00:00Z");
const invite = (role: "read_only" | "admin") =>
  renderInvitationEmail({
    to: "dana@example.com",
    inviteUrl: "https://console.example.com/invite/abc",
    expiresInDays: 7,
    invitedBy: { name: "Sam Staff", email: "sam@example.com" },
    role,
  });

afterEach(() => sendEmailsAs("dashboard"));

describe("the console's emails", () => {
  it("name the console, and never a dashboard or an administrator", () => {
    sendEmailsAs("console");
    const all = [
      invite("read_only"),
      renderPasswordResetEmail({ to: "d@example.com", resetUrl: "https://console.example.com/reset/a", expiresInHours: 1 }),
      renderPasswordChangedEmail({ changedAt: at }),
      renderTwoFactorResetEmail({ to: "d@example.com", resetBy: "Sam Staff", at }),
    ];
    for (const mail of all) {
      for (const part of [mail.subject, mail.text, mail.html]) expect(part).not.toMatch(/dashboard|administrator|security team/i);
    }
    for (const mail of [all[0]!, all[2]!, all[3]!]) {
      expect(mail.text).toContain("the Smart Router console");
      expect(mail.html).toContain("the Smart Router console");
    }
  });

  it("tell a colleague their role and a customer none", () => {
    sendEmailsAs("console");
    expect(invite("read_only").text).toContain("Invited by Sam Staff (sam@example.com).");
    expect(invite("admin").text).toContain("Invited by Sam Staff (sam@example.com) as Admin.");
  });

  it("leave a dashboard's as they are", () => {
    expect(invite("read_only").text).toMatch(/the Smart Router dashboard for .+\.\n\nInvited by Sam Staff \(sam@example\.com\) as /);
  });
});
