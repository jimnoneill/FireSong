# FireSong phone-mic contract

This is the shared contract between the FireSong work packages that run in parallel: the server, the TV voice engine, the phone page, the Fire TV app and the deploy tooling. It covers:

- the two HTTP listeners and their authentication;
- the environment variables;
- the `/rtc` signaling socket and its messages;
- the slot registry;
- the WebRTC session rules;
- how phone microphones appear to the client's `MicrophoneAdapter`.

**Sources of truth.** If this page and the code disagree, the code wins, and the page gets fixed.

| What | Where |
|---|---|
| Wire types, limits, close codes, slot colours, frame validation | `app-core/src/remote_mic.rs` (Rust, with tests) |
| Generated TypeScript wire types | `client/src/types/firesong/*.ts` (ts-rs output; never edit by hand) |
| Client re-exports, constants, device-id helpers, zod validators | `client/src/features/remote-mic/protocol.ts` |

`protocol.ts` carries a compile-time check, `ProtocolSchemasMatchRust`: `pnpm typecheck` fails if the zod validators and the generated types differ by a variant, a field, or optionality.

Placeholders such as `<phone-origin>` and `<cube-ip>` stand for host-specific values. Those values live in git-ignored env files (`scripts/firesong/devenv.local.sh`, `deploy/server/*.env`), never in the repository.

---

## 1. Surfaces

There is one server process with two listeners:

| Listener | Env var | Router | Who | Auth | Reached through |
|---|---|---|---|---|---|
| Full ("TV door") | `NIGHTINGALE_BIND` | upstream `router()` + `/rtc` (role **tv**) + `GET /api/firesong/mic-links` | Fire TV app, the operator's browser, a laptop stand-in TV | **Host token** (§2.2) | Caddy `tls internal` on the LAN, or `tailscale serve` (tailnet only) for the travel rig |
| Remote ("phone door") | `NIGHTINGALE_REMOTE_BIND` (new) | upstream `remote_router()` + `/rtc` (role **mic**); the `/m` page comes from the static fallback | Guests' phones | **Pairing token** (§2.1) | Tailscale Funnel `:8443`, only during parties |

Rules:
- The listener decides the role. A socket on the remote listener can only ever be a phone, so a phone cannot act as the TV.
- Without `NIGHTINGALE_REMOTE_BIND` there is no phone listener. That is upstream behaviour.
- `NIGHTINGALE_REMOTE_BIND` must differ from `NIGHTINGALE_BIND`. Startup fails if the two are the same.
- Both binds are loopback on the server machine (`127.0.0.1:64448` full, `127.0.0.1:64449` remote). Only the proxies are exposed.
- Funnel maps **only** the remote listener. The full listener is never published to the internet.
- The `/q` queue page and its `REMOTE_COMMANDS` allowlist (`client/src-server/src/remote.rs`) are unchanged in upstream and Tauri builds. In a FireSong deployment (a separate phone listener), the phone door answers only read-only commands and `/` opens `/m` (§13.2).
- `/m` uses one `/api/cmd` command, the song book (`firesong_song_book`, §13.11). Everything else goes over `/rtc`: signaling (§5) and the party channel (§13).

New HTTP routes:

| Route | Listener | Response |
|---|---|---|
| `GET /rtc` (WebSocket upgrade) | both | §4 onwards |
| `GET /m?t=<pairing token>&slot=<1-4>` | remote | the SPA's `index.html` through the static fallback. `require_token` turns `?t=` into the pairing cookie. The entry script (`client/src/entry.ts`) loads only the phone bundle for `/m` (about 0.5 MB of JS instead of 2.2 MB, which matters because the server sends assets uncompressed); every other path loads the full client. The page then removes `t` from the address bar and keeps `slot`. |
| `GET /api/firesong/mic-links` | full | `MicLinks` JSON (§1.1) |
| `POST /api/firesong/rotate-pairing-token` | full | `MicLinks` JSON with the new token (§2.1) |

### 1.1 Mic links

`GET /api/firesong/mic-links` returns `{ "slots": MicLink[4] }`. Slots 1-4 are listed in order, and each entry is `{ slot, color, url, qrSvg }`:
- `url` is `<base>/m?t=<pairing token>&slot=<n>`. `<base>` is chosen the same way as for `/api/remote`, so `NIGHTINGALE_REMOTE_URL` wins when it is set.
- `url` and `qrSvg` are `null` when the server knows no base that a phone can reach.
- With a separate phone listener, the request's `Host` names the TV door, not the phone door, so it is never used. Without `NIGHTINGALE_REMOTE_URL` the base is `http://<lan-ip>:<phone port>` when the phone listener is not loopback-only, otherwise `null`. Startup logs a warning when `NIGHTINGALE_REMOTE_URL` is unset or is not https (phones need a secure context for the microphone; `http://localhost` is fine for development).
- `/api/remote` (the `/q` QR) follows the same rule.
- The QR comes from the same SVG builder as `/api/remote` (`RemoteControl::info_with_url`).
- The TV idle screen shows the four codes, each in its slot colour.

## 2. Authentication

### 2.1 Pairing token (phones; upstream)

- The token is stored in `<data>/remote-control.json` and is 32 lowercase hex characters.
- A phone can present it three ways: the cookie `nightingale_remote`, the header `x-nightingale-token`, or the query `?t=`. Each is checked on its own, so a stale cookie from before a rotation does not hide a valid `?t=`. A valid `?t=` sets the cookie (`Path=/; HttpOnly; SameSite=Lax`, plus `Secure` when `X-Forwarded-Proto` is `https`), replacing the stale one.
- QR links are `…/m?t=<token>&slot=N`. The phone must stay in a **Safari tab**, because a Home Screen web app has its own cookie jar and would lose the cookie.
- Rotate the token before every party: `POST /api/firesong/rotate-pairing-token` on the full listener (host token required). It writes a new token to `remote-control.json` first; if that write fails it answers `500` and changes nothing (the old token stays in force). Otherwise it frees every slot (each connected phone gets `slot-lost {kicked}` and close 4410, the TV gets `slot-lost {kicked}` and a `roster`), and returns the new `MicLinks`. Old links and cookies get `401` from then on. Open `/q` queue pages keep their `/ws` event stream until they reload, but their commands are refused. With the server stopped, deleting `remote-control.json` also rotates it.
- A token generated on first start is written to `remote-control.json` at once, so it survives restarts.
- Test clients can open `wss://<phone-origin>/rtc?t=<token>` directly.

### 2.2 Host token (full listener; new, WP2 `client/src-server/src/host_auth.rs`)

| Item | Value |
|---|---|
| Storage | `<data>/firesong/host-token`, where `<data>` = `NIGHTINGALE_DATA_PATH`. The file holds 32 lowercase hex characters (128 random bits), mode `0600`, surrounding whitespace ignored. The server creates it atomically (temp file + rename) on first start if it is missing. A file that exists but is malformed stops startup (it is never overwritten). To rotate, delete the file and restart. |
| Cookie | `firesong_host=<token>; Path=/; HttpOnly; SameSite=Strict`, plus `; Secure` when the request arrived over HTTPS (`x-forwarded-proto: https`) |
| Header | `x-firesong-host-token: <token>`, for tools and tests |
| Query bootstrap | `?host=<token>` on any `GET` sets the cookie. For a top-level navigation (`Accept` contains `text/html`), the server answers `303` to the same URL with `host` removed (other query parameters kept), so the token does not stay in history. A wrong `?host=` is ignored when a valid header or cookie is also present. |
| Comparison | constant time, the same as `remote::constant_time_eq` |
| Failure | `401`, body `host token required`, no other detail |
| Exempt paths | `/favicon.png`, `/favicon.ico`, `/apple-touch-icon.png` (the same list as the remote router) |
| Scope | Every other path on the full listener: `/api/*`, `/media/*`, `/ws`, `/rtc` and the static bundle. Loopback requests are **not** exempt, because Caddy makes every request look like loopback. |

How the Fire TV app gets the token: deploy tooling reads the file and runs `tools/tvctl configure --url <tv-origin>/?tv=1 --token-file <data>/firesong/host-token`, which is `am start -n org.firesong.tv/.Configure --es url … --es host_token <t>`. Only the `.Configure` alias accepts settings; it requires `WRITE_SECURE_SETTINGS`, which `adb shell` holds and ordinary apps cannot, and the launcher activity ignores setting extras. The app stores the token in SharedPreferences, **bound to the origin of the URL it came with** (a later URL on another origin drops it), and sets the cookie for that origin through `CookieManager` before `loadUrl`. The extras, the trust rules and the remote-key mapping are in `android/firesong-tv/README.md`.

How the operator's browser gets it: open `<tv-origin>/?host=<t>` once.

Cookie notes:
- WebSocket upgrades from the same origin carry the cookie.
- `SameSite=Strict` (host) and `SameSite=Lax` (pairing) keep a cross-site page from opening `/rtc` with them (cross-site WebSocket hijacking).
- `/rtc` rejects (`403`) an upgrade whose `Origin` authority (scheme `http`/`https`, default ports ignored) matches none of: the request's `Host`, the first `X-Forwarded-Host`, `NIGHTINGALE_REMOTE_URL`, or an entry of `FIRESONG_RTC_ORIGINS`. `Origin: null` is rejected. A request without `Origin` is not from a browser and is allowed (the listener's token check still applies). Listing the phone origin keeps phones working even if a proxy rewrites `Host`.

### 2.3 Secrets

The following must never appear in logs, error frames, `/api/bootstrap` or `load_config` output:
- the host token;
- the pairing token;
- `resumeKey`;
- Plex, Jellyfin and Navidrome credentials.

Redaction (WP2, `app-api/src/redact.rs`, applied in `app_api::dispatch` and `/api/bootstrap`):
- Every command result and `/api/bootstrap` replace each non-empty string under a key named `access_token` or `password` with the marker `__redacted__` (`app_api::REDACTED_SECRET`). The field stays, because the client's schemas require it; an empty secret stays empty. Check a response with the secret's value, not the key name: `grep -c <token>` must be 0.
- `save_config` with the marker in `library_source` keeps the stored secret when the incoming source has the stored source's kind and identity (Plex: `base_url`, `machine_id`, `client_id`; Jellyfin: `base_url`, `user_id`, `device_id`; Navidrome: `base_url`, `username`). A marker for any other source keeps the stored `library_source` unchanged.
- `plex_poll_pin`, `plex_manual_login`, `jellyfin_login` and `navidrome_login` keep the secrets they return in a server-side stash (30 minutes, at most 32 entries, each handed out once). `set_library_source` with the marker takes the secret from the stash, or from the stored source with the same identity; otherwise it answers `400` ("sign in again").

Logging rules:
- SDP and ICE candidates contain LAN addresses, so they are logged only at `trace` level.
- `diag` payloads are logged only at `trace` level.

## 3. Environment variables

| Variable | Read by | Default | FireSong setting | Notes |
|---|---|---|---|---|
| `NIGHTINGALE_BIND` | server (upstream) | `0.0.0.0:8080` | `127.0.0.1:64448` | Full listener. `*:8080` and `127.0.0.1:8081` are taken on the server machine. |
| `NIGHTINGALE_REMOTE_BIND` | server (new, WP2) | unset (no phone listener) | `127.0.0.1:64449` | Phone listener. Must differ from `NIGHTINGALE_BIND`. |
| `NIGHTINGALE_REMOTE_URL` | server (upstream) | unset (LAN detection) | `<phone-origin>`, the Funnel `https://<host>.<tailnet>.ts.net:8443` | Base of every phone link (`/q` and `/m`). Pinning it means the QR is never downgraded to http. |
| `NIGHTINGALE_DATA_PATH` | app-core (upstream) | `~/.nightingale` | a **local** disk directory, e.g. `/mnt/fast/firesong/data` | Holds `config.json`, `songs.json`, profiles, the SQLite library DB, `remote-control.json`, `firesong/host-token` and `firesong/remote-mics.json`. Never point it at NFS: SQLite locking is unsafe there. |
| `config.json` → `cache_paths.songs` | app-core (upstream config) | `<data>/cache` | `<FIRESONG_SONG_CACHE>/songs` (`FIRESONG_SONG_DIR` overrides) | Stems, transcripts and downloaded Plex originals (`songs/sources/`). `party-prep.py configure` writes it, together with `cache_paths.models`/`vendor` from `FIRESONG_MODELS_DIR`/`FIRESONG_VENDOR_DIR` and `auto_analyze: false`; no code hardcodes the path. |
| `FIRESONG_SONG_CACHE` | deploy tooling (WP1): `party-prep.py`, `preflight.sh` | none | the NFS mount, e.g. `/mnt/firesong-cache` | Song prep **refuses to run** unless this path is a live NFS mount (read from `/proc/self/mountinfo`). The unit's preflight refuses to start the server when `cache_paths.songs` points inside it and it is not mounted. |
| `FIRESONG_SONG_CACHE_MAX_GB` | deploy tooling only (WP1) | `36` | `36` | LRU eviction of finished songs keeps the cache below this many GB (10^9 bytes; also never above 90% of the volume, which has a hard 40 GB cap). |
| `FIRESONG_GPU_MIN_FREE_GB` | deploy tooling (WP1) and the server's GPU gate (§13) | `6` | `6` | Prep yields the GPU, and the server holds analysis jobs, when less than this many GiB are free, not counting FireSong's own analyzer. |
| `FIRESONG_GPU_UUID` | server GPU gate (§13) | the first entry of `CUDA_VISIBLE_DEVICES` | unset | The GPU the gate checks. With neither set, the gate is open (upstream behaviour). |
| `FIRESONG_GPU_RESERVATIONS_DIR` | server GPU gate (§13) and deploy tooling | `~/.config/gpu-reservations` | unset | Where the reservation file named after the GPU UUID lives; a current reservation holds analysis. |
| `UV_CACHE_DIR` | analyzer setup (uv, inherits the server's env) | `~/.cache/uv` | `/mnt/staging1/firesong/uv-cache` | Keeps wheel downloads off the boot disk. |
| Other `FIRESONG_*` | deploy tooling only | | see `deploy/server/firesong.env.example` | Cube address/serial, LAN IP and TV port for Caddy, Caddy storage, NFS server for the owner steps. Documented in [`DEPLOY.md`](DEPLOY.md). |
| `FIRESONG_CLIP_DIR` | server (WP8, `noraebang_clips.rs`) | `<data>/noraebang/clips` | default | Must be a real directory (not a symlink) inside `local_media_roots`, and outside the videos dir, whose files Pixabay eviction deletes. |
| `FIRESONG_ICE_SERVERS` | server (WP3) | `[]` | unset | JSON array of `IceServer` handed out in `assign` and `ready`. Leave empty on the LAN; add coturn only if spike S7 fails. Invalid JSON stops startup. |
| `FIRESONG_RTC_ORIGINS` | server (WP3) | unset | unset | Comma-separated extra origins allowed to open `/rtc` (§2.2). Escape hatch if a proxy rewrites `Host`; normally not needed. |
| `NIGHTINGALE_ANALYZER_IDLE_EXIT_SECS` | app-core analyzer (WP1b) | unset (server kept) | `300` | Stops the analyzer `server.py` after this many seconds unused with an empty queue, releasing its GPU memory; the next job restarts it. |
| `CUDA_VISIBLE_DEVICES` | analyzer child (inherits the server's env) | all GPUs | the RTX 4090's GPU UUID, from the git-ignored env file | **Never** the RTX PRO 6000: the vendor picks cu126 wheels from the first `nvidia-smi` line, and those have no sm_120 kernels. |
| `CUDA_DEVICE_ORDER` | analyzer child | driver default | `PCI_BUS_ID` | Makes indices match `nvidia-smi`. |
| `NIGHTINGALE_LIBRARY_PATH` | server (upstream) | unset | **must stay unset** | When set, it re-pins a folder library over Plex on every start. |
| `PIXABAY_API_KEY` | server (upstream, optional) | unset | runtime only | Never a build argument. |
| `RUST_LOG` | server | `info,tower_http=info,server=info` | default | |

## 4. `/rtc` transport

- **Frames.** One JSON object per WebSocket text frame, discriminated by `"type"`. Type names are kebab-case and field names camelCase.
- **Typed per role.** The server decodes phone frames as `MicToServer` and TV frames as `TvToServer` (`decode_mic_frame` / `decode_tv_frame`). Unknown fields are ignored, which allows additive changes. Unknown types, or types belonging to the other role, give `bad-frame`.
- **Stamping.** Inbound phone frames never carry `slot` or `micId`. On frames relayed to the TV, the server stamps both from its registry, and any client-sent values are dropped.
- **Binary frames** give `bad-frame`.
- **Limits** (constants in `remote_mic.rs`): frame 64 KiB, SDP 32 KiB, candidate 1 KiB, `diag` 8 KiB of serialised JSON, name 1-32 characters with no control characters, song title 200 characters, `latencyMs` 0-1000, `displayScore` 0-100, `rawScore` 0-1000.
- **Rate limit.** Each phone socket has a token bucket with a burst of 40 frames, refilled at 20 frames/s; the TV socket answers for all four slots, so its bucket is four times that (160, 80/s). Text and binary frames count; WebSocket pings and pongs do not. Going over gives `rate-limited` and the socket is closed.
- **Offer budget.** Offers relayed to the TV are limited per slot number (not per phone, so rejoining does not refill it): a burst of 4, refilled at 1 per second. An offer over budget is not an error: the server holds it, newest wins, and relays it once the slot has budget again. A held offer is dropped when the phone disconnects or reclaims the slot, or when the TV seat changes (phones offer again on `tv-state`). This keeps one phone from making the TV renegotiate, or exceed its own bucket by answering, faster than once a second.
- **Transport cap.** Frames up to 256 KiB reach the decoder, so anything over the 64 KiB frame limit gets `too-large`; larger frames are dropped by the WebSocket layer.
- **Outbound queue.** Each socket queues at most 256 frames. A client that stops reading is closed with 1011.
- **Handshake.** The first frame must be `hello`. Any other frame first (including binary or unparsable frames) gives `no-hello`, and so does no `hello` within 5 s; the socket is then closed. A malformed `hello` gives `bad-hello` (phone) or `no-hello` (TV), and a wrong `v` gives `version`. A second `hello` gives `bad-hello`. On the full listener, a `hello` that carries `micId` (a phone page opened on the TV door) gives `bad-hello` and close 4400, so it can never take the TV seat from the real TV.
- **Keepalive.**
  - The server sends a WebSocket ping every 5 s and closes (4408) a socket that has received nothing, not even a pong, for 15 s.
  - Browsers cannot see WebSocket pings, so clients also send `ping {t}` every 5 s and get `pong {t}` back. A client that has had no `pong` for 10 s closes the socket and reconnects.
- **Versioning.** `hello.v` must equal `PROTOCOL_VERSION` (1), otherwise `version`.

### 4.1 Errors and close codes

An `error {code, message?}` frame is sent first. For fatal codes the server then closes the socket with the matching code.

| Code | Fatal | Close | Meaning |
|---|---|---|---|
| `bad-frame` | no | — | not JSON, an unknown or other-role `type`, or a field out of range |
| `bad-hello` | yes | 4400 | invalid `micId`, `resumeKey`, `slot` or `name`, or a second `hello` |
| `version` | yes | 4400 | `hello.v` is not 1 |
| `no-hello` | yes | 4408 | a frame before `hello`, or `hello` timed out |
| `bad-resume` | yes | 4403 | `micId` is in the registry but `resumeKey` is missing or wrong |
| `slots-full` | yes | 4503 | no slot for this phone; the frame carries `position`, its place in the line for a free slot |
| `too-large` | yes | 4413 | a frame, SDP, candidate or diag over its limit |
| `rate-limited` | yes | 4429 | the token bucket is empty |
| `tv-replaced` | yes | 4409 | a newer TV socket took the TV seat |
| `no-tv` | no | — | a phone sent `offer` while no TV is connected |
| `unknown-slot` | no | — | the TV addressed a slot with no phone (or no entry, for `kick` and `latency`) |

Other closes:
- 4409 after `slot-lost {replaced}`;
- 4410 after `slot-lost {kicked}` (a TV `kick`, or pairing-token rotation);
- 4408 when nothing (not even a pong) arrived for 15 s, without an `error` frame;
- 1011 when the client stopped reading its queue;
- 1000 after `bye`.

**Client reconnect policy** (phone and TV):
- Back off 0.5, 1, 2, 4, then 8 s (the cap), each ±20 % jitter. Reset the backoff after 30 s connected.
- **No automatic reconnect after 4409 or 4410** (`NO_RECONNECT_CLOSE_CODES`). The phone shows "joined from another tab" or "removed by host", with a manual Rejoin button.
- After 4400, stop and show the error; it is a bug.
- After 4403, the phone drops its stored identity, makes a new `micId`, and reconnects once at once.
- After 4503, retry every 5 s while showing "all 4 mics are in use".

## 5. Messages

All messages are generated as TypeScript from the Rust enums. Optional fields (`?`) are omitted when absent; inbound frames may also send them as `null`. `IceCandidate` is `{candidate, sdpMid?, sdpMLineIndex?, usernameFragment?}`, the browser's `RTCIceCandidateInit` (`candidate.toJSON()`), whose optional fields may be `null`.

### 5.1 Phone → server (`MicToServer`)

| `type` | Fields | Notes |
|---|---|---|
| `hello` | `v: 1`, `micId`, `resumeKey?`, `slot?: 1-4`, `name?` | Must be first. `micId`: 8-64 characters of `[A-Za-z0-9_-]`, made once by the phone (`crypto.randomUUID()`) and kept in localStorage. `slot` is a preference, in this order: the slot this page load was assigned, the QR's `slot`, the slot saved by an earlier visit. `resumeKey` comes from the last `assign`. `name` is the optional singer name from the join card, trimmed, stripped of control characters and cut to 32 characters by the phone; the phone keeps it under the localStorage key `firesong.mic.name`. A name another slot already uses (case aside) gets a number (`Ann 2`) on the server, so the TV and the board tell the guests apart. |
| `offer` | `sdp`, `restart: boolean` | The phone is always the offerer. `restart: true` means an ICE restart of the current session. |
| `ice` | `candidate: IceCandidate \| null` | Optional trickle. `null` means end-of-candidates. |
| `mute` | `muted` | The phone's own mute toggle. |
| `diag` | `data: object` | Free-form, at most 8 KiB: `track.getSettings()`, outbound-rtp stats, wake-lock state. Relayed to the TV. |
| `bye` | — | Leaving on purpose: the slot is freed at once. |
| `ping` | `t: number` | Echoed back as `pong`. |

### 5.2 Server → phone (`ServerToMic`)

| `type` | Fields | Notes |
|---|---|---|
| `assign` | `v`, `slot`, `color`, `micId`, `resumeKey`, `reclaimed`, `tvConnected`, `iceServers` | The reply to `hello`. The phone stores `{micId, resumeKey, slot}` under the localStorage key `firesong.mic` (`StoredMicIdentity`). If the slot is muted, a `mute` frame follows at once. |
| `answer` | `sdp` | Relayed from the TV. |
| `ice` | `candidate \| null` | Relayed from the TV. |
| `restart` | — | The TV asks for a new `offer {restart: true}`. |
| `mute` | `muted`, `by: 'mic' \| 'tv'` | The authoritative mute state. When `by` is `tv`, the phone shows "muted by host" and sets `track.enabled = false`. |
| `tv-state` | `connected` | Sent on every change of the TV seat. On `connected: true`, the phone discards its current peer connection and sends a fresh `offer {restart: false}`. |
| `song-result` | `displayScore` 0-100, `rawScore` 0-1000, `tier`, `rank?`, `singers?`, `title?` | This phone's own result. |
| `slot-lost` | `reason: 'replaced' \| 'kicked'` | The socket closes right after (4409 or 4410). |
| `error` | `code`, `message?` | §4.1 |
| `pong` | `t` | |

### 5.3 TV → server (`TvToServer`)

| `type` | Fields | Notes |
|---|---|---|
| `hello` | `v: 1` | Must be first. Takes the single TV seat. |
| `answer` | `slot`, `sdp` | |
| `ice` | `slot`, `candidate \| null` | |
| `restart` | `slot` | Ask that phone for an ICE-restart offer. |
| `mute` | `slot`, `muted` | Host mute. Its source is recorded as `by: 'tv'`. |
| `kick` | `slot` | Free the slot and disconnect its phone. |
| `latency` | `slot`, `latencyMs` 0-1000, `method: 'beep' \| 'stats' \| 'manual'` | Stored against the slot's `micId` and persisted (§6.4). |
| `song-result` | `title?`, `results: SlotResult[]` (at most 4) | `SlotResult = {slot, displayScore, rawScore, tier, rank?}`. Sent when the score reveal starts. |
| `ping` | `t` | |

### 5.4 Server → TV (`ServerToTv`)

| `type` | Fields | Notes |
|---|---|---|
| `ready` | `v`, `iceServers` | The reply to `hello`. A `roster` follows at once. |
| `roster` | `slots: TvSlot[4]` | A full snapshot of slots 1-4 in order, sent after `ready` and after every registry change. `TvSlot = {slot, color, state, micId?, name?, muted, latencyMs?, latencyMethod?, reservedForSecs?}`. `micId` is present unless `state` is `empty`. |
| `offer` | `slot`, `micId`, `sdp`, `restart` | Stamped by the server. |
| `ice` | `slot`, `micId`, `candidate \| null` | Stamped by the server. |
| `mute` | `slot`, `muted`, `by` | |
| `diag` | `slot`, `micId`, `data` | |
| `slot-lost` | `slot`, `micId`, `reason` | `disconnected`: the slot is now `reserved`. `bye`, `expired`, `evicted`, `kicked`: the slot is free. `replaced`: the same phone reconnected, and a fresh `offer` follows. |
| `error` | `code`, `message?` | |
| `pong` | `t` | |

### 5.5 Slots and colours

There are 4 slots. Slot N always has player colour N, so the QR, the TV badge, the multiplayer player colour and the score reveal all agree:

| Slot | `PlayerColor` |
|---|---|
| 1 | `rose` |
| 2 | `fuchsia` |
| 3 | `amber` |
| 4 | `emerald` |

The source is `slot_color()` in Rust and `slotColor()` in TS, both matching `PLAYER_COLOR_VALUES`.

### 5.6 Score tiers

`tier` is derived from `displayScore`, by `ScoreTier::for_display_score` in Rust and `scoreTierFor` in TS:

| Score | `tier` | Caption (WP8, through i18n keys) |
|---|---|---|
| 100 | `perfect` | 완벽해요! |
| 90-99 | `excellent` | 훌륭해요! |
| 80-89 | `great` | 잘했어요! |
| 70-79 | `good` | 좋아요! |
| 0-69 | `retry` | 다시 도전! |

`displayScore` is for display only. Profiles keep storing Nightingale's raw 0-1000 score.

## 6. Slot registry (server, WP3)

The registry lives in `AppState`, as one new field. It is in memory, transport-neutral, and keyed by `micId`. Each entry is:

`{ slot, micId, resumeKey, state: connected|reserved, name?, muted, mutedBy, latencyMs?, latencyMethod?, reservedUntil? }`

An `empty` slot has no entry. `resumeKey` exists only in memory and is never persisted.

### 6.1 `hello` resolution, in order

1. **Known `micId`.** If an entry with this `micId` exists:
   - **Matching `resumeKey`** (constant-time compare), so this is a reclaim:
     - If another socket holds the entry, that socket gets `slot-lost {replaced}` and is closed with 4409, and the TV gets `slot-lost {slot, micId, replaced}`.
     - The entry becomes `connected` on this socket, and `name` is updated if one was sent.
     - The phone gets `assign {reclaimed: true}` with the same slot and the same `resumeKey`.
   - **Missing or wrong `resumeKey`:** `bad-resume` (fatal).
2. **Unknown `micId`.** Pick a slot, first match wins:
   1. the requested `slot`, if it is empty;
   2. the lowest empty slot;
   3. the requested `slot`, if it is `reserved` by another `micId` whose phone has been gone at least `EVICT_AFTER_SECS` (120 s) (evict it);
   4. among slots `reserved` that long, the one whose reservation ends soonest (evict it);
   5. otherwise `slots-full` (fatal).

   **The line.** A phone told `slots-full` keeps its place in a line (first asked, first served) for as long as it asks again within 20 s; the phone page asks every few seconds. While anyone is in line, only the first of them may take a slot that comes free, and everyone else hears `slots-full` with their `position`. `PartySnapshot.waiting` counts the line, so the TV and the mic holders see it.

   An eviction sends the TV `slot-lost {slot, oldMicId, evicted}`. The new entry gets a fresh `resumeKey` (32 lowercase hex characters from a CSPRNG), `muted: false`, and any latency persisted for this `micId`. The phone gets `assign {reclaimed: false}`.
3. A connected TV then gets `roster`. If the entry is muted, the phone also gets `mute`.

After a server restart the registry is empty. Returning phones therefore go through step 2 with their old `slot` as the preference, and get it back unless someone else took it first.

### 6.2 Lifecycle

| Event | Registry | Phone | TV |
|---|---|---|---|
| Phone socket drops (no `bye`) | `reserved`, `reservedUntil = now + 600 s` | — | `slot-lost {disconnected}` + `roster` |
| Reservation ends (checked at least every 5 s) | entry removed | — | `slot-lost {expired}` + `roster` |
| `bye` | entry removed | close 1000 | `slot-lost {bye}` + `roster` |
| TV `kick {slot}` | entry removed | `slot-lost {kicked}`, close 4410 | `slot-lost {kicked}` + `roster`. With no entry: `unknown-slot`. |
| Phone `mute` | `muted`, `mutedBy = mic` | — | `mute {slot, muted, by: mic}` + `roster` |
| TV `mute` | `muted`, `mutedBy = tv` | `mute {muted, by: tv}` | `roster` |
| TV `latency` | `latencyMs`, `latencyMethod`, persisted (with the entry's `name`) | — | `roster`. With no entry: `unknown-slot`. |
| TV `mute` with no entry | — | — | `unknown-slot` |

### 6.3 Relay

| Frame | From | Goes to | When the target is missing |
|---|---|---|---|
| `offer` | phone | TV, stamped `{slot, micId}` | no TV: `no-tv` to the phone |
| `ice` | phone | TV, stamped | dropped silently |
| `diag` | phone | TV, stamped | dropped silently |
| `answer`, `restart` | TV | the phone in `slot` | `unknown-slot` to the TV |
| `ice` | TV | the phone in `slot` | dropped silently |
| `song-result` | TV | each connected phone named in `results` gets its own entry, plus `singers = results.length` and `title` | entries for unconnected slots are dropped |
| `ping` | either | `pong {t}` straight back | — |

**The TV seat.** There is exactly one.
- A TV `hello` while another TV socket holds the seat: the old socket gets `error {tv-replaced}` and is closed with 4409.
- The new socket gets `ready` and then `roster`. Every connected phone gets `tv-state {connected: true}`.
- When the TV socket closes, every phone gets `tv-state {connected: false}`.
- Phone entries do not depend on the TV: phones can join while no TV is connected.

### 6.4 Persisted per-mic data

The file is `<data>/firesong/remote-mics.json`. It is written atomically (temp file + rename) on every `latency` and on name changes:

```json
{ "version": 1, "mics": { "<micId>": { "name": "Jim", "latencyMs": 180, "latencyMethod": "beep", "updatedAtMs": 1762992000000 } } }
```

- It holds at most 64 entries; the oldest `updatedAtMs` is dropped first.
- It never contains `resumeKey` or any token.
- An unreadable file is logged and treated as empty. It is never fatal.

## 7. WebRTC session rules

- **Topology.** One `RTCPeerConnection` per phone. The phone has one audio transceiver `sendonly`; the TV has `recvonly`. There is no data channel, because all signaling goes through `/rtc`. Media goes peer-to-peer over the LAN and never through the server machine.
- **Phone capture.** `getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1}})`, called from the "Join" tap. That is the same policy as `microphone.web.ts`.
- **Opus.** Before `setLocalDescription`, the phone munges the Opus `fmtp` line to `minptime=10;useinbandfec=1;usedtx=0;stereo=0;maxaveragebitrate=64000` and adds `a=ptime:10`. Safari may ignore ptime; in that case keep 20 ms.
  - libwebrtc configures the **sender's** encoder (frame size, FEC, DTX, channels, bitrate) from the codec parameters of the **remote** description. The phone is the sender, so the 10 ms frames come from the TV's answer as the phone applies it. Both ends therefore munge it (the munging is idempotent):
    - **The TV munges the answer it sends** (`mungeOpusSdp` in `client/src/features/remote-mic/opus-sdp.ts`), after ICE gathering, not its local description. Measured in the WP4 harness with a Chrome phone: about 100 packets/s with the munged answer, about 50 packets/s without it.
    - **The phone munges the TV's answer again** before `setRemoteDescription` (`client/src/features/phone-mic/lib/opus-sdp.ts`), so a TV that did not munge still gets 10 ms frames. Measured in headless Chrome 156: 100 packets/s.
  - Fallback, for the offer and the answer alike: munged with `a=ptime:10`; if the browser rejects that, `a=ptime:20`; if it rejects that too, the browser's own SDP. The phone reports the level that stuck as `answerPtime` in `diag`.
- **Offers.**
  - Non-trickle by default: the offerer waits for `iceGatheringState === 'complete'` (at most 2 s), then sends `offer`. The TV does the same before sending `answer`.
  - Trickle `ice` frames are still allowed both ways. A receiver must apply them with `addIceCandidate`, where `null` means end-of-candidates.
- **TV handling of `offer`.**
  - `restart: false` is a new session: close any peer connection for that slot, create a new one with `ready.iceServers`, then `setRemoteDescription`, `createAnswer` and `setLocalDescription`, and send `answer {slot, sdp}`.
  - Set `receiver.jitterBufferTarget = 0` (or `playoutDelayHint = 0` where that is the property).
  - `restart: true` with an existing connection for the same `micId`: renegotiate on that connection. Otherwise treat it as `restart: false`.
- **When the TV asks for `restart`.** It sends `restart {slot}` when a connection is `failed`, or has been `disconnected` for more than 3 s.
- **Phone recovery.**
  - `connectionState === 'failed'`: `restartIce()`, then `offer {restart: true}`.
  - An answered session that is not `connected` 8 s later is started over with a fresh `offer {restart: false}`. Answers carry no offer id, so an answer to a superseded offer can land on the current one.
  - Track `ended`, or `mute` lasting more than 0.5 s, or `pageshow` from the back-forward cache: `getUserMedia` again and `sender.replaceTrack()`, with no renegotiation. While the page is hidden the phone only notes it, and recovers 0.5 s after the page is shown again.
  - If that `getUserMedia` is refused (it needs a user gesture), the phone shows "Tap to rejoin"; the tap retries it.
  - Screen Wake Lock is held, and re-acquired on `visibilitychange`.
  - Socket drop: reconnect (§4.1) with `hello {micId, resumeKey, slot}`. A phone that hears no `pong` for 10 s closes its socket with code 4000 and reconnects the same way.
- **TV on `slot-lost`.** Close that slot's connection.
  - For `disconnected`, the rack slot and its device stay, with a "mic lost" badge.
  - For `bye`, `expired`, `evicted` and `kicked`, the slot is released and the device list is updated.
  - For `replaced`, a fresh `offer` follows.
- **The TV reloads** (WebView restart or page reload): the new socket's `hello` triggers `tv-state {connected: true}` to every phone, and each phone re-offers. No phone needs a tap.

## 8. Remote mics in the `MicrophoneAdapter` (TV, WP4)

`client/src/bridge/microphone.ts` wraps the platform adapter. This is a thin hook: `microphoneAdapter = withRemoteMics(platformAdapter)`. Phone mics then look like ordinary devices to the existing multiplayer, pitch and scoring code.

| Adapter call | Behaviour for remote ids |
|---|---|
| Device id | `remote:<micId>` (`remoteMicDeviceId` / `parseRemoteMicDeviceId`). Local ids never start with `remote:`. |
| `listDevices()` | First, one `MicrophoneInfo` per roster slot that is `connected` or `reserved`: `{ id: 'remote:<micId>', name: 'Slot N · <name or colour>' (a "reconnecting" suffix while reserved), host: 'FireSong', channel_count: 1 }`. Then the local devices. In the TV profile (`?tv=1`) the local devices are never enumerated: the Cube has no mic, and `getUserMedia` would raise a permission prompt. Elsewhere, an error from local enumeration is swallowed when at least one remote device exists, and rethrown otherwise. |
| `startCapture(captureId, 'remote:<micId>', options)` | Binds `captureId` (the player id) to `micId` and resolves with the device label straight away, even if the phone is offline right now. Frames start, and resume after a reconnect, as soon as the slot has audio. **A remote id never falls back to a local mic.** Several capture ids may bind the same `micId`. |
| Frames | `MicSampleFrame {sample_rate: <voice-engine AudioContext sampleRate>, samples: 512 mono floats}` from the slot's tap in the MicRack (pre-FX, post-gate). They go out through the existing `dispatchMicFrame(captureId, frame)`, so `useMicPitch` and scoring stay unchanged. |
| `stopCapture(captureId)` | Unbinds only. It never stops tracks or closes contexts, because the MicRack owns the streams. |
| `setMonitoring(captureId, on)` and `options.emit_audio` | Switch the slot's monitor send (dry plus echo to the speakers). In noraebang mode monitoring is always on, whatever this says. |
| `subscribe` | Unchanged (`subscribeMicSamples`). |
| Device changes | A `devicechange` `Event` is dispatched on `navigator.mediaDevices` whenever the listed remote devices or their labels change. |
| Local ids | Delegated to the platform adapter, unchanged. |

**Per-slot latency for scoring.** `playback-mic-context.tsx` takes a player's latency from the remote-mics registry (`roster.latencyMs / 1000`) when the player's `microphoneId` is a remote id. Otherwise it uses the global `mic_latency_compensation_sec`. WP4 raises the clamp `MAX_MIC_LATENCY_COMPENSATION_SEC` to 0.8 s. The echo no longer follows it: every slot gets the fixed noraebang echo (`ECHO_DELAY_MS`, 120 ms) behind its full dry voice, and a latency above 220 ms only raises the TV's latency warning (2026-11-22: on the Fire TV Cube the voice reaches the speakers 300 ms or more after the singer, so the latency-locked echo of design §3 sounded like a late copy).

**Calibrating a phone.** The settings beep test (`MicLatencyField`) is the calibration. When the tested device is a phone (on the TV: the chosen phone, or the solo singer's phone when none is chosen), the result goes to that phone through `latency {slot, latencyMs, method: 'beep'}` instead of the global slider (`features/remote-mic/calibration.ts`). The server stores it per `micId` and echoes it in the roster, which sets that phone's scoring offset, echo delay and jitter baseline. A local device still writes the global value. If the TV seat is not connected the test reports that nothing was saved.

**Upstream publication.** `QueuePlaybackListener` already publishes the host's device list through `set_remote_microphones`. The phone queue page (`/q`) can therefore assign singers to phone mics with no extra code. That upstream name, "remote microphones", means "the host's devices listed for remotes". It is not the FireSong phone-mic feature, so FireSong code says "phone mic" or "remote mic", never `RemoteMicrophone`.

### 8.1 TV voice engine (WP4)

What the TV implementation adds to the rules above. Code: `client/src/audio/*`, `client/src/bridge/{rtc-socket,remote-mic-peer,remote-mics,microphone.phone,firesong-launch}.ts`.

- **Launch flags.** `?tv=1` and `?mode=noraebang` are read once and kept in `sessionStorage` under `firesong.launch` (values `tv`, `noraebang`), because the SPA drops the query on its first navigation. The registry takes the TV seat only when `tv` is set and never in Tauri, so an operator's browser on the full listener cannot kick the Cube with `tv-replaced`. Noraebang mode itself is owned by the noraebang settings (§12, `features/noraebang/settings.ts`), which read the same `?mode=`; the `noraebang` launch flag is kept for compatibility but nothing decides on it.
- **Diagnostics.** `?fsdiag=1` on the TV page (kept in `sessionStorage` under `firesong.diag`, `?fsdiag=0` clears it) installs `window.fireSongDiag` (`client/src/features/remote-mic/diag.ts`): `snapshot()` (roster devices, TV seat, latency per mic), `slotStatus(slot)`, `engine()` (voice-context state and latencies), `watchPitch(captureId)` and `pitches(captureId)` (pitch of the frames a player receives, detected as `useMicPitch` does). It carries no token, `resumeKey` or SDP. Test drivers and Cube runs use it; it is off by default.
- **TV capture without a phone id.** In the TV profile, `startCapture` with `null` or a local id binds the lowest slot whose phone is connected (not reserved). With no phone connected it rejects with `firesong.remoteMic.noPhoneMic`. The TV never calls `getUserMedia`.
- **TV solo singer.** Before that, `PlaybackMicProvider` turns the solo player's saved `preferred_mic` into an explicit phone id (`features/remote-mic/solo-mic.ts`): the saved phone if it is in the roster (connected or reserved), otherwise the lowest connected slot, otherwise no device. A phone saved at an earlier party therefore does not leave a TV-started song unscored, and per-phone latency and the song result find the singer's slot. Players assigned by a queue request keep their own phone id even when it is absent, so two players are never scored from one phone.
- **Frames only with audio.** A slot's tap runs while at least one capture id is bound *and* the slot has a stream. A vanished phone produces no frames, silent or otherwise, until it is back.
- **Latency model.** `L_i = calibrated + correction + max(0, jitter - baseline)`, where `correction` is the voice backend correction of §8.2 (0 on the web backend for every calibration made before WP12). `jitter` is the mean jitter-buffer delay between two `getStats` readings 2 s apart; the first reading of a connection is skipped, because its cumulative average still holds the start-up buffering. `baseline` is the lowest jitter seen on the current connection; a new peer resets it. A calibration is therefore taken as the steady-state latency, and a persisted value survives reconnects. Scoring uses `L_i` (clamped to 0.8 s); the echo uses `d_i` from it, retuned only on moves of 10 ms or more, with a 0.1 s glide. Uncalibrated mics keep the global compensation for scoring and the fixed 160 ms echo.
- **Gate.** The floor is learned for 3 s each time a slot's tap starts (the first capture binding of a song): the 20th percentile of the level plus 12 dB, clamped to -60..-30 dBFS, so it never gates normal singing.
- **Feedback guard.** A peak more than 15 dB above the spectrum median between 150 Hz and 8 kHz, with no partial within 25 dB at 1/3, 1/2, 2/3, 3/2, 2 or 3 times its frequency, held for 300 ms, gets a -12 dB notch and a 6 dB duck that releases 4 s after the howl stops. A pure test sine counts as a howl; the guard acts on the monitor path only, never on the pitch tap.
- **Monitoring.** In noraebang mode (`phoneMicMonitoringForced()`, §12) every slot with a phone is monitored. Otherwise a slot is monitored while any bound capture id asks for it (`setMonitoring` or `emit_audio`). A settings change re-applies this at once.
- **API for other packages** (`remoteMics` in `client/src/bridge/remote-mics.ts`): `reportLatency(micId, ms, method, measuredOn?)` sends `latency` (§8.2 for `measuredOn`); `setHostMute(slot, muted)`; `kick(slot)`; `slotStatus(slot)` (level, gate threshold, feedback frequency, echo settings with the `late` warning flag, attached); `jitterMs(micId)`; `slotForMicrophone('remote:<micId>')`; `sendSongResult(frame)`; `refreshSettings()`; `subscribe`/`getSnapshot` (devices, effective latency per mic, TV seat state, last error); `calibrationOutput()` and `measureMonitor(slot)` (§8.2). `getVoiceEngine()` in `client/src/audio/voice-engine.ts` is the always-running voice context for WP8's sounds.

### 8.2 Native voice backend (WP12, trial)

With `?voice=native` (kept in `firesong.launch` as `native-voice`) the FireSong TV app can receive and play the phones' voices itself, through a faster audio output than the page has. Code: `client/src/bridge/{mic-backend,native-voice,native-mic-link,native-mic-protocol,native-mic-peer}.ts` and `client/src/audio/native-mic-rack.ts`; the app's side is in `android/firesong-tv/`.

- **Choice, once per page load**, when the TV seat is first taken: native only when the launch flag is set, `window.FireSongVoice.endpoint()` names a version 2 voice door with the `mics` feature, and the door answers `ready` within 3 s (the app's audio output may still be opening). Otherwise web, exactly as §8.1. `/rtc` is unchanged and the server sees no difference: the TV page still answers each offer. Phones do see two: the answer is the app's (Opus only, with the app's own host candidates), and a fall back sends them `restart`.
- **Native.** Each slot's peer is a connection in the app, and the slot's rack is the app's voice engine. Its tap blocks (48 kHz, 512 samples, after the gate and level) feed `dispatchMicFrame`, so pitch and scoring are unchanged. The song plays 6 dB lower, because the app's voices join it after the page's limiter. The scoring beep plays on the song's path (`engine.speakers`), so it measures the delay the scorer sees. A phone's "Tune my mic" then also runs the app's monitor beep, the singer's own loop, which goes to the flight record only (with why, when it fails).
- **Fall back, once, for the rest of the page load**, whenever the app's engine is lost (its socket closes, it sends `fatal`, it is silent for 5 s, its output stays shut for 20 s, or it stops reading the page): the page closes the link, so the app tears down every connection and stops its output; the song gets its level back; the page's own rack takes every slot's mute, mix, latency, monitor and tap; and each connected phone gets `restart {slot}` (§5.3). Its ICE-restart offer finds no peer on the TV and is answered by a fresh browser connection; the phone's own 8 s timer is the backstop. If the page's own rack cannot be built, the TV gives up its seat for the rest of the page load, so phones see the TV is gone, as when the rack fails at the start.
- **Calibrations.** Delivery to the scorer differs between the backends. The TV therefore notes which backend measured each calibration it reports (local storage `firesong.calBackend.v1`; no record means web, as every earlier calibration was) and adds `NATIVE_DELIVERY_OFFSET_MS` (`mic-backend.ts`; unset until measured on the Cube, so 0 for now) when the backend in use is not the one that measured. For a phone's "Tune my mic" that is the backend the whole scoring beep ran on, given to `reportLatency` as `measuredOn`: a change during the scoring beep fails the tuning, a loss during the monitor beep after it does not. Other callers (the settings beep test) record the backend in use when the result is reported. The stored value on the server is unchanged.
- **New connections.** When an answer for a native peer fails, the phone's next offer opens a new connection in the app, and the mic's jitter baseline is reset, as for a new web peer.
- **Diagnostics.** `fireSongDiag.voiceBackend()` gives `{kind, why}` (null until chosen, while a lost backend is replaced, and when none could replace it); `fireSongDiag.dropNativeLink()` forces the fall back, for tests. Flight records: `mic-backend`, `native-mics`, `monitor-latency` and the sample's `mics.backend` (`docs/firesong/FLIGHT.md`).

## 9. Sequences

```mermaid
sequenceDiagram
  participant P as Phone (/m)
  participant S as Server /rtc
  participant T as TV (remote-mics)
  T->>S: hello {v:1}
  S->>T: ready {iceServers} + roster
  P->>S: hello {v:1, micId, slot:2}
  S->>P: assign {slot:2, color:fuchsia, resumeKey, tvConnected:true}
  S->>T: roster
  P->>S: offer {sdp, restart:false}
  S->>T: offer {slot:2, micId, sdp, restart:false}
  T->>S: answer {slot:2, sdp}
  S->>P: answer {sdp}
  Note over P,T: Opus over SRTP peer-to-peer on the LAN
```

```mermaid
sequenceDiagram
  participant P as Phone
  participant S as Server
  participant T as TV
  Note over P: Wi-Fi blip, socket drops
  S->>T: slot-lost {slot:2, disconnected} + roster (reserved)
  P->>S: hello {micId, resumeKey, slot:2}
  S->>P: assign {slot:2, reclaimed:true}
  S->>T: roster (connected)
  P->>S: offer {restart:false}
  S->>T: offer {slot:2, restart:false}
  Note over T: replaces the slot's old peer connection
```

```mermaid
sequenceDiagram
  participant P as Phones
  participant S as Server
  participant T as TV
  Note over T: WebView renderer restarts
  S-->>P: tv-state {connected:false}
  T->>S: hello {v:1}
  S->>T: ready + roster
  S-->>P: tv-state {connected:true}
  P->>S: offer {restart:false} (each phone)
```

## 10. Who builds what

| Part | Work package (design §9) | Main files |
|---|---|---|
| Second listener, host token, redaction | WP2 (server) | `client/src-server/src/main.rs`, `host_auth.rs`, `bootstrap.rs`, `app-api/src/lib.rs` |
| `/rtc`, registry, relay, mic links, `remote-mics.json`, `FIRESONG_ICE_SERVERS` | WP3 (server) | `client/src-server/src/rtc.rs`, `lib.rs` (route lines), `state.rs` (one field) |
| TV socket client, adapter wrapper, MicRack, voice engine | WP4 (tv-voice) | `client/src/bridge/rtc-socket.ts`, `remote-mics.ts`, `microphone.ts`, `client/src/audio/*` |
| Phone page | WP5 (phone-page) | `client/src/features/phone-mic/*`, `client/src/entry.ts` + `index.html` (entry hook, instead of an `app.tsx` route), `tools/phone-mic-e2e/` |
| Cookie bootstrap and secure context on the Cube | WP6 (firetv-apk) | `android/firesong-tv/`, `tools/tvctl` |
| `song-result` sender, tier captions, display score, echo presets | WP8 (noraebang) | `features/noraebang/*` (§12) |
| Env files, host-token handoff to the app, song-cache guard and LRU | WP1 (deploy) | `deploy/server/*`, `scripts/firesong_prep.py` |
| Phone app v2: party channel, song book, phone remote, lobby (§13) | WP-server, WP-tv, WP-phone | [`PHONE-V2.md`](PHONE-V2.md), section "Work packages" |

## 11. Changing the contract

1. Edit `app-core/src/remote_mic.rs`. A wire change bumps `PROTOCOL_VERSION`; additive optional fields do not.
2. Run `cargo test -p app-core --locked remote_mic`. This runs the tests and regenerates `client/src/types/firesong/*.ts`.
3. Restore the upstream generated files, which `cargo test` reformats: `git checkout -- $(git diff --name-only -- client/src/types | grep -v /firesong/)`.
4. Update the zod schemas and constants in `protocol.ts`, then run `pnpm typecheck` (the `ProtocolSchemasMatchRust` check) and `pnpm lint` from `client/`.
5. Update this page in the same commit.

## 12. Noraebang hooks for the TV voice engine (WP8 and WP4)

WP8 owns the noraebang presentation; the TV voice engine and `/rtc` socket (WP4) plug into it through four narrow seams in `client/src/features/noraebang/`. On the TV (`?tv=1`), `startRemoteMics()` links them through `client/src/features/remote-mic/noraebang-link.ts`; anywhere else (an operator's browser, Tauri) each seam keeps its safe fallback.

| Seam | Module | WP4 does | Fallback |
|---|---|---|---|
| `registerSongResultSink({ send, slotForMicrophone })` | `song-result.ts` | Register once the TV socket is up: `send` writes a `TvToServer` frame, `slotForMicrophone('remote:<micId>')` returns the roster slot or `null`. The reveal calls it when it starts, with one `SlotResult` per phone singer (local mics are left out). The same lookup orders the reveal by slot. | No frame is sent; the reveal uses setup order. |
| `provideRevealSoundOutput(() => ({ context, destination }))` | `audio/sound-output.ts` | Hand over the long-lived voice-engine `AudioContext` and the node to mix into, so the drum roll and fanfare play on the already-unlocked context. The TV hands over the master limiter (`engine.output`), so reveal sounds are limited with the voices but skip the voice-bus compressor. | A page-lifetime `AudioContext` of its own. |
| `currentEchoPreset()`, `subscribeEchoPreset(fn)` | `echo.ts` | Read the preset. The TV takes its `wet`, `feedback`, `lowpassHz` and `reverbSend` (`EchoMix`, `MicRack.setEchoMix`); the delay is the fixed `ECHO_DELAY_MS` (120 ms) and the dry voice stays at full level (`echoSettingsFor` in `audio/voice-params.ts`, which only flags a latency over 220 ms). | — |
| `phoneMicMonitoringForced()` | `echo.ts` | When true (noraebang mode), keep every connected slot's monitor send on, between songs and during pauses, whatever `setMonitoring` says (§8). | — |

Constants added to `protocol.ts` for the frame builder: `MAX_TITLE_CHARS` (200, Unicode code points, as `remote_mic.rs` counts them), `MAX_DISPLAY_SCORE` (100) and `MAX_RAW_SCORE` (1000).

**Mode switch.** Noraebang mode is a client-local setting (`features/noraebang/settings.ts`, localStorage key `firesong.noraebang`): `?mode=noraebang` turns it on, `?mode=classic` off, and `?echo=off|light|noraebang|hall` picks the echo preset. The query is read when the bundle loads, so the Fire TV app opens `/?tv=1&mode=noraebang`.

**Clip pool.** `list_noraebang_clips` (app-api) returns `NoraebangClips {status, clips[], skipped}` from `FIRESONG_CLIP_DIR` (§3). A clip is `<name>.mp4|.webm` plus a sidecar `<name>.json`: `{source, license, title?, author?, source_url?, license_url?, tags[], duration_sec?}`, with `license` one of `cc0`, `public-domain`, `pixabay`, `pexels`, `original`. Anything else is skipped. `scripts/firesong/fetch-clips.py` writes the pool (dry run unless `--apply`).


## 13. Party channel (phone app v2)

Status: contract frozen; the server, TV and phone work packages implement it (design and acceptance checks: [`PHONE-V2.md`](PHONE-V2.md)). Everything here is additive: `PROTOCOL_VERSION` stays 1, no v1 frame changes, and v1 clients drop party frames because their parsers return `null` for unknown types.

### 13.1 Transport

| What | How | Why |
|---|---|---|
| Song book (search the whole library) | `POST /api/cmd/firesong_song_book` on the phone door, pairing cookie (§13.11) | Bulk, read-only, paged data with no identity; HTTP keeps it off the socket's frame and rate budget, and it works before the phone joins a slot. |
| Everything else: party state, reservations, remote, fun sounds, mixer, calibration, lyric lines, scores | Party frames on the existing `/rtc` socket | These need an identity. On `/rtc` the server stamps `slot` and `micId`, so authorisation is per phone; the socket already has the handshake, rate limit and reconnect; state is pushed, so phones never poll. |
| `/ws` (upstream event stream) | Not used by `/m` | It broadcasts every app event, including progress ticks, to every client. |

Party frames are JSON text frames on `/rtc`, discriminated by `type` (kebab-case, fields camelCase), like §5. They are separate enums in `remote_mic.rs`: `MicPartyToServer`, `ServerToMicParty`, `TvPartyToServer` and `ServerToTvParty`. Their `type` values never collide with the signaling frames of the same direction.

- **Decoding.** The server decodes every inbound text frame with `decode_mic_inbound` (phone) or `decode_tv_inbound` (TV). A `type` listed in `MIC_PARTY_TYPES` / `TV_PARTY_TYPES` decodes as a party frame; anything else decodes exactly as before (`decode_mic_frame` / `decode_tv_frame`, §4). Party frames of the other role give `bad-frame`.
- **Clients.** The phone parses with `parseServerToMic(raw) ?? parseServerToMicParty(raw)`, the TV with `parseServerToTv(raw) ?? parseServerToTvParty(raw)` (`protocol.ts`).
- **Handshake.** Party frames count only after `hello`. Before it they get `no-hello`, as any other frame does.
- **Errors.** A malformed or out-of-range party frame gets the non-fatal `bad-frame`. A well-formed request that is refused is not an error frame: it gets `ack {ok: false, code}` (§13.3), if it carried `reqId`. Size and rate limits are those of §4 (`too-large`, `rate-limited`).
- **Stamping.** Phone party frames never carry `slot` or `micId`; any client-sent value is dropped. Frames relayed to the TV carry the server's `slot` and `micId`.
- **Logging.** Lyric text, song titles and names are not logged above `trace`.

### 13.2 The phone door in a FireSong deployment

When the server runs a separate phone listener (`NIGHTINGALE_REMOTE_BIND`, §1), the phone door changes in two ways. Upstream and Tauri builds keep `REMOTE_COMMANDS` and the `/q` redirect.

- `/api/cmd` answers only these commands; every other name gets `403`:
  `firesong_song_book`, `load_interface_language`, `load_playback_queue`, `load_playback_status`, `load_playback_progress`, `load_playback_options`, `load_profiles`, `load_remote_microphones`, `load_songs`.
  The mutating upstream commands (`add_playback_queue_entry`, `move_playback_queue_entry`, `remove_playback_queue_entry`, `clear_playback_queue`, `request_playback_command`, `request_playback_control`, `request_queue_playback`) are no longer reachable with the pairing token, which every guest holds. Phones change the queue and playback only through §13 frames, where the server knows who is asking. `/q` still loads, read-only.
- `GET /` redirects to `/m` instead of `/q`.

### 13.3 Phone → server (`MicPartyToServer`)

`reqId` (optional, any `u32` the phone picks) asks for an `ack`. Without it, a refused request is silent.

| `type` | Fields | Who may (§13.7) | Effect |
|---|---|---|---|
| `reserve` | `reqId?`, `fileHash`, `keyOffset?` -5..5, `tempo?` 0.5..2.0 in 0.1 steps, `singNext?`, `partners?: slot[]` (at most 3, distinct, not the sender) | any phone | A new reservation owned by this phone, with the partners as co-singers. A song that is not ready starts preparing (§13.9). `ack.reservationId` names it. `keyOffset`/`tempo` other than 0/1.0 need a `shiftable` song. |
| `edit` | `reqId?`, `reservationId`, at least one of `keyOffset?`, `tempo?`, `singNext?` | owner | Changes key/tempo (ready, shiftable songs) or moves it to or from "sing next". |
| `sing-along` | `reqId?`, `reservationId` | any joined phone that does not sing it | Signs this phone up as a partner of another phone's reservation, up to one singer per slot (`song-full`). The owner gets `notice {partner-joined}`. |
| `cancel` | `reqId?`, `reservationId` | owner or partner | The owner removes the reservation (and its preparation, §13.9); a partner only leaves it, and the owner gets `notice {partner-left}`. |
| `control` | `reqId?`, `action`: `pause`, `resume`, `stop`, `start-now` | §13.7 | Relayed to the TV as `control`. `stop` ends the current song without a score reveal; the TV returns to the lobby. `start-now` skips the lobby countdown. |
| `shift-current` | `reqId?`, `keyOffset`, `tempo` | singers of the current song | Relayed as `shift-current`; the TV renders the new key/tempo and restarts the song from the beginning. |
| `fx` | `sound`: `applause`, `tambourine`, `cheer`, `air-horn` | any phone | Relayed as `fx`. Over the phone's fx budget it is dropped, with no ack. |
| `mix` | `volumePct?` 0-150, `echoPct?` 0-200, at least one | own slot | Stored with the slot and relayed as `mix`. 100 is the default for both. |
| `calibrate` | `reqId?` | own slot | Relayed as `calibrate` when the TV is in the lobby; progress comes back as `calibration`. |

### 13.4 Server → phone (`ServerToMicParty`)

| `type` | Fields | When |
|---|---|---|
| `party` | `party: PartySnapshot` (§13.8) | Right after `assign` (also on reclaim), then on every change, coalesced to one per 500 ms. |
| `ack` | `reqId`, `ok`, `code?: PartyErrorCode`, `reservationId?` | Reply to a request with `reqId`. `code` is one of `not-allowed`, `not-found`, `invalid`, `limit-reservations`, `limit-preparing`, `prep-full`, `limit-sing-next`, `duplicate`, `busy`, `no-tv`, `unavailable`, `rate-limited`. |
| `lyric` | `line?`, `next?`, `lineMs?`, `elapsedMs?`, `paused` | Relayed from the TV to the phones of the current song's singers only. `lineMs` is the line's length at the current tempo, `elapsedMs` how much of it had passed when the TV sent the frame. Absent `line` clears the card. |
| `calibration` | `state`: `started`, `done`, `failed`; `latencyMs?`; `reason?`: `busy`, `no-audio`, `no-tone`, `timeout`, `no-tv` | This phone's calibration. The server sends `failed {timeout}` itself when the TV has not finished within 15 s. |
| `notice` | `code`: `duet-added`, `partner-joined`, `partner-left`, `prep-failed`, `passed-over`, `shift-failed`, `start-failed`; `title?`; `bySlot?` | Something happened to one of this phone's songs. `bySlot` names who added it to a duet, or the partner who joined or left it (also when the partner's slot was freed). |
| `night-rank` | `rank?` 1-10, `entries` | Right after the v1 `song-result`: this result's place on tonight's board (absent when it did not make the board) and how many scores were made tonight. |

### 13.5 TV → server (`TvPartyToServer`)

The optional `voicesOnTv` boolean on `stage` is echoed in the party snapshot. Phones show speaker mix controls only when the TV is connected and explicitly sends `true`. Missing or false does not disable pitch scoring or mic tuning.

| `type` | Fields | Notes |
|---|---|---|
| `stage` | `state`: `lobby`, `starting`, `singing`, `paused`, `reveal`; `entryId?` (the playback-queue entry being played); `singers: slot[]` (the slots it scores); `title?`; `artist?`; `countdownSecs?` 0-120 | After `ready` and on every change. The server maps `entryId` to the reservation. Until the first `stage`, and after the TV socket closes, the stage is `lobby` with no singers. |
| `lyric` | `line?`, `next?` (each at most 200 characters, no control characters), `lineMs?`, `elapsedMs?` (each at most 60 000), `paused` | On every line change, pause, resume and seek of the current song. |
| `calibration` | `slot`, `state`, `latencyMs?` 0-1000, `reason?` | Progress of a calibration the server asked for. On `done` the TV also sends the v1 `latency {slot, latencyMs, method: beep}`, which stores it (§6.4). |
| `notify` | `slot`, `code`, `title?` | Relayed to that slot's phone as `notice`. |
| `reset-scores` | — | The host clears tonight's board. |

### 13.6 Server → TV (`ServerToTvParty`)

| `type` | Fields | Notes |
|---|---|---|
| `party` | `party: PartySnapshot` | The same snapshot the phones get: after `ready` + `roster`, then on change. |
| `control` | `slot`, `micId`, `action` | Already authorised by the server. The TV still ignores actions that do not fit its state (for example `pause` in the lobby). |
| `shift-current` | `slot`, `micId`, `keyOffset`, `tempo` | Restart the current song with this key and tempo. On failure the TV sends `notify {slot, shift-failed}` and plays on. |
| `fx` | `slot`, `sound` | Synthesised on the TV, at most 4 at once; extra ones are dropped. |
| `mix` | `slot`, `volumePct`, `echoPct` | On change, and for every occupied slot after `ready`. A slot whose phone leaves goes back to 100/100. |
| `calibrate` | `slot`, `micId` | Run the beep calibration for this slot now. |

### 13.7 Who may do what

The listener decides the role (§1), and the server stamps the phone's slot, so these rules hold for every phone frame. A refused request gets `ack {ok: false, code: not-allowed}`.

| Action | Allowed for |
|---|---|
| Search the song book | anyone with the pairing token, before or after joining |
| `reserve` | any joined phone, as owner. Partners must be other occupied slots. |
| `edit` | the owner |
| `sing-along` | any joined phone, on another phone's reservation it does not already sing (not on host-queued songs) |
| `cancel` | the owner (removes) or a partner (leaves) |
| `control pause / resume / stop`, `shift-current` | slots in `stage.singers` while the stage is `starting`, `singing` or `paused`. A song with no phone singers has no phone remote. |
| `control start-now` | in the lobby: the singers of the first ready item, or any joined phone when that item has no phone singers |
| `fx` | any joined phone |
| `mix`, `calibrate` | the phone's own slot only |
| **TV only**, never a phone | `kick`, host `mute`, `latency` for a slot, reordering or removing other phones' items, clearing the queue, queueing songs with no owner, `reset-scores`, pairing-token rotation, settings, library and analysis commands |

### 13.8 Party types

`PartySnapshot`: `{rev, tvConnected, stage: PartyStage, queue: PartyItem[], queueTotal, singers: PartySinger[], scores: NightScore[], waiting}`. `waiting` counts the phones in line for a free slot (§6.1).

| Type | Fields |
|---|---|
| `PartyStage` | `state`, `reservationId?`, `title?`, `artist?`, `singers: slot[]`, `countdownSecs?` |
| `PartyItem` | `reservationId` (opaque, stable), `entryId?` (present once the song is ready and in the playback queue), `fileHash` (the current hash; it can change once while a remote song is prepared, so phones key on `reservationId`), `title`, `artist`, `durationSecs`, `singers: slot[]` (owner first; empty for songs the host queued), `keyOffset`, `tempo`, `singNext`, `shiftable` (a detected key and not USDX), `prep: PrepState` |
| `PrepState` | `state`: `ready`, `not-ready` (song book only), `queued`, `analyzing`, `waiting-gpu`, `failed`; `pct?` 0-100 while analysing; `etaSecs?` |
| `PartySinger` | `slot`, `color`, `name?`, `state` (`connected` or `reserved`), `volumePct`, `echoPct` |
| `NightScore` | `slot`, `color`, `name?` (at the time of the score), `title?`, `displayScore`, `rawScore`, `tier`, `atSecs` (Unix seconds) |

`queue` lists items in play order (§13.9): the first 30, then every later item that has phone singers. `queueTotal` counts all of them.

Example (`party` to a phone or the TV):

```json
{"type": "party", "party": {
  "rev": 9, "tvConnected": true,
  "stage": {"state": "singing", "reservationId": "r3", "title": "Song 2", "artist": "Blur", "singers": [1]},
  "queue": [
    {"reservationId": "r4", "entryId": "12", "fileHash": "535b53bf0c2d4e6f8a9b1c2d3e4f5a6b", "title": "Wonderwall",
     "artist": "Oasis", "durationSecs": 258.5, "singers": [2, 1], "keyOffset": -2, "tempo": 1.0,
     "singNext": false, "shiftable": true, "prep": {"state": "ready"}},
    {"reservationId": "r5", "fileHash": "535b53bf0c2d4e6f8a9b1c2d3e4f5a6b", "title": "Creep", "artist": "Radiohead",
     "durationSecs": 238.0, "singers": [3], "keyOffset": 0, "tempo": 1.0, "singNext": false,
     "shiftable": false, "prep": {"state": "analyzing", "pct": 40, "etaSecs": 75}}
  ],
  "queueTotal": 2,
  "singers": [{"slot": 1, "color": "rose", "name": "Jim", "state": "connected", "volumePct": 100, "echoPct": 100}],
  "scores": [{"slot": 1, "color": "rose", "name": "Jim", "title": "The Final Countdown",
              "displayScore": 100, "rawScore": 995, "tier": "perfect", "atSecs": 1763100000}]
}}
```

### 13.9 Queue model

The upstream playback queue (in memory, `app-core/src/playback_queue.rs`) stays the only thing the TV plays from, and keeps its type: FireSong keeps the party data beside it, keyed by queue entry id, so `/q`, the TV's queue sidebar and the Tauri app see ordinary entries.

- **Reservations.** Each item has a server-assigned `reservationId`, a sequence number `seq` (order of reservation), its singers (owner first, by `micId`, shown as slots), key, tempo and `singNext`. A ready item is also an upstream queue entry (`entryId`). Host-added upstream entries become items with no singers and the next `seq` when the server first sees them.
- **Play order.** The upstream queue order is authoritative for ready items: the host may reorder them on the TV, and the server never re-sorts existing entries. The server places only new, edited and newly ready items: before the first upstream entry whose key is greater, where the key is `(round, singNext ? 0 : 1, seq)`: `round` is how many of the owner's own items, reserved earlier, are still waiting (host items are round 0), so guests take turns and "Sing next" only goes ahead within a round. It never places an item at index 0 while the TV stage is `lobby` with a countdown, or `starting`; then index 1 is the earliest. Preparing items are listed in `queue` where they will go when ready.
- **Preparing.** `reserve` of a song that is not analysed checks the limits (§13.10), then queues analysis (`app_core::enqueue`). A song the host already queued for analysis is joined, not queued again, and does not count against `prep-full`. Analysis runs behind the GPU gate (PHONE-V2.md, feature 2), which holds queued jobs while the pinned GPU is reserved or short of memory (`waiting-gpu`). When analysis succeeds, the item is added to the upstream queue at its place, with its key and tempo. When it fails, the item is dropped and its singers get `notice {prep-failed}`. A remote (Plex) song gets a new `fileHash` when it is downloaded; the item follows it.
- **ETA.** `etaSecs` = what is left of the running analysis + (analyses ahead of it) × the mean of tonight's last 5 analysis times (120 s before the first one), rounded up to 10 s. `waiting-gpu` has no ETA.
- **Cancelling.** Removing a preparing item cancels its analysis only if a phone started it and no other item waits for that song.
- **When a phone goes away.** While its slot is `reserved` (reconnecting), its items stay; the lobby waits up to 30 s for an absent next singer, then moves that item back one place, once (`notice {passed-over}`). When the slot is freed (`bye`, `expired`, `kicked`, `evicted`), the items it owns are dropped, unless they have partners: then the first partner becomes the owner. The phone is also removed from items where it is a partner. Pairing-token rotation kicks every phone, so every party item is dropped.
- **Restart.** Reservations, mixer settings and the scoreboard are in memory, like the upstream queue. A server restart clears them all.

### 13.10 Limits

All values are constants in `remote_mic.rs`, mirrored in `protocol.ts`.

| Limit | Value |
|---|---|
| Reservations a phone owns | 3 (`limit-reservations`) |
| Of those, preparing | 2 (`limit-preparing`) |
| Preparations started by phones, party-wide | 6 (`prep-full`) |
| "Sing next" items per phone | 1 (`limit-sing-next`) |
| Partners per reservation | 3 |
| Party requests (`reserve`, `edit`, `sing-along`, `cancel`, `control`, `shift-current`, `calibrate`) per phone | burst 6, then 1 per 3 s (`rate-limited`) |
| `fx` per phone | burst 3, then 1 per 2 s (extra dropped silently); the TV plays at most 4 at once |
| `mix` relayed per phone | 5 per second, newest wins |
| `calibrate` | one at a time on the TV; 30 s cooldown per slot; 15 s timeout |
| `shift-current` | 15 s cooldown per slot; 3 per song |
| `party` snapshots | at most one per 500 ms per socket |
| Lyric line | 200 characters; `lineMs`, `elapsedMs` at most 60 000 |
| Song book | `take` 1-50, `skip` at most 1 000 000, `search` at most 100 characters |
| Snapshot queue | first 30 items, plus later items with phone singers |
| Night board | 10 entries; an entry older than 12 h leaves it |

Every party frame also counts against the socket's token bucket (§4).

### 13.11 Song book command

`POST /api/cmd/firesong_song_book` with `SongBookQuery {search?, skip, take}`, on either listener (the phone door with the pairing token). It returns `SongBookPage {items: BookSong[], skip, total, readyTotal}`:

- The matching songs are ordered ready first, then the rest, each part by title (case-insensitive), then by id. Positions `0..readyTotal` are the ready ones, so the phone can draw a divider.
- `search` matches words in title and artist, like the library search. No `search` lists the whole library.
- `BookSong = {fileHash, title, artist, durationSecs, shiftable, prep}`. `prep.etaSecs` on a `not-ready` song estimates how long it would take if picked now.
- No paths, album-art paths or source details leave the server through this command.
- An invalid query gets `400`.

### 13.12 Night scoreboard

- **Source.** The v1 TV `song-result` frame (§5.3). Each `SlotResult` whose slot is occupied becomes a `NightScore`, with the slot's name and colour at that moment and `atSecs` = now. Results for empty slots are ignored.
- **Order.** `displayScore` descending, then `rawScore` descending, then the older score first. The board keeps the best 10. An entry older than 12 h leaves it.
- **Reset.** TV `reset-scores`, pairing-token rotation, or a server restart. The board is never persisted and never written to profiles. Profiles keep storing Nightingale's raw score as before.
- **Rank.** After relaying `song-result` to a phone, the server sends it `night-rank`.

### 13.13 Sequences

```mermaid
sequenceDiagram
  participant A as Phone A (slot 1)
  participant B as Phone B (slot 2)
  participant S as Server
  participant T as TV
  A->>S: POST /api/cmd/firesong_song_book {search: "creep", take: 25}
  S-->>A: SongBookPage (Creep: not-ready, etaSecs 140)
  A->>S: reserve {reqId: 1, fileHash, partners: [2]}
  S->>A: ack {reqId: 1, ok: true, reservationId: "r5"}
  S->>B: notice {duet-added, bySlot: 1, title: "Creep"}
  S-->>A: party (r5 prep queued)
  S-->>B: party
  S-->>T: party
  Note over S: analysis runs (GPU gate), r5 analyzing 40%, then ready
  S-->>T: party (r5 ready, entryId 12)
  T->>S: stage {lobby, countdownSecs: 15}
  Note over T: countdown ends: start entry 12 with players remote:A, remote:B
  T->>S: stage {singing, entryId: 12, singers: [1, 2]}
  T->>S: lyric {line, next, lineMs, elapsedMs: 0, paused: false}
  S->>A: lyric
  S->>B: lyric
  B->>S: control {reqId: 2, action: pause}
  S->>T: control {slot: 2, micId, action: pause}
  S->>B: ack {reqId: 2, ok: true}
```

```mermaid
sequenceDiagram
  participant P as Phone (slot 3)
  participant S as Server
  participant T as TV
  P->>S: calibrate {reqId: 4}
  Note over S: TV connected, stage lobby, no calibration running, slot cooldown over
  S->>T: calibrate {slot: 3, micId}
  S->>P: ack {reqId: 4, ok: true}
  T->>S: calibration {slot: 3, started}
  S->>P: calibration {started}
  Note over T: beep through the TV speakers, measured in slot 3's audio
  T->>S: latency {slot: 3, latencyMs: 212, method: beep}
  T->>S: calibration {slot: 3, done, latencyMs: 212}
  S->>P: calibration {done, latencyMs: 212}
```
