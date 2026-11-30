# Changelog

All notable changes to Nightingale are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The release pipeline (`.github/workflows/release.yml`) extracts the section
matching the pushed tag (e.g. `v0.6.0` -> `## [0.6.0]`) and uses it as the
GitHub Release body. If a section is missing the release is still created
with a fallback body, but ideally every tagged version has its own entry
below.

## [Unreleased]

### Features

- Phones can now be wireless microphones on a FireSong TV: scan a slot's QR code, sing as your own player with a noraebang echo, and see your score on the phone after each song.
- Noraebang mode: background clips, a two-line wipe lyric bar, the live score hidden while you sing, and a 0-100 score reveal with a drum roll, fanfare and Korean captions.
- The microphone latency setting now goes up to 800 ms, enough for wireless and network microphones.
- Guests' phones are now the whole karaoke remote in one page: browse the song book and reserve songs (even ones still getting ready, which are prepared on demand), sing duets, control your own song (pause, stop, key and tempo), set your echo and volume, tune your mic, follow the lyric line, play fun sounds and see tonight's best.
- After each song the phone shows a shareable score card, and the night keeps a best-scores board.
- A noraebang band trial for the self-hosted server: songs with a rendered General MIDI band track can play it instead of their instrumental.

### Improvements

- The TV and phone screens now show FireSong's name, logo, icons and mascot, with a note that FireSong is built on Nightingale. The mascot reacts to every noraebang score on the TV and on your phone, greets you on the phone mic page in your slot's colour, and a FireSong stage replaces the black screen when no background clip can play. The update menu, which offered Nightingale's releases, is gone.
- Scanning a party QR code opens the phone page, and guests can no longer change the queue or playback through the old queue page.
- Song analysis waits while the GPU is reserved or short of memory. Operators can also hold preparation and play only songs that are ready, without fetching missing originals from Plex, Jellyfin or Navidrome.
- FireSong can read Plex originals from a mapped library share. If it cannot find the matching file inside that share, it asks Plex for the original instead.
- A song a guest reserved before it was ready gets prepared ahead of background songs, even if a party starts while the GPU is busy.
- If a phone can't reach the TV, it says to join the home Wi-Fi instead of spinning.
- The TV has its own song book for the remote: press OK on "Pick a song" in the party lobby, browse or search the songs that are ready in big rows, and OK adds one to the queue. It replaces the desktop library, whose small controls and analysis tools the remote could not use.
- The party lobby always highlights the button the remote is on.
- Songs on the self-hosted web app (and the TV) stream instead of loading whole first. The backing track gets a head start before scoring loads, and a stalled start reports a retry. Switching songs clears the old score and playback state, and the guide vocal stops with the backing track.
- The pause box opens on Continue, so OK on a remote resumes the song instead of ending it, and on the TV it is big enough to read from the couch.
- While a song plays, the TV shows a hint for the remote in place of keyboard shortcuts and analysis notes.
- Party QR codes work whenever FireSong is on the TV: the self-hosted server opens the guests' door by itself, and closes it again 20 minutes after you leave the app.
- While FireSong is on the TV, the self-hosted server puts guests first: it only prepares songs someone is waiting to sing, pauses background preparation and library rescans until 20 minutes after the party, and keeps the TV responsive when the machine is busy.
- Sing along: tap "Sing along" on someone else's song in the queue to sing it with them, up to four singers, and the TV shows who is singing in their colours. The song's owner hears when someone joins or leaves.
- When every mic is taken, guests wait in a fair line and see their place in it; the TV and the mic holders see how many are waiting, and a guest with no song coming can pass their mic on.
- The queue takes turns: each guest's first song comes before anyone's second, and "Sing next" goes first within a turn.
- The guests' song books search titles and artists only and say how many songs match; the song sheet says "Reserve for 3 singers" and confirms where your song landed, removing a song asks first, and songs getting ready show minutes instead of a percentage.
- Two guests with the same name get a number on the TV, the Skip button and song title stay readable over bright video, and a duet's score card says which place you took among its singers.
- When your song comes up, your phone opens the Sing tab (and buzzes on phones that can), so you don't miss it while browsing.
- A phone waiting for a free mic says so instead of "Reconnecting…", and the song sheet tells you up front when a song is already in your queue or your queue is full (with how many songs you may queue). Fun sounds show how many are left.
- The self-hosted server keeps a record of each party night (dropped connections, slowdowns, song load times and microphone levels), so problems can be traced afterwards.
- The self-hosted server keeps library passwords and tokens to itself instead of sending them to the browser, and can require a separate host key for the TV screen.

### Fixes

- By default the TV plays only the song. Phones still score and can tune their mics, but no longer show volume and echo controls for a voice nobody can hear. Open the TV page with `?voices=on` to hear the singers and show those controls again.
- Phones are less likely to see a connection reset instead of the reason the server closed their connection.
- Singers are clearly heard over the song again: on the TV the song now plays 10 dB under its master while the voices stay at full level (turn the TV up a little), and the echo is lighter.
- Your voice comes out of the TV sooner and with a proper noraebang echo: the TV plays through its fastest audio output (about 125 ms sooner on a Fire TV Cube), and the echo is short repeats 120 ms apart behind your full voice, thinning out like a noraebang echo, instead of a copy timed to your phone's delay. In the FireSong TV app, a trial (off by default) plays phone voices through the app itself, so singers hear themselves noticeably sooner and without brief dropouts; the trial plays everything a little quieter, so turn the TV up a bit.
- You can hear yourself sing on the TV: each phone's voice is now brought up to a singing level on the TV (phones send their microphones without automatic gain, so a singer came out 20-30 dB under the song), and quiet phones are scored properly. On the TV the original singer's vocal no longer plays under your voice unless someone turns it up.
- During a song the TV shows only what the remote can use: the song's time and a progress bar instead of seek and line buttons, "OK · Skip intro" instead of a button, and no touch-screen "Playback controls".
- A guest whose phone locks or whose browser restarts keeps their mic and their queued songs for two minutes, even when every mic is taken; before, someone waiting could take the seat at once and the songs were gone.
- Songs prepared from a media server get the real length of their audio: some showed as a few seconds long, which also kept synced lyrics from being found for them.
- A 100 now takes real singing: a steady hum used to score a perfect 100 on some songs.
- A feedback guard notch no longer stays on a singer's mic for the rest of the night after the howl is gone.
- The mascot's "80" sign only shows for scores in the 80s.
- The TV no longer clips when the song, the singers and the fun sounds peak together.
- The party no longer freezes for seconds at a time: the TV stops polling library and storage statistics that sit hidden behind the party lobby (summing a large song cache could take the server many seconds), and on the self-hosted server slow library work, a busy disk or a lagging system log now hold up only the work that waits on them, instead of freezing the whole party and dropping the TV and every phone at once.
- Large media-server libraries with big playlists no longer freeze the app for minutes at the end of a library scan.
- Songs from compilation albums show who sings them instead of "Various Artists".
- A background clip that is slow to load now joins the song when it is ready instead of leaving the whole song on the stage backdrop.
- A playlist the media server is too slow to list during a scan keeps its songs instead of disappearing until the next scan.
- Libraries with more than about 32,000 songs now drop songs removed from the media server.
- The phone pairing code for the self-hosted server no longer changes every time the server restarts.
- Song analysis no longer stops at lyric alignment on Linux systems where new folders are group-writable by default.
- Songs whose lyric alignment collapses now fall back to LRCLIB's line timing automatically.
- Songs whose lyric lines drift seconds away from the singing now use LRCLIB's line timing too, with each word still lit when it is sung: the words are aligned again inside each line's time instead of spread evenly over it.
- Line-timed lyrics no longer lose most of their word timings when the aligner splits a line into sentences, and a line the aligner cannot place is spread over the part of its time where someone is singing.
- Phone microphones no longer go quiet on the TV once a song starts: the noise gate no longer learns the song's loudness as if it were background noise.
- A guest's song that is still getting ready after 3 minutes is dropped with a message to the singer instead of waiting forever, and wait estimates during a party no longer count songs that are only being prepared in the background.
- An unexpected error no longer leaves a blank screen: the TV starts again by itself within a few seconds and the party carries on, and other screens offer a reload.
- When the TV leaves in the middle of a song (HOME, or switched off), phones and song prep no longer think the song is still playing.
- Searching the song book of a large library takes a fraction of a second instead of several, and no longer stalls the TV and the phones while it runs: each song's searchable text is stored once instead of being worked out for every song on every search.

## [1.4.1] - 2026-11-09

### Fixes

- Song titles and other Latin text no longer show a wide gap around typographic quotes and dashes.
- Song covers are visible again in installed desktop builds, where they had been blocked from loading.

## [1.4.0] - 2026-11-06

### Features

- Added an interface language selector with English, German, and Simplified Chinese, plus contributor-friendly translation catalogs for the whole app. The choice is saved with your Nightingale settings, so it follows you to the playback window and self-hosted sessions. Switching language updates every surface, including the separate playback window and later system changes, and counted text follows each language's own plural rules.
- Quickly analyze, play, or queue songs from the song list and card menus.
- Added a full-screen pitch graph with scrolling target notes, stable live pitch tracking, octave guidance, audio-reactive visuals, and color-coded multiplayer trails.
- Added playback scrubbing and controls to jump by one second or one lyric line.
- Added `.nge` song bundles that play directly without unpacking, with clear read-only actions.
- Added `.nge` export for analyzed songs from local folders, Jellyfin, Navidrome, and Plex on desktop and self-hosted web.
- Playback now shows your score as five stars that fill in as you sing, with the score as a plain number beneath them.
- Added a phone queue link: scan the QR code in the sidebar header and control the queue, playback, and playback settings from a phone on the same network.
- The results screen now offers **Auto-continue**, which starts the next queued song after a five-second countdown. Your choice is remembered, so a queue keeps running hands-free.

### Fixes

- The phone now hides the playback transport, seek bar, and settings once the playback window or browser tab closes, instead of leaving controls for a playback that is gone.
- The phone no longer offers **Skip Outro** while the results screen is already showing on the host.
- The analysis status badge now names the lyrics source on its own instead of appending it in parentheses, so long labels no longer spill over the actions column in the song list.
- Session mode now opens browser playback directly so audio can start, and desktop playback windows show cover art while loading.
- Playback now waits for the background, lyrics, and HUD to finish loading before the music starts, with a smooth loading backdrop that stays responsive while playback prepares.
- Multiplayer guest names now number only guest singers, while a single guest is simply labeled **Guest**.
- Singer trails now follow the song's octave from the first note, and singers sharing a room no longer appear in separate octaves.
- The playback score divider now matches the score width instead of the settings block beneath it.
- Seeking backward during playback now rewinds the pitch graph and removes score earned after the new position.
- Microphone monitoring now pauses with playback and toggles without restarting the microphone stream, preventing buffer underrun warning floods.
- Desktop cover thumbnails now load through the authenticated local media server instead of a custom URL scheme that some webviews block as cross-origin.

## [1.3.0] - 2026-10-15

### Features

- Desktop and Playback windows now remember their size and whether they were maximized between launches.
- Added independent **Combine multi-channel** controls for solo and multiplayer scoring, shown when a multi-channel desktop input is available.
- Added custom playback backgrounds from uploaded files or HTTPS links, automatically recognizing supported static image, Nightingale GLSL shader, and silent looping video extensions.
- Added a master volume control to Playback settings.
- Added local multiplayer playback for two to four singers, with per-player microphone and profile selection, editable queue lineups, keyboard and gamepad navigation, live scores, and ranked results.
- Multiplayer setup now lets each player choose a color used in the playback HUD, pitch graph, and results.
- Multiplayer setup now remembers player profile and microphone assignments in app settings and closes after starting playback.
- **Rescan library** now also picks up analyses that another machine left in a shared cache folder: songs already in the library whose stems and transcript exist in the cache are marked ready without re-running analysis, and a toast summarizes how many were updated.
- The lyrics editor pre-fills from a `.lrc` / `.elrc` file next to a local song's audio when the song has no lyrics yet, and offers a **Use local .lrc** action otherwise; nothing is written until Save.
- Added the ability to toggle the display of romanized lyrics for CJK languages in Settings.
- Added a **Folders** section to the sidebar for local folder libraries: it keeps the library's subfolder hierarchy, subfolders open and close with their chevron (or by selecting the folder again), and selecting a folder shows its songs and those of its subfolders.
- Lyrics can carry a note above any word with `{word|note}` in the lyrics editor, in every language: it replaces the automatic reading (romaji, pinyin, Jyutping, romanization) of the characters it covers or adds one (e.g. `{君|kimi}`, `{行|háng}`, `{colour|color}`). For Japanese, a kana note (`{彷徨|さまよ}って`) also guides alignment.
- Line-timed LRC can now guide alignment: the lyrics editor's new **Align words** timing keeps each line's LRC timing and has the AI time only the words inside it, so one misheard passage can no longer shift the rest of the song. Each word stays lit until the next one starts and a line stays on screen until its LRC end, unless the singing stops for a long pause.

### Improvements

- Albums now appear beneath expandable artists in the sidebar, while both artist and album rows remain selectable.
- Desktop IPC and self-hosted HTTP commands now use one shared backend dispatcher, keeping command behavior and validation consistent across both runtimes.
- Migrated library persistence from handwritten runtime SQL to Diesel's typed SQLite query builder without changing existing databases or library behavior.
- Playback queue songs can now be reordered by dragging or with Alt+Arrow keys.
- The playback screen now shows the song's cover art, title, and artist on a loading screen while audio is still downloading/decoding, instead of a blank/shader background.
- The lyrics editor shows the LRC timing syntax (`[mm:ss.xx]` per line, `<mm:ss.xx>` per word) under the text box.

### Fixes

- Desktop drag-resizing no longer performs macOS window queries or renderer IPC; dimensions are captured from native resize events and persisted when the window closes.
- Audio-reactive backgrounds in multiplayer now respond to the merged microphone waveform from every player instead of only Player 1.
- Self-hosted web mode now requests microphone permission before enumerating inputs, so browsers expose the available devices.
- Closing the main desktop window now exits after its native webview is destroyed, preventing a lingering event loop and WebView2 window-class cleanup errors.
- Fixed the Docker image's frontend build by matching the Node 22 and pnpm 11 versions that `client/package.json` requires.
- Whisper now falls back to CPU when CTranslate2 has no CUDA support (for example the CPU-only aarch64 wheels), instead of failing analysis.
- Multiplayer setup now retains a remembered microphone assignment when that device is disconnected, so it can be restored when it returns.
- Multiplayer channels on the same audio interface now share one hardware input stream, preventing duplicate device opens and buffer underruns while reporting stream startup failures instead of silently reusing a stopped worker.
- Playback windows now restore their saved size and maximized state without delaying their appearance.
- Updated desktop microphone capture to CPAL 0.18.2, which fixes Windows ASIO device enumeration and stream creation from worker threads.
- Song details now open without re-rendering every loaded song or initializing multiplayer devices.
- Song selections now remain active while searching and after clearing the search field.
- Song search is now case- and accent-insensitive for Unicode metadata and paths.
- Stems, source videos, and background videos now play when the songs or videos cache has been moved to a separate folder (for example a network share): the desktop and self-hosted media servers only allowed files under the data folder and library folder, so a relocated cache failed with "Failed to fetch instrumental: 404".
- Analysis status sorting now orders ready songs by the transcript source shown in their status badge.
- Japanese romaji now reads kanji in sentence context (彷徨って → samayotte, 君 → kimi instead of hōkō / kun), romanizes the particles は / へ as wa / e, handles small っ across word boundaries, treats half-width spaces as word breaks (街 家 → machi ie, not machi ka), and fixes fixed words the dictionary splits or lacks (三日月, 駆く). Readings for display and alignment come from the same contextual kana.
- Lyrics now follow the song at a changed tempo after the lyrics were edited or re-aligned: the tempo-scaled lyric timings are rebuilt when missing instead of falling back to the original-speed timings.
- Qwen lyrics alignment no longer shifts words onto the wrong lines after a token that spans two lyric lines (金の塔 / 北の丘 aligned as "塔北").
- Lyrics alignment no longer keeps a word highlighted through instrumental breaks or long pauses: words stretched over a vocal silence are trimmed to their sung part.

## [1.2.0] - 2026-09-02

### Features

- Added a playback queue to the song browser with a queue count, compact next-up sidebar, per-song removal, confirmed queue clearing, and keyboard and gamepad navigation.
- Added Session playback mode, which opens playback in a dedicated desktop window or browser tab while the menu remains available for live queue management.
- Playback settings now have a dedicated tab with a proportional live preview, lyric placement controls, and 50–250% lyric and pitch-graph scaling (100% by default).
- Added bulk song actions and a Refresh Metadata action for reloading metadata from the library source.
- Queued or in-progress song analysis can now be cancelled per song or in bulk across filtered songs.
- Added compact sortable song-table headers with persisted multi-level priorities, immediate list reordering, displayed-duration tie-breaking, and stable duplicate-file rendering.

### Improvements

- Source setup now warns that changing the data source clears the current library and its analysis state, with confirmation before choosing a replacement folder.
- Leaderboard entries now show when each score was achieved beneath the profile name.
- Long gaps between lyric lines now show a compact countdown beneath the song details, while the circular three-second countdown bubble stays beside the lyric line as the next line approaches. The next lyric block is no longer previewed across an instrumental break.
- Changed "AI generated" to "AI transcribed" in the song list.
- Added Windows ASIO microphone support and a microphone recording/playback test in Settings.
- Analyzer setup now installs the released `transformers` 5.13+ package instead of cloning a pinned Git commit.

### Fixes

- Analyzer setup now keeps WhisperX on a release compatible with `transformers` 5, preventing Windows lyrics analysis failures in pyannote.
- Video files now use audio-stream title metadata, preventing subtitle titles from replacing song names.
- The lyrics editor now allows re-aligning analyzed songs without requiring a lyrics change.
- Empty transcription results now finish without attempting forced alignment.

### Documentation

- Updated the website and user guide for the v1.2.0 queue, Session mode, playback customization, bulk library actions, and multi-level sorting.

## [1.1.0] - 2026-08-14

### Features

- Leaderboards — open a global top-10 ranking across every profile and song from the profile menu, or open a song-specific leaderboard to compare each profile's personal best. Scored songs expose the per-song board directly from their details panel.
- Personal-best ratings — song cards, table rows, and song details now show the active profile's best score as a five-star rating, with the exact score available on hover.

### Improvements

- Instant key and tempo controls — stepper changes are now staged immediately, then prepared together when playback starts. The Play button shows preparation progress and enters playback only after the adjusted audio is ready.
- Prebuilt Docker distribution — release tooling can publish multi-architecture CPU images and CUDA images to Docker Hub and GHCR. The Docker quick start now uses the published image, a persistent named data volume, and host port `64448`, while local builds remain supported.
- Theme-aware scrollbars — scrollable app surfaces now use compact scrollbar colors that follow the active light or dark theme.

### Fixes

- Setup errors now wrap and scroll within the modal instead of overflowing the dialog.
- UVR stem separation now converts source audio to WAV before loading it, preventing failures on input formats the separator cannot read directly.

## [1.0.0] - 2026-07-25

🎉 **Nightingale 1.0 is here!** Reaching this milestone means a great deal to me. I'm incredibly proud of the app Nightingale has become and grateful to everyone who has tried it, shared feedback, reported issues, contributed, or simply cheered the project on. Thank you for being part of the journey — I hope you enjoy this release as much as I've enjoyed building it.

### Features

- Provide your own lyrics — paste timed **LRC / Enhanced LRC** to skip transcription (optionally skipping stem separation to play over the original mix), or plain lyrics to run alignment. Available on un-analyzed songs via a new **Provide LRC** action and in the existing lyrics editor; LRCLIB matches now include plain-text results. No-stems songs still detect key for key/tempo shifts, hide the guide control, and score pitch against the original mix (flagged as less accurate).
- Plex Media Server provider — authorize through Plex's hosted PIN flow with account server discovery, or connect a LAN-only PMS directly with its URL and token. Choose one or more music libraries; Nightingale syncs their tracks and associated playable clips, metadata, covers, and read-only audio playlists. Playback and analysis lazily cache original media, video uses the authenticated range proxy, and every normal provider request goes directly to the selected PMS rather than app.plex.tv. Tokens are encrypted at rest and never placed in frontend media URLs.
- Playlist browsing — open existing Plex, Jellyfin, Navidrome, `.m3u`, `.m3u8`, and `.pls` playlists from the sidebar.

### Improvements

- Redesigned song browser — switch between a compact table and an artwork-first grid, scan clearer status and metadata at a glance, and select a song to open a dedicated details sidebar before playback. The sidebar brings the cover, analysis state, key/tempo controls, lyrics and language tools, analysis actions, and Play button into one focused view.
- Jellyfin library selection — choose which Jellyfin music libraries Nightingale syncs instead of importing every library.
- Analysis queue navigation — Quick Filters now includes a **Queued** view that shows the active track first followed by pending tracks in queue order. Sidebar counts use one compact segmented badge for total, queued, analysing, and analysed tracks, with matching status colors on song cards.
- Song list filtering — the responsive top toolbar can filter songs by analysis status and transcript type (**Generated**, **AI Aligned**, or **LRC**). Filters combine with search and sidebar selections, and **Analyze all** now respects the complete filtered view.

## [0.9.0] - 2026-07-06

### Features

- Docker support for self-hosted web mode — a multi-stage [`docker/Dockerfile`](docker/Dockerfile) and [`docker/compose.yaml`](docker/compose.yaml) build the `server` binary (with the React bundle embedded) into a container that runs without the systemd/Caddy/Avahi installer. The same Dockerfile produces both a CPU image (`debian:bookworm-slim`) and a CUDA/GPU image (via `--build-arg RUNTIME_BASE=nvidia/cuda:...` plus the NVIDIA Container Toolkit). The ML toolchain still bootstraps on first launch into the mounted `/data` volume, so the image stays small and dependencies persist across recreates. The data folder is fixed to `/data` (the setup wizard skips the data-folder step) and the music library follows a `/songs` convention via a new `NIGHTINGALE_LIBRARY_PATH` env var (defaulted in the image) — mount your music at `/songs` and Nightingale pins a folder source there on startup and hides the in-app source pickers, so nothing needs typing in the browser. Mic scoring still needs a TLS reverse proxy for a secure context. See [docs/docker](https://nightingale.cafe/docs/docker.html).
- Cantonese (`yue`) lyric support — Cantonese now joins Japanese, Mandarin, and Korean as a first-class CJK language. It rides the same per-character forced-alignment path as Mandarin (reusing the Chinese wav2vec2 model and jieba tokenization, since Cantonese is written in the same Han characters), works with the Qwen alignment backend, and shows [Jyutping](https://github.com/CanCLID/ToJyutping) romanized readings above each token. The per-song language override now lists **Mandarin** and **Cantonese** separately (the former "Chinese" label). Existing installs should re-run setup so the new Cantonese romanization dependency is installed.
- Experimental CTC forced-alignment backend — **Settings → Analysis → Forced alignment** can now use torchaudio's `forced_align` C++/CUDA kernel instead of WhisperX's pure-Python Viterbi. It computes each word's start/end points with a different algorithm, and is much faster on CUDA GPUs and Apple Silicon (where WhisperX alignment runs on the CPU). It also speeds up LRCLIB lyrics alignment and automatically falls back to WhisperX on error. Defaults to WhisperX, so existing behavior is unchanged unless you opt in.
- Experimental Qwen forced-alignment backend — **Settings → Analysis → Forced alignment** can also use [Qwen3-ForcedAligner-0.6B](https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B-hf), a non-autoregressive model that timestamps every token in one forward pass from audio + transcript (no wav2vec2, no phonetic step). It's fast and covers 11 languages, runs on CUDA and Apple Silicon MPS (as well as CPU), and falls back to WhisperX for unsupported languages, over-length audio, or any error. Timing quality varies song to song, but it can do better on CJK. Defaults to WhisperX, so existing behavior is unchanged unless you opt in. Existing installs should re-run setup so the new Qwen dependencies are installed.
- Adjustable vocal-detection sensitivity — **Settings → Analysis → Vocal detection sensitivity** exposes the RMS threshold that decides where a song's vocals start and end. Lower it when quiet intros, outros, or soft singing get trimmed; raise it to cut more silence. Defaults to 15%, matching previous behavior.

### Improvements

- Clearer analysis settings — the vocal separator, transcription model, and alignment model options now have plain-language descriptions explaining what each choice actually changes.
- Smoother lyrics display across short pauses — a finished line now stays on screen with its already-sung word colors until the next line's lead-in begins, instead of vanishing the moment it ends. Longer gaps still show the countdown as before.

### Fixes

- Fixed Settings page focus rings: tabs, buttons, and the beam/batch number pickers no longer show clipped borders or a brief shrink flicker on hover. The page now uses the same focus-ring style as the rest of the app (removing the `ring-offset` that got clipped by the scroll containers) and the number pickers have room for the ring.

## [0.8.0] - 2026-06-08

### Highlights

- Flexible cache folders — cache, video, model, and vendor directories can be separated from the main data folder, with guarded migration of existing contents.
- Auto-analysis — when enabled, scans queue newly discovered unanalyzed songs automatically.
- Playback polish — touch devices get on-screen playback controls, lyrics can be placed top/center/bottom and left/center/right, and the menu/playback UI adapts better to small screens.

### Improvements

- Settings moved from a modal into a dedicated page, keeping the existing controls easier to browse and navigate.

## [0.7.2] - 2026-05-28

### Highlights

- Donations — Nightingale is open-source, free, and built by one person. You can now support development with recurring monthly backing on [Patreon](https://www.patreon.com/cw/nightingalekaraoke) or a one-off tip on [Ko-fi](https://ko-fi.com/nightingalekaraoke). A new **Donate** entry under the sidebar avatar (heart icon) opens a dialog with both options. Until it's opened once, the avatar shows a pink badge — the existing green update dot still takes priority. The marketing site also gained a matching `Support Nightingale` section and `Donate` nav link.

## [0.7.1] - 2026-05-27

### Fixes

- Folder libraries now detect `.opus` audio files and serve them with an Ogg audio MIME type for browser playback.
- Changing a song's language can now realign existing lyrics without forcing a fresh transcription, and the selected language is preserved for the alignment pass.
- Edited lyrics keep the song's previous language hint when re-running alignment, avoiding accidental language resets.
- The self-hosted update/install command no longer pipes the installer through `sudo`, matching the script's own privilege handling.

### Improvements

- Polished the language-selection dialog with explicit force-transcribe vs realign choices and controlled selection state.
- Tightened the library sidebar scroll/layout behavior around the main navigation list.

## [0.7.0] - 2026-05-20

### Highlights

- Self-hosted web mode (v1) — Nightingale now ships a second binary, `server`, that runs the same app over HTTP on a Linux box on the LAN. The React bundle is embedded into the binary via `rust-embed`, browsers on phones/laptops/tablets/TVs all open the app at `http://<hostname>.local`. A one-shot `scripts/install.sh` drops a systemd unit, a Caddy front-door (HTTP on `:80`, opt-in HTTPS via Caddy's local CA on `:443` for mic capture), and an avahi advertisement onto the host so it's reachable without DNS. See [docs/self-hosted](https://nightingale.cafe/docs/self-hosted.html).
- Jellyfin media provider — connect the library to a Jellyfin server from the sidebar. Items are scanned via paginated `GET /Items` with `SortName` for stable enumeration; bytes are downloaded lazily on first analysis into `cache/sources/<file_hash>.<container>` and rekeyed to a true Blake3 hash, so the rest of the karaoke pipeline (stems, transcription, shifts) behaves identically to a folder library.
- Navidrome / Subsonic media provider — same shape as Jellyfin, but talking the [Subsonic API](http://www.subsonic.org/pages/api.jsp). Audio-only (Navidrome doesn't serve video). Auth uses per-call `MD5(password + salt)` tokens; the password is encrypted at rest in `config.json`.
- Lyrics editor with LRCLIB browser — every song now has an "Edit lyrics" entry that opens an editor seeded with the current transcript. When LRCLIB returns multiple candidate matches, a second tab lets you carousel through them and apply one with a single click. Saving re-runs alignment with your edits, so timing stays accurate.
- Sidebar restructure — Library actions (folder picker, Jellyfin/Navidrome connect, rescan), cache actions (clear all / videos / models), and the theme toggle moved out of the avatar dropdown into dedicated clusters. The Library row exposes its source buttons inline with live status badges (green/grey/amber) and tooltips showing the reachable hostname or the connection error. The avatar dropdown is now Profile / Settings / Update / About / Exit / Re-run Setup.

### Improvements

- Persistent scroll — sidebar and song-list scroll positions are preserved when navigating away and back, via a new `usePersistentScroll` hook keyed by panel id.
- Higher-contrast sidebar surfaces — various sidebar/menu surfaces had their contrast bumped after the cluster restructure, mostly for the badges and the focused/hovered ring states.
- `app-core` crate extraction — all cross-runtime logic (config, scanner, library DB, vendor bootstrap, sources, secrets, media server) was lifted out of `client/src-tauri` into a new `app-core` crate consumed by both the Tauri desktop client and the new self-hosted `server`. Drops a chunk of duplicated code and removes the few client/server divergences that had crept in.
- `library_db` modularization — the single 1k-line `library_db.rs` was split into `connection`, `migrations`, `queries`, `songs`, `analysis_queue`, `remote`, and `rebase`. Remote-source helpers live in `library_db::remote` so Jellyfin/Navidrome share the prune/upsert plumbing.
- Single-focus refactor — `use-menu-nav.ts` was split into `menu-nav/{use-menu-nav-input, use-menu-nav-refs, use-mouse-menu-focus, use-nav-lock, use-scroll-to-song, use-tab-panel-switch}`. Resolves a pile of edge cases where focus could land in two panels at once or get stuck after dialog dismissal.
- `mic_mirroring` → `mic_monitoring` — the setting and its config keys are renamed (`mic_monitoring`, `mic_monitor_gain`, `mic_active`). Older configs with `mic_mirroring` / `mic_mirror_gain` are read transparently via serde aliases and rewritten under the new names on next save. Existing UI hotkeys (`R` to toggle, etc.) are unchanged.

### Documentation

- New [Self-Hosted Web Mode](https://nightingale.cafe/docs/self-hosted.html) page with the full install / HTTPS / firewall / co-existing-with-your-own-Caddy story.
- New [Library Sources](https://nightingale.cafe/docs/library-sources.html) page covering the Folder / Jellyfin / Navidrome options and the at-rest credential envelope.
- Updated [Lyrics & Transcription](https://nightingale.cafe/docs/lyrics.html) page with a section on the in-app lyrics editor and the LRCLIB candidate browser.
- Updated [Configuration](https://nightingale.cafe/docs/configuration.html) page with the new `library_source` key and the `mic_monitor_gain` rename.

## [0.6.0] - 2026-05-10

### Highlights

- CJK lyric support — Japanese, Chinese, and Korean songs now go through a per-character forced-alignment path with romanized readings (Hepburn / pinyin / Revised Romanization) shown above each token. Japanese uses a hiragana-vocab wav2vec2 model fed through fugashi, which sidesteps the dense kanji vocabulary and matches natural speech far better than the default checkpoint.
- Parakeet v3 ASR (experimental) — alternative to Whisper for ~25 European languages. NeMo on CUDA, ONNX Runtime on CPU and Apple Silicon. Switchable from Settings → Analysis. Falls back to Whisper automatically if Parakeet returns no usable words.
- UltraStar Deluxe songs (experimental) — drop USDX bundles (.txt or .usdx plus sibling audio/vocals/instrumental/video) into your library and play them with their built-in pitch and lyric data. No analyzer pass needed; stem separation is skipped entirely when #VOCALS and #INSTRUMENTAL are provided. See [docs/usdx](https://nightingale.cafe/docs/usdx.html).
- Audio-reactive shader backgrounds — the 5-shader lineup is now 10 (Plasma, Waves, Nebula, Starfield, Sonar, Voronoi, Vortex, Metaballs, Spectrum, Oscilloscope) and they all react to your microphone input in real time when the mic is enabled.
- Persistent analyzer server — the Python analyzer is now a long-lived process talking to the app over a token-authenticated loopback TCP socket using NDJSON.
- In-app updater (macOS and Windows) — Nightingale now checks for new releases and can download and install updates from inside the app. A new **Update** entry lives in the sidebar actions menu, with progress reporting and a one-click relaunch when the install finishes. Linux still ships the menu entry but opens the GitHub Releases page since the updater plugin isn't compiled in for Linux builds.

### Improvements

- Mic monitor gain slider — the live mic-mirror volume is now a 0–200% slider in Settings, replacing the previous fixed level.
- Cleaner client architecture — playback state lives in dedicated React contexts (transport, transcript, mic, theme) instead of being prop-drilled through playback-inner. The shader visualizer was also extracted from the old monolithic video-background component.
- Pitch and reactive analysis moved to the client — both run in TypeScript over raw PCM samples streamed from Tauri, dropping a chunk of native code and making them easier to tune.
- Single GPU model at a time — Whisper, Parakeet, the alignment model, and the stem separator are now loaded one at a time and freed between stages, lowering peak VRAM and reducing OOMs on smaller GPUs.
- Alignment robustness — several edge cases in the WhisperX alignment path were fixed, including better handling of silence-bounded segments and tokens that fall outside the model vocab.

### Fixes

- Various typo and copy fixes in playback UI strings.

### Documentation

- New [UltraStar Deluxe](https://nightingale.cafe/docs/usdx.html) docs page covering detection, supported tags, the BPM/GAP timing model, and limitations.
- Expanded [Lyrics & Transcription](https://nightingale.cafe/docs/lyrics.html) docs with ASR engine selection and a CJK languages section.
- Updated [Backgrounds](https://nightingale.cafe/docs/backgrounds.html), [Configuration](https://nightingale.cafe/docs/configuration.html), and [How It Works](https://nightingale.cafe/docs/how-it-works.html) pages.

## [0.5.0] - 2026-04-06

Initial public release tracked in this changelog. See the
[v0.5.0 release notes](https://github.com/rzru/nightingale/releases/tag/v0.5.0)
on GitHub for the full artifact list.
