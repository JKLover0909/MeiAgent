# Runtime and data flow

MeiAgent implements its agent loop directly in JavaScript. A model receives JSON schemas derived from local tool definitions. The local engine validates each requested action, handles permission decisions, executes approved work and returns the result to the next model turn.

```mermaid
flowchart LR
  UI[React interface] -->|Local requests| Service[Node service]
  Service -->|Live events| UI
  Native[Electron client] --> Service
  Service --> Store[(Profile SQLite)]
  Service --> Engine[Agent and offline tools]
  Engine --> Documents[Workspace and Office tools]
  Engine -->|Configured| Model[Model endpoint]
  Engine -->|Selected| Book[Meibook API]
  Engine -->|Approved| Extension[Local program or MCP]
```

## Local session

The local service uses a random session secret. The UI reads it from the launch URL fragment and clears the fragment. Routes check the local host, browser origin and session authorization. The Electron renderer runs with context isolation and web security. Native folder selection uses an OS dialog and a separate trust decision.

Each message has a request ID. A conversation snapshot contains the active reply, pending decision, queue and stream cursor. Reconnecting clients fetch a new snapshot. A local SQLite queue stores follow-ups until the service commits the user message and assistant placeholder together. Repeated request IDs match existing queued or recorded messages. On restart, interrupted answers remain visible and pending follow-ups appear as unsent items. **Restore draft** returns the prompt and its attachments to the editor for review. Automatic writes revert to **Ask first** for restored drafts.

Follow-ups can reference earlier attachments by their conversation-specific paths. The model sees references to previous files and can request the required ranges through tools. Completed message pairs are scoped to their original endpoint. Meibook context also depends on the selected mode, topic and identity. The local transcript retains deterministic hardware reports while follow-ups omit both the telemetry request and the response. Local commands stay in local history. Older messages without connection metadata remain visible in the transcript.

## Scope and recovery

If the model needs a decision, it can ask one question with up to six suggestions. Select a suggestion or type a reply and choose **Send answer**. The conversation stores the answer and passes it to the current model. File access and permission checks still apply. Pending questions and reviews are available again after a browser reload while the service is running.

Choose **Request changes** to send alternative instructions during a model action review. The current action and any remaining calls in the same batch are skipped. The model receives your instructions and proposes a new plan in **Ask first** mode. Actions already completed remain in the workspace. **Decline** ends the task and keeps the optional reason local.

- **Read only** exposes file lookup, calculations and reference tools. Changes to local documents require a write-capable mode.
- **Ask first** displays proposed writes. A user can authorize an ordinary file change once, grant ordinary writes for the current conversation, choose a separate output copy for an edit or decline with a reason.
- **Automatic** allows routine document writes. Code, deletion, command execution, memory changes and MCP calls still require explicit decisions.

Workspace paths are relative. File tools reject hidden paths, protected names, symbolic links and multiply linked files. The write path verifies the expected file digest and saves a snapshot before replacing a file. The profile retains the most recent twelve replaced versions per path. Recovering a trashed file with a name collision creates a separate copy.

The command runner passes a program and argument array directly to the OS. Commands and MCP servers run with the permissions of the account launching them. Their side effects can extend beyond the current workspace. The history feature covers changes made by the built-in file tools.

## Source boundaries

The desktop client, API service, local runner and model adapter are built from this repository. The dependency check guards the lockfile against external OpenWork and OpenCode engines. The optional Meibook source reference is a Git submodule, pinned separately and excluded from application bundles. Model weights, service credentials, account records and deployment data are supplied by the operator.
