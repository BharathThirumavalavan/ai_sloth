#!/usr/bin/env python3
import http.server
import json
import threading

from try_command import T, finish, make_task, ok, rows, run, write

import model_checks
import ptyctl
import send_note
import text_checks

later = []
model_checks.check_later = lambda task, session, note: later.append(note)
task, old = make_task("t-1"), make_task("t-2", front="")
(task.folder / "talk-sent.jsonl").write_text('{"text":"fix the retry"}\n{"text":"what is the status?"}\n', encoding="utf-8")


def note(*args: str) -> tuple[int, str, str]:
    return run(send_note.run, task, *args)


def said(*args: str) -> str:
    return note(*args)[2]


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        self.send_response(500)
        self.end_headers()

    def log_message(self, *_: object) -> None:
        pass


ok("a session of another task is refused", "must be one of this task's sessions: chat1 chat2 " in said("x", "info", "Done."))
ok("a kind is info or question", "the kind must be info" in said("chat1", "shout", "Done."))
ok("an approval is a card", "asked with a card" in said("chat1", "approve", "Done."))
ok("a missing report file is named", "report file no.md not found" in said("chat1", "info", "Done.", "no.md"))
ok("nothing was sent yet", rows(task, "inbox.jsonl") == [])
code, out, err = note("chat1", "info", "Größe läuft. 予定", "re:2")
row = rows(task, "inbox.jsonl")[-1]
ok("a note reaches the inbox as written", (code, out, err) == (0, "ok\n", "") and row["text"] == "Größe läuft. 予定"
   and (row["re"], row["asked"], row["form"]) == (2, "what is the status?", "status"))
ok("a label that points back is a hint, never a refusal", "Hint: Test case 5 may point back" in note("chat1", "info", "Test case 5 fails.")[1])
code, out, err = note("chat1", "info", "Say go and I push.")
ok("asking for a yes in words is refused and kept", code == 1 and "asks for a yes in words" in err
   and rows(task, "notes/refused.jsonl")[-1]["text"] == "Say go and I push.")

ok("a question needs the question card", "add --question" in said("chat1", "question", "Pick."))
note("chat1", "question", "Pick.", "--question", "Colour?", "--choice", "Blue", "--choice", "Grün", "--question", "Why?", "--answer", "text")
ok("two questions on one card", rows(task, "inbox.jsonl")[-1]["ask"] == [
    {"question": "Colour?", "why": "", "changes": "", "if_no_answer": "", "answer": {"type": "one", "choices": ["Blue", "Grün"]}},
    {"question": "Why?", "why": "", "changes": "", "if_no_answer": "", "answer": {"type": "text", "choices": []}}])
many = [word for n in range(5) for word in ("--question", f"Q{n}?")]
ok("five questions are too many", "this one has 5" in said("chat1", "question", "Pick.", *many))
ok("no answer never means a push", "would commit, push" in said("chat1", "question", "Pick.", "--question", "a?", "--default", "I push it."))
ok("one choice is too few", "needs 2 to 6" in said("chat1", "question", "Pick.", "--question", "a?", "--choice", "x"))

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
threading.Thread(target=server.serve_forever, daemon=True).start()
port = server.server_address[1]
ok("a server that answers with an error page is up", note("chat1", "info", f"The app is running on http://127.0.0.1:{port}/x.")[0] == 0)
server.shutdown()
server.server_close()
ok("one that does not answer is refused", "does not answer now" in said("chat1", "info", f"The app is running on 127.0.0.1:{port}."))
ok("one with no address is refused", "names no address" in said("chat1", "info", "The server is up."))

note("chat1", "info", "Done.", "--image", write("s h@t é.png", "x"))
kept = rows(task, "inbox.jsonl")[-1]["files"][0]
ok("a picture is copied under a safe name", kept["name"] == "s h@t é.png" and (T / kept["path"]).read_text(encoding="utf-8") == "x"
   and "@" not in kept["path"].rsplit("attachments", 1)[1])
ok("a text file is no picture", "takes a png" in said("chat1", "info", "Done.", "--image", write("a.txt", "x")))
note("chat1", "info", "Done.", "--mermaid", write("d", "flowchart LR\n a-->b é\n"))
ok("a diagram travels with the note", rows(task, "inbox.jsonl")[-1]["mermaid"] == "flowchart LR\n a-->b é\n")
ok("one that is no diagram is refused", "The diagram: " in said("chat1", "info", "Done.", "--mermaid", write("d", "nope")))
FLOW = {"type": "flow", "question": "What?", "title": "T", "summary": "S", "nodes": [{"id": n, "label": n} for n in "abc"],
        "edges": [{"from": "a", "to": "b"}, {"from": "b", "to": "c"}]}
note("chat1", "info", "Done.", "--with", write("f.json", json.dumps(FLOW)))
ok("a picture spec travels with the note", rows(task, "inbox.jsonl")[-1]["picture"] == FLOW)
note("chat1", "info", "Done.", write("r.md", "# R\n\nbody é\n"))
ok("a report file becomes a document", "body é" in "".join(p.read_text(encoding="utf-8") for p in (task.folder / "docs").rglob("*.md")))

later.clear()
note("chat1", "info", "Which colour?")
ok("a question in the text is advice for the next note", "About your previous note" in note("chat1", "info", "Done.")[1])
note("chat1", "info", "The 'scanner login' works.")
ok("unknown phrases are checked after the note is sent", any("scanner login" in n["phrases"] for n in later))
ok("older tasks take no ai_sloth flags", "--term is for tasks" in run(send_note.run, old, "chat1", "info", "x", "--term", "a=b")[2])
later.clear()
ok("and their notes are read by the model afterwards", run(send_note.run, old, "chat1", "info", "Done.")[0] == 0 and "words" in later[0])

handed: list[dict] = []
ptyctl.ask = lambda req, **_: handed.append(req)
note("chat1", "info", "Links work\nAll four pass.")
item = handed[-1]["item"]
ok("a sent message is handed to the window at once, under the number it has in the file",
   [item["title"], item["body"], item["msg"], item["from"]] == ["Links work", "All four pass.", f"n{len(rows(task, 'inbox.jsonl'))}", "chat1"]
   and handed[-1]["folder"] == str(task.folder))
order: list[str] = []
ptyctl.ask = lambda *_, **__: order.append("shown")
look_up, text_checks.unexplained = text_checks.unexplained, lambda _: order.append("looked up") or ["Unexplained terms: ABC."]
ok("the user sees the message before its words are looked up, and the session still gets the hint",
   "Hint: Unexplained terms: ABC." in note("chat1", "info", "ABC is done.")[1] and order == ["shown", "looked up"])
text_checks.unexplained = look_up
ptyctl.ask = lambda req, **_: handed.append(req)
handed.clear()
said("chat1", "info", "")
note("chat1", "question", "Which one?", "--question", "Which one?", "--choice", "This one", "--choice", "That one")
ok("an empty message and a question are not handed over", not handed)
note("chat1", "info", "The first one.")
first = rows(task, "inbox.jsonl")[-1]
note("chat1", "info", "The second one.")
ok("a message handed over late keeps its own number", send_note.chat_line.shown(task.folder, first)["msg"] == f"n{len(rows(task, 'inbox.jsonl')) - 1}")


def closed(*_: object, **__: object) -> None:
    raise ConnectionRefusedError


ptyctl.ask = closed
before = len(rows(task, "inbox.jsonl"))
ok("with nobody listening the message is still sent and kept", note("chat1", "info", "Done.")[0] == 0 and len(rows(task, "inbox.jsonl")) == before + 1)
finish()
