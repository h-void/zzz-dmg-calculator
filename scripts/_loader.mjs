/**
 * Shared headless Node.js >= 22.6 TypeScript module loader for research scripts and test suites.
 *
 * Registers an idempotent `node:module` resolve hook that maps extensionless relative
 * imports (`./foo`, `../types`) to `./foo.ts` or `../types/index.ts` so `src/` TS modules
 * can be imported directly under Node's native TypeScript type-stripping without a build step.
 */

import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, "..");

const LOADER_GUARD = Symbol.for("zzz.dmg.calculator.tsLoaderRegistered");

const LOADER_HOOK_SOURCE = `
  import fs from "node:fs";
  import path from "node:path";
  import { fileURLToPath, pathToFileURL } from "node:url";

  export async function resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL &&
      context.parentURL.startsWith("file:")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      for (const candidate of [specifier + ".ts", path.join(specifier, "index.ts")]) {
        const resolved = path.resolve(parentDir, candidate);
        if (fs.existsSync(resolved)) {
          return nextResolve(pathToFileURL(resolved).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  }
`;

/**
 * Idempotently registers the extensionless `.ts` loader hook in the current Node process.
 */
export function registerTsLoader() {
  if (globalThis[LOADER_GUARD]) return;
  register("data:text/javascript," + encodeURIComponent(LOADER_HOOK_SOURCE));
  globalThis[LOADER_GUARD] = true;
}

/**
 * Resolves and dynamically imports a TypeScript or JavaScript module relative to `REPO_ROOT`.
 * @param {string} relPath - Path relative to repository root (e.g. "src/engine/simulator.ts")
 */
export async function importRepoModule(relPath) {
  registerTsLoader();
  const absPath = path.resolve(REPO_ROOT, relPath);
  return import(pathToFileURL(absPath).href);
}
