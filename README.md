# Agents Office 🏢

A multi-agent software engineering orchestrator with a visual office. A PM agent breaks a feature request into ordered tasks and hands them to Claude and OpenAI (GPT / Codex) teammates that work in parallel, each a real CLI agent working in its own project folder.

水墨风 AI 办公室：向 PM 描述需求，由它拆分任务并协调多个 agent 在本地项目中执行。

**[Live demo](https://catfly.dev/agent-office/)** · [Case study](https://catfly.dev/projects/agents-office/)

![Agents Office Demo](docs/screenshots/aws-public-demo.jpg)

## How it works

1. **Plan.** The PM agent turns your request into tasks for its teammates. A task can wait for another task.
2. **Run.** Tasks that do not depend on each other run in parallel. Each one runs the official Claude Code or Codex CLI in a fresh session.
3. **Edit files.** Teammates read and edit files and run commands in the project folder you assign them.
4. **Summarize.** The PM reports what was done and what is left.

## Results

Starting each task in a fresh session with a short handoff, instead of passing the full conversation history, cut token usage by 86%, from 5.3M to 0.73M tokens.

## Two versions

| | Where | What it does |
| --- | --- | --- |
| **Demo** | [catfly.dev/agent-office](https://catfly.dev/agent-office/) | A scripted clothing-shop project plays from start to finish. No AI calls, no sign-in, no files. |
| **Local** | Your own computer, `npm start` | The real office. Agents use your own `claude` / `codex` CLI login, edit files and run commands in the project folders you assign. |

The public website deliberately offers only the Demo: running agents on a visitor's behalf does not belong on a public web page.

## Run the local version

Install Node.js 24 and the CLI you want to use ([Claude Code](https://code.claude.com/docs/en/cli-reference) or [Codex](https://developers.openai.com/codex/auth/)), signed in with your own account. Then:

```sh
git clone https://github.com/catflyx520/agents-office.git
cd agents-office
npm ci
npm start
```

Open **http://localhost:3000**. Choose the provider in **Models & sign-in**, then in **Team → Edit** set each teammate's working directory to a real project. Agent files live in `~/.virtual-office/agents/`. To use API keys instead of a CLI login, copy `.env.example` to `.env` and fill in the key; see the [setup guide](docs/SETUP.md).

**Agents run with approval checks skipped**: they modify files and run commands in their working directory without asking (Codex also bypasses its sandbox). Use only with trusted projects. The local server listens on `127.0.0.1` only and refuses requests from other websites.

### Local features

- Walk around the office (WASD), or click a name tag, to chat with a teammate.
- PM planning: the PM ends its reply with a JSON plan; tasks without dependencies run in parallel, dependent ones wait. **Automatic** runs the plan at once, **Confirm first** shows it for approval.
- Sessions resume across restarts; Ctrl+Enter starts a fresh session.
- Compaction: summarize a long session into a new one by hand, or automatically above a token threshold.
- Usage boards from the CLI's own session logs, a log console, file uploads for an agent to read, local weather and **中文 / English**.

## Preview the Demo site locally

```sh
npm run start:demo
```

## Development

```sh
npm run check
npm test -- --runInBand
```

**Stack:** native JavaScript / DOM / Three.js · Node.js 24 · Express · WebSocket · Docker · AWS EC2 · CloudFront. No frontend build step.

`client/` is the browser app, `server/index.js` the local version, `server/publicServer.js` the Demo site. Every push to `main` builds, tests and deploys the Demo site: see [AWS deployment](docs/AWS-DEPLOYMENT.md). The [technical notes](docs/TECHNICAL-NOTES.md) describe the former Live mode of the website.

## License

[MIT](LICENSE)
