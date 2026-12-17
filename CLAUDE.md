# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

"Agents Office" — a visual office where each on-screen teammate is a real Claude Code / Codex agent. The player walks up to a teammate to chat with that agent, or talks to the **PM** agent, which decomposes a request into tasks, delegates them to other agents (visualized as the PM walking over and handing off work), and runs them as actual `claude` / `codex` CLI subprocesses against real project directories.

There are two runtimes, and they must stay separate:

- **Local version** — `npm start` runs `server/index.js`. Single user, on the owner's own computer: agents use the owner's CLI login, edit files and run commands in their `workDir`. It listens on `127.0.0.1` only and rejects requests and WebSocket handshakes whose `Origin` is another site, because agents run with permission checks skipped.
- **Website** — `server/publicServer.js` (`npm run start:demo` locally; the Docker image / AWS). It plays the scripted shop Demo (`server/demoShop.js`) and nothing else: no AI calls, no sign-in, no visitor files, no uploads. `server/hostedSession.js` rejects `chat`, `confirm_plan`, `compact` and login messages. The owner decided Live mode does not belong on the public web page, so do not add AI calls, credentials or file access to the website; real AI work belongs to the local version.

Both serve the same `client/`. `client/src/hosted.js` and `client/src/browserState.js` switch to the Demo-only website UI only when the server sends `office_bootstrap`; otherwise the client talks to the local server's protocol below. The Demo transcript is kept in the visitor's browser (`vo_office_demo_history_v1`).

UI strings and agent system prompts are in Chinese (English via `client/src/translations.js`); code and identifiers are in English.

## Commands

```bash
npm start        # local version (server/index.js) on 127.0.0.1:3000
npm run start:demo # website (Demo only, server/publicServer.js)
npm test         # run all Jest tests
npx jest tests/pmOrchestrator.test.js          # single test file
npx jest -t "scheduleTasks"                    # single test by name
```

There is no frontend build step. `npm run check` checks JavaScript syntax; `npm test` includes the Demo website over real HTTP/WebSocket. The active client is native DOM/SVG in `client/src/app.js`; the older Phaser sources remain for reference. The office map is drawn by the ink-wash Three.js scene in `client/src/ink3d.js` (three.js from the jsdelivr import map in `client/index.html`, desk layout in `client/src/inkLayout.js`): `app.js` owns all state and drives the scene through `this.ink`, and when WebGL or three.js is unavailable the classic DOM scene (elements marked `og-old`) keeps working, so keep both paths in step.

## Architecture

**Local version: three layers, connected by a single WebSocket:**

1. **Browser** — `client/src/app.js` (the `Office` controller). `WSClient` wraps the socket and re-dispatches each server message as a DOM `Event` whose `type` is the message's `type` field — the client subscribes with `addEventListener('agent_move', ...)` etc.
2. **Node server** — `server/`. `index.js` wires Express (static client) + `ws.WebSocketServer`, seeds default agents on boot, and routes every socket message to `wsHandler.handleMessage`.
3. **Claude CLI subprocesses** — `claudeRunner.spawnAgent` shells out to the real `claude` binary in non-interactive mode (`-p`) with `--output-format stream-json`, parsing each stdout line into text/done/error chunks streamed back over the socket.

**Agents are markdown files, not a database.** `agentManager.js` stores each agent as `~/.virtual-office/agents/<id>.md` using `gray-matter`: YAML front-matter holds config (`name`, `emoji`, `role`, `workDir`, `tools`, `avatar`) and the markdown body is the `systemPrompt`. `loadAgent`/`saveAgent`/`listAgents`/`deleteAgent` are the only access path. Agent ids are validated against `/^[a-zA-Z0-9_-]+$/` (they become filenames). Defaults are seeded in `index.js#seedDefaultAgents` and only created if missing — editing those defaults requires deleting the `.md` files.

**The PM orchestration flow** (the heart of the system, in `pmOrchestrator.js` + `wsHandler.js`):
- A `chat` message to `agentId: 'pm'` is special-cased. The PM's system prompt is built fresh from the current agent roster (`buildPMSystemPrompt`) so it always knows the team.
- The PM is instructed to end its reply with a JSON block `{ plan, tasks: [{ agent, task, waitFor }] }`. `extractPMPlan` regex-scrapes that JSON from the streamed text.
- `scheduleTasks` topologically layers tasks into **waves** by their `waitFor` dependency (`null` = run immediately/parallel). Tasks with unresolvable/circular deps are dropped with a logged warning.
- `executePlan` runs waves sequentially; within a wave, `executeWave` spawns all agents in parallel (`Promise.all`). Before each wave, `animController.buildDelegationEvents` emits the `agent_move`/`agent_bubble`/`agent_status` events that drive the walk-over-and-delegate animation.

**Control mode** (`set_mode`, per-connection state in a `WeakMap`): `auto` executes the PM's plan immediately; `confirm` sends a `plan_preview` and waits for a `confirm_plan` message before executing. A `pmRunning` flag guards against concurrent PM requests on the same connection.

### WebSocket message protocol

Client → server: `chat` `{agentId, message}`, `set_mode` `{mode}`, `add_agent` `{config}`, `delete_agent` `{agentId}`, `confirm_plan`, `agents_list`.

Server → client: `agents_list` `{agents}`, `chat_chunk` `{agentId, text, done}` (streaming), `plan_preview` `{plan}`, `agent_move` `{agentId, toAgentId}`, `agent_bubble` `{agentId, text}`, `agent_status` `{agentId, status, result}`, `error` `{message}`.

When adding a new feature that spans the wire, you typically touch four places: a `case` in `wsHandler.handleMessage`, a `send`/`broadcast` call, a `WSClient` event listener and the rendering in `app.js` (and `ink3d.js` for the scene).

## Important details

- **Single-user assumption.** Streaming `chat_chunk` output during plan execution is pushed to `[...wss.clients][0]` (the first connected client), while lifecycle events (`agent_status`, etc.) are broadcast to all. Multi-client support is not built.
- `CLAUDE_BIN` can override the `claude` binary path; otherwise the executable is resolved from `PATH`. `CODEX_BIN` does the same for Codex. `PORT` overrides 3000.
- Tests are Node tests (`testEnvironment: 'node'`): pure-logic units (`agentManager`, `claudeRunner`, `pmOrchestrator`, `animController`, `inkLayout`, `i18n`) plus the Demo website (`hostedSession`, `publicOffice`). There are no browser tests.
