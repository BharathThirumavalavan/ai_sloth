#!/usr/bin/env python3
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import db
from stand_in_program import stand_in_program

T = Path(tempfile.mkdtemp()).resolve()
os.environ["AI_SLOTH_LINT_HOME"] = str(T / "lint")
DESKTOP = Path(__file__).resolve().parent.parent.parent / "desktop"
SPEC = importlib.util.spec_from_file_location("lint_settings", DESKTOP / "lint_settings.py")
lz = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lz)
lint_adapter = sys.modules["lint_adapter"]
REACT = T / "lint" / "react"
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def git(repo: Path, *args: str) -> None:
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


def fake(name: str, body: str) -> str:
    path = T / "bin" / name
    path.parent.mkdir(exist_ok=True)
    return str(stand_in_program(path, f"#!/bin/sh\n{body}\n"))


def rules_of(framework: str) -> dict:
    repo = next(r for r in lz.lint_settings("t1", G)["repos"] if r["framework"] == framework)
    return {r["name"]: r for r in repo["yours"]["rules"]}


def repos() -> dict:
    return {r["name"]: r for r in lz.lint_settings("t1", G)["repos"]}


WORK = T / "work"
WEB, API = WORK / "web", WORK / "api"
WEB.mkdir(parents=True)
API.mkdir()
(WEB / "package.json").write_text(json.dumps({"dependencies": {"react": "19"}, "scripts": {"lint": "eslint ."}}))
(API / "pyproject.toml").write_text("[project]\nname = 'api'\n")
for repo in (WEB, API):
    git(repo, "init", "-q")
git(WEB, "remote", "add", "origin", "https://github.com/me/web.git")
G = T / "group"
G.mkdir()
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(WORK)}}))
USER = T / "mine" / "eslint.config.mjs"
USER.parent.mkdir()
USER.write_text("export default { rules: { 'no-var': 'error', eqeqeq: 'warn' } };\n")
RULE = T / "mine" / "no-todo.js"
RULE.write_text("export default { create: () => ({}) };\n")
OLD = T / "mine" / ".eslintrc.json"
OLD.write_text('{"rules": {"semi": "error"}}')

s = lz.lint_settings("t1", G)
web, api = repos()["web"], repos()["api"]
ok("L1 lint_settings: framework from each repository's files, built-in on, its own lint command or none",
   s["ok"] and (web["framework"], web["repo_command"], web["builtin_on"]) == ("react", "npm run lint", True)
   and (api["framework"], api["repo_command"]) == ("python", None))
ok("L1b nothing has run yet", web["last"] == {"builtin": "not run", "repo": "not run", "yours": "not run"} and web["missing"] == [])
(G / "lint-missing.json").write_text(json.dumps({"api": ["Ruff isn't installed, so api wasn't checked. Install it to check this repository."]}))
ok("L1e what the last lint run could not check shows on that repository only",
   (repos()["api"]["missing"], repos()["web"]["missing"]) == (["Ruff isn't installed, so api wasn't checked. Install it to check this repository."], []))
(G / "lint-missing.json").unlink()
ok("L1c it names both files: the user's rules file and the generated file ai_sloth runs",
   web["yours"]["rules_file"].endswith("react/eslint.config.mjs")
   and web["yours"]["runs_file"].endswith("react/ai_sloth.config.mjs"))
ok("L1d Ruff shows the rules its file selects, Ruff's defaults E and F with no file",
   sorted(rules_of("python")) == ["E", "F"])

r = lz.lint_builtin_switch("t1", G, repository="web", on=False)
ok("L2 lint_builtin_switch keys by the repository's remote, and lint_settings reads it back",
   r["ok"] and json.loads((T / "lint" / "builtin.json").read_text()) == {"https://github.com/me/web.git": False}
   and not repos()["web"]["builtin_on"])
lz.lint_builtin_switch("t1", G, repository="api", on=False)
ok("L2b a repository with no remote is keyed by its folder",
   str(API.resolve()) in json.loads((T / "lint" / "builtin.json").read_text()))
ok("L2c an unknown repository is refused in words",
   "No task repository" in lz.lint_builtin_switch("t1", G, repository="x")["status"])

r = lz.lint_choose_file("t1", G, framework="react", file=str(OLD))
ok("L3 lint_choose_file refuses a JSON ESLint file with the reason, offering to convert it",
   not r["ok"] and r["convert"] and "ESLint 9" in r["status"])
r = lz.lint_choose_file("t1", G, framework="react", file=str(USER))
ok("L3b a JavaScript rules file is picked, and the user's file is left as it was",
   r["ok"] and lz.load_yours("react")["rules_file"] == str(USER.resolve()) and "yours" not in USER.read_text())
ok("L3c a rules file that exports one object, not a list, is still read",
   {"no-var", "eqeqeq"} <= set(rules_of("react")))

lz.NPX = fake("npx", "printf 'export default [{ rules: { semi: \"error\" } }];\\n' > eslint.config.mjs")
r = lz.lint_convert("t1", G, framework="react", file=str(OLD))
ok("L4 lint_convert runs ESLint's migration tool in the framework folder and picks the result",
   r["ok"] and Path(lz.load_yours("react")["rules_file"]) == REACT / "converted/eslint.config.mjs"
   and "semi" in rules_of("react"))
lz.NPX = fake("npx-broken", "echo 'no network' >&2; exit 1")
r = lz.lint_convert("t1", G, framework="react", file=str(OLD))
ok("L4b a failed conversion says why and keeps the rules file",
   "no network" in r["status"] and Path(lz.load_yours("react")["rules_file"]) == REACT / "converted/eslint.config.mjs")
lz.lint_choose_file("t1", G, framework="react", file=str(USER))

r = lz.lint_rule_add("t1", G, framework="react", level="warning", file=str(RULE))
mine = rules_of("react")["yours/no-todo"]
ok("L5 lint_rule_add copies the rule to rules/ and turns it on as yours/<name> at the level picked",
   r["ok"] and (REACT / "rules" / "no-todo.js").exists() and (mine["level"], mine["source"]) == ("warning", "file"))
ok("L5b Ruff has no Add rule, and a file that is not one .js rule is refused",
   not lz.lint_rule_add("t1", G, framework="python", file=str(RULE))["ok"]
   and not lz.lint_rule_add("t1", G, framework="react", file=str(USER))["ok"])

PLUGIN_DIR = "node_modules/eslint-plugin-demo"
PLUGIN_JS = "export default { rules: {}, configs: { recommended: { rules: { \"demo/strict\": \"error\" } } } };"
PLUGIN_PKG = '{"name":"eslint-plugin-demo","type":"module","main":"index.mjs"}'
lz.NPM = fake("npm", f"mkdir -p {PLUGIN_DIR} && printf '%s' '{PLUGIN_JS}' > {PLUGIN_DIR}/index.mjs "
                     f"&& printf '%s' '{PLUGIN_PKG}' > {PLUGIN_DIR}/package.json")
r = lz.lint_plugin_add("t1", G, framework="react", name="eslint-plugin-demo")
ok("L6 lint_plugin_add installs the package in the framework folder and its recommended rules come in",
   r["ok"] and rules_of("react")["demo/strict"]["source"] == "plugin:eslint-plugin-demo")
ok("L6b a name that is not an npm package, or Ruff, is refused before npm runs",
   not lz.lint_plugin_add("t1", G, framework="react", name="--global x")["ok"]
   and not lz.lint_plugin_add("t1", G, framework="python", name="x")["ok"])

r = lz.lint_rule_switch("t1", G, framework="react", name="eqeqeq", on=False)
ok("L7 lint_rule_switch turns a rule off in the generated file, never in the user's file",
   r["ok"] and not rules_of("react")["eqeqeq"]["on"] and "eqeqeq: 'warn'" in USER.read_text())
lz.lint_rule_switch("t1", G, framework="react", name="eqeqeq", on=True)
ok("L7b switching it back on restores it", rules_of("react")["eqeqeq"]["on"])
lz.lint_rule_switch("t1", G, framework="python", name="F", on=False)
ok("L7c a switched-off Ruff rule is passed with --ignore",
   lint_adapter.ruff_args(lz.load_yours("python"))[-2:] == ["--ignore", "F"] and not rules_of("python")["F"]["on"])

ok("L8 lint_rule_remove refuses a rule that comes with ESLint or Ruff",
   "only be switched off" in lz.lint_rule_remove("t1", G, framework="react", name="no-var")["status"]
   and not lz.lint_rule_remove("t1", G, framework="python", name="E")["ok"])
r = lz.lint_rule_remove("t1", G, framework="react", name="yours/no-todo")
ok("L8b removing your own rule drops it and its file",
   r["ok"] and "yours/no-todo" not in rules_of("react") and not (REACT / "rules" / "no-todo.js").exists())
r = lz.lint_rule_remove("t1", G, framework="react", name="demo/strict")
ok("L8c removing a plugin rule takes it out of the list", r["ok"] and "demo/strict" not in rules_of("react"))
ok("L9 an unknown framework is refused in words",
   all("not a framework" in f("t1", G, framework="go", name="x")["status"]
       for f in (lz.lint_rule_switch, lz.lint_rule_remove)))

IGNORED = {"id": "ab12cd34", "path": "src/a.js", "line": 3, "rule": "no-var", "code": "var a = 1;"}
(T / "lint" / "ignores.json").write_text(json.dumps([{**IGNORED, "repository": "https://github.com/me/web.git"}]))
ok("L10 lint_settings and lint_ignores show each repository's ignored lines",
   repos()["web"]["ignores"] == [IGNORED] and repos()["api"]["ignores"] == []
   and {r["name"]: r["ignores"] for r in lz.lint_ignores("t1", G)["repos"]} == {"web": [IGNORED], "api": []})
ok("L10b an unknown repository or a line not in its list is refused in words",
   not lz.lint_ignore_remove("t1", G, repo="x", id="ab12cd34")["ok"]
   and "not in this repository" in lz.lint_ignore_remove("t1", G, repo="api", id="ab12cd34")["error"])
r = lz.lint_ignore_remove("t1", G, repo="web", id="ab12cd34")
ok("L10c lint_ignore_remove drops the line and answers with the list left",
   r["ok"] and r["ignores"] == [] and json.loads((T / "lint" / "ignores.json").read_text()) == [])

print(f"test_lint_settings: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
