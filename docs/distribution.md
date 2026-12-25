# Distributing MeiAgent

The optional release host serves a single signed build, the download page in three languages, and an optional feedback inbox. It runs separately from the desktop service. The examples use a staging directory named `stage` outside the source checkout.

## Stage a build

Build the installers on their target operating systems. Copy the desired files into a new staging directory. Use one application version for all platforms in the directory. Select one installer per platform and architecture. For example, the Linux x64 entry may use either an AppImage or a Debian package such as `MeiAgent-0.1.0-linux-amd64.deb`.

Set `MEIAGENT_SIGNING_KEY_FILE` on the signing machine to the path of the private Ed25519 key in PEM format. Keep the private key outside staging. Run the command from the source checkout matching the built version, substituting your actual artifact names.

```sh
pnpm release:sign ../stage linux-x64=MeiAgent-0.1.0-linux-x86_64.AppImage win32-x64=MeiAgent-0.1.0-win-x64.exe
```

The command creates `manifest.json` and `manifest.sig`. Use only the platforms you built. The signature covers the version, target system, filename, size and digest of each file. Platform code signing is handled separately.

## Serve and verify

Set `MEIAGENT_UPDATE_PUBLIC_KEY` to the trusted public key, encoded as Base64 DER SPKI, on the release host and the clients. With Node and the locked dependencies installed, run the following command on the host.

```sh
pnpm release:serve ../stage
```

The host verifies the manifest and every listed file before printing its loopback address. Open the printed URL to choose a download. `/vi/`, `/en/` and `/ja/` include a quick guide. The illustrated conversation uses sample data and a simulated model response. The app generated the spreadsheet, source links and calculation details.

Set `MEIAGENT_RELEASE_PORT` to choose a fixed local port. For remote use, route the origin through an HTTPS reverse proxy and set client `MEIAGENT_UPDATE_URL` to that origin. The client checks for a newer version on request or at startup when enabled. It verifies downloaded bytes before displaying a path. Use a fresh directory for each version and restart the host with that path to change versions.

## Collect optional feedback

Set `MEIAGENT_FEEDBACK_DB` on the host to a private SQLite file outside the release directory. The app accepts a receiver URL in Settings → Feedback. Use the host origin followed by `/feedback`. Access to the receiver can be limited at the reverse proxy. Each submission contains a random ID, time of creation and the text entered by the user. Retries with the same ID and content create one record.

The inbox is accessible locally. Export one JSON object per line from the host with the same database environment variable set.

```sh
node scripts/export-feedback.mjs > ../feedback.jsonl
```
