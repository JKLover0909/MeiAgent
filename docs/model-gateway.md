# Managed model gateway

The gateway is an optional service for a team with an OpenAI-compatible endpoint. The client signs in with a six-digit email code. The gateway authenticates model calls and forwards chat completions to the configured upstream. The upstream API key stays on the server.

## Run the gateway

Use Node.js and pnpm as described in the [project README](../README.md). Run one gateway process per account database. Create a private UTF-8 text file with one allowed email address per line. Use an absolute path outside the source checkout and workspace. The host needs a configured sendmail-compatible mail transport. The mail program must accept `-i -t` and an RFC message on standard input.

Set these environment variables on the gateway host.

| Name | Value |
| --- | --- |
| `MEIAGENT_ACCOUNTS_FILE` | Absolute path to the approved address list. Restart the gateway after edits. |
| `MEIAGENT_GATEWAY_DB` | Absolute path to the private SQLite database for sessions. |
| `MEIAGENT_MAIL_FROM` | Sender address accepted by the mail transport. |
| `MEIAGENT_SENDMAIL` | Optional absolute path to the mail program. Defaults to `/usr/sbin/sendmail`. |
| `MEIAGENT_UPSTREAM_URL` | API base, including its prefix. For example, `http://127.0.0.1:11434/v1`. |
| `MEIAGENT_UPSTREAM_KEY` | Upstream key, if required. Supply through a server secret manager. |
| `MEIAGENT_MODELS` | Comma-separated list of allowed model IDs, up to 40. Use the exact IDs accepted by the upstream. |
| `MEIAGENT_GATEWAY_PORT` | Optional loopback port. The default allocates an available port. |

Start the listener with `pnpm gateway:serve`. It prints its loopback address. For other machines, place an HTTPS reverse proxy in front of that address. Forward the `/auth/` and `/v1/` paths, preserve authorization headers, disable response buffering for streams, and allow enough time for a model turn (the upstream timeout is four minutes). Apply request limits appropriate for the team. Keep request bodies and authorization headers out of proxy logs.

## Connect a client

Set `MEIAGENT_AUTH_URL` to the gateway URL, with any proxy prefix, on the client. Use a new `MEIAGENT_HOME` for a new account. The default model route is the gateway URL followed by `/v1`. Leave `MEIAGENT_BASE_URL` unset to use this default. A client-side `MEIAGENT_MODELS` list narrows the models offered by the gateway.

Open the application, enter an approved address and use the code received by email. Select a model and start a conversation. Sign out from **Settings → General**. Local documents and chat history stay in the profile. The gateway sees the model request, including the content the client sends to the model.

## Session behavior

A code is valid for ten minutes and supports five verification attempts. Requesting a new code replaces the previous challenge. A 60-second cooldown applies per approved address. Pending codes live in memory. Restarting the gateway invalidates pending challenges.

The gateway keeps session token digests, account addresses and expiration times in SQLite. A verified session lasts seven days or until logout. A desktop client with an available OS key store can resume a valid session. Restarting a browser-mode server requires signing in again. The client locks on local expiration or rejected gateway authentication.

## Verify locally

`node --test test/managed.test.mjs` exercises the gateway, a local mailbox fixture, a model fixture with a file tool call, delivery recovery, session persistence and expiration. The browser suite covers the sign-in form and logout. These checks use temporary stores and in-process delivery.
