/** The superagents' page on a phone: T3 Code's own page at an address of the user's own, as on the iPhone, with threads in any state. */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { devices } from "../.forge/node_modules/@playwright/test/index.mjs";
import { type Between, startBetween } from "../.forge/tests/support/between.ts";
import { type Desk, T3Page, test as base, world } from "../.forge/tests/support/desk.ts";
import type { ThreadName } from "../.forge/tests/support/t3.ts";

export const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods");
const { defaultBrowserType: _engine, ...iphone } = devices["iPhone 14"]!;
export type Status = "working" | "waiting-for-you" | "failed" | "idle";
export interface Member { readonly title?: string; readonly status?: Status; readonly project?: string; readonly section?: string; readonly projectFolder?: string }
export interface Agent extends Member { readonly thread: ThreadName; /** Threads there really are, or any number of others. */ readonly workers?: Readonly<Record<string, Member>>; readonly decisions?: readonly string[] }
const freePort = () => new Promise<number>((resolve) => { const probe = net.createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address() as net.AddressInfo; probe.close(() => resolve(port)); }); });

/** The superagents of this check. `change` writes them anew, as their threads and decisions would. */
export class Crew {
  readonly root: string;
  readonly #desk: Desk;
  agents: Record<string, Agent> = {};
  #sent: Record<string, unknown>[] = [];
  constructor(desk: Desk) { this.#desk = desk; this.root = path.join(desk.home, "home-copy"); fs.mkdirSync(path.join(this.root, "agents"), { recursive: true }); }
  #id = (name: string) => (world().threads as Record<string, string>)[name] ?? name;
  /** What T3 Code tells about the threads, with the states of this check. */
  threads(real: Record<string, unknown>[]) {
    this.#sent = real;
    const known = new Map<string, Member>(), extra: Record<string, unknown>[] = [];
    for (const { thread, workers = {}, ...own } of Object.values(this.agents)) for (const [name, member] of [[thread, own], ...Object.entries(workers)] as [string, Member][]) {
      const id = this.#id(name), { title, status = "idle", project, section = "active", projectFolder } = member, given = { status, section, ...(title ? { title } : {}), ...(project ? { project } : {}), ...(projectFolder ? { projectFolder } : {}) };
      known.set(id, given);
      if (!real.some((one) => one.threadId === id)) extra.push({ ...real[0], id: `e:${id}`, threadId: id, title: id, ...given });
    }
    return [...real.map((one) => ({ ...one, ...known.get(one.threadId as string) })), ...extra];
  }
  /** `isTold`: the server part hears of it at once, as when T3 Code's page says so. */
  async change(agents: Record<string, Agent>, isTold = true) {
    for (const name of Object.keys(this.agents)) if (!agents[name]) fs.rmSync(path.join(this.root, "agents", name), { recursive: true, force: true });
    this.agents = agents;
    for (const [name, { thread, workers = {}, decisions = [] }] of Object.entries(agents)) {
      const folder = path.join(this.root, "agents", name, "decisions");
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(this.root, "agents", name, "role.md"), "x");
      for (const file of fs.readdirSync(folder)) if (!decisions.some((question) => `${slug(question)}.json` === file)) fs.rmSync(path.join(folder, file));
      for (const question of decisions) { const file = path.join(folder, `${slug(question)}.json`); if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ id: slug(question), agent: name, task: "x", question, why: "Because.", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], recommended: "yes", asked: "2030-01-01" })); }
      fs.writeFileSync(path.join(this.root, "agents", name, "threads.json"), JSON.stringify({ active: { id: `t3:${this.#id(thread)}` }, workers: Object.fromEntries(Object.keys(workers).map((id) => [this.#id(id), {}])) }));
    }
    if (isTold && this.#sent.length > 0) await this.#desk.ask("/threads", { method: "POST", body: JSON.stringify(this.threads(this.#sent)) });
  }
}
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
export const LOOKS = { main: "and:orange", "beta-team": "star:yellow", jobs: "ask:green", "study": "hash:blue" };
/** Four as he has them, one in each state. */
export const FOUR: Record<string, Agent> = {
  main: { thread: "alpha", title: "Main", status: "working", workers: { alpha1: { title: "Phone page for the superagents", status: "working", project: "t3-forge" }, alpha2: { title: "Panels in the chat", status: "idle", project: "garden" }, alpha3: { title: "Words for the settings", status: "waiting-for-you", project: "home" } }, decisions: ["Which look for the button?", "Send the mail to the landlord today?", "Merge the new panel?", "Keep the old address for a week?"] },
  "study": { thread: "beta", title: "Study Helper", status: "idle", workers: { beta1: { title: "Read the lecture notes", status: "working", project: "study" }, beta2: { title: "Exercise sheet 7", status: "working", project: "study" } } },
  "beta-team": { thread: "login", title: "Beta team", status: "working" },
  jobs: { thread: "libraries", title: "Jobs", status: "idle" },
};

export const test = base.extend<{ crew: Crew; agents: Record<string, Agent>; phone: { between: Between; t3: T3Page; open: () => Promise<void> } }>({
  agents: [FOUR, { option: true }],
  mods: [[], { option: true }],
  crew: async ({ desk, agents, page }, use) => {
    const crew = new Crew(desk);
    desk.data("superagents", "settings.json", { home: crew.root });
    desk.data("superagents", "figures.json", { looks: LOOKS });
    fs.cpSync(path.join(OWN, "superagents"), path.join(desk.own, "superagents"), { recursive: true });
    await crew.change(agents, false);
    // The page tells the hub about its threads; here they get the states of this check on the way.
    await page.route(/\/threads$/, async (route) => (route.request().method() === "POST" ? route.continue({ postData: JSON.stringify(crew.threads(route.request().postDataJSON())) }) : route.fallback()));
    await use(crew);
  },
  phone: async ({ desk, crew: _crew, page }, use) => {
    const between = await startBetween(), port = await freePort(), t3 = new T3Page(page, between.url);
    fs.cpSync(world().ours, path.join(desk.home, "page"), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
    between.to(port);
    await desk.startHub([], 0, { port, address: between.url, t3: `http://127.0.0.1:${world().port}` });
    const open = async () => {
      await page.goto(t3.address("card"));
      // From the version with a start page on, its button stands in the bar.
      const button = page.locator("[data-mod-start=superagents]");
      if (fs.readFileSync(path.join(OWN, "superagents/mod.json"), "utf8").includes('"start"')) await button.tap();
      else { await page.getByRole("button", { name: /sidebar/i }).first().tap(); await t3.entry("superagents").tap(); }
      await t3.frame("page", "superagents").locator(".one, .empty").first().waitFor();
    };
    await use({ between, t3, open });
    await between.close();
  },
});
/** The room Safari leaves on an iPhone 14: with its bars, and lying on its side. */
export const UPRIGHT = { width: 390, height: 664 }, SIDEWAYS = { width: 750, height: 342 };
export const phone = { ...iphone, ...(process.env.CHECK_PHONE === "webkit" ? { browserName: "webkit" as const } : {}), viewport: UPRIGHT, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, surface: "browser" as const };
