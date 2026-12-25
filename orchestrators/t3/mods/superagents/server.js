// Which thread is a superagent and which are its workers: agents/*/threads.json in the configured home folder (read-only).
// Optional: reads agents/*/decisions/*.json when enabled ("auto" | true | false).
// Saves UI preferences and setup config in dataDir (settings.json, rows.json, figures.json, order.json).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanFigures, withNew } from "./figures.js";
import { clean } from "./layout.js";
import { logoOf } from "./logos.js";

const REPO_URL = "https://github.com/tolgaerdonmez/super-home";
const DECISIONS_MODES = ["auto", true, false];
const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const write = (file, value) => {
  fs.writeFileSync(`${file}.new`, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(`${file}.new`, file);
};
const expandHome = (raw, baseDir) => {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  const expanded = trimmed === "~" ? os.homedir() : trimmed.startsWith("~/") ? path.join(os.homedir(), trimmed.slice(2)) : trimmed;
  return path.resolve(baseDir, expanded);
};
const isDir = (dir) => { try { return Boolean(dir) && fs.statSync(dir).isDirectory(); } catch { return false; } };
const hasFile = (file) => { try { return Boolean(file) && fs.statSync(file).isFile(); } catch { return false; } };
const cleanMode = (value) => (DECISIONS_MODES.includes(value) ? value : "auto");

export default ({ dataDir, send, watch, threads, status }) => {
  const settingsFile = path.join(dataDir, "settings.json");
  const rows = path.join(dataDir, "rows.json");
  const figures = path.join(dataDir, "figures.json");
  const order = path.join(dataDir, "order.json");

  let settings = {};
  let homeDir = null;
  let agentsDir = null;
  let agentsWatcher = null;
  let agentsTimer = null;
  let all = null;
  let names = [];
  let leads = [];
  let working = new Set();
  let lastSetup = "";
  let lastTeams = "";
  let lastRows = "";
  let lastFigures = "";
  let lastOrder = "";
  let lastBusy = "";
  let lastCrew = "";
  let lastAsked = "";
  let decisionsInterval = null;
  const records = new Map();

  const readConfig = () => {
    const raw = read(settingsFile) ?? {};
    const resolved = expandHome(raw.home, dataDir);
    const hasAgents = Boolean(resolved && isDir(path.join(resolved, "agents")));
    const hasMarker = Boolean(resolved && hasFile(path.join(resolved, ".superhome.json")));
    const decisionsMode = cleanMode(raw.decisions);
    const autoGroupByParent = raw.autoGroupByParent !== false;
    const onboarded = raw.onboarded === true;
    const needsSetup = !hasAgents;
    let decisionsActive = false;
    if (!needsSetup) {
      if (decisionsMode === true) decisionsActive = true;
      else if (decisionsMode === "auto") {
        const hasTool = isDir(path.join(resolved, "tools", "decisions"));
        let hasInbox = false;
        try {
          hasInbox = fs.readdirSync(path.join(resolved, "agents")).some((name) => isDir(path.join(resolved, "agents", name, "decisions")));
        } catch { /* ignore */ }
        decisionsActive = hasTool || hasInbox;
      }
    }
    return {
      raw,
      homeDir: resolved,
      agentsDir: hasAgents ? path.join(resolved, "agents") : null,
      setup: {
        needsSetup,
        home: resolved,
        rawHome: typeof raw.home === "string" ? raw.home : "",
        hasAgents,
        hasMarker,
        decisionsMode,
        decisionsActive,
        autoGroupByParent,
        onboarded,
        repoUrl: REPO_URL,
      },
    };
  };

  /** Someone new gets a figure, and it is written down: it must not change when others come, go or choose. A file somebody broke by hand is left as it is. */
  const showFigures = () => {
    const raw = read(figures), kept = cleanFigures(raw), next = { ...kept, looks: withNew(kept.looks, names) }, text = JSON.stringify(next);
    if (names.some((name) => kept.looks[name] === undefined) && (raw !== null || !fs.existsSync(figures))) write(figures, next);
    if (text !== lastFigures) send("figures", next);
    lastFigures = text;
  };

  const team = (name) => {
    if (!agentsDir) return [];
    const { active, workers = {}, settled = {} } = read(path.join(agentsDir, name, "threads.json")) ?? {};
    // One file somebody broke by hand must not take the others away.
    return typeof active?.id === "string" && active.id.startsWith("t3:")
      ? [{ name, lead: active.id.slice(3), workers: Object.keys({ ...workers, ...settled }) }]
      : [];
  };

  /** Merge workers listed in threads.json with optional T3 `parent` fallback. */
  const effectiveTeams = () => {
    if (!settings.autoGroupByParent || !all) return leads;
    const headSet = new Set(leads.map((t) => t.lead));
    const leadIdByThread = new Map();
    for (const thread of all) {
      if (headSet.has(thread.threadId)) leadIdByThread.set(thread.threadId, new Set([thread.id, thread.threadId]));
    }
    return leads.map((t) => {
      const parentIds = leadIdByThread.get(t.lead);
      if (!parentIds) return t;
      const merged = new Set(t.workers);
      for (const thread of all) {
        if (thread.parent && parentIds.has(thread.parent) && !headSet.has(thread.threadId)) merged.add(thread.threadId);
      }
      return { ...t, workers: [...merged] };
    });
  };

  const sendTeams = () => {
    const next = effectiveTeams();
    const text = JSON.stringify(next);
    if (text !== lastTeams) send("teams", next);
    lastTeams = text;
    return next;
  };

  /** For the chat's figure: whose workers work. */
  const showBusy = (currentTeams = effectiveTeams()) => {
    const next = currentTeams.filter((t) => t.workers.some((id) => working.has(id))).map((t) => t.lead);
    const text = JSON.stringify(next);
    if (text !== lastBusy) send("busy", next);
    lastBusy = text;
  };

  // For the page: every superagent with an open thread, its workers and (when decisions is active) what they ask the user.
  const NEEDS = ["waiting-for-you", "failed", "working", "idle"];
  const byNeed = (a, b) => NEEDS.indexOf(a.status) - NEEDS.indexOf(b.status) || String(b.activeAt ?? "").localeCompare(String(a.activeAt ?? ""));
  const showCrew = (currentTeams = effectiveTeams()) => {
    if (all === null) return;
    const byId = new Map(all.map((thread) => [thread.threadId, thread]));
    const heads = new Set(currentTeams.map((t) => t.lead));
    const taken = new Set(heads);
    const short = ({ environmentId, threadId, title, status, project, projectIcon }) => ({ environmentId, threadId, title, status, project, icon: projectIcon ?? null });
    // The same workers as in the thread list: none that is settled or put off.
    const isThere = (thread) => thread && !["settled", "snoozed"].includes(thread.section) && !taken.has(thread.threadId) && taken.add(thread.threadId);
    const crew = currentTeams.flatMap((t) => {
      const lead = byId.get(t.lead);
      return lead ? [{ name: t.name, lead: short(lead), workers: t.workers.map((id) => byId.get(id)).filter(isThere).sort(byNeed).map(short) }] : [];
    });
    const text = JSON.stringify(crew);
    if (text !== lastCrew) send("crew", crew);
    lastCrew = text;
  };

  /** Open decisions for each superagent, only when decisions support is active. */
  const onlyText = (value) => (typeof value === "string" ? value : null);
  const showAsked = () => {
    const asked = {};
    if (settings.decisionsActive && agentsDir) {
      const now = new Date();
      const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
      for (const { name } of leads) {
        const folder = path.join(agentsDir, name, "decisions");
        let files = [];
        try { files = fs.readdirSync(folder).filter((file) => file.endsWith(".json")); } catch { /* none yet */ }
        const open = files.flatMap((file) => {
          const at = path.join(folder, file);
          let changed;
          try { changed = fs.statSync(at).mtimeMs; } catch { return []; }
          if (records.get(at)?.changed !== changed) records.set(at, { changed, record: read(at) });
          const { record } = records.get(at);
          if (typeof record?.question !== "string" || record.answer || record.applied || record.withdrawn || record.later?.until > today) return [];
          return [{ id: file.slice(0, -5), question: record.question, urgent: record.urgent === true, due: onlyText(record.due), asked: onlyText(record.asked) ?? "" }];
        });
        open.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.due ?? "9").localeCompare(b.due ?? "9") || a.asked.localeCompare(b.asked));
        if (open.length > 0) asked[name] = open.map(({ id, question, urgent }) => ({ id, question, urgent }));
      }
    }
    const text = JSON.stringify(asked);
    if (text !== lastAsked) {
      send("asked", asked);
      const count = settings.decisionsActive ? Object.values(asked).reduce((sum, list) => sum + list.length, 0) : 0;
      status?.(count > 0 ? { count } : {});
    }
    lastAsked = text;
  };

  const syncDecisionsTimer = () => {
    if (settings.decisionsActive && !decisionsInterval) {
      decisionsInterval = setInterval(showAsked, 60_000);
      decisionsInterval.unref?.();
    } else if (!settings.decisionsActive && decisionsInterval) {
      clearInterval(decisionsInterval);
      decisionsInterval = null;
    }
  };

  const scanAgents = () => {
    if (!agentsDir || !isDir(agentsDir)) {
      names = [];
      leads = [];
      showFigures();
      const merged = sendTeams();
      showBusy(merged);
      showCrew(merged);
      showAsked();
      return;
    }
    let dirs = [];
    try { dirs = fs.readdirSync(agentsDir).sort(); } catch { dirs = []; }
    leads = dirs.flatMap(team);
    names = leads.map((t) => t.name);
    showFigures();
    const merged = sendTeams();
    showBusy(merged);
    showCrew(merged);
    showAsked();
  };

  const rebindAgentsWatcher = (nextAgentsDir) => {
    if (agentsWatcher && agentsDir === nextAgentsDir) return;
    if (agentsWatcher) { agentsWatcher.close(); agentsWatcher = null; }
    clearTimeout(agentsTimer);
    agentsDir = nextAgentsDir;
    if (!agentsDir || !isDir(agentsDir)) return;
    try {
      agentsWatcher = fs.watch(agentsDir, { recursive: true }, () => {
        clearTimeout(agentsTimer);
        agentsTimer = setTimeout(scanAgents, 60);
      });
    } catch {
      try {
        agentsWatcher = fs.watch(agentsDir, () => {
          clearTimeout(agentsTimer);
          agentsTimer = setTimeout(scanAgents, 60);
        });
      } catch { /* unreadable */ }
    }
  };

  const applyConfig = () => {
    const info = readConfig();
    homeDir = info.homeDir;
    settings = info.setup;
    const text = JSON.stringify(settings);
    if (text !== lastSetup) send("setup", settings);
    lastSetup = text;
    rebindAgentsWatcher(info.agentsDir);
    syncDecisionsTimer();
    scanAgents();
  };

  threads?.((list) => {
    all = list;
    working = new Set(list.filter((thread) => thread.status === "working").map((thread) => thread.threadId));
    const merged = sendTeams();
    showCrew(merged);
    showBusy(merged);
  });

  const show = () => { const next = clean(read(rows)), text = JSON.stringify(next); if (text !== lastRows) send("rows", next); lastRows = text; };
  const cleanOrder = (raw) => [...new Set((Array.isArray(raw) ? raw : []).filter((name) => typeof name === "string"))].slice(0, 500);
  const showOrder = () => { const next = cleanOrder(read(order)), text = JSON.stringify(next); if (text !== lastOrder) send("order", next); lastOrder = text; };

  watch(dataDir, () => {
    applyConfig();
    show();
    showFigures();
    showOrder();
  });

  return {
    /** The logo of a thread's project as an address for a picture, or null. */
    logo({ threadId }) { return logoOf(all?.find((thread) => thread.threadId === threadId)?.projectFolder); },
    /** Nothing: back to how it was made. */
    rows(next) {
      if (next) write(rows, clean(next)); else fs.rmSync(rows, { force: true });
      show();
    },
    /** The superagents' folders, from top to bottom. */
    order(next) { write(order, cleanOrder(next)); showOrder(); },
    /** Only what changed: { hover: false } or { looks: { alpha: "and:orange" } }. */
    figures(change) {
      const now = cleanFigures(read(figures));
      write(figures, cleanFigures({ ...now, ...change, looks: { ...now.looks, ...change?.looks } }));
      showFigures();
    },
    /** Update settings.json: { home?, decisions?: "auto"|true|false, autoGroupByParent?: boolean, onboarded?: boolean }. */
    config(change) {
      const current = read(settingsFile) ?? {};
      const next = { ...current };
      if (change && Object.hasOwn(change, "home")) {
        const value = typeof change.home === "string" ? change.home.trim() : "";
        if (value) next.home = value; else delete next.home;
      }
      if (change && Object.hasOwn(change, "decisions")) next.decisions = cleanMode(change.decisions);
      if (change && Object.hasOwn(change, "autoGroupByParent")) next.autoGroupByParent = Boolean(change.autoGroupByParent);
      if (change && Object.hasOwn(change, "onboarded")) next.onboarded = Boolean(change.onboarded);
      write(settingsFile, next);
      applyConfig();
      return settings;
    },
  };
};
