#!/usr/bin/env python3
"""Everything the home repo enforces, in one script.

Commands (run from anywhere):
  claim <agent> [--takeover]     make this thread the one active superagent
  release <agent>                give the role up
  status                         show who holds each role and which threads it owns
  adopt <agent> <thread> <task>  let a superagent act on a thread it did not open
  drop <agent> <thread>          stop tracking a thread without settling it
  no-result <agent> <thread> <why>  let a worker be settled without a report (it crashed, was cancelled, ...)
  save <message> [path ...]      commit ([home] and [private] separately) and push
  setup                          per-clone setup: git hooks and local folders
  t3 check                       compare T3 Code with orchestrators/t3/settings.json
  t3 apply                       apply those settings and add missing projects
  track <agent> <thread> <task>  record a worker thread in agents/<agent>/threads.json
  settle <agent> <thread>        move a worker thread from workers to settled

Called by the tools, not by people:
  hook session-start | pre-tool | post-tool | stop     (JSON on stdin)
  commit-msg <file>                                    (git hook)

Exit code 2 from a hook blocks the action and shows stderr to the agent.
"""
import fcntl
import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from fnmatch import fnmatch
from pathlib import Path

HOME = Path(__file__).resolve().parent.parent
AGENTS = HOME / "agents"
T3_FILES = HOME / "orchestrators" / "t3"
LOCAL = T3_FILES / "local.json"  # machine-specific, gitignored


def super_home():
    """Where shared tools (like tools/decisions) live: SUPER_HOME, local.json superHome, or this repo."""
    env = os.environ.get("SUPER_HOME")
    if env:
        return Path(env).expanduser().resolve()
    if LOCAL.exists():
        try:
            configured = json.loads(LOCAL.read_text()).get("superHome")
            if configured:
                return Path(configured).expanduser().resolve()
        except (OSError, ValueError):
            pass
    return HOME


INBOX = (super_home() / "tools" / "decisions") if (super_home() / "tools" / "decisions" / "cli.ts").is_file() else (HOME / "tools" / "decisions")
HOME_WORKER = "homeWorker"  # the Claude provider that brings workers the inbox: orchestrators/t3/settings.json
HOME_PI = "homePi"          # the Pi provider that brings workers the inbox: orchestrators/pi/extension.ts
CONTEXT_LIMIT = 9000  # characters; tools truncate longer hook output


def has_decisions():
    if not (INBOX / "cli.ts").is_file():
        return False
    marker = HOME / ".superhome.json"
    if marker.is_file():
        try:
            flag = json.loads(marker.read_text()).get("decisions")
            if isinstance(flag, bool):
                return flag
        except (OSError, ValueError):
            pass
    return True

T3 = "mcp__t3-code__"
# T3 tools that act on an existing thread, named by `threadId`.
ACTS_ON_THREAD = {
    "t3_thread_send", "t3_thread_send_attachments", "t3_thread_interrupt",
    "t3_thread_organize", "t3_thread_configure", "t3_thread_update",
    "t3_thread_handoff", "t3_thread_transfer",
}
STARTS_WORKER = {"t3_thread_launch", "delegate_task"}

SECRETS = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}"
    r"|\bgithub_pat_[A-Za-z0-9_]{30,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}"
    r"|\bAIza[0-9A-Za-z_-]{35}"
)


def fail(message, code=1):
    print(message, file=sys.stderr)
    sys.exit(code)


def git(*args, check=True):
    done = subprocess.run(["git", "-C", str(HOME), *args], capture_output=True, text=True)
    if check and done.returncode:
        fail(f"git {args[0]} failed: {done.stderr.strip() or done.stdout.strip()}")
    return done


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def identity(payload=None):
    """Who is calling: the T3 thread, or the tool's own session outside T3."""
    if os.environ.get("T3CODE_THREAD_ID"):
        return "t3:" + os.environ["T3CODE_THREAD_ID"]
    session = (payload or {}).get("session_id") or os.environ.get("CLAUDE_CODE_SESSION_ID") \
        or os.environ.get("CODEX_THREAD_ID")
    return f"session:{session}" if session else None


# ---------------------------------------------------------------- thread records

def agent_names():
    return sorted(p.parent.name for p in AGENTS.glob("*/role.md"))


def load(agent):
    path = AGENTS / agent / "threads.json"
    data = json.loads(path.read_text()) if path.exists() else {}
    return {"active": data.get("active"), "retired": data.get("retired", []),
            "workers": data.get("workers", {}), "settled": data.get("settled", {})}


def take_back(data, thread):
    """A settled worker that is written to again is a worker again. Its superagent never stops owning it."""
    if thread in data["settled"]:
        data["workers"][thread] = data["settled"].pop(thread)
        return True
    return False


def store(agent, data):
    path = AGENTS / agent / "threads.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, indent=2) + "\n")
    temp.replace(path)


@contextmanager
def locked():
    with open(HOME / ".git" / "home.lock", "w") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield


@contextmanager
def inbox_locked():
    """No decision is written meanwhile. The same lock as `locked` in tools/decisions/store.ts.

    Needed when git changes files in place: it puts an unsaved answer aside for a moment, and a write in that
    moment would be lost."""
    if not has_decisions():
        yield
        return
    lock = sqlite3.connect(AGENTS / ".decisions.lock", timeout=10, isolation_level=None)
    try:
        lock.execute("BEGIN IMMEDIATE")
        yield
    finally:
        lock.close()


@contextmanager
def nobody_saving(patience=5):
    """True when no save is running, waiting a moment for one: between commit and push the repo looks unsaved."""
    with open(HOME / ".git" / "home.lock", "w") as handle:
        for _ in range(patience * 10):
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                time.sleep(0.1)
                continue
            yield True
            return
        yield False


def role_of(me):
    """The agent whose role this thread holds, or None."""
    for agent in agent_names():
        active = load(agent)["active"]
        if me and active and active["id"] == me:
            return agent
    return None


def retired_from(me):
    return next((a for a in agent_names() if me in load(a)["retired"]), None)


def need_agent(name):
    if name not in agent_names():
        fail(f"No agent called '{name}'. Known: {', '.join(agent_names()) or 'none'}")


# ---------------------------------------------------------------- context

def context(agent, limit=None):
    folder = AGENTS / agent
    sources = [folder / "role.md", folder / "custom.md"]
    if has_decisions():
        sources.append(INBOX / "AGENT.md")
    if os.environ.get("T3CODE_THREAD_ID"):
        sources.append(HOME / "orchestrators" / "t3.md")
    sources += [folder / "backlog.md", folder / "notes.md", HOME / "USER.md", HOME / "MEMORY.md"]
    out = [f"You are the active '{agent}' superagent of {HOME}. These are your instructions and state."]
    size, skipped = len(out[0]), []
    for path in sources:
        text = path.read_text().strip() if path.exists() else ""
        if not text:
            continue
        block = f'\n<file path="{path.relative_to(HOME)}">\n{text}\n</file>'
        if limit and size + len(block) > limit:
            skipped.append(str(path))
            continue
        out.append(block)
        size += len(block)
    if skipped:
        out.append("\nToo long to load here. Read these in full before replying: " + ", ".join(skipped))
    return "\n".join(out)


# ---------------------------------------------------------------- git

def is_public(path):
    lines = (HOME / "public-files.txt").read_text().splitlines()
    patterns = [l.strip() for l in lines if l.strip() and not l.startswith("#")]
    return any(path.startswith(p) if p.endswith("/") else fnmatch(path, p) for p in patterns)


def label(path):
    return "[home]" if is_public(path) else "[private]"


def changed():
    raw = git("status", "--porcelain", "-z", "--untracked-files=all", "--no-renames").stdout
    return [entry[3:] for entry in raw.split("\0") if entry]


def has_remote():
    return bool(git("remote").stdout.strip())


def unpushed():
    if not has_remote():
        return False
    ahead = git("rev-list", "--count", "@{u}..HEAD", check=False)
    return ahead.returncode != 0 or ahead.stdout.strip() != "0"


def push():
    """Push, catching up with the remote once. Returns an error message or None."""
    if not has_remote():
        return "no remote is configured"
    first = git("push", "-u", "origin", "HEAD", check=False)
    if first.returncode == 0:
        return None
    if "rejected" in first.stderr:
        fetched = git("fetch", "-q", check=False)
        if fetched.returncode:
            return fetched.stderr.strip()
        try:
            with inbox_locked():
                pulled = git("rebase", "--autostash", "@{u}", check=False)
                if pulled.returncode:
                    git("rebase", "--abort", check=False)
        except sqlite3.OperationalError as error:
            return f"the decision inbox is busy ({error}); try again"
        if pulled.returncode:
            return "the remote has conflicting changes: " + pulled.stderr.strip()
        second = git("push", "-u", "origin", "HEAD", check=False)
        return None if second.returncode == 0 else second.stderr.strip()
    return first.stderr.strip()


def commit(message, paths):
    """One commit per side, so a commit never mixes shareable and personal files."""
    for side in ("[home]", "[private]"):
        group = [p for p in paths if label(p) == side]
        if not group:
            continue
        for path in group:
            file = HOME / path
            if file.is_file() and not file.is_symlink() and SECRETS.search(file.read_text(errors="ignore")):
                fail(f"Not saved: {path} looks like it contains a secret. Remove it first.")
        # Unstage first: `git add` rejects a path whose deletion is already staged.
        git("reset", "-q", "--", *group)
        git("add", "-A", "--", *group)
        git("commit", "-m", f"{side} {message}", "--", *group)
        print(f"committed {side} {message} ({len(group)} file{'s' * (len(group) != 1)})")


def cmd_save(args):
    if not args:
        fail('Usage: save "<message>" [path ...]')
    message = re.sub(r"^\[(home|private)\]\s*", "", args[0])
    wanted = [os.path.relpath(os.path.abspath(p), HOME) for p in args[1:]]
    with locked():
        paths = changed()
        if wanted:
            missing = [w for w in wanted if not (HOME / w).exists() and not any(p == w or p.startswith(w + "/") for p in paths)]
            if missing:
                fail(f"Nothing saved: {', '.join(missing)} is not in home. A path counts from the folder you are in.")
            paths = [p for p in paths if any(p == w or p.startswith(w + "/") for w in wanted)]
        commit(message, paths)
        if not has_remote():
            print("committed locally (no remote configured)")
            return
        error = push()
    if error:
        fail(f"Committed, but NOT pushed: {error}")
    print("pushed")


def cmd_commit_msg(args):
    if (HOME / ".git" / "MERGE_HEAD").exists():
        return
    subject = Path(args[0]).read_text().splitlines()[0:1]
    subject = subject[0] if subject else ""
    files = [f for f in git("diff", "--cached", "--name-only", "--no-renames", "-z").stdout.split("\0") if f]
    sides = {label(f) for f in files}
    if len(sides) > 1:
        fail("This commit mixes shareable and personal files. Split it, or use: "
             'python3 hooks/home.py save "<message>"')
    if sides and not subject.startswith(next(iter(sides)) + " "):
        fail(f"These files need a commit message starting with '{next(iter(sides))} '.")


# ---------------------------------------------------------------- roles

def cmd_claim(args):
    takeover = any(a in ("--takeover", "takeover") for a in args)
    names = [a for a in args if a not in ("--takeover", "takeover")]
    if len(names) != 1:
        fail("Usage: claim <agent> [--takeover]")
    agent = names[0]
    need_agent(agent)
    me = identity()
    if not me:
        fail("Cannot tell which thread this is, so the role cannot be claimed safely.")
    if Path.cwd().resolve() != HOME:
        fail(f"Superagents run in {HOME}. Open a thread there and try again.")
    for other in agent_names():
        if me.removeprefix("t3:") in load(other)["workers"]:
            fail(f"This thread is a worker of '{other}' and cannot become a superagent.")
    held = role_of(me)
    if held and held != agent:
        fail(f"This thread is already the '{held}' superagent. Open another thread for '{agent}'.")

    warning = None
    with locked():
        if has_remote() and git("fetch", "-q", check=False).returncode == 0:
            # Another machine may hold the role.
            with inbox_locked():
                git("merge", "--ff-only", "-q", check=False)
        data = load(agent)
        active = data["active"]
        if active and active["id"] != me and not takeover:
            thread = active["id"].removeprefix("t3:")
            fail(f"REFUSED: '{agent}' is already active in thread {thread} on {active['machine']} "
                 f"since {active['since']}.\nTell the user, link that thread, and say that "
                 f"'/{agent} takeover' replaces it. Do not act as the superagent.")
        if not active or active["id"] != me:
            if active:
                data["retired"] = (data["retired"] + [active["id"]])[-20:]
            data["retired"] = [r for r in data["retired"] if r != me]
            data["active"] = {"id": me, "machine": socket.gethostname().split(".")[0], "since": now()}
            store(agent, data)
            commit(f"{agent}: {'take over' if active else 'claim'} role", [f"agents/{agent}/threads.json"])
            warning = push()
    print(f"CLAIMED: this thread is now the only '{agent}' superagent.")
    if warning:
        print(f"WARNING: the claim is not pushed, so other machines cannot see it: {warning}")
    print(context(agent))


def cmd_release(args):
    need_agent(args[0] if args else "")
    with locked():
        data = load(args[0])
        if not data["active"] or data["active"]["id"] != identity():
            fail("This thread does not hold that role.")
        data["retired"] = (data["retired"] + [data["active"]["id"]])[-20:]
        data["active"] = None
        store(args[0], data)
        commit(f"{args[0]}: release role", [f"agents/{args[0]}/threads.json"])
        push()
    print("Released.")


def cmd_status(_):
    for agent in agent_names():
        data = load(agent)
        active = data["active"]
        print(f"{agent}: " + (f"{active['id']} on {active['machine']} since {active['since']}" if active else "free"))
        for thread, info in data["workers"].items():
            print(f"  worker {thread}  {info['task']}")


def cmd_adopt(args):
    if len(args) != 3:
        fail("Usage: adopt <agent> <thread> <task>")
    agent, thread, task = args
    need_agent(agent)
    if role_of(identity()) != agent:
        fail(f"Only the active '{agent}' superagent can adopt threads.")
    for other in agent_names():
        data = load(other)
        if other != agent and (thread in data["workers"] or (data["active"] or {}).get("id") == f"t3:{thread}"):
            fail(f"That thread belongs to '{other}'.")
    with locked():
        data = load(agent)
        data["settled"].pop(thread, None)
        data["workers"][thread] = {"task": task, "since": now(), "adopted": True}
        store(agent, data)
        for other in agent_names():
            theirs = load(other)
            if other != agent and theirs["settled"].pop(thread, None):
                store(other, theirs)
    print(f"'{agent}' now owns {thread}.")


def cmd_drop(args):
    if len(args) != 2:
        fail("Usage: drop <agent> <thread>")
    need_agent(args[0])
    if role_of(identity()) != args[0]:
        fail(f"Only the active '{args[0]}' superagent can drop its threads.")
    with locked():
        data = load(args[0])
        if not (data["workers"].pop(args[1], None) or data["settled"].pop(args[1], None)):
            fail("That thread is not tracked.")
        store(args[0], data)
    print("Dropped.")


def cmd_no_result(args):
    if len(args) != 3 or not args[2].strip():
        fail('Usage: no-result <agent> <thread> "<why there is no report>"')
    need_agent(args[0])
    if role_of(identity()) != args[0]:
        fail(f"Only the active '{args[0]}' superagent can say this about its workers.")
    with locked():
        data = load(args[0])
        if args[1] not in data["workers"]:
            fail("That thread is not tracked.")
        data["workers"][args[1]]["no_result"] = args[2].strip()
        store(args[0], data)
    print("Noted. The worker can be settled now.")


# ---------------------------------------------------------------- the user's decisions in a worker's task

CHOSEN = "Chosen for the user"  # the heading every worker's report needs: orchestrators/t3/brief.md


def brief_problem(message, me):
    """Why a worker must not start with this brief, or None. The text may stand in a file the brief names."""
    if not has_decisions():
        return None
    text = message or ""
    for name in re.findall(r"[~\w./-]+\.(?:md|txt)\b", text):
        file = HOME / Path(name).expanduser()
        if file.is_file() and file.stat().st_size < 1_000_000:
            text += "\n" + file.read_text(errors="ignore")
    missing = [what for what, mark in (("how to ask the user", "decisions/cli.ts"), (f'the report section "{CHOSEN}"', CHOSEN),
                                      ("your thread id", me.removeprefix("t3:"))) if mark not in text]
    return missing and (f"This brief lacks {' and '.join(missing)}, so the user's decisions in it would get lost. "
                        "End it with the line from orchestrators/t3.md, which points to orchestrators/t3/brief.md.")


def pi_subagent(given):
    """True when a delegate_task target runs on the Pi driver."""
    target = given.get("target") or {}
    name = target.get("providerInstanceId")
    try:
        providers = json.loads(t3_settings_file().read_text()).get("providerInstances") or {}
    except (OSError, ValueError):
        providers = {}
    driver = (providers.get(name) or {}).get("driver", name) if name else target.get("driverKind")
    return driver == "pi" or name == HOME_PI


def provider_problem(tool, given):
    """Why a worker must not start with this provider, or None."""
    choice = given.get("modelSelection" if tool == "t3_thread_launch" else "target") or {}
    try:
        providers = json.loads(t3_settings_file().read_text())["providerInstances"]
    except (OSError, ValueError, KeyError):
        return None
    if HOME_WORKER not in providers and HOME_PI not in providers:
        return None  # `t3 apply` has not run on this machine
    name = choice.get("instanceId") or choice.get("providerInstanceId")
    # Without a choice the worker gets the superagent's own provider.
    driver = (providers.get(name) or {}).get("driver", name) if name \
        else choice.get("driverKind") or ("claudeAgent" if os.environ.get("CLAUDE_PROJECT_DIR") else None)
    if driver == "pi" and HOME_PI in providers and name != HOME_PI:
        how = f'modelSelection {{"instanceId": "{HOME_PI}", "model": "<model>"}}' if tool == "t3_thread_launch" \
            else f'target {{"providerInstanceId": "{HOME_PI}", "model": "<model>"}}'
        return f'A Pi worker needs the provider "{HOME_PI}" (Home Pi), or it has no decision inbox. Start it again with {how}.'
    if driver != "claudeAgent" or name == HOME_WORKER or HOME_WORKER not in providers:
        return None
    how = f'modelSelection {{"instanceId": "{HOME_WORKER}", "model": "<model>"}}' if tool == "t3_thread_launch" \
        else f'target {{"providerInstanceId": "{HOME_WORKER}", "model": "<model>"}}'
    return f"A Claude worker needs the provider \"Home Worker\", or it has no decision inbox. Start it again with {how}."


def undecided(agent, thread):
    """Cards this worker asked that are not finished. A postponed one may wait without it."""
    if not has_decisions():
        return []
    found = []
    for file in sorted((AGENTS / agent / "decisions").glob("*.json")):
        try:
            card = json.loads(file.read_text())
        except ValueError:
            continue
        if ((card.get("asker") or {}).get("address") or {}).get("thread") != thread:
            continue
        if card.get("applied") or card.get("withdrawn") or card.get("dismissed"):
            continue
        if card.get("later") and card["later"]["until"] > datetime.now().strftime("%Y-%m-%d"):
            continue
        found.append(f"{card['id']} ({'answered, not carried out' if card.get('answer') else 'the user has not answered'})")
    return found


def unreported(slug):
    """What is wrong with the list of choices in a worker's report, or None."""
    file = HOME / "tmp" / slug / "report.md"
    if not file.is_file():
        return f"there is no tmp/{slug}/report.md"
    lines, section = file.read_text(errors="ignore").splitlines(), None
    for line in lines:
        heading = re.match(r"(#+)\s*(.*)", line)
        if heading and section is None and CHOSEN.lower() in heading[2].lower():
            section, level = [], len(heading[1])
        elif heading and section is not None and len(heading[1]) <= level:
            break
        elif section is not None:
            section.append(line)
    if section is None:
        return f'tmp/{slug}/report.md has no section "{CHOSEN}"'
    items = [l for l in section if re.match(r"([-*]|\d+[.)])\s", l)]
    if not items:
        none = re.search(r"\bnone\b\W*(.*)", " ".join(section), re.I)
        return None if none and len(none[1].strip()) >= 15 else f'the section "{CHOSEN}" is empty; "None" needs a reason'
    cards = {f.stem for f in AGENTS.glob("*/decisions/*.json")}
    open_items = [l for l in items if not any(re.search(rf"(?<![\w-]){re.escape(c)}(?![\w-])", l) for c in cards)
                  and not re.search(r"\btold\b.*\d", l, re.I)]
    return open_items and "these choices never reached the user: " + " | ".join(l[:100] for l in open_items[:5]) \
        + '. Each needs the id of its card, or "told <when>"' or None


def settle_problem(agent, thread):
    info, problems = load(agent)["workers"][thread], []
    cards = undecided(agent, thread)
    if cards:
        problems.append(f"it asked the user something that is not finished: {', '.join(cards)}. Let the worker carry it out, "
                        "or `withdraw` it with a reason")
    # Workers from before this rule were never asked for the list.
    if has_decisions() and info.get("asked_for_choices") and not info.get("no_result"):
        report = unreported(info["task"].split(":")[0].strip())
        if report:
            problems.append(f"{report}. Ask the worker for it; if it can no longer answer: "
                            f'python3 hooks/home.py no-result {agent} {thread} "<why>"')
    return "Don't close this worker yet: " + "; and ".join(problems) + "." if problems else None


# ---------------------------------------------------------------- hooks

def find_thread_id(value):
    """The new thread's id, wherever the tool response nests it."""
    if isinstance(value, str):
        try:
            return find_thread_id(json.loads(value))
        except ValueError:
            return None
    if isinstance(value, list):
        return next((i for i in map(find_thread_id, value) if i), None)
    if isinstance(value, dict):
        for key in ("childThreadId", "threadId"):
            if isinstance(value.get(key), str):
                return value[key]
        return next((i for i in map(find_thread_id, value.values()) if i), None)
    return None


def home_project():
    return json.loads(LOCAL.read_text()).get("homeProjectId") if LOCAL.exists() else None


def hook_session_start(payload):
    # For every thread here: a superagent claims its role only after its start.
    if os.environ.get("CLAUDE_ENV_FILE") and has_decisions():
        with open(os.environ["CLAUDE_ENV_FILE"], "a") as file:
            file.write(f'export PATH="{INBOX}/bin:$PATH"\n')
            file.write(f'export DECISIONS_HOME="{HOME}"\n')
    agent = role_of(identity(payload))
    if agent and not payload.get("agent_id"):
        print(context(agent, CONTEXT_LIMIT))


def hook_pre_tool(payload):
    tool = payload.get("tool_name", "").removeprefix(T3)
    given = payload.get("tool_input") or {}
    me = identity(payload)
    agent = role_of(me)
    writes = tool in ACTS_ON_THREAD or tool in STARTS_WORKER or tool == "create_threads" \
        or (tool == "t3_queue" and given.get("action") not in ("list", "read")) \
        or (tool == "t3_pending_request" and given.get("action") == "respond")
    if not writes:
        return
    if not agent:
        lost = retired_from(me)
        if lost:
            fail(f"This thread no longer holds the '{lost}' role, so it must not manage threads. "
                 "Tell the user which thread is active (python3 hooks/home.py status).", 2)
        return
    if tool == "create_threads":
        fail("Use t3_thread_launch, one call per worker, so each worker is tracked.", 2)
    if tool in STARTS_WORKER:
        if tool == "t3_thread_launch":
            target = given.get("projectId")
            if not target or target == home_project():
                fail("Workers must not start in the home repo. Pass the projectId of the project they work on, "
                     "or of the tmp project for research.", 2)
        else:
            # A local delegate_task always runs in the parent thread's T3 project and T3 refuses target.projectId;
            # its brief confines it to its assigned worktree. projectId, if given (other environment), must not be home.
            child_target = given.get("target") or {}
            target = child_target.get("projectId")
            if not child_target or target == home_project():
                fail("delegate_task needs a target (homePi for Pi workers); projectId, when given, must not be home.", 2)
        problem = provider_problem(tool, given) \
            or (brief_problem(given.get("message"), me) if tool == "t3_thread_launch" else None)
        if not problem and tool == "delegate_task" and pi_subagent(given) and given.get("role") not in ("research", "review"):
            problem = ('Real Pi work goes in a worker thread via t3_thread_launch, not delegate_task, so the decision inbox, '
                       'report checks and settle hooks follow it. Use title "<task-slug>: <short description>" (lowercase-hyphen '
                       'slug), projectId of the project (never home), modelSelection {"instanceId": "homePi", "model": "<model>"}, '
                       'workspaceStrategy for code work, and the brief line from orchestrators/t3.md. delegate_task on Pi is only '
                       'for short helpers with role "research" or "review".')
        if problem:
            fail(problem, 2)
        return
    thread = given.get("threadId")
    if thread:
        with locked():
            data = load(agent)
            if take_back(data, thread):
                store(agent, data)
    if thread and f"t3:{thread}" != me and thread not in load(agent)["workers"]:
        fail(f"Thread {thread} is not yours. Only touch threads you opened. If the user asked you to take "
             f"it over, first run: python3 hooks/home.py adopt {agent} {thread} <task>", 2)
    if tool == "t3_thread_organize" and given.get("action") in ("settle", "archive") and thread in load(agent)["workers"]:
        problem = settle_problem(agent, thread)
        if problem:
            fail(problem, 2)


def hook_post_tool(payload):
    tool = payload.get("tool_name", "").removeprefix(T3)
    given = payload.get("tool_input") or {}
    agent = role_of(identity(payload))
    if not agent:
        return
    if tool == "t3_thread_organize" and given.get("action") in ("settle", "archive"):
        with locked():
            data = load(agent)
            info = data["workers"].pop(given.get("threadId"), None)
            if info:
                # Kept, because another thread's message can wake it, and then it must not stand there without an owner.
                data["settled"][given["threadId"]] = info
                store(agent, data)
        return
    if tool not in STARTS_WORKER:
        return
    thread = find_thread_id(payload.get("tool_response"))
    if not thread:
        fail(f"Could not read the new thread's id. Record it yourself: "
             f"python3 hooks/home.py adopt {agent} <thread> <task>", 2)
    with locked():
        data = load(agent)
        data["workers"][thread] = {"task": given.get("title") or "untitled", "since": now(),
                                   **({"asked_for_choices": True} if tool == "t3_thread_launch" else {})}
        store(agent, data)


def inbox_check(agent, payload):
    """What the agent still has to do in the decision inbox, and a line for the user or None.

    A broken check never blocks a turn."""
    if not has_decisions():
        return [], None
    try:
        done = subprocess.run(["bun", str(INBOX / "check.ts"), agent], capture_output=True, text=True, timeout=10,
                              input=json.dumps(payload),
                              env={**os.environ, "DECISIONS_HOME": str(HOME)})
    except (OSError, subprocess.TimeoutExpired) as error:
        print(f"The decision inbox was not checked: {error}", file=sys.stderr)
        return [], None
    if done.returncode:
        print(f"The decision inbox was not checked: {done.stderr.strip()[-300:]}", file=sys.stderr)
        return [], None
    try:
        found = json.loads(done.stdout)
        return found["problems"], found.get("note")
    except (ValueError, KeyError, TypeError) as error:
        print(f"The decision inbox was not checked: {error}", file=sys.stderr)
        return [], None


def belongs_to_other(agent, path):
    """Another superagent's folder: that agent saves it, or the decision page does."""
    parts = path.split("/")
    return len(parts) > 2 and parts[0] == "agents" and parts[1] != agent and parts[1] in agent_names()


def hook_stop(payload):
    if payload.get("stop_hook_active"):
        return  # already reminded once this turn
    agent = role_of(identity(payload))
    if not agent:
        return
    problems = []
    backlog = (AGENTS / agent / "backlog.md").read_text()
    missing = [f"{t} ({i['task']})" for t, i in load(agent)["workers"].items() if t not in backlog]
    if missing:
        problems.append(f"These worker threads are missing from agents/{agent}/backlog.md: {', '.join(missing)}. "
                        f"Add each to its task, or settle it if finished.")
    inbox, note = inbox_check(agent, payload)
    if inbox:
        problems.append("Decision inbox (rules: tools/decisions/AGENT.md): " + " ".join(inbox))
    with nobody_saving() as quiet:
        files = [p for p in changed() if not belongs_to_other(agent, p)] if quiet else []
        if files:
            problems.append(f"Unsaved changes: {', '.join(files[:10])}.")
        elif quiet and unpushed():
            problems.append("Commits are not pushed.")
    if note and not problems:
        print(json.dumps({"systemMessage": note}, ensure_ascii=False))
    if problems:
        fail(" ".join(problems) + ' Then run: python3 hooks/home.py save "<what changed>"', 2)


HOOKS = {"session-start": hook_session_start, "pre-tool": hook_pre_tool,
         "post-tool": hook_post_tool, "stop": hook_stop}


def cmd_hook(args):
    raw = sys.stdin.read()
    HOOKS[args[0]](json.loads(raw) if raw.strip() else {})


def cmd_setup(_):
    git("config", "core.hooksPath", "hooks/git")
    for name in ("projects", "worktrees", "tmp"):
        (HOME / name).mkdir(exist_ok=True)
    if has_decisions():
        try:
            subprocess.run(["bun", "install", "--frozen-lockfile"], cwd=INBOX, check=True, capture_output=True)
        except (OSError, subprocess.CalledProcessError) as error:
            print(f"The decision inbox is not installed (tools/decisions/README.md): {error}", file=sys.stderr)
    # Its own repository, so tools treat it as a project separate from home.
    if not (HOME / "tmp" / ".git").exists():
        subprocess.run(["git", "init", "-q", "-b", "main", str(HOME / "tmp")], check=True)
    print("Ready.")


def t3_settings_file():
    base = Path(os.environ.get("T3CODE_HOME") or Path.home() / ".t3")
    return base / "userdata" / "settings.json"


def t3_wanted():
    raw = (T3_FILES / "settings.json").read_text().replace("{home}", str(HOME))
    return json.loads(raw)


def cmd_t3(args):
    if args not in (["check"], ["apply"]):
        fail("Usage: t3 check | t3 apply")
    path = t3_settings_file()
    if not path.exists():
        fail(f"No T3 Code settings at {path}. Start T3 Code once first.")
    raw, wanted = path.read_text(), t3_wanted()
    current = json.loads(raw)
    # The user's other providers stay, and what they set on ours.
    has = current.get("providerInstances") or {}
    ours = wanted.get("providerInstances") or {}
    if ours:
        wanted["providerInstances"] = {**has, **{name: {**has.get(name, {}), **value} for name, value in ours.items()}}
    different = {k: v for k, v in wanted.items() if current.get(k) != v}
    for key, value in different.items():
        print(f"{key}: {json.dumps(current.get(key))} -> {json.dumps(value)}")
    if args == ["check"]:
        print("T3 Code differs from the repo." if different else "T3 Code matches the repo.")
        sys.exit(1 if different else 0)
    if different:
        # Other settings stay as they are. T3 Code reloads the file when it is saved.
        path.with_name("settings.json.before-home").write_text(raw)
        temp = path.with_name("settings.json.home-tmp")
        temp.write_text(json.dumps({**current, **wanted}, indent=2) + "\n")
        temp.chmod(path.stat().st_mode)
        if path.read_text() != raw:
            temp.unlink()
            fail("T3 Code changed its settings meanwhile. Nothing was applied; run this again.")
        temp.replace(path)
    print("Settings applied." if different else "Settings already match.")

    cli = os.environ.get("T3CODE_CLI_PATH") or str(Path.home() / ".t3/bin/t3")
    failed = False
    projects_file = T3_FILES / "projects.json"
    if projects_file.exists():
        projects = json.loads(projects_file.read_text())
    else:
        projects = []
        print("No projects file at orchestrators/t3/projects.json. Add projects in T3 Code or create orchestrators/t3/projects.json.")
    for project in projects:
        folder = Path(project["path"].replace("{home}", str(HOME))).expanduser()
        if not folder.is_dir():
            print(f"{project['title']}: skipped, {folder} is not on this machine")
            continue
        done = subprocess.run([cli, "project", "add", str(folder), "--title", project["title"]],
                              capture_output=True, text=True)
        output = (done.stdout + done.stderr).strip()
        if done.returncode == 0:
            print(f"{project['title']}: {output or 'added'}")
        elif "already" in output.lower():
            print(f"{project['title']}: already there")
        else:
            failed = True
            print(f"{project['title']}: FAILED: {output}")
    if failed:
        sys.exit(1)


def cmd_track(args):
    if len(args) != 3:
        fail("Usage: track <agent> <thread> <task>")
    agent, thread, task = args
    need_agent(agent)
    with locked():
        data = load(agent)
        data["settled"].pop(thread, None)
        data["workers"][thread] = {"task": task, "since": now()}
        store(agent, data)
    print(f"Tracked {thread} under '{agent}'.")


def cmd_settle(args):
    if len(args) != 2:
        fail("Usage: settle <agent> <thread>")
    agent, thread = args
    need_agent(agent)
    with locked():
        data = load(agent)
        info = data["workers"].pop(thread, None)
        if not info:
            fail("That thread is not tracked.")
        data["settled"][thread] = info
        store(agent, data)
    print(f"Settled {thread} under '{agent}'.")


COMMANDS = {"t3": cmd_t3, "claim": cmd_claim, "release": cmd_release, "status": cmd_status, "adopt": cmd_adopt,
            "drop": cmd_drop, "track": cmd_track, "settle": cmd_settle, "no-result": cmd_no_result,
            "save": cmd_save, "setup": cmd_setup, "hook": cmd_hook,
            "commit-msg": cmd_commit_msg}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in COMMANDS:
        fail(__doc__)
    COMMANDS[sys.argv[1]](sys.argv[2:])
