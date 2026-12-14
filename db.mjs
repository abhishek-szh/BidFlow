import { randomBytes } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const passwordPath = fileURLToPath(new URL(".db-password", import.meta.url));
const databaseDir = fileURLToPath(new URL("data", import.meta.url));
const initialized = fs.existsSync(new URL("data/PG_VERSION", import.meta.url));
if (!fs.existsSync(passwordPath) && !initialized)
  fs.writeFileSync(passwordPath, randomBytes(32).toString("hex"), {
    mode: 0o600,
    flag: "wx",
  });
const pg = new EmbeddedPostgres({
  databaseDir,
  user: "postgres",
  password: fs.readFileSync(passwordPath, "utf8").trim(),
  port: 55449,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", "127.0.0.1"],
});
if (!initialized) await pg.initialise();
await pg.start();
console.log("BidFlow database ready");
async function shutdown() {
  await pg.stop();
  process.exit();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
setInterval(() => {}, 60000);
