// The page where the user sees and takes decisions. Only this Mac and the owner's devices in the tailnet can open it,
// and only its own page may write.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadOrchestrators, type Orchestrator } from "../../../orchestrators/orchestrator.ts";
import { Courier, secondsLeft } from "../deliver.ts";
import { cardOf, type Decision, DOCUMENT, HTML_ATTACHMENT_RE, joinedTo, Refused, stateOf, Store, t3AttachmentsDir, unheard } from "../store.ts";
import { drawSpots } from "../spots.ts";
import { checkLogin, loginEnds } from "./login.ts";
import { Saver } from "./save.ts";
import { type Tailnet, tailnet } from "./tailnet.ts";
import { themeCss } from "./theme.ts";

export const PORT = Number(process.env.DECISIONS_PORT) || 4390;
const here = import.meta.dir;
const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** Changes when the page's own code changes, so the button can replace an old server. */
export function codeVersion(): string {
  const files = [...fs.readdirSync(here).sort().map((f) => path.join(here, f)), ...["../store.ts", "../deliver.ts", "../spots.ts", "../../../orchestrators/orchestrator.ts", "../../../orchestrators/t3/orchestrator.ts", "../../../orchestrators/t3workflow/orchestrator.ts"].map((f) => path.join(here, f))];
  return hash(files.map((f) => fs.readFileSync(f, "utf8")).join("\0"));
}

const wording = (d: Decision) => hash(JSON.stringify([d.question, d.options, d.html ?? [], d.review?.map((i) => [i.id, i.question, i.recommended, i.html ?? null, i.options.map((o) => [o.id, o.label])])]));

const OFFICE = /\.(docx|xlsx|pptx)$/i;
/** A document an agent attached. It opens in a tab of its own and can neither run scripts nor reach the page. */
export function t3WebUrl(): string {
  if (process.env.T3_WEB_URL) return process.env.T3_WEB_URL;
  try {
    const rt = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".t3/userdata/server-runtime.json"), "utf8"));
    if (typeof rt.origin === "string" && /^https?:\/\//.test(rt.origin)) return rt.origin;
    if (typeof rt.port === "number") return `http://127.0.0.1:${rt.port}`;
  } catch { /* T3 may not be running */ }
  return "http://127.0.0.1:3773";
}

async function document(file: string): Promise<Response> {
  const name = path.basename(file), data = Bun.file(file);
  const headers: Record<string, string> = {
    "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "content-disposition": `${OFFICE.test(name) ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    // Browsers show a PDF with a viewer of their own, which a sandbox would block. It holds no page of ours.
    "content-security-policy": `default-src 'none'; img-src data: 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'${/\.pdf$/i.test(name) ? "" : "; sandbox allow-popups"}`,
  };
  if (/\.md$/i.test(name)) {
    const body = (Bun as unknown as { markdown: { html(text: string): string } }).markdown.html(await data.text());
    const style = "body{font:16px/1.55 -apple-system,system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px 16px 48px;overflow-wrap:anywhere;color-scheme:light dark}table{border-collapse:collapse;display:block;overflow-x:auto}td,th{border:1px solid #8886;padding:4px 8px;text-align:start}pre{overflow-x:auto}img{max-width:100%}";
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${Bun.escapeHTML(name)}</title><style>${style}</style>${body}`, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
  }
  return new Response(data, { headers: { ...headers, "content-type": /\.html?$/i.test(name) ? "text/html; charset=utf-8" : /\.(txt|csv)$/i.test(name) ? "text/plain; charset=utf-8" : data.type } });
}

/** What the user reads when something cannot be saved. */
class Told extends Error {}

export function serve({ store = new Store(), port = PORT, theme = themeCss, runtimes = [] as Orchestrator[], remote = tailnet as () => Promise<Tailnet | null> } = {}) {
  const version = codeVersion();
  const courier = new Courier(store, runtimes);

  /** How far the news about a decision got. */
  const progress = (d: Decision) => (d.applied ? "applied" : !unheard(d) ? "told" : courier.holds.get(d.id) ?? "soon");
  const STEPS = ["applied", "told", "busy", "asking", "unreachable", "nobody", "soon"];
  /** Of a card several agents wait for: how far it got with the one that is furthest behind. */
  const progressOfAll = (d: Decision, all: Decision[]) => [d, ...joinedTo(d.id, all)].map(progress).sort((a, b) => STEPS.indexOf(b) - STEPS.indexOf(a))[0]!;
  const whoAsked = ({ agent, asker }: Decision) => ({ agent, worker: store.threadRole(asker?.address.thread ?? "").work, talk: Boolean(asker && runtimes.some((r) => r.name === asker.runtime && r.link)) });

  const state = () => {
    const { decisions, broken } = store.read(), left = secondsLeft(store, decisions);
    // Whoever joined a card is named on it and has no card of its own here.
    const cards = decisions.filter((d) => stateOf(d) === "open" && cardOf(d, decisions).id === d.id);
    return {
      theme: hash(theme()), broken: broken.length, t3Url: t3WebUrl(),
      notes: true, // it takes notes; a reader that finds nothing here must not offer them
      spots: true, // the same for notes on a spot of a picture
      // Not on the card itself: the Decisions mod refuses to draw a card with a field it doesn't know.
      asked: Object.fromEntries(cards.map((d) => [d.id, { task: d.task, at: d.at ?? d.asked, ...(d.was ? { was: d.was } : {}) }])),
      joined: Object.fromEntries(decisions.filter((d) => stateOf(d) === "open" || (d.answer && stateOf(d) !== "dismissed")).map((d) => [d.id, joinedTo(d.id, decisions).map((x) => ({ id: x.id, ...whoAsked(x), why: x.joins!.why }))]).filter(([, list]) => list!.length)),
      // What became of the answers of the last day, for cards that still stand on the page.
      answered: Object.fromEntries(decisions.filter((d) => stateOf(d) !== "dismissed" && d.answer && Date.now() - Date.parse(d.answer.when) < 864e5).map((d) => [d.id, progressOfAll(d, decisions)])),
      postponed: Object.fromEntries(decisions.filter((d) => stateOf(d) === "later").map((d) => [d.id, d.later!.until])),
      // Until an answer goes to its agent, or to the first of several.
      left: Object.fromEntries(Object.keys(left).map((id) => [id, Math.min(...[id, ...joinedTo(id, decisions).map((d) => d.id)].flatMap((x) => left[x] ?? []))])),
      decisions: cards.map(({ id, agent, question, why, options, recommended, urgent, due, images, files, html, again, thread, step, asker, review }) =>
        ({ id, step, ...whoAsked({ agent, asker } as Decision),
          ...(html?.length ? { html: html.map((h) => ({ ...h })) } : {}),
          review: review?.map((i) => ({ ...i, options: i.options.map((o) => ({ ...o, image: Boolean(o.image) })) })), progress: progress(decisions.find((x) => x.id === id)!), question, why, options: options.map((o) => ({ ...o, image: Boolean(o.image) })), recommended, urgent, due, images: images?.length ?? 0, files: (files ?? []).map((f) => path.basename(f)), changed: again?.changed, thread: thread ?? [], wording: wording({ options, question, review, html } as Decision) })),
    };
  };

  const open = (body: any): Decision => {
    const d = store.read().decisions.find((x) => x.id === body.id);
    if (!d || stateOf(d) !== "open") throw new Told("Bu karar artık beklemiyor. Başka bir yerden cevaplanmış ya da geri çekilmiş olabilir.");
    if (body.wording !== wording(d)) throw new Told("Bu soru az önce değişti. Yeniden okuyup cevapla.");
    return d;
  };
  const writes: Record<string, (body: any) => unknown> = {
    "/api/answer": (b) => {
      const d = store.answer(open(b).id, b.option ?? null, String(b.words ?? ""), "screen", b.picks ?? undefined, b.notes ?? undefined, b.spots ?? undefined);
      drawSpots(store.home, d).catch((error) => console.error(`${d.id}: the spots could not be drawn: ${error.message}`));
    },
    "/api/ask": (b) => store.say(open(b).id, "user", String(b.text ?? "")),
    "/api/later": (b) => store.later(open(b).id, String(b.until ?? "")),
    "/api/dismiss": (b) => { store.dismiss(String(b.id ?? ""), typeof b.why === "string" ? b.why : ""); },
    "/api/undo": (b) => {
      const d = store.get(String(b.id));
      if (!["answered", "later"].includes(stateOf(d)) || (d.answer && joinedTo(d.id, store.read().decisions).some((x) => x.applied))) throw new Told("Geri alınamadı: agent bu kararı uygulamış bile. Ona sohbetten yaz.");
      return store.reopen(d.id);
    },
  };

  const server = Bun.serve({
    port, hostname: "127.0.0.1",
    async fetch(request) {
      const url = new URL(request.url);
      const host = request.headers.get("host");
      const send = (body: string | Bun.BunFile, type: string, status = 200) => new Response(body, {
        status, headers: {
          "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
          "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        },
      });
      const json = (value: unknown, status = 200) => send(JSON.stringify(value), "application/json", status);
      // A foreign name that points to this Mac must not get in (DNS rebinding).
      const local = host === `127.0.0.1:${server.port}` || host === `localhost:${server.port}`;
      if (!local) {
        // Tailscale sets this header itself and drops one that a client sends. Tagged machines and other users don't match.
        const login = request.headers.get("tailscale-user-login"), owner = login ? await remote() : null;
        if (!owner || host !== owner.host || login !== owner.login) return json({ error: "Not allowed" }, 403);
      }
      try {
        if (request.method === "POST") {
          if (request.headers.get("origin") !== `${local ? "http" : "https"}://${host}` || request.headers.get("content-type") !== "application/json") return json({ error: "Not allowed" }, 403);
          const write = Object.hasOwn(writes, url.pathname) && writes[url.pathname];
          if (!write) return json({ error: "Not found" }, 404);
          const body = await request.json();
          store.locked(() => write(body)); // what `open` checked still holds when it is written
          return json(state());
        }
        switch (url.pathname) {
          case "/": return send(Bun.file(path.join(here, "index.html")), "text/html; charset=utf-8");
          case "/screen.css": return send(Bun.file(path.join(here, "screen.css")), "text/css");
          case "/screen.js": return send(Bun.file(path.join(here, "screen.js")), "text/javascript");
          case "/markdown.js": return send(Bun.file(path.join(here, "markdown.js")), "text/javascript");
          case "/icon.png": return send(Bun.file(path.join(here, "icon.png")), "image/png");
          case "/theme.css": return send(theme(), "text/css");
          case "/api/state": return json(state());
          case "/api/hello": return json({ screen: "home-decisions", home: store.home, version, t3Url: t3WebUrl(), pid: process.pid });
        }
        const htmlAny = url.pathname.match(/^\/html-attachment\/([a-z0-9-]+)$/);
        if (htmlAny) {
          const wanted = htmlAny[1] ?? "";
          const used = store.read().decisions.some((d) => [
            ...(d.html ?? []),
            ...(d.options ?? []).map((o) => o.html),
            ...(d.review ?? []).flatMap((i) => [i.html, ...i.options.map((o) => o.html)]),
          ].some((v) => v?.attachmentId === wanted));
          try {
            if (used && HTML_ATTACHMENT_RE.test(wanted)) {
              const dir = fs.realpathSync(t3AttachmentsDir()), real = fs.realpathSync(path.join(dir, `${wanted}.html`));
              if (path.dirname(real) === dir && fs.statSync(real).isFile()) return await document(real);
            }
          } catch { /* missing -> 404 */ }
          return json({ error: "Not found" }, 404);
        }
        const htmlMatch = url.pathname.match(/^\/html-file\/([a-z0-9-]+)\/(\d+)$/);
        if (htmlMatch) {
          const rec = store.read().decisions.find((x) => x.id === htmlMatch[1]), vis = rec?.html?.[Number(htmlMatch[2])];
          try {
            if (vis && HTML_ATTACHMENT_RE.test(vis.attachmentId)) {
              const dir = fs.realpathSync(t3AttachmentsDir()), real = fs.realpathSync(path.join(dir, `${vis.attachmentId}.html`));
              // Only the exact attachment on this card, directly inside T3's attachments folder (no symlink escape).
              if (path.dirname(real) === dir && fs.statSync(real).isFile()) return await document(real);
            }
          } catch { /* missing folder or file -> 404 below */ }
          return json({ error: "Not found" }, 404);
        }
        const attached = url.pathname.match(/^\/file\/([a-z0-9-]+)\/(\d+)$/);
        const file = attached && store.get(attached[1]!).files?.[Number(attached[2])];
        if (file && (DOCUMENT.test(file) || /\.md$/i.test(file)) && fs.existsSync(path.resolve(store.home, file))) return document(path.resolve(store.home, file));
        const thread = url.pathname.match(/^\/thread\/([a-z0-9-]+)$/);
        if (thread) {
          const { asker } = store.get(thread[1]!);
          const link = asker && await runtimes.find((r) => r.name === asker.runtime)?.link?.(asker.address);
          return link ? new Response(null, { status: 302, headers: { location: link, "referrer-policy": "no-referrer", "cache-control": "no-store" } }) : send("Bu sohbet artık açılamıyor.", "text/plain; charset=utf-8", 404);
        }
        const inReview = url.pathname.match(/^\/image\/([a-z0-9-]+)\/item\/([a-z0-9-]+)\/([a-z0-9-]+)$/);
        const picture = inReview && store.get(inReview[1]!).review?.find((i) => i.id === inReview[2])?.options.find((o) => o.id === inReview[3])?.image;
        if (picture && IMAGE.test(picture)) { const file = Bun.file(path.resolve(store.home, picture)); return send(file, file.type); }
        const image = url.pathname.match(/^\/image\/([a-z0-9-]+)\/(?:(\d+)|option\/([a-z0-9-]+))$/);
        const from = image && store.get(image[1]!);
        const name = from && (image[2] ? from.images?.[Number(image[2])] : from.options.find((o) => o.id === image[3])?.image);
        if (name && IMAGE.test(name)) {
          const file = Bun.file(path.resolve(store.home, name));
          return send(file, file.type);
        }
        return json({ error: "Not found" }, 404);
      } catch (error) {
        if (error instanceof Told) return json({ error: error.message }, 409);
        if (!(error instanceof Refused)) console.error(error);
        return json({ error: `Kaydedilemedi: ${(error as Error).message}` }, 409);
      }
    },
  });
  return Object.assign(server, { courier });
}

if (import.meta.main) {
  const log = (text: string) => console.error(`${new Date().toISOString()} ${text}`);
  // It once ended without a trace: say why, and don't end with the terminal that started it.
  process.on("SIGHUP", () => log("SIGHUP ignored"));
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { log(`ended by ${signal}`); process.exit(0); });
  process.on("exit", (code) => log(`exit ${code}`));
  const store = new Store();
  const { courier } = serve({ store, runtimes: await loadOrchestrators(store.home) });
  const saver = new Saver(store, log);
  setInterval(() => saver.round().catch((error) => log(`saving failed: ${error.message}`)), 1000);
  const login = async () => { try { checkLogin(store, await loginEnds()); } catch (error) { log(`login not checked: ${(error as Error).message}`); } };
  login();
  setInterval(login, 30 * 60_000);
  setInterval(() => courier.round().catch((error) => log(`delivery failed: ${error.message}`)), 5000);
  log(`started, pid ${process.pid}`);
}
