#!/usr/bin/env python3
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import lint_adapter as la
import rules
import system
from stand_in_program import stand_in_program

T = Path(tempfile.mkdtemp()).resolve()
la.LINT_HOME = T / "lint"

passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def fake(name: str, body: str) -> str:
    path = T / "bin" / name
    path.parent.mkdir(exist_ok=True)
    return str(stand_in_program(path, f"#!/bin/sh\n{body}\n"))


REPO = T / "api"
REPO.mkdir()
(REPO / "pyproject.toml").write_text("[project]\nname = 'api'\n")
subprocess.run(["git", "-C", str(REPO), "init", "-q"], check=True)
SRC = str(REPO / "src" / "a.py")

ESLINT = [{"filePath": SRC, "messages": [{"line": 3, "ruleId": "no-var", "message": "Unexpected  var."}]}]
RUFF = [{"filename": SRC, "location": {"row": 7}, "code": "F401", "message": "`os` imported but unused"}]
SARIF = {"runs": [{"results": [{"ruleId": "S1", "message": {"text": "Bad thing"}, "locations": [
    {"physicalLocation": {"artifactLocation": {"uri": "src/a.py"}, "region": {"startLine": 9}}}]}]}]}
PLAIN = "src/a.py:12:4: E501 Line too long\nnot a finding\nlib/b.js:2 something odd\n"

ok("A1 ESLint JSON: path made relative, rule, line, message tidied",
   la.read(json.dumps(ESLINT), REPO, "yours")
   == [{"set": "yours", "path": "src/a.py", "line": 3, "rule": "no-var", "message": "Unexpected var."}])
ok("A2 Ruff JSON reads row and code",
   la.read(json.dumps(RUFF), REPO, "yours")[0] == {"set": "yours", "path": "src/a.py", "line": 7, "rule": "F401",
                                                        "message": "`os` imported but unused"})
ok("A3 SARIF reads the first location",
   la.read(json.dumps(SARIF), REPO, "repository")[0] == {"set": "repository", "path": "src/a.py", "line": 9,
                                                         "rule": "S1", "message": "Bad thing"})
plain = la.read(PLAIN, REPO, "repository")
ok("A4 plain file:line lines: rule from a leading code, else 'lint'; other lines skipped",
   [(f["path"], f["line"], f["rule"]) for f in plain] == [("src/a.py", 12, "E501"), ("lib/b.js", 2, "lint")])
ok("A5 empty or unknown JSON gives no findings", la.read("[]", REPO, "x") == [] and la.read("{}", REPO, "x") == [])
ok("A6 a path outside the repository stays as written",
   la.relative("/elsewhere/z.py", REPO) == "/elsewhere/z.py")

ok("A7 Windows words: a path with a drive is read whole, and an unknown program is named",
   la.PLAIN.match("C:\\w\\a.py:12:4: E501 long")["path"] == "C:\\w\\a.py"
   and la.NO_PROGRAM.search("'eslint' is not recognized as an internal or external command,\r\n")[2] == "eslint")

ok("B1 framework_of sees python from pyproject.toml", la.framework_of(REPO) == "python")
rules.lint_repo = lambda repo: {"findings": [{"path": "src/a.py", "lines": [5, 6], "rule": "R3", "what": "E711: x"}],
                                "missing": ["ruff is not installed"]}
rules.repo_lint_command = lambda repo: f"{fake('lintit', 'echo src/a.py:4: W191 tidy this')} --all"
OWN_RUFF = T / "lint" / "python" / ("Scripts" if system.WINDOWS else "bin") / "ruff"
OWN_RUFF.parent.mkdir(parents=True)
stand_in_program(OWN_RUFF, f"#!/bin/sh\necho '{json.dumps(RUFF)}'; exit 1\n")
got = la.run_sets(REPO)
ok("B2 run_sets runs all three sets and tags each finding with its set",
   got["framework"] == "python"
   and sorted((f["set"], f["rule"]) for f in got["findings"])
   == [("built_in", "R3"), ("repository", "W191"), ("yours", "F401")]
   and got["missing"] == ["ruff is not installed"])
ok("B3 built-in switched off leaves only the other two sets",
   {f["set"] for f in la.run_sets(REPO, builtin_on=False)["findings"]} == {"repository", "yours"})
rules.repo_lint_command = lambda repo: "no-such-linter-xyz ."
ok("B4 a lint command not on this computer is named in missing in plain words, not raised",
   f"no-such-linter-xyz isn't installed, so {REPO.name} wasn't checked. Install it to check this repository." in la.run_sets(REPO)["missing"])
rules.repo_lint_command = lambda repo: fake("crash", "echo boom >&2; exit 2")
ok("B5 a command that crashes with no findings says how it stopped",
   any("stopped with 2" in m and "boom" in m for m in la.run_sets(REPO)["missing"]))
NODE_SAYS = "Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@eslint/js' imported from /w/desktop/eslint.config.mjs"
rules.repo_lint_command = lambda repo: fake("eslint-no-module", f'echo "Oops! Something went wrong! :(" >&2; echo "{NODE_SAYS}" >&2; exit 2')
ok("B7 a linter that runs but misses a module its config needs names that module, and says the repository wasn't fully checked",
   la.run_sets(REPO)["missing"][-1] == f"@eslint/js isn't installed, so {REPO.name} wasn't fully checked. Install it to check this repository.")
rules.repo_lint_command = lambda repo: fake("npm-run-lint", 'echo "sh: 1: eslint: not found" >&2; exit 127')
ok("B8 a lint script whose linter is not installed names the linter, not the exit code",
   la.run_sets(REPO)["missing"][-1] == f"eslint isn't installed, so {REPO.name} wasn't checked. Install it to check this repository.")
ok("B6 react with no generated rules file says so instead of running",
   la.yours(REPO, "react") == ([], ["yours: no react rules are set in Settings › Lint"]))

rules.repo_lint_command = lambda repo: None
got = la.run_sets(REPO)
ok("C1 keys_by_set lists only the sets that ran, each key once",
   got["ran"] == ["built_in", "yours"]
   and {s: len(k) for s, k in la.keys_by_set(got).items()} == {"built_in": 1, "yours": 1})
(T / "lint" / "builtin.json").write_text(json.dumps({la.repo_key(REPO): False}))
ok("C2 the built-in switch saved by Settings › Lint is read when no switch is passed",
   la.run_sets(REPO)["ran"] == ["yours"])
ok("C4 a line moving does not make a finding new",
   la.key({"set": "yours", "rule": "F", "path": "p", "line": 1, "message": "m"})
   == la.key({"set": "yours", "rule": "F", "path": "p", "line": 9, "message": "m"}))

print(f"test_lint_adapter: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
