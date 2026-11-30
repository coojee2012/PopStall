import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, "..");
const source = resolve(projectRoot, ".reader-build/exhibit.bundle.html");
const destination = resolve(projectRoot, "src-tauri/src/server/exhibit.bundle.html");

mkdirSync(dirname(destination), { recursive: true });
copyFileSync(source, destination);
console.log(`copied reader bundle to ${destination}`);
