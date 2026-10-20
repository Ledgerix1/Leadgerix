import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { localEnvPath } from "./localDbConfig.js";

const examplePath = fileURLToPath(new URL("../../database/local/.env.example", import.meta.url));
const example = await readFile(examplePath, "utf8");
const ownerPassword = randomBytes(32).toString("hex");
const runtimePassword = randomBytes(32).toString("hex");
const configured = example
  .replaceAll("replace-with-generated-local-password", ownerPassword)
  .replaceAll("replace-with-another-generated-local-password", runtimePassword);

await mkdir(dirname(localEnvPath), { recursive: true });
try {
  await writeFile(localEnvPath, configured, { encoding: "utf8", flag: "wx", mode: 0o600 });
} catch (error) {
  if (error?.code === "EEXIST") {
    console.error("database/local/.env.local already exists; it was left unchanged.");
  } else {
    console.error("Unable to write the ignored local database environment file.");
  }
  process.exitCode = 1;
}

if (!process.exitCode) console.log("Created database/local/.env.local with random local-only passwords (mode 0600).");
