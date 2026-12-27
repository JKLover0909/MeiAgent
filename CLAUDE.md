# MeiAgent

Desktop assistant for documents, spreadsheets, presentations and code: React UI, Electron client and a local Node.js service. The agent loop, tool definitions, permission checks and workspace history all live in this repository. See README.md and docs/ (runtime.md, configuration.md).

## Commands

Node version is in `.nvmrc`; package manager is pnpm 11.4.0.

```sh
pnpm install --frozen-lockfile
pnpm dev            # desktop client
pnpm web            # browser session on loopback
pnpm check          # lockfile guard, syntax, typecheck, tests, build
pnpm format:check
pnpm test           # node --test test/*.test.mjs
pnpm test:ui        # needs Chrome/Chromium (CHROME_BIN)
pnpm test:desktop   # use xvfb-run -a on headless Linux
pnpm package:win    # or package:linux, package:deb; output in release/
```

Run `pnpm check` and `pnpm format:check` before committing. CI (.github/workflows/check.yml) runs them on Ubuntu and Windows.

## Layout

- `apps/app`: React/TypeScript UI and WebGL viewer
- `apps/desktop`: Electron window, native prompts, key storage, installer config
- `apps/server`: loopback API, SQLite, task queue, streaming, sign-in
- `packages/`: engine, workspace, documents, workbook, skills, integrations, protocol
- `deploy/`: optional release host and model gateway
- `packaging/download-page`: download pages in Vietnamese, English, Japanese
- `test/`: Node tests; `scripts/`: build, check, package, release signing

## Rules

- The repository is public. Never commit keys, sign-in codes, `.env` files, signing keys, profile databases or real user documents.
- The source is proprietary (see LICENSE). Do not add an open-source license.
- Do not add OpenWork or OpenCode engine dependencies; `scripts/check.mjs` rejects them.
- Keep the permission model intact (Read only / Ask first / Automatic). Code execution, deletion, commands, memory changes and MCP calls always need an explicit decision.
- Workspace paths stay relative; file tools reject hidden paths, protected names and links.
- `services/meibook` is an optional Git submodule (public VLLM-PD repository) and is not bundled into the app. The desktop build only needs the API adapter.
- Prettier: single quotes, trailing commas, width 106.
