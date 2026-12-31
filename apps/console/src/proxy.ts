import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

/** The console always has accounts: every page but the sign-in ones needs a
 *  session, by the same rule as the dashboard's (`authorized` in auth.config). */
const { auth } = NextAuth(authConfig);
export default auth;

// Next reads this at build time, so it is written out and not shared.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/auth).*)"],
};
