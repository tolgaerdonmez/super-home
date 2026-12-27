import path from "node:path";
import base from "../.forge/playwright.config.ts";

// Full-access decisions places render T3 Code's own HtmlRenderFrame and other on-demand T3 modules.
// Build the test page with every module the mod's script asks for (cached by t3-forge's pageFor fingerprint).
import fs from "node:fs";
const project = path.resolve(import.meta.dirname, "../.forge");
if (fs.existsSync(path.join(project, "cli/pages.ts"))) {
  const { pageFor } = await import(path.join(project, "cli/pages.ts"));
  const { compile } = await import(path.join(project, "hub/full.ts"));
  const { sortExtras } = await import(path.join(project, "seams/t3-modules.ts"));
  const { checkoutOf } = await import(path.join(project, "cli/upstream.ts"));
  const { commit } = JSON.parse(fs.readFileSync(path.join(project, "upstream.json"), "utf8"));
  const checkout = checkoutOf(commit), modFolder = path.resolve(import.meta.dirname, "../../../orchestrators/t3/mods/decisions");
  const compiled = await compile(modFolder, "main.tsx", path.join(checkout, "apps/web"));
  const extras = sortExtras(fs.realpathSync(checkout), { modules: Object.keys(compiled.needs), wraps: [] }).extras;
  process.env.CHECK_OURS = await pageFor(commit, { extras });
}

export default { ...base, testDir: import.meta.dirname, projects: [{ name: "own", testMatch: "*.spec.ts" }], globalSetup: path.join(project, "tests/support/setup.ts"), outputDir: path.join(project, ".cache/test-results-own") };
