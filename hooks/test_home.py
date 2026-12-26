"""Tests for home.py. Run: python3 -m unittest hooks/test_home.py

Each test uses a temporary copy of the tracked files with a local remote.
"""
import fcntl
import json
import os
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent
T3 = "mcp__t3-code__"
CHOSEN = "Chosen for the user"


def copy_tree(source, dest):
    """Only tracked and untracked-not-ignored files: live-local builds never enter the test repo."""
    listed = subprocess.run(["git", "-C", str(source), "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
                            capture_output=True, text=True)
    if listed.returncode != 0:
        shutil.copytree(source, dest, symlinks=True,
                        ignore=shutil.ignore_patterns(".git", "projects", "worktrees", "tmp", "scratch", "local.json", "decisions.test.ts"))
        return
    for name in listed.stdout.split("\0"):
        if not name:
            continue
        parts = Path(name).parts
        if parts[0] in (".git", "projects", "worktrees", "tmp", "scratch") or parts[-1] in ("local.json", "decisions.test.ts"):
            continue
        src, dst = source / name, dest / name
        if not src.exists() and not src.is_symlink():
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.is_symlink():
            dst.symlink_to(os.readlink(src))
        else:
            shutil.copy2(src, dst)


class HomeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """One prepared home, copied for each test."""
        cls.ready = Path(tempfile.mkdtemp()).resolve()
        cls.addClassCleanup(shutil.rmtree, cls.ready)
        self = cls()
        self.temp, self.home = cls.ready, cls.ready / "home"
        copy_tree(SOURCE, self.home)
        for inbox in self.home.glob("agents/*/decisions"):
            shutil.rmtree(inbox)  # the real inboxes
        (self.home / "agents/main/threads.json").write_text("{}\n")
        (self.home / "agents/main/backlog.md").write_text("# Backlog\n")
        (self.home / ".superhome.json").write_text(json.dumps({"schemaVersion": 1, "name": "super-home", "decisions": True}) + "\n")
        (self.home / "orchestrators/t3/local.json").write_text('{"homeProjectId": "home-id"}')
        self.git("init", "-q", "-b", "main")
        for key, value in {"user.name": "t", "user.email": "t@t", "commit.gpgsign": "false"}.items():
            self.git("config", key, value)
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(self.temp / "remote")], check=True)
        self.git("remote", "add", "origin", str(self.temp / "remote"))
        self.assertEqual(self.run_home("setup").returncode, 0)
        self.assertEqual(self.run_home("save", "start").returncode, 0)

    def setUp(self):
        self.temp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.temp)
        self.home = self.temp / "home"
        # Installed packages are linked, not copied: no test changes them.
        shutil.copytree(self.ready, self.temp, symlinks=True, dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns("node_modules"))
        packages = "tools/decisions/node_modules"
        (self.home / packages).symlink_to(self.ready / "home" / packages)
        (self.home / ".git/info/exclude").write_text("node_modules\n")
        self.git("remote", "set-url", "origin", str(self.temp / "remote"))

    def git(self, *args):
        return subprocess.run(["git", "-C", str(self.home), *args], capture_output=True, text=True)

    def run_home(self, *args, thread="A", payload=None, cwd=None, extra=None):
        env = {k: v for k, v in os.environ.items()
               if k not in ("CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "T3CODE_THREAD_ID", "DECISIONS_HOME", "SUPER_HOME")}
        env["T3CODE_HOME"] = str(self.temp / "t3")  # never this Mac's own T3 Code
        if thread:
            env["T3CODE_THREAD_ID"] = thread
        env.update(extra or {})
        return subprocess.run(["python3", str(self.home / "hooks/home.py"), *args], capture_output=True, text=True,
                              env=env, cwd=cwd or self.home, input=json.dumps(payload or {}))

    def tool(self, name, given, thread="A", event="pre-tool", response=None):
        return self.run_home("hook", event, thread=thread, payload={
            "tool_name": T3 + name, "tool_input": given, "tool_response": response})

    def threads(self):
        return json.loads((self.home / "agents/main/threads.json").read_text())

    BRIEF = "You are a worker. Thread `A`. Ask: bun x/tools/decisions/cli.ts ask. Report: Chosen for the user."

    def launch(self, worker="W"):
        given = {"title": "task: x", "projectId": "p", "message": self.BRIEF}
        self.assertEqual(self.tool("t3_thread_launch", given).returncode, 0)
        response = [{"type": "text", "text": json.dumps({"thread": {"threadId": worker}})}]
        self.assertEqual(self.tool("t3_thread_launch", given, event="post-tool", response=response).returncode, 0)

    # roles

    def test_only_one_thread_holds_the_role(self):
        self.assertIn("CLAIMED", self.run_home("claim", "main").stdout)
        refused = self.run_home("claim", "main", thread="B")
        self.assertEqual(refused.returncode, 1)
        self.assertIn("thread A", refused.stderr)
        self.assertIn("CLAIMED", self.run_home("claim", "main").stdout)

    def test_simultaneous_claims_have_one_winner(self):
        with ThreadPoolExecutor(8) as pool:
            results = list(pool.map(lambda n: self.run_home("claim", "main", thread=f"T{n}"), range(8)))
        self.assertEqual(sum(r.returncode == 0 for r in results), 1)

    def test_takeover_retires_the_old_thread(self):
        self.run_home("claim", "main")
        self.assertEqual(self.run_home("claim", "main", "takeover", thread="B").returncode, 0)
        self.assertEqual(self.threads()["active"]["id"], "t3:B")
        self.assertEqual(self.run_home("hook", "session-start").stdout, "")
        blocked = self.tool("t3_thread_send", {"threadId": "W"})
        self.assertEqual(blocked.returncode, 2)
        self.assertIn("no longer holds", blocked.stderr)

    def test_claim_is_pushed(self):
        self.run_home("claim", "main")
        self.assertEqual(self.git("rev-parse", "HEAD").stdout, self.git("rev-parse", "origin/main").stdout)

    def test_workers_cannot_claim(self):
        self.run_home("claim", "main")
        self.launch()
        refused = self.run_home("claim", "main", "takeover", thread="W")
        self.assertIn("is a worker", refused.stderr)

    def test_claim_needs_home_folder_and_identity(self):
        self.assertEqual(self.run_home("claim", "main", cwd=self.temp).returncode, 1)
        self.assertEqual(self.run_home("claim", "main", thread=None).returncode, 1)

    # context

    def test_only_the_superagent_gets_context(self):
        self.run_home("claim", "main")
        loaded = self.run_home("hook", "session-start").stdout
        self.assertIn("# Role: main", loaded)
        self.assertIn("# Running workers in T3 Code", loaded)
        self.assertIn("# Decision inbox", loaded)
        self.assertEqual(self.run_home("hook", "session-start", thread="other").stdout, "")
        self.assertEqual(self.run_home("hook", "session-start", payload={"agent_id": "sub"}).stdout, "")

    def test_long_files_are_named_instead_of_loaded(self):
        (self.home / "agents/main/backlog.md").write_text("x" * 20000)
        self.run_home("claim", "main")
        loaded = self.run_home("hook", "session-start").stdout
        self.assertLess(len(loaded), 10000)
        self.assertIn("Read these in full", loaded)

    # ownership

    def test_superagent_only_touches_its_own_threads(self):
        self.run_home("claim", "main")
        self.launch()
        self.assertEqual(self.tool("t3_thread_send", {"threadId": "W"}).returncode, 0)
        self.assertEqual(self.tool("t3_thread_send", {"threadId": "yours"}).returncode, 2)
        self.assertEqual(self.tool("t3_thread_read", {"threadId": "yours"}).returncode, 0)
        self.assertEqual(self.tool("t3_queue", {"threadId": "yours", "action": "cancel"}).returncode, 2)
        self.assertEqual(self.run_home("adopt", "main", "yours", "task").returncode, 0)
        self.assertEqual(self.tool("t3_thread_send", {"threadId": "yours"}).returncode, 0)

    def test_a_settled_worker_that_is_woken_still_belongs_to_its_superagent(self):
        self.run_home("claim", "main")
        self.run_home("adopt", "main", "W", "task: words")
        settle = {"threadId": "W", "action": "settle"}
        self.assertEqual(self.tool("t3_thread_organize", settle).returncode, 0)
        self.tool("t3_thread_organize", settle, event="post-tool")
        threads = lambda: json.loads((self.home / "agents/main/threads.json").read_text())
        self.assertEqual((threads()["workers"], list(threads()["settled"])), ({}, ["W"]))
        # Another thread woke it; its superagent can write to it and settle it again without adopting it.
        self.assertEqual(self.tool("t3_thread_send", {"threadId": "W", "message": "x"}).returncode, 0)
        self.assertEqual((threads()["workers"]["W"]["task"], threads()["settled"]), ("task: words", {}))

    def test_a_worker_starts_only_with_the_text_about_decisions(self):
        self.run_home("claim", "main")
        def start(message):
            return self.tool("t3_thread_launch", {"title": "t: x", "projectId": "p", "message": message})
        self.assertIn("orchestrators/t3.md", start("You are a worker. Build it.").stderr)
        self.assertIn(CHOSEN, start("Ask with tools/decisions/cli.ts.").stderr)
        self.assertEqual(start(self.BRIEF).returncode, 0)
        brief = self.home / "tmp/t/brief.md"
        brief.parent.mkdir(parents=True)
        brief.write_text(self.BRIEF)
        self.assertEqual(start(f"Read {brief} first.").returncode, 0)
        self.assertEqual(start("Read tmp/t/brief.md first.").returncode, 0)
        self.assertEqual(start("Read tmp/t/gone.md first.").returncode, 2)

    def test_the_brief_in_the_docs_passes(self):
        self.run_home("claim", "main")
        line = next(l for l in (self.home / "orchestrators/t3.md").read_text().splitlines() if l.startswith("> Your task slug"))
        filled = line.replace("<your thread id>", "A-1").replace("<home>", str(self.home))
        self.run_home("claim", "main", "takeover", thread="A-1")
        given = {"title": "t: x", "projectId": "p", "message": "Build it.\n" + filled}
        self.assertEqual(self.tool("t3_thread_launch", given, thread="A-1").returncode, 0)
        given["message"] = filled.replace("A-1", "someone")
        self.assertIn("your thread id", self.tool("t3_thread_launch", given, thread="A-1").stderr)

    def test_claude_workers_need_the_provider_with_the_inbox(self):
        settings = self.temp / "t3/userdata/settings.json"
        settings.parent.mkdir(parents=True)
        self.run_home("claim", "main")

        def start(tool="t3_thread_launch", claude=True, **given):
            extra = {"T3CODE_HOME": str(self.temp / "t3"), "CLAUDE_PROJECT_DIR": str(self.home) if claude else ""}
            payload = {"tool_name": T3 + tool, "tool_input": {"projectId": "p", "message": self.BRIEF, **given}}
            return self.run_home("hook", "pre-tool", payload=payload, extra=extra)

        self.assertEqual(start().returncode, 0)  # the provider is not set up on this machine
        settings.write_text(json.dumps({"providerInstances": {
            "homeWorker": {"driver": "claudeAgent"}, "second": {"driver": "claudeAgent"}, "codex": {"driver": "codex"}}}))
        refused = start()
        self.assertEqual(refused.returncode, 2)
        self.assertIn('"instanceId": "homeWorker"', refused.stderr)
        for name, code in {"homeWorker": 0, "codex": 0, "pi": 0, "claudeAgent": 2, "second": 2}.items():
            self.assertEqual(start(modelSelection={"instanceId": name, "model": "m"}).returncode, code, name)
            self.assertEqual(start("delegate_task", role="research", target={"projectId": "p", "providerInstanceId": name}).returncode, code, name)
        self.assertEqual(start("delegate_task", target={"projectId": "p", "driverKind": "codex"}).returncode, 0)
        self.assertEqual(start(claude=False).returncode, 0)  # a superagent on Codex starts Codex

    def test_pi_workers_need_the_provider_with_the_inbox(self):
        settings = self.temp / "t3/userdata/settings.json"
        settings.parent.mkdir(parents=True)
        self.run_home("claim", "main")

        def start(tool="t3_thread_launch", **given):
            payload = {"tool_name": T3 + tool, "tool_input": {"projectId": "p", "message": self.BRIEF, **given}}
            return self.run_home("hook", "pre-tool", payload=payload)

        # Without homePi set up on this machine, pi stays allowed (as before).
        settings.write_text(json.dumps({"providerInstances": {"pi": {"driver": "pi"}}}))
        self.assertEqual(start(modelSelection={"instanceId": "pi", "model": "m"}).returncode, 0)

        # With homePi configured, a Pi worker must use it so it gets the decision inbox.
        settings.write_text(json.dumps({"providerInstances": {
            "pi": {"driver": "pi"}, "homePi": {"driver": "pi"},
            "homeWorker": {"driver": "claudeAgent"}, "codex": {"driver": "codex"}}}))
        refused = start(modelSelection={"instanceId": "pi", "model": "opencode-go/m"})
        self.assertEqual(refused.returncode, 2)
        self.assertIn('"instanceId": "homePi"', refused.stderr)
        refused_task = start("delegate_task", target={"projectId": "p", "providerInstanceId": "pi", "driverKind": "pi"})
        self.assertEqual(refused_task.returncode, 2)
        self.assertIn('"providerInstanceId": "homePi"', refused_task.stderr)
        # driverKind alone (superagent's own pi) is also refused
        self.assertEqual(start("delegate_task", target={"projectId": "p", "driverKind": "pi"}).returncode, 2)

        for name, code in {"homePi": 0, "homeWorker": 0, "codex": 0, "pi": 2, "claudeAgent": 2}.items():
            self.assertEqual(start(modelSelection={"instanceId": name, "model": "m"}).returncode, code, name)
            self.assertEqual(start("delegate_task", role="research", target={"projectId": "p", "providerInstanceId": name, "model": "m"}).returncode, code, name)

    def test_threads_in_home_get_the_decisions_command(self):
        env = self.temp / "env"
        self.run_home("hook", "session-start", extra={"CLAUDE_ENV_FILE": str(env)})
        found = subprocess.run(["sh", "-c", f'. "{env}"; command -v decisions'], capture_output=True, text=True)
        self.assertEqual(found.stdout.strip(), str(self.home / "tools/decisions/bin/decisions"))

    def test_a_worker_is_settled_only_when_its_choices_reached_the_user(self):
        self.run_home("claim", "main")
        self.launch()
        def settle():
            return self.tool("t3_thread_organize", {"threadId": "W", "action": "settle"})
        report, inbox = self.home / "tmp/task/report.md", self.home / "agents/main/decisions"
        self.assertIn("no tmp/task/report.md", settle().stderr)
        report.parent.mkdir(parents=True)
        inbox.mkdir(exist_ok=True)
        def write(section):
            report.write_text(f"# Report\nDone.\n{section}\n## Tests\n- all green\n")
        write("")
        self.assertIn("no section", settle().stderr)
        write("## Chosen for the user\nNone.")
        self.assertIn("needs a reason", settle().stderr)
        write("## Chosen for the user\nNone: only internal code, nothing the user sees.")
        self.assertEqual(settle().returncode, 0)
        write("## Chosen for the user\n- Corners: round; or square. Card round-corners\n- Sound: off; or on")
        self.assertIn("Corners", settle().stderr)
        card = {"id": "round-corners", "asker": {"runtime": "t3code", "address": {"thread": "W"}}}
        (inbox / "round-corners.json").write_text(json.dumps(card))
        blocked = settle().stderr
        self.assertIn("round-corners (the user has not answered)", blocked)
        self.assertIn("never reached the user: - Sound", blocked)
        self.assertNotIn("- Corners", blocked)
        write("## Chosen for the user\n- Corners: round; or square. Card round-corners\n- Sound: off; or on. Told 14:20")
        (inbox / "round-corners.json").write_text(json.dumps({**card, "answer": {"option": "a"}}))
        self.assertIn("not carried out", settle().stderr)
        (inbox / "round-corners.json").write_text(json.dumps({**card, "answer": {}, "applied": {"result": "x"}}))
        self.assertEqual(settle().returncode, 0)
        (inbox / "round-corners.json").write_text(json.dumps({**card, "answer": {}, "dismissed": {"when": "2030-01-01T00:00:00Z"}}))
        self.assertEqual(settle().returncode, 0)
        (inbox / "round-corners.json").write_text(json.dumps({**card, "withdrawn": {"reason": "not needed", "when": "2030-01-01T00:00:00Z"}}))
        self.assertEqual(settle().returncode, 0)
        (inbox / "second.json").write_text(json.dumps({**card, "id": "second"}))
        self.assertIn("second (the user has not answered)", settle().stderr)
        (inbox / "second.json").write_text(json.dumps({**card, "id": "second", "dismissed": {"when": "2030-01-01T00:00:00Z"}}))
        self.assertEqual(settle().returncode, 0)

    def test_a_worker_without_a_result_can_be_settled(self):
        self.run_home("claim", "main")
        self.launch()
        given = {"threadId": "W", "action": "archive"}
        self.assertEqual(self.tool("t3_thread_organize", given).returncode, 2)
        self.assertEqual(self.run_home("no-result", "main", "W", "").returncode, 1)
        self.assertEqual(self.run_home("no-result", "main", "W", "crashed", thread="other").returncode, 1)
        self.assertEqual(self.run_home("no-result", "main", "W", "crashed").returncode, 0)
        self.assertEqual(self.tool("t3_thread_organize", given).returncode, 0)
        self.run_home("adopt", "main", "old", "from before")  # never asked for the list
        self.assertEqual(self.tool("t3_thread_organize", {**given, "threadId": "old"}).returncode, 0)

    def test_settling_a_worker_ends_ownership(self):
        self.run_home("claim", "main")
        self.launch()
        given = {"threadId": "W", "action": "settle"}
        self.run_home("no-result", "main", "W", "a test")
        self.assertEqual(self.tool("t3_thread_organize", given).returncode, 0)
        self.assertEqual(self.tool("t3_thread_organize", {**given, "action": "pin"}, event="post-tool").returncode, 0)
        self.assertIn("W", self.threads()["workers"])
        self.assertEqual(self.tool("t3_thread_organize", given, event="post-tool").returncode, 0)
        self.assertEqual(self.threads()["workers"], {})

    def test_ordinary_threads_are_not_restricted(self):
        self.run_home("claim", "main")
        self.assertEqual(self.tool("t3_thread_send", {"threadId": "x"}, thread="other").returncode, 0)
        self.assertEqual(self.run_home("adopt", "main", "x", "t", thread="other").returncode, 1)

    def test_workers_never_start_in_home(self):
        self.run_home("claim", "main")
        for given in ({}, {"projectId": "home-id"}):
            self.assertEqual(self.tool("t3_thread_launch", given).returncode, 2)
        self.assertEqual(self.tool("delegate_task", {"task": "x"}).returncode, 2)
        # Local delegate_task refuses target.projectId on T3's side and inherits the parent's T3 project;
        # on Pi it is also limited to short research/review helpers.
        self.assertEqual(self.tool("delegate_task", {"task": "x", "role": "research", "target": {"providerInstanceId": "homePi"}}).returncode, 0)
        self.assertEqual(self.tool("delegate_task", {"task": "x", "role": "research", "target": {"projectId": "home-id", "providerInstanceId": "homePi"}}).returncode, 2)
        self.assertEqual(self.tool("delegate_task", {"task": "x", "role": "research", "target": {"projectId": "p", "providerInstanceId": "homePi"}}).returncode, 0)
        self.assertEqual(self.tool("create_threads", {"threads": []}).returncode, 2)

    def test_pi_delegate_task_is_only_for_small_helpers(self):
        self.run_home("claim", "main")
        settings = self.temp / "t3/userdata/settings.json"
        settings.parent.mkdir(parents=True, exist_ok=True)
        settings.write_text(json.dumps({"providerInstances": {
            "pi": {"driver": "pi"}, "homePi": {"driver": "pi"}, "homeWorker": {"driver": "claudeAgent"}}}))

        def launch(role=None):
            given = {"task": "build the feature", "title": "t: x",
                     "target": {"providerInstanceId": "homePi", "driverKind": "pi", "model": "opencode-go/m"}}
            if role is not None:
                given["role"] = role
            return self.tool("delegate_task", given)

        for role in (None, "implementation", "general", "design", "test"):
            refused = launch(role)
            self.assertEqual(refused.returncode, 2, role)
            self.assertIn("t3_thread_launch", refused.stderr)
        self.assertEqual(launch("research").returncode, 0)
        self.assertEqual(launch("review").returncode, 0)
        # Non-Pi subagents keep their existing behavior; real Pi threads still start via t3_thread_launch.
        self.assertEqual(self.tool("delegate_task", {"task": "build", "role": "implementation",
                                                     "target": {"providerInstanceId": "homeWorker", "driverKind": "claudeAgent"}}).returncode, 0)
        self.assertEqual(self.tool("t3_thread_launch", {
            "title": "task: real worker", "projectId": "p", "message": self.BRIEF,
            "modelSelection": {"instanceId": "homePi", "model": "opencode-go/m"}}).returncode, 0)
        self.assertEqual(self.tool("create_threads", {"threads": []}).returncode, 2)

    # saving

    def test_stop_reminds_once_until_saved(self):
        self.run_home("claim", "main")
        self.assertEqual(self.run_home("hook", "stop").returncode, 0)
        (self.home / "MEMORY.md").write_text("new")
        self.assertEqual(self.run_home("hook", "stop").returncode, 2)
        self.assertEqual(self.run_home("hook", "stop", payload={"stop_hook_active": True}).returncode, 0)
        self.assertEqual(self.run_home("hook", "stop", thread="other").returncode, 0)
        self.assertEqual(self.run_home("save", "note").returncode, 0)
        self.assertEqual(self.run_home("hook", "stop").returncode, 0)

    def test_stop_notices_workers_missing_from_backlog(self):
        self.run_home("claim", "main")
        self.launch()
        self.assertIn("missing from agents/main/backlog.md", self.run_home("hook", "stop").stderr)

    def test_stop_checks_the_decision_inbox(self):
        self.run_home("claim", "main")
        (self.home / "agents/main/backlog.md").write_text("# Backlog\n\n## job\n- status: waiting for user\n")
        self.run_home("save", "task")
        stop = self.run_home("hook", "stop")
        self.assertEqual(stop.returncode, 2)
        self.assertIn("without a decision in the inbox: job", stop.stderr)
        done = subprocess.run(["bun", "tools/decisions/cli.ts", "ask", "job-go", "--task", "job", "--question", "Go?",
                               "--why", "Ready.", "--open", "--agent", "main"], cwd=self.home, capture_output=True,
                              text=True, env={k: v for k, v in os.environ.items()
                                              if k not in ("T3CODE_THREAD_ID", "DECISIONS_HOME", "SUPER_HOME")})
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.run_home("save", "asked")
        self.assertEqual(self.run_home("hook", "stop").returncode, 0)

    def test_stop_ignores_files_of_other_superagents(self):
        self.run_home("claim", "main")
        other = next((p.parent.name for p in self.home.glob("agents/*/role.md") if p.parent.name != "main"), "other")
        (self.home / f"agents/{other}").mkdir(parents=True, exist_ok=True)
        if not (self.home / f"agents/{other}/role.md").exists():
            (self.home / f"agents/{other}/role.md").write_text("# Other\n")
        (self.home / f"agents/{other}/notes.md").write_text("theirs")
        self.assertEqual(self.run_home("hook", "stop").returncode, 0)
        (self.home / "agents/main/notes.md").write_text("mine")
        stop = self.run_home("hook", "stop")
        self.assertEqual(stop.returncode, 2)
        self.assertIn("agents/main/notes.md", stop.stderr)
        self.assertNotIn(other, stop.stderr)

    def test_stop_waits_for_a_running_save(self):
        self.run_home("claim", "main")
        self.git("commit", "--allow-empty", "-m", "[home] not pushed yet")
        self.assertIn("not pushed", self.run_home("hook", "stop").stderr)
        with open(self.home / ".git/home.lock", "w") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            self.assertEqual(self.run_home("hook", "stop").returncode, 0)

    def test_stop_reads_the_last_message(self):
        self.run_home("claim", "main")
        session = self.temp / "session.jsonl"
        def stop(prompt, text):
            session.write_text(json.dumps({"type": "user", "timestamp": "2026-01-01T00:00:00Z",
                                           "message": {"content": prompt}}) + "\n")
            return self.run_home("hook", "stop", payload={"transcript_path": str(session),
                                                          "last_assistant_message": text})
        worker = '[T3 Code: the agent in T3 thread "W" sent this message, not the user.] done'
        self.assertEqual(stop("do it", "Shall I? I still need your answer.").returncode, 0)
        self.assertEqual(stop(worker, "All merged.").returncode, 0)
        stopped = stop(worker, "All merged. I still need your answer on the backup.")
        self.assertEqual(stopped.returncode, 2)
        self.assertIn("has no card", stopped.stderr)
        self.assertEqual(stop(worker, "I still need your answer on the backup.").returncode, 0)

    def test_a_broken_inbox_never_blocks_a_turn(self):
        self.run_home("claim", "main")
        (self.home / "tools/decisions/check.ts").write_text("throw new Error('x')")
        self.run_home("save", "broken")
        stop = self.run_home("hook", "stop")
        self.assertEqual(stop.returncode, 0)
        self.assertIn("not checked", stop.stderr)

    def test_save_splits_commits(self):
        (self.home / "MEMORY.md").write_text("new")
        (self.home / "README.md").write_text("new")
        self.assertEqual(self.run_home("save", "both").returncode, 0)
        self.assertEqual(self.git("log", "-2", "--format=%s").stdout.split("\n")[:2], ["[private] both", "[home] both"])

    def test_an_unsaved_answer_survives_a_pull(self):
        """Another machine pushed first, so saving has to pull while a card is changed but not saved."""
        inbox = self.home / "agents/main/decisions"
        inbox.mkdir(exist_ok=True)
        (inbox / "card.json").write_text("{}")
        self.run_home("save", "card")
        clone = self.temp / "clone"
        subprocess.run(["git", "clone", "-q", str(self.temp / "remote"), str(clone)], check=True)
        (clone / "theirs.md").write_text("x")
        for args in (["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], ["push", "-q"]):
            subprocess.run(["git", "-C", str(clone), *args], check=True)
        (inbox / "card.json").write_text('{"answer": 1}')
        (self.home / "MEMORY.md").write_text("new")
        holder = sqlite3.connect(self.home / "agents/.decisions.lock", isolation_level=None)
        holder.execute("BEGIN IMMEDIATE")
        busy = self.run_home("save", "note", "MEMORY.md")
        self.assertIn("inbox is busy", busy.stderr)
        self.assertEqual((inbox / "card.json").read_text(), '{"answer": 1}')
        holder.close()
        saved = self.run_home("save", "note", "MEMORY.md")
        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertTrue((self.home / "theirs.md").exists())
        self.assertEqual((inbox / "card.json").read_text(), '{"answer": 1}')
        self.assertEqual(self.git("status", "--porcelain").stdout.strip(), "M agents/main/decisions/card.json")

    def test_save_handles_deleted_files_and_odd_names(self):
        (self.home / "wiki").mkdir(exist_ok=True)
        (self.home / "wiki/ünlü sayfa.md").write_text("x")
        (self.home / "projects.md").write_text("temp")
        self.run_home("save", "prep")
        (self.home / "projects.md").unlink()
        self.assertEqual(self.run_home("save", "odd").returncode, 0)
        self.assertEqual(self.git("status", "--porcelain").stdout, "")

    def test_save_refuses_a_path_that_is_not_there(self):
        result = self.run_home("save", "note", "no-such-folder/note.md")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Nothing saved", result.stderr + result.stdout)

    def test_save_handles_moves_already_staged(self):
        self.git("mv", "projects.md", "wiki/moved.md")
        saved = self.run_home("save", "move")
        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertEqual(self.git("status", "--porcelain").stdout, "")

    def test_save_refuses_secrets(self):
        (self.home / "MEMORY.md").write_text("ghp_" + "a" * 36)
        self.assertEqual(self.run_home("save", "oops").returncode, 1)
        self.assertEqual(self.git("diff", "--cached", "--name-only").stdout, "")

    def test_commit_messages_are_enforced(self):
        (self.home / "MEMORY.md").write_text("new")
        self.git("add", "-A")
        self.assertNotEqual(self.git("commit", "-m", "no prefix").returncode, 0)
        self.assertNotEqual(self.git("commit", "-m", "[home] wrong side").returncode, 0)
        self.assertEqual(self.git("commit", "-m", "[private] right").returncode, 0)

    def test_save_reports_a_failed_push(self):
        self.git("remote", "set-url", "origin", str(self.temp / "gone"))
        (self.home / "MEMORY.md").write_text("new")
        failed = self.run_home("save", "offline")
        self.assertEqual(failed.returncode, 1)
        self.assertIn("NOT pushed", failed.stderr)

    def test_save_without_remote_commits_locally(self):
        self.git("remote", "remove", "origin")
        self.assertEqual(self.run_home("claim", "main").returncode, 0)
        (self.home / "MEMORY.md").write_text("new")
        (self.home / "README.md").write_text("new")
        saved = self.run_home("save", "local only")
        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertIn("committed locally (no remote configured)", saved.stdout)
        self.assertEqual(self.git("log", "-2", "--format=%s").stdout.split("\n")[:2],
                         ["[private] local only", "[home] local only"])
        self.assertEqual(self.git("status", "--porcelain").stdout, "")
        stopped = self.run_home("hook", "stop")
        self.assertEqual(stopped.returncode, 0, stopped.stderr)

    # T3 Code settings

    def test_t3_apply_changes_only_listed_settings(self):
        data = self.temp / "t3/userdata"
        data.mkdir(parents=True)
        (data / "settings.json").write_text('{"keep": 1, "defaultTheme": "old"}')
        (self.home / "orchestrators/t3/projects.json").write_text('[{"title": "a", "path": "{home}"}, '
                                                                 '{"title": "gone", "path": "/nope"}]')
        cli = self.temp / "cli"
        cli.write_text(f'#!/bin/sh\necho "$@" >> {self.temp}/calls\necho "already registered" >&2\nexit 1\n')
        cli.chmod(0o755)
        extra = {"T3CODE_HOME": str(self.temp / "t3"), "T3CODE_CLI_PATH": str(cli)}
        self.assertEqual(self.run_home("t3", "check", extra=extra).returncode, 1)
        applied = self.run_home("t3", "apply", extra=extra)
        self.assertEqual(applied.returncode, 0, applied.stderr)
        after = json.loads((data / "settings.json").read_text())
        self.assertEqual(after["keep"], 1)
        self.assertEqual(after["worktreesDirectory"], str(self.home / "worktrees"))
        self.assertIn('"old"', (data / "settings.json.before-home").read_text())
        self.assertEqual((self.temp / "calls").read_text(), f"project add {self.home} --title a\n")
        self.assertEqual(self.run_home("t3", "check", extra=extra).returncode, 0)

    def test_t3_apply_without_projects_file_succeeds(self):
        data = self.temp / "t3/userdata"
        data.mkdir(parents=True)
        (data / "settings.json").write_text("{}")
        projects = self.home / "orchestrators/t3/projects.json"
        if projects.exists():
            projects.unlink()
        extra = {"T3CODE_HOME": str(self.temp / "t3")}
        applied = self.run_home("t3", "apply", extra=extra)
        self.assertEqual(applied.returncode, 0, applied.stderr)
        self.assertIn("orchestrators/t3/projects.json", applied.stdout)

    def test_t3_apply_keeps_the_users_providers(self):
        data = self.temp / "t3/userdata"
        data.mkdir(parents=True)
        mine = {"claudeAgent": {"driver": "claudeAgent", "usageAccess": "allowed"}, "pi": {"driver": "pi", "enabled": True}}
        (data / "settings.json").write_text(json.dumps({"providerInstances": {**mine, "homeWorker": {"accentColor": "red"}}}))
        (self.home / "orchestrators/t3/projects.json").write_text("[]")
        extra = {"T3CODE_HOME": str(self.temp / "t3")}
        self.assertEqual(self.run_home("t3", "apply", extra=extra).returncode, 0)
        after = json.loads((data / "settings.json").read_text())["providerInstances"]
        worker = after.pop("homeWorker")
        pi_worker = after.pop("homePi")
        self.assertEqual(after, mine)
        self.assertEqual(worker["config"]["launchArgs"], f"--plugin-dir {self.home}/tools")
        self.assertEqual(pi_worker["config"]["launchArgs"], f"--extension {self.home}/orchestrators/pi/extension.ts")
        self.assertEqual(pi_worker["driver"], "pi")
        self.assertEqual(worker["accentColor"], "red")
        self.assertEqual(self.run_home("t3", "check", extra=extra).returncode, 0)

    def test_superhome_json_decisions_false_turns_decisions_off(self):
        (self.home / ".superhome.json").write_text(json.dumps({"schemaVersion": 1, "decisions": False}))
        claimed = self.run_home("claim", "main")
        self.assertEqual(claimed.returncode, 0)
        self.assertNotIn("# Decision inbox", claimed.stdout)
        started = self.run_home("hook", "session-start")
        self.assertNotIn("# Decision inbox", started.stdout)
        # The brief gate is off too.
        given = {"title": "t: x", "projectId": "p", "message": "Build it."}
        self.assertEqual(self.tool("t3_thread_launch", given).returncode, 0)
        # The stop hook no longer asks for decision cards.
        (self.home / "agents/main/backlog.md").write_text("# Backlog\n\n## job\n- status: waiting for user\n")
        self.run_home("save", "task")
        stopped = self.run_home("hook", "stop")
        self.assertEqual(stopped.returncode, 0, stopped.stderr)
        self.assertNotIn("Decision inbox", stopped.stderr)
        # And setup leaves the inbox uninstalled.
        bin_dir = self.temp / "bin"
        bin_dir.mkdir()
        bun = bin_dir / "bun"
        bun.write_text(f"#!/bin/sh\necho called > {self.temp}/bun-called\n")
        bun.chmod(0o755)
        setup = self.run_home("setup", extra={"PATH": f"{bin_dir}:{os.environ['PATH']}"})
        self.assertEqual(setup.returncode, 0, setup.stderr)
        self.assertFalse((self.temp / "bun-called").exists())

    def test_superhome_json_decisions_true_or_absent_keeps_decisions_on(self):
        claimed = self.run_home("claim", "main")
        self.assertEqual(claimed.returncode, 0)
        self.assertIn("# Decision inbox", claimed.stdout)
        # No marker at all behaves like true.
        (self.home / ".superhome.json").unlink()
        loaded = self.run_home("hook", "session-start").stdout
        self.assertIn("# Decision inbox", loaded)
        refused = self.tool("t3_thread_launch", {"title": "t: x", "projectId": "p", "message": "Build it."})
        self.assertIn("orchestrators/t3.md", refused.stderr)

    def test_track_and_settle_without_decisions(self):
        shutil.rmtree(self.home / "tools/decisions", ignore_errors=True)
        self.assertEqual(self.run_home("claim", "main").returncode, 0)
        self.assertEqual(self.run_home("track", "main", "W1", "demo: run").returncode, 0)
        data = json.loads((self.home / "agents/main/threads.json").read_text())
        self.assertIn("W1", data["workers"])
        self.assertEqual(self.run_home("settle", "main", "W1").returncode, 0)
        data = json.loads((self.home / "agents/main/threads.json").read_text())
        self.assertNotIn("W1", data["workers"])
        self.assertIn("W1", data["settled"])
        # Stopping without tools/decisions must succeed cleanly (no inbox error).
        stopped = self.run_home("hook", "stop", payload={"last_assistant_message": "Which option?"})
        self.assertNotIn("Decision inbox", stopped.stderr)

    def test_super_home_env_points_to_external_decisions(self):
        ext = self.temp / "ext-super"
        shutil.copytree(self.home / "tools/decisions", ext / "tools/decisions", symlinks=True)
        shutil.rmtree(self.home / "tools/decisions")
        done = self.run_home("status", extra={"SUPER_HOME": str(ext)})
        self.assertEqual(done.returncode, 0, done.stderr)


if __name__ == "__main__":
    unittest.main()
