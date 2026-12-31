import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "@sr/db";
import { apps, customers, type App } from "@sr/db/console";
import type { SealingKey } from "./config.js";
import { ConsoleError, notFound } from "./errors.js";
import { hashApiKey, newApiKey, openApiKey, sealApiKey } from "./keys.js";

/** An app as its owner's page draws it. The key is read on its own route. */
export interface PublicApp {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  keyReplacedAt: string | null;
  blocked: boolean;
}

export function toPublicApp(app: App): PublicApp {
  return {
    id: app.id,
    name: app.name,
    description: app.description,
    createdAt: app.createdAt.toISOString(),
    keyReplacedAt: app.keyReplacedAt?.toISOString() ?? null,
    blocked: app.blockedAt !== null,
  };
}

/** Every read and change below names the owner in its `where`, so an app of
 *  somebody else is not there rather than forbidden. */
const owned = (userId: string, appId: string) =>
  and(eq(apps.id, appId), eq(apps.userId, userId), isNull(apps.deletedAt));

export async function listApps(db: Database, userId: string): Promise<App[]> {
  return db
    .select()
    .from(apps)
    .where(and(eq(apps.userId, userId), isNull(apps.deletedAt)))
    .orderBy(asc(apps.createdAt), asc(apps.id));
}

async function nameTaken(db: Database, userId: string, name: string, except?: string): Promise<boolean> {
  const rows = await db
    .select({ id: apps.id })
    .from(apps)
    .where(and(eq(apps.userId, userId), isNull(apps.deletedAt), sql`lower(${apps.name}) = lower(${name})`));
  return rows.some((r) => r.id !== except);
}

const NAME_TAKEN = () => new ConsoleError(409, "NAME_TAKEN", "You already have an app with this name.");

export async function createApp(
  db: Database,
  keys: SealingKey[],
  input: { userId: string; name: string; description?: string | null; maxApps: number },
): Promise<App> {
  return db.transaction(async (tx) => {
    // The customer's row is held for the count and the insert, so two creates
    // at once cannot both be the last one allowed.
    await tx.select({ id: customers.userId }).from(customers).where(eq(customers.userId, input.userId)).for("update");
    const existing = await listApps(tx, input.userId);
    if (existing.length >= input.maxApps) {
      throw new ConsoleError(409, "APP_LIMIT", `Your plan allows ${input.maxApps} apps. Delete one to make another.`);
    }
    if (await nameTaken(tx, input.userId, input.name)) throw NAME_TAKEN();
    const id = randomUUID();
    const key = newApiKey();
    const [app] = await tx
      .insert(apps)
      .values({
        id,
        userId: input.userId,
        name: input.name,
        description: input.description ?? null,
        keySealed: sealApiKey(keys, id, key),
        keyHash: hashApiKey(key),
      })
      .returning();
    return app!;
  });
}

export async function renameApp(
  db: Database,
  userId: string,
  appId: string,
  change: { name?: string; description?: string | null },
): Promise<App> {
  return db.transaction(async (tx) => {
    await tx.select({ id: customers.userId }).from(customers).where(eq(customers.userId, userId)).for("update");
    if (change.name !== undefined && (await nameTaken(tx, userId, change.name, appId))) throw NAME_TAKEN();
    const [app] = await tx.update(apps).set(change).where(owned(userId, appId)).returning();
    if (!app) throw notFound("app");
    return app;
  });
}

export async function readKey(db: Database, keys: SealingKey[], userId: string, appId: string): Promise<string> {
  const [app] = await db.select().from(apps).where(owned(userId, appId));
  if (!app) throw notFound("app");
  const key = openApiKey(keys, app.id, app.keySealed);
  if (!key) {
    throw new ConsoleError(500, "KEY_UNREADABLE", "This key can't be shown. It still works; replace it to get one you can read.");
  }
  return key;
}

/** A new key for the same app. The old one stops at the key gate's next read
 *  of the list, and the app keeps its usage. */
export async function replaceKey(db: Database, keys: SealingKey[], userId: string, appId: string): Promise<string> {
  const key = newApiKey();
  const [app] = await db
    .update(apps)
    .set({ keySealed: sealApiKey(keys, appId, key), keyHash: hashApiKey(key), keyReplacedAt: new Date() })
    .where(owned(userId, appId))
    .returning({ id: apps.id });
  if (!app) throw notFound("app");
  return key;
}

export async function deleteApp(db: Database, userId: string, appId: string): Promise<void> {
  const [app] = await db
    .update(apps)
    .set({ deletedAt: new Date() })
    .where(owned(userId, appId))
    .returning({ id: apps.id });
  if (!app) throw notFound("app");
}

/** Staff stop one app, or let it go on. */
export async function blockApp(db: Database, appId: string, blocked: boolean, reason: string | null): Promise<App> {
  const [app] = await db
    .update(apps)
    .set({ blockedAt: blocked ? new Date() : null, blockedReason: blocked ? reason : null })
    .where(and(eq(apps.id, appId), isNull(apps.deletedAt)))
    .returning();
  if (!app) throw notFound("app");
  return app;
}
