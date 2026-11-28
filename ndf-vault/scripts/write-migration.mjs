// Writes worker/migrations/0001_init.sql from the schema in src/server/db.ts, the one description of the tables.
//   node scripts/write-migration.mjs
import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = await build({ entryPoints: [`${root}src/server/db.ts`], bundle: true, write: false, format: "esm", platform: "node" });
const { schemaSql } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
writeFileSync(`${root}worker/migrations/0001_init.sql`, schemaSql());
console.log("worker/migrations/0001_init.sql written");
