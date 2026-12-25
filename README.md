# MeiAgent

[Hướng dẫn sử dụng bằng tiếng Việt](docs/huong-dan.md)

MeiAgent is a desktop assistant for working with documents, spreadsheets, presentations and code. It has a React interface, an Electron client and a local Node.js service. The agent loop, tool definitions, permission checks and workspace history live in this repository.

## Run it

Use the Node.js version in `.nvmrc` and pnpm 11.4.0. Chrome or Chromium is needed for browser tests.

```sh
git clone https://github.com/JKLover0909/MeiAgent.git
cd MeiAgent
npm install -g pnpm@11.4.0
pnpm install --frozen-lockfile
pnpm dev
```

For a browser session, run `pnpm web` and open the local link printed in the terminal. The link grants access to the current session. Keep it private. The server binds to loopback on an available port. On Linux, the source launcher also starts browser mode when the display or Electron sandbox is unavailable. Browser mode uses its own profile. System folder selection and OS key storage require the desktop client.

To try a task offline, select **Local tools**, type the following message and approve the file creation.

```text
/word meeting.docx
# Weekly meeting
- Review open issues
- Set the next delivery date
```

Click the file to review it. Use the pencil to change text or the history button to restore an earlier version. The files panel supports new folders, uploads, search, rename, download and trash recovery.

## Connect a model

In **Settings → Models**, enter an OpenAI-compatible API base URL such as `http://localhost:11434/v1`. Enter an API key if your service requires one. Select **List models** or add a model ID manually, then save. Choose a model that supports chat completions with tools. A vision model is needed to interpret images and scanned pages.

The local tools profile supports direct commands and document search offline. A configured model adds conversation, planning and tool selection. The model receives the prompt, selected attachments, relevant conversation history and tool outputs. Choose a workspace and a service appropriate for the documents you plan to process.

| Task | Example |
| --- | --- |
| List the workspace | `/list` |
| Read selected attachments | `/read` |
| Read a document | `/read meeting.docx` |
| Search local documents | `/search delivery date` |
| Group a total by team | `/sum budget.xlsx \| Cost \| Team` |
| Combine attached tables and export totals by currency | `/sum \| Cost \| Team \| totals.xlsx \| Currency` |
| Compare two tables by key and save the report | `/compare plan.xlsx \| actual.xlsx \| SKU \| Amount \| review.xlsx` |
| Create text, Word or Excel | `/write notes.md`, `/word brief.docx`, `/excel data.xlsx` followed by text or CSV on the next lines |
| Create slides | `/slides review.pptx` followed by slide titles and points, with `---` on a line between slides |
| Save a preference | `/remember Use short dates in reports.` |

## Capabilities

- Review streamed answers, file references, task lists and calculation evidence. Queue a follow-up with Enter, interrupt with Ctrl+Enter, or stop with Escape twice. Restore unsent follow-ups and attachments as drafts after a restart. Ctrl+U attaches files. Drag, drop and paste are supported.
- Organize conversations by workspace. Use pinned chats, archives, drafts, custom skills and optional notes. The interface supports Vietnamese, English and Japanese.
- Create DOCX files with headings, lists, tables and charts. Create PPTX with speaker notes and charts. Replace text across formatting runs. Review table rows, embedded images and chart values. Search speaker notes and open slides in presentation order.
- Process XLSX, CSV and TSV. Edit cells by address, evaluate common arithmetic formulas, filter rows, group records and compare full tables. Click a compared value to review its source row. Unsupported formulas without cached values require review.
- Extract PDF text and render selected pages. Read local images. Preview Markdown, static HTML and SVG. Explore `.scene.json` 3D layouts in a Three.js viewport with orbit, zoom, measurements and a plan view.
- Configure local programs and MCP servers with explicit approval. Review proposed changes, save a copy or decline. Recover older versions and deleted files from the local workspace.
- Connect to a separate Meibook deployment in model settings. The optional `services/meibook` submodule pins its public source. Fetch it with `git submodule update --init services/meibook` when developing that service. The desktop build only needs the API adapter.

## Project layout

| Path | Responsibility |
| --- | --- |
| `apps/app` | React, TypeScript, local assets and WebGL viewer |
| `apps/desktop` | Electron window, native prompts, OS-backed key storage and installer configuration |
| `apps/server` | Loopback API, SQLite, task queue, streaming and sign-in |
| `packages/engine` | Model loop, tool schemas, decisions and offline commands |
| `packages/workspace` | File access, snapshots and recovery |
| `packages/documents` | Office, PDF, images, previews and search |
| `packages/workbook` | OOXML parser, writer, cell edits and calculations |
| `packages/skills` | Built-in and workspace-specific instructions |
| `packages/integrations` | MCP, local processes, optional Meibook and signed updates |
| `packages/protocol` | Network and error handling |
| `packaging/download-page` | Vietnamese, English and Japanese download pages, built-in guides and examples |
| `deploy/release-host` | Optional signed installer feed, resumable downloads and feedback inbox |
| `deploy/model-gateway` | Optional email sign-in, session handling and streaming model proxy |

## Verify and package

```sh
pnpm check
pnpm test:ui
pnpm test:desktop
pnpm package:dir
```

`pnpm check` checks the dependency lockfile, JavaScript syntax, TypeScript, server tests and the browser build. Set `CHROME_BIN` to choose a browser. Use `xvfb-run -a pnpm test:desktop` on a headless Linux test machine. A packaged binary path can be passed to the desktop test.

Use `pnpm package:win` on Windows for an NSIS installer. On Linux, run `pnpm package:linux` for an AppImage or `pnpm package:deb` for a Debian package with desktop integration. The output is in `release/`. Packaging is local. A build produces `THIRD_PARTY_NOTICES.txt` from installed packages and includes it in the desktop bundle.

[Configuration and limits](docs/configuration.md) · [Runtime and data flow](docs/runtime.md) · [Managed gateway](docs/model-gateway.md) · [Distribution](docs/distribution.md)
