# Configuration

MeiAgent reads environment variables at startup. Saved preferences take priority for editable values. Use separate profiles for unrelated accounts and workspaces.

| Variable | Use |
| --- | --- |
| `MEIAGENT_HOME` | Private application directory. The browser server defaults to `~/.meiagent`. Electron uses the OS application data directory and stores its database in a `profile` subdirectory. |
| `MEIAGENT_WORKSPACE` | First authorized project. Defaults to `~/MeiAgent/Workspace`. Choose a dedicated directory separate from the profile. |
| `MEIAGENT_PORT` | Browser server port. The default is an available loopback port. |
| `MEIAGENT_BASE_URL` | Model base URL including the API prefix, normally `/v1`. |
| `MEIAGENT_MODELS` | Comma-separated model IDs for that endpoint. |
| `MEIAGENT_API_KEY` | Optional model key for the configured startup URL. |
| `MEIAGENT_MEIBOOK_URL` | Optional base URL for the separate Meibook API. |
| `MEIAGENT_COMMANDS` | Absolute program paths separated by the platform path delimiter. Enable command requests in Permissions too. |
| `MEIAGENT_AUTH_URL` | Optional managed email verification endpoint. |
| `MEIAGENT_UPDATE_URL` | Optional signed release feed base URL. |
| `MEIAGENT_UPDATE_PUBLIC_KEY` | Base64-encoded Ed25519 SPKI public key in DER format. |
| `MEIAGENT_ALLOW_HTTP` | Set to `1` only for a deployment that explicitly permits remote HTTP. HTTPS and local loopback HTTP are enabled by default. |

Use the OS environment or a secret manager. Keys and sign-in codes belong outside the source tree. Browser-mode keys entered in Settings are memory-only. Electron persists keys with OS encryption when a supported key store is available. Changing model endpoints clears the manually supplied key. The local profile holds chat text, files attached to messages, notes, preferences, history snapshots and queued feedback. Protect it with OS account permissions.

## Models and optional services

The model client calls `GET /models` and `POST /chat/completions` relative to the configured base URL. Responses may be JSON or server-sent events. Tool calls use the OpenAI function format. Model IDs `local` and `book:*` are reserved.

The Meibook adapter supports Chat, Work and query modes. It sends file attachments only for Chat and Work. The server decides which operations the current identity can use. The default identity is the guest profile. The service may enforce additional file and rate limits.

In **Sources**, select an indexed document page or an HTML report to open a read-only preview. MeiAgent requests the page from the active Meibook server using the connection, identity and topic associated with the reply. Meibook can expire reports. QA view references, web links and documents without a page image are text references. The local transcript stores citation metadata. Images and reports are retrieved on demand.

For a password-enabled deployment, open **Settings → Models → Meibook** and enter the HTTPS service URL. Select email sign-in, enter your account details and choose **Save and sign in**. The service must accept its own origin for password calls. Complete activation or a required first password change in Meibook itself. The local service keeps the session in memory and checks its identity before each new turn. Sign in again after restarting the application or when the session expires. Sign out of Meibook before switching servers. Use separate profiles when sharing a machine because local transcripts are retained.

When the [managed email gateway](model-gateway.md) is configured, it controls the model URL and list. Default model routing is the gateway URL plus `/v1`. The gateway accepts the following requests.

| Request | Contract |
| --- | --- |
| `POST /auth/request` | Send `email` and `device`. Receive `nonce` and an optional `resend_after` in seconds. |
| `POST /auth/verify` | Send `email`, `nonce`, `code` and `device`. Receive a bearer `token`. |
| `GET /auth/me` | Return the authenticated `email`. Optional `models` lists allowed IDs and `expiresAt` gives the expiration time in Unix milliseconds. |
| `POST /auth/logout` | Invalidate the bearer token. |

The first verified identity binds the managed profile to its email and gateway. A different identity needs its own profile. Logout stops active tasks and clears the active credentials. Feedback stays on the device until the user configures a receiver and submits. Receivers should deduplicate by `Idempotency-Key`.

## Project skills

Choose **Skills → Create skill** to add instructions for the active workspace. The import button accepts a UTF-8 Markdown or text file. Use a first line like `# Review purchase orders` for the display name or let the app use the file name. Review the text and save it. Open an existing skill and choose **Download skill** to export its name and instructions as Markdown.

A connected model can also propose a skill with the `create_skill` tool. The approval prompt displays the complete name and instructions. Saving a proposed skill requires a separate decision in both Ask first and Automatic modes.

## File and task limits

- Attach up to eight files per turn, each up to 24 MiB. Inline image input is capped at 10 MiB per image. The model receives bounded excerpts and up to six images in one group. Read additional pages with a specific range.
- The workbook reader accepts up to 100,000 rows per sheet, 512 columns and 500,000 cells per workbook. Formulas with a saved value use that value. Local evaluation covers arithmetic, percentages, SUM, COUNT, AVERAGE, MIN, MAX, ROUND and ABS. Inspect excluded rows and units when reporting totals.
- Office edits retain the other XML parts. Active content, external links, unsupported embedded objects and older binary Office formats may prevent edits. PDF input is read-only. HTML and SVG preview is static with scripts disabled.
- Office previews use a reading layout. Word table rows count as single locations. Slides follow the order in the presentation. Supported chart series show the first 100 cached points as bars. The preview loads up to 32 embedded raster images totalling 10 MiB per request. Open the original document for exact layout, merged cell formatting or linked media.
- Local search checks up to 200 eligible files within a bounded scan. Search results show the location in the source. User instructions and the most recent 30 approved project notes can accompany a model turn.
- Each conversation runs one task at a time with up to 12 waiting messages. A new message during a pending permission request declines that request. Ctrl+Enter interrupts the running task. Stop clears the remaining queue. Review requests expire after five minutes.
- A task can use up to 16 model turns and 40 tool calls. Tool outputs and older conversation history are shortened for the model. The local transcript retains the original messages.

## Combining tables

Use `/sum budget.xlsx | Amount | Team` to total the first sheet by team. Leave the path empty to use **all** spreadsheet attachments in the message. The following example writes a workbook with a separate total for each team and currency.

```text
/sum | Amount | Team | totals.xlsx | Currency
```

To work with up to 25 files in the project, list their relative paths on separate lines. When provided, these paths select the inputs. Each file should appear once.

```text
/sum | Qty | Product | stock.xlsx | Unit
North/stock.csv
South/stock.xlsx
Central/stock.tsv
```

The group, output and unit fields are optional. Keep the separators for fields you skip. Numeric calculations recognize common unit headings in English, Vietnamese and Japanese. Specify the column if the header is unusual or several units are present. A missing unit on a numeric row or a unit column missing in one of the tables stops the calculation. When all inputs lack a recognized unit column, check that their values share a unit before using the result.

The transcript shows up to 100 groups and flags skipped values. An approved export contains every group in **Results** and the files, columns, filters and row counts in **Sources**. The model can apply filters and request more result pages.

## Comparing tables

Use `/compare plan.csv | actual.csv | SKU | Amount` with the identifiers and amounts in the first sheet of each file. Add `| review.xlsx` to export all results and a second sheet of sources. To compare two attachments in message order, use `/compare | | SKU | Amount`. The model tool also accepts different headers, sheet names, filters and header row numbers on each side. Use `@B` to select a column with a duplicate heading.

Keys are case-sensitive and retain leading zeros in text. The comparison flags duplicates by default. The model can request a sum by key when grouping is appropriate. A unit column on each side allows a check for mixed or mismatched units. Missing keys, missing rows and invalid values are reported separately. The percentage equals 100 times the difference divided by the baseline. A zero baseline leaves the percentage empty. Reports show up to 100 keys per page and 10 row references per key on each side. Counts and exports use the complete filtered sheets, up to 10,000 unique keys.

## Release verification

For the download page, feed server and optional feedback receiver, see [Distribution](distribution.md).

Packaging creates local files. To prepare a signed feed, choose a new three-part version, put the matching installers in an empty staging directory, and supply the private key path via `MEIAGENT_SIGNING_KEY_FILE`. Run `node scripts/sign-release.mjs STAGING linux-x64=MeiAgent-0.1.0-linux-x86_64.AppImage` using actual artifact names. Include other target platforms in the same command.

The client checks the Ed25519 signature over the release manifest and the size and SHA-256 of the downloaded file before moving it into `updates/<version>` under the profile. The user chooses when to run an installer. Sign operating-system installers separately where required.
