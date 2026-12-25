import path from "node:path";
import base from "../.forge/playwright.config.ts";

const project = path.resolve(import.meta.dirname, "../.forge");
export default { ...base, testDir: import.meta.dirname, projects: [{ name: "own", testMatch: "*.spec.ts" }], globalSetup: path.join(project, "tests/support/setup.ts"), outputDir: path.join(project, ".cache/test-results-own") };
