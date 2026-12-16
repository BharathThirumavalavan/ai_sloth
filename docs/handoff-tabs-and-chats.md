# Handoff: file drag onto tabs (still broken) and Chats side bar (not started in code)

Written 8 Dec 2026. Worktree `alpha-int/.worktrees/cleanup`, branch `cleanup`, pull request 6.
Commit as `git -c user.name=BharathThirumavalavan -c user.email=t.bharathvignesh@gmail.com commit`, no AI attribution lines.
Unpushed commits: 0e8d701..dd7e5a9. The user pushes them with the GITHUB_TOKEN one-liner.

## 1. Tabs: what the user wants (their words, in order)

1. Drag a file from Files (the side bar) and drop it on the editor or the tab row. It opens as a **tab** in the
   pane it was dropped on. It must not type the file's path into the open file.
2. While dragging, the thing under the mouse looks like a tab, and the drop place is marked, like a tab.
3. Dropping on the left or right third of the editor opens it **side by side** (split), not as a new tab in the same pane.
4. "When I'm on a different tab and drag and drop, it should drop on the focused tab; it drops on the first tab."
   The user means: with several panes open, the drop must land in the pane they are looking at or dropped on, not in the first pane (g1).
5. Keep the limit of 3 panes. The user does not want it removed. Their problem is the wrong pane being picked, not the limit.
6. Many tabs: shrink like Chrome. Keep the start of the title visible ("123456789" → "1234…" → "12…"). Never hide the title completely.

**Status: the user says the tabs are still not working, after build dd7e5a9 was installed.** Which of 1 to 6 still fails was not said.
Ask for, or record, one screen recording first. The last one was `~/Videos/Screencasts/Screencast From 2026-12-08 20-50-38.webm`.
There is no ffmpeg; it was played frame by frame in Electron with `requestVideoFrameCallback`.

## 2. What was changed (commits)

| Commit | Change |
|---|---|
| dd1f5c5 | Drag from Files onto the tab row or the editor; tabs shrink when many are open |
| e621482 | Drag image is a tab (`M3.editorTab`), set in `renderer/tabgroup.js` (document `dragstart` on `#grp-files .ft-file:not(.ft-locked)`) |
| 45f9317 | `dropZone` in `renderer/docs.js` uses thirds; tab CSS in `renderer/groups.css` (`flex: 0 1 200px; min-width: 104px`, label and note ellipsis) |
| 750be77 | Monaco `dropIntoEditor: { enabled: false }` in `renderer/editor.js` (stopped the path being typed in) |
| dd7e5a9 | `openDropped(path, gid, at)` in `renderer/docs.js`: opens in pane `gid`, and clears `zoom`/`pair` so `framed()` no longer jumps to another view |

Code paths:
- Drop on the tab row: `wireStrip` drop handler, `renderer/tabgroup.js` ~line 41. The pane is `to?.el.dataset.from || S.layout.focus`.
  **Suspect:** with no tab under the mouse, it falls back to `S.layout.focus`, which may not be the pane the user sees.
  There is one shared strip (`HEAD.strip`) for every pane, so a drop on empty strip space can pick the wrong pane.
- Drop on the editor body: body drop in `renderer/docs.js` calls `openDropped(file, g.id)`, then `splitTab(...)` when the zone is not the centre.
  **Suspect:** `g` is found from the element under the mouse. Check it is the pane under the mouse when panes are zoomed or paired.
  `framed()` can show one pane full-window while others still exist.
- `Layout.open` / `Layout.move` / `Layout.split` in `renderer/layout.js`. `MAX_GROUPS = 3`. When 3 panes exist, a split cannot add a 4th.
  Check what the side drop does then. It may silently fall back to a new tab, which matches "opening in new tab".
- Saved layout: localStorage `sloth-prefs`, `prefs.layout['sloth-pla-2525']`. The user's real layout had 3 panes; reproduce with that.

Tests: `desktop/test/e2e/w55-chat-wide.js` (15 steps, all pass), including a real drag through Chrome DevTools Protocol (CDP).
They pass, but the user still sees failures, so the tests do not copy the user's setup.
Add a case with 3 panes, the focus on pane 2 or 3, and a drop on (a) an empty part of the tab row, (b) a tab of pane 3, and (c) the left third of pane 3.
Run from `desktop/`:
`E2E_ONLY=w55-chat-wide AI_SLOTH_HIDDEN=1 E2E_ALL=1 timeout 590 npx electron --no-sandbox --ozone-platform=x11 test/e2e.js`
(add `E2E_STEP="name"` for one step). Code rules: `node test/code-rules.test.js`.
Old failures not from this work: w14 open_terminal, w30 whiteboard, w05 first step.

## 3. Chats side bar: designed, no code written yet

The user's decisions:
- A "Chats" section above Steps in the side bar. "Sloth" (the main session, the coordinator) is pinned at the top.
  - Icon: the same `ai-sloth.svg` paths with the rounded square and the outer teal head (#8ee3dc) removed. Only recolour it.
  - Colour: off-white (on-surface) when not selected, teal (primary) when selected. Bold name, and a small dot while it works.
  - A mock is in `/tmp/claude-1001/s/989576791317/scratchpad/mock/w98-mock.js`. The scratchpad may be cleared.
- "+" opens a helper chat with a model pick. It is named "Chat", then the agent renames it. It has full access.
  Rows are one line each, with no model or effort shown, and a × to end the chat.
- Model and effort go through the existing tune menu (`chatTune(anchor, role)` in `renderer/composer.js`). No slash commands.
- A handoff doc is created when the helper starts. The user said `docs/handoff/<chat-name>`; the existing step handoffs use `docs/handoffs/`.
  Confirm which folder with the user.
- Closing a helper: a yes/no dialog (`askYes` in `renderer/scm.js`; it takes `content`) shows the handoff path.
  It has a tick box, on by default: "Write the handoff before ending". Then the session is killed and removed. It is never restored.
- The handoff is not given to Sloth; it can only be referenced.
- Clicking the Chats rail item must not open the chat by itself. Remove `if (tab === 'chat' && !chatShown()) showChat();` in `showSideTab` (`renderer/app.js` ~line 611).

Suggested build (copy the Q&A agent, which already works this way):
- `skill/scripts/group.sh`: a `helper` command next to `qa)` (~line 1117), with `new <name> <model>`, `ask <name> "<line>"`, `label <name> "<title>"` and `end <name> [--handoff]`.
  Like `member remove`, but it sends no message to the coordinator. Add a role card `skill/roles/helper.md`.
  Add a `first_message` branch for it, and do not restrict `--tools` in `launch`.
- `desktop/bridge.py`: `send(role=<helper>)` records `talk-sent.jsonl` with `to: <helper>`, the same as `ask_qa` does for `qa`.
  `chat_items` must pass `to` on "you" items; notes already carry `from`.
  `R.open_questions` in `skill/scripts/group_read.py` must skip every sent row that has a `to`, not only `qa`.
  `R.unanswered` must do the same, or the coordinator's "no reply yet" timer fires for helper messages.
  Add a `helpers` list (name, label, state) to the state.
- `desktop/main.js` / `preload.js`: `chat:new(model)` and `chat:end(name, handoff)`, through `cli(ctx, ['helper', ...])`. Validate name and model as `team:add` does.
- Renderer: add the section to `renderer/index.html` above `data-group="steps"`, and map it to `chats: 'chat'` in `SIDE_TABS`.
  Add `S.chatWith` ('sloth' or a helper name), so the chat view shows only that chat's items and `submit()` sends with `role: S.chatWith`.
  `chatTune` uses `S.chatWith`.
  New Tailwind classes need `npm run -s css`, and `renderer/tailwind.css` is committed.
- Check in a screenshot that the new buttons are on screen before committing.

## 4. Other open items

- **"Stop locking"**: in Files, secret-looking files (e.g. `.vw-certs/cert.pem`) show a lock and cannot be opened.
  The user wants to open them in the editor. Proposal: the user can open them, and sessions still never see them.
  Not agreed yet: wait for the user's "go". The code is `locked(entry, depth)` in `desktop/renderer/files.js` ~lines 64-68; `e.locked` comes from the bridge's file listing.
- **Build and install** (after each fix): in the scratchpad clone `main-copy`, `git fetch <worktree> cleanup && git checkout --detach <commit>`,
  then `cd desktop && npm run -s appimage`. Extract it to `squashfs-root`, copy the AppImage to `~/Applications/ai_sloth.AppImage`,
  move `~/.local/share/ai_sloth/app` to `app.old`, then move `squashfs-root` to `app`. Kill the
  `pgrep -f -- "ai_sloth --no-sandbox --group="` process and start
  `setsid nohup ~/.local/share/ai_sloth/app/AppRun --no-sandbox --group=/home/bharath/.local/share/claude-shared-spaces/sloth-pla-2525 >/dev/null 2>&1 & disown`.
  Build dd7e5a9 is installed and running now.
