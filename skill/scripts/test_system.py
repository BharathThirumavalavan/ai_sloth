#!/usr/bin/env python3
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import disk
import group
import notepad_mcp
import system
from run_group import run_group

T = Path(tempfile.mkdtemp(prefix="slsys.", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
ECHO = "require('net').createServer((c) => c.pipe(c)).listen(process.argv[1], () => console.log('up'))"
HOLD = "import disk, sys\nwith disk.locked(sys.argv[1]):\n    print('held', flush=True)\n    sys.stdin.readline()\n    open(sys.argv[2], 'w').close()\n"
passed = failed = 0


def check(name: str, got: object, want: object) -> None:
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def with_environment(name: str, value: str | None, call: object) -> object:
    before = os.environ.pop(name, None)
    if value is not None:
        os.environ[name] = value
    try:
        return call()
    finally:
        os.environ.pop(name, None)
        if before is not None:
            os.environ[name] = before


def check_commands() -> None:
    own = [sys.executable, "-I", "-X", "utf8", str(Path(system.__file__).resolve().parent / "ptyctl.py")]
    with_environment("AI_SLOTH_PY", None, lambda: (
        check("a script of ours runs in this Python, in UTF-8, when no other is chosen",
              system.script_command(Path("a.py"), "x"), [sys.executable, "-X", "utf8", "a.py", "x"]),
        check("the terminal command is the engine's own", with_environment("HC", None, system.terminal_command), own),
        check("the hc launcher is never run: its Python is",
              with_environment("HC", str(Path("/x/skill/scripts/hc")), system.terminal_command), own),
        check("a terminal command of the user's own is run as it is", with_environment("HC", "/x/bin/hc", system.terminal_command), ["/x/bin/hc"]),
        check("a stand-in written in Python runs on every system", with_environment("HC", "fake_hc.py", system.terminal_command),
              [sys.executable, "-X", "utf8", "fake_hc.py"]),
    ))
    check("an app name that could not be a file name is refused", with_environment("AI_SLOTH_APP_NAME", "../x", system.app_name), "ai_sloth")


def check_words() -> None:
    check("a word of a bash command is quoted only when it must be", system.shell_command(["run", "a b", "/x/y"]), "run 'a b' /x/y")
    on_windows = system.WINDOWS
    try:
        system.WINDOWS = False
        check("Linux and macOS: a path is left as it is", system.shell_path("./a\\b/"), "./a\\b/")
        check("Linux and macOS: a rule's path starts with two slashes", system.rule_path("/home/x"), "//home/x")
        system.WINDOWS = True
        check("Windows: a path in a bash command has forward slashes",
              system.shell_command([r"C:\My Apps\python.exe", "x"]), "'C:/My Apps/python.exe' x")
        check("Windows: a rule's path names the drive as Claude Code does", system.rule_path(r"C:\Users\x"), "//c/Users/x")
    finally:
        system.WINDOWS = on_windows


def check_files() -> None:
    folder, link = T / "folder", T / "link"
    folder.mkdir()
    system.link_folder(folder, link)
    (link / "note").write_text("one", encoding="utf-8")
    check("a folder link leads to its folder and is known as a link",
          [(folder / "note").read_text(encoding="utf-8"), system.is_folder_link(link), system.is_folder_link(folder)], ["one", True, False])
    with (folder / "note").open(encoding="utf-8"):
        disk.save(folder / "note", "two\n")
    check("a file open in another program is still saved, and nothing is left beside it",
          [(folder / "note").read_bytes(), [f.name for f in folder.iterdir()]], [b"two\n", ["note"]])


def check_input_and_change_time() -> None:
    made_then_changed = os.stat_result((0,) * 7 + (0, 20, 10))
    on_windows = system.WINDOWS
    try:
        system.WINDOWS = False
        check("off Windows requests are read from the input itself, as before", system.private_input() is sys.stdin, True)
        check("off Windows a file's change time is its ctime, as before", system.changed_at(made_then_changed), 10)
        system.WINDOWS = True
        check("on Windows a file's change time is when it was written, not made", system.changed_at(made_then_changed), 20)
    finally:
        system.WINDOWS = on_windows


def check_lock() -> None:
    lock, done = T / "lock", T / "done"
    with subprocess.Popen([sys.executable, "-c", HOLD, str(lock), str(done)], cwd=Path(__file__).resolve().parent,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as holder:
        holder.stdout.readline()
        holder.stdin.write(b"\n")
        holder.stdin.flush()
        with disk.locked(lock):
            check("a lock held by another program is waited for", done.exists(), True)
    held, waited = threading.Event(), []

    def hold_briefly() -> None:
        with disk.locked(lock):
            held.set()
            time.sleep(0.1)

    holding = threading.Thread(target=hold_briefly)
    holding.start()
    held.wait()
    started = time.monotonic()
    with disk.locked(lock):
        waited.append(time.monotonic() - started)
    holding.join()
    check("a lock is taken as soon as it is free, not at the next look a second later", 0.05 < waited[0] < 0.6, True)


def check_channel() -> None:
    address = r"\\.\pipe\slsys-test" if system.WINDOWS else str(T / "echo.sock")
    try:
        system.connect(address)
        refused = False
    except OSError:
        refused = True
    check("no program at the address: an error the callers catch", refused, True)
    with subprocess.Popen([shutil.which("node"), "-e", ECHO, address], stdout=subprocess.PIPE) as server:
        server.stdout.readline()
        with system.connect(address) as channel:
            channel.settimeout(10)
            channel.sendall("héllo\n".encode())
            check("bytes go to Node's local socket and come back", channel.recv(4096), "héllo\n".encode())
            channel.settimeout(0.05)
            try:
                late = channel.recv(4096)
            except TimeoutError:
                late = "timed out"
            check("an answer that does not come ends in a timeout", late, "timed out")
            server.kill()
            channel.settimeout(10)
            check("the other side gone: an empty answer", channel.recv(4096), b"")


def check_card_address() -> None:
    task, link = T / "task", T / "task-link"
    task.mkdir()
    system.link_folder(task, link)
    on_windows = system.WINDOWS
    try:
        system.WINDOWS = True
        check("Windows: the window and a session wait at one address for a card, by the task's link or its folder",
              notepad_mcp.answer_address(link, "a1"), notepad_mcp.answer_address(task, "a1"))
    finally:
        system.WINDOWS = on_windows


def check_long_text() -> None:
    done = run_group("x" * 200_000, "sloth-long")
    check("a text longer than a command line may be reaches group.sh", (done.returncode, done.stdout[:9]), (0, group.HELP.read_text(encoding="utf-8")[:9]))


def check_git_reader() -> None:
    launcher, real = T / "Git/cmd/git.exe", T / "Git/mingw64/bin/git.exe"
    for file in (launcher, real):
        file.parent.mkdir(parents=True)
        file.write_bytes(b"")
    check("git: the launcher on Windows' PATH leads to the git it starts",
          system.git_behind_launcher(str(launcher)), real)
    real.unlink()
    check("git: any other git, or none, is used as it is",
          [system.git_behind_launcher(x) for x in (str(launcher), "/usr/bin/git", None)], [None, None, None])
    program, env = system.git_reader()
    answer = subprocess.run([program, "--version"], capture_output=True, text=True, check=True,
                            env={**os.environ, **env})
    check("git: the git used for reading runs", answer.stdout.startswith("git version"), True)


def check_programs() -> None:
    check("bash is found and runs", subprocess.run([system.bash_program(), "-c", "echo hi"], capture_output=True, check=True).stdout, b"hi\n")
    child = subprocess.Popen([sys.executable, "-c", "input()"], stdin=subprocess.PIPE, **system.detached())
    system.stop_tree(child)
    check("a program started on its own is stopped", child.wait(timeout=30) != 0, True)
    child.stdin.close()


check_commands()
check_words()
check_files()
check_input_and_change_time()
check_lock()
check_channel()
check_card_address()
check_long_text()
check_git_reader()
check_programs()
shutil.rmtree(T)
print(f"system: {passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
