import { afterEach, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { SignJWT } from "jose";
import { sql } from "drizzle-orm";
import { sessions, users, type Database, type User } from "@sr/db";
import { plans, usageHourly, type Plan } from "@sr/db/console";
import { createConsoleTestDb, enrolledTwoFactor } from "@sr/db/testing";
import type { Role } from "@sr/shared";
import { SESSION_JWT_AUDIENCE, SESSION_JWT_ISSUER } from "../../plugins/auth.js";
import { buildConsoleApps } from "../app.js";
import { readConsoleSettings } from "../config.js";

const SECRET = "test-secret-for-auth-tests-32-chars!";
export const GATE_TOKEN = "test-token-for-the-key-gate-32-chars";
export const ENV = {
  AUTH_MODE: "enabled",
  AUTH_SECRET: SECRET,
  TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  KEY_ENCRYPTION_KEY: Buffer.alloc(32, 2).toString("base64"),
  KEY_GATE_TOKEN: GATE_TOKEN,
  DATABASE_URL: "postgres://sr:x@192.0.2.1:5432/na",
  INTERNAL_AUTH_SECRET: "test-internal-secret-32-characters!",
  PUBLIC_WEB_ORIGIN: "https://console.example.com",
  DEPLOYMENT_MODE: "managed",
};
export const settings = () => readConsoleSettings(ENV as unknown as NodeJS.ProcessEnv);

/** The console over a real database, new for each test. */
export function consoleFixture() {
  const f = {} as { app: FastifyInstance; internal: FastifyInstance; db: Database };
  const saved: Record<string, string | undefined> = {};
  beforeEach(async () => {
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    const { db } = await createConsoleTestDb();
    const built = await buildConsoleApps();
    built.app.db = db;
    Object.assign(f, built, { db });
  });
  afterEach(async () => {
    await f.app.close();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  return f;
}

export async function addPlan(db: Database, over: Partial<typeof plans.$inferInsert> = {}): Promise<Plan> {
  const [plan] = await db
    .insert(plans)
    .values({ slug: "free", name: "Free", requestsPerSecond: 10, requestsPerDay: 1000, signupCredits: 500, isDefault: true, maxApps: 3, ...over })
    .returning();
  return plan!;
}

/** Staff have a second factor; a customer has none, as most will. */
export async function person(db: Database, email: string, role: Role = "read_only"): Promise<User> {
  const [row] = await db
    .insert(users)
    .values({ email, role, ...(role === "read_only" ? {} : enrolledTwoFactor()) })
    .returning();
  return row!;
}

export async function bearer(db: Database, user: User): Promise<string> {
  const [session] = await db
    .insert(sessions)
    .values({ userId: user.id, expiresAt: new Date(Date.now() + 3_600_000), authMethod: "password" })
    .returning();
  return new SignJWT({ sub: user.id, email: user.email, role: user.role, sid: session!.id })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(SESSION_JWT_ISSUER)
    .setAudience(SESSION_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

export type Caller = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) => ReturnType<FastifyInstance["inject"]>;

export async function as(f: { app: FastifyInstance; db: Database }, user: User): Promise<Caller> {
  const token = await bearer(f.db, user);
  return (method, url, payload) =>
    f.app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, payload }) as ReturnType<FastifyInstance["inject"]>;
}

/** Usage as the rollup writes it, `hoursAgo` whole hours before this one. */
export async function addUsage(
  db: Database,
  appId: string,
  hoursAgo: number,
  calls: number,
  over: Partial<typeof usageHourly.$inferInsert> = {},
): Promise<void> {
  const hist = [0, 0, calls, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const hour = new Date(Math.floor(Date.now() / 3_600_000 - hoursAgo) * 3_600_000);
  const values = {
    appId,
    chain: "ETH1",
    hourBucket: hour,
    requestCount: calls,
    callCount: calls,
    successCount: calls,
    latencyMsSum: calls * 40,
    latencyMsMax: 49,
    latencyHist: hist,
    methodBreakdown: { eth_call: calls },
    ...over,
  };
  await db
    .insert(usageHourly)
    .values(values)
    .onConflictDoUpdate({ target: [usageHourly.appId, usageHourly.chain, usageHourly.hourBucket], set: { ...values, updatedAt: sql`now()` } });
}
