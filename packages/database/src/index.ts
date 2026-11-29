/**
 * SENT v2 — database package (Kinetiq Elysium 99901).
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export * from "./client.ts";
export * from "./repository.ts";
export * from "./jobs.ts";
export * from "./notify.ts";

export interface Migration {
  readonly name: string;
  readonly sql: string;
}

export function loadMigrations(dir = join(import.meta.dirname, "..", "migrations")): Migration[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}
