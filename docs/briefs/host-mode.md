# Brief: host and client mode

Host and client mode, from the owner's brief to where it stands. Steps 1
to 4 below are built but for hosting the lobby: a host and its clients
across the tabs of one browser, and across machines through a lobby
server on the local network. What is measured is said so; what is
estimated is marked as an estimate.

## What is asked

- **Solo**, the base case: the app runs on its own, as it does now.
- **Host**: the app starts a session under a name. Other Jambot instances
  find it by that name (globally, to begin with) and join it.
- **Client**: a joined app runs no composer of its own. It plays the
  host's bars, with its own band: its own synth, its own MIDI out to its
  own instruments, and its own performance. Its players feed the Muse, and
  what the Muse hears reaches the host.
- The Muse filters and rates on both sides.
- Low-latency links between host and clients. Audio streaming, in one or
  both directions, comes later.

Decided by the owner:

- **A hosted lobby service**, developed first against a local server, and
  hosted on Fly.io.
- **WebSocket first, then WebRTC**, behind one link abstraction.
- **Local jamming**: the two-bar delay of the Muse gives the headroom, and
  a host too far away is dropped rather than played with.
- **No join code**: a session is found by its name alone.
- **One name per player in a session**, and the Muse keeps players by id.
- **A bar that did not arrive rests** on the client.

The root node (#20) is the same role as a browser host: a host that is a
Linux box with MIDI ports. So the host is pure code where it can be, and
runs in a tab or on the root node.

## The seams

The engine is pure, every level is a `Machine` whose state survives a JSON
round trip (`lawBreaks`), and time is laid by exact maps. Three seams sit
where a host and a client split:

1. **Written against played.** The band writes a section, and its score
   states it as cells text, which cells plays and the performance colours.
   The host sends each section's score (`SectionScore`) and each bar's
   conduct (`BarConduct`: where it starts, its seed, entropy and offer);
   the client plays the score with its own cells engine and performer, so
   its notes are the host's and its instruments its own. That is the score
   seam of #63: a bar goes as its score's text (#446, #553, version 2 of
   the session contract).
2. **Judging against taking.** The Muse judges each source's bar
   (`judgeBar`) and takes one motif of all it hears (`taken`). A client
   judges; the host takes.
3. **Laying time.** Steps are laid from the style track and the song's
   start, through `tempoMap` and `swingMap`. With the host's track and
   start, a client lays the host's steps at the host's moments.

## The shape

```
 client                                 host (a tab, later the root node)
 ──────                                 ─────────────────────────────────
 players ─▶ capture ─▶ ear (judgeBar) ─ judged ─▶ Muse: takes one of all
                         └── drums as heard ─ played ─▶ Muse: files a groove
                                                        │ offer
                                                        ▼
                                                band: plan, chords, parts
 transport over scoreSource ◀───── score: a section's cells text
   on the host's clock                conduct: where a bar starts, its seed
   cells ─▶ synth / MIDI out          start (seed, start, track), track,
                                      forecast (what changed), muse, stop
 hostClock ◀──────────────────────── ping / pong: page clocks, the host's output offset
```

### The engine: a transport over a source of bars

The transport runs over a source of bars (`BarSource`): the band
(`bandSource`), or a client's conducts and what the host's scores state of
each bar (`scoreSource`). Solo play is a host nobody joined, and a client
is the same transport with another source.

- The band composes a bar a beat before it starts (`COMPOSE_AHEAD`), and
  the host sends its conduct then. The follower takes a bar as its first
  step is laid (`ahead: 0`), so a conduct has the host's beat to arrive: at
  least 333 ms, at 180 bpm. A score goes four bars and a beat before its
  section.
- A bar whose conduct or score is missing when its first step is laid is
  held open and entered late once it can play, from the step the clock is at (#856),
  or passed, as a stall passes one: the clock doesn't wait for the network.
  The client counts them (`lacked`), shows the count, and tells its host.
- Each bar's conduct carries where it starts on the host's clock
  (`conductOf`), and the follower lays its first step there. A tempo glide
  that reaches a client after it has laid a few steps on the old tempo so
  can't leave it behind for longer than a bar.
- The Muse hears judgements (`MuseInput.judgements`): those of the notes
  played on the host, then those clients sent (`BarJudgement`), in the
  order they arrived. One for a bar it has already heard is dropped.

### The Muse on both sides

The same form at two levels:

- **Client**: its ear (`ear.ts`) judges its players' bars a beat after each ends (`EAR_AFTER`), in the bar's key, and sends the judgements.
  So mashing, too few and too wide stay on the client.
  At the same moment it passes on what its players played on drums in the bar, the notes as heard (`played`, #410), at most `PLAYED_MOST` (64) of them, about 85 bytes each as JSON.
- **Host**: takes one motif of all judgements, its own players' and every client's, and names a client's source by its player ("Ada's computer keys").
  It names a client's drum notes by the player it seated (`heardFrom`) and hears them as its own players' drums, so a groove a client plays over a section is filed under the client's name (#401). Today it takes the motif with the most notes; how it weighs
  several players is the open A3 on #79.
- **Timing.** A motif heard in bar k plays from bar k + 2 (F7).
  The host hears bar k as it composes bar k + 2, on the last beat of bar k + 1.
  A client judges bar k a beat after it ends, so a judgement has about half a bar to arrive, and a bar of drums the same.
  Measured, a bar of drums still reaches the host's Muse over a way back of a beat and a half (0.5 s at 180 bpm, 1.5 s at 60), and one later than the host's hearing is dropped unheard (`session.test.ts`).
- **The host checks** what it takes. The transport drops a client's
  judgement that no ear would have made in the bar's key (`admissible`,
  the same gates `judgeBar` applies), one for a bar not yet composed, and
  one that comes after the Muse heard its bar. Each is said in the Muse's
  log, on the host and its clients ("What Ada's computer keys played came
  too late to be heard."), so a player can tell a lost motif from one that
  lost to another.
- **The Muse keeps players by id, not by name.** In a session a source is
  a player's id and the instrument (`playerSource`): a client's id is the
  one its link has, which the client doesn't choose, and the host's own is
  `HOST_PLAYER`. Names are for people: the host keeps each player's name
  by id, sends it with the Muse's state, and every screen reads a source
  by it ("Ada's computer keys"; the host's own by the name its player
  gives, or "the host"). A name is kept after its player leaves, so the
  log still says who played.
- **A name is taken once per session**: a join under a name a player
  already goes by, the host's included and in any case, is refused.
- A client's forget goes to the host, which forgets.

The client shows the host's Muse: its offer and its log.

### Controls

The host conducts: the style, the presets, the key wish, start and stop. A
client's controls rest (a disabled fieldset), and show the host's style.
Whether clients may send wishes that the host weighs is open.

### Time

A client plays on the host's clock:

- **Heard moments.** Each side reads the moment its output is heard against
  its page clock, `performance.now()` (`outputClock`, from the output's
  pairing of its clock with the page's, once a tick). A client's pings
  compare the page clocks, which never jump, and the host answers each with
  its output's offset too; composed (`skewOf`), a note leaves every device's
  speakers at once, whatever each output's latency.
- **Offset.** Of the latest 16 pings, the one with the shortest round trip
  is trusted (`hostClock`). A ping that came back before it was sent is
  dropped.
- **Drift.** The offset played by moves toward the estimate by at most
  0.5 ms a ping. Pings go every 50 ms until the clock is trusted (4
  pings), then every 250 ms.
- **Jumps.** An output that drops a buffer moves its clock by 10 ms at
  once, and only that device's output pair sees it: three readings in a row
  whose ranges miss the trusted one's say the clocks jumped, and the offset
  follows at once, where slewing would leave the band out. A client follows
  its own output's jump within three ticks, and its host's with the next
  answer after (T8). A jump inside the pair's resolution, about 2 ms, is
  slewed, a quarter of a millisecond a tick.
- **Too far.** A host whose best round trip is over 100 ms is dropped: a
  client leaves, saying why.
- **Measured.** Two pages in one headless Chromium, 30 kicks: the client
  sounds a median of 0.1 ms from the host, 0.3 ms at worst
  (`session.e2e.ts`). Now and then one kick is a buffer (10 ms) out, where
  one of two bands in one browser slipped a buffer.
- **MIDI clock.** Every client can derive one from the shared timeline.
  Who masters it when a root node exists is #27's open question.

## Links and protocols

Browsers cannot send UDP, so RTP as such is out of reach from a tab. The
options:

| Link                 | Fits                                                           | Against                                                       |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------------------------- |
| WebSocket            | Simplest; any server; works through every NAT and proxy        | TCP: a lost packet holds up the ones after it; all via server |
| WebRTC data channels | Peer to peer, so traffic stays on the LAN; unreliable channels | Needs signalling (a server) to connect; more moving parts     |
| WebRTC media tracks  | RTP under the hood, Opus, jitter buffers: the audio of later   | Audio only                                                    |
| WebTransport (QUIC)  | Datagrams, no head-of-line blocking                            | Client to server only, HTTP/3 and a certificate; no P2P       |
| RTP-MIDI (AppleMIDI) | The standard for MIDI over a network                           | Not in browsers; a root-node concern, for hardware            |
| BroadcastChannel     | Tabs of one browser, no server                                 | One machine only: for tests and demos                         |

- Everything sits behind one `Lobby` (`apps/web/src/session/lobby.ts`): it
  lists the open sessions, opens one under a name or joins one, and gives
  a link, the host's to its clients or a client's to its host, and says
  when the lobby is lost.
- **`broadcastLobby`** reaches the tabs and windows of one browser, with
  no server: what the app uses when no lobby server is given.
- **`websocketLobby`** reaches a lobby server (`apps/lobby`, `pnpm lobby`)
  that finds sessions by name and relays, without reading the session's
  messages. Its own few words (`packages/session/src/lobby.ts`): a name
  is taken or open, a client joined or left, a host is gone. A socket
  that misses a ping for 15 s, or falls 512 KB behind, is closed.
- **Next, WebRTC data channels**, the same lobby signalling: a reliable,
  ordered channel for bars and the track; an unreliable one for pings.
  Traffic stays on the LAN at an event.
- **Audio later, on WebRTC media tracks**: where RTP arrives.
- **The root node** runs the lobby on the LAN, speaks the same protocol
  from Node, and drives hardware directly.

### A local server without HTTPS

It works, with one rule: load the app from `localhost` on every machine.

- A page on `http://` can open a plain `ws://` WebSocket to a server on
  the LAN. A page on `https://`, as on Pages, can't (mixed content), but
  for `ws://localhost`.
- Web MIDI, the service worker and AudioWorklet need a secure context.
  `http://localhost` is one; `http://192.168.1.20:5173` is not, and there
  Web MIDI is missing. So each machine runs the app itself (`pnpm dev` or
  `pnpm preview`) and points it at the lobby's LAN address. Loading the
  app from one machine across the LAN works for the built-in synth only,
  unless Chromium is told to trust that origin
  (`--unsafely-treat-insecure-origin-as-secure`).
- The hosted lobby serves `wss://` with a certificate, and the page on
  Pages reaches it. `apps/lobby/Dockerfile` builds the server for any host
  that runs a container; it serves plain `ws://` on `$PORT`, and the
  host's proxy gives it TLS.
- It is hosted on Fly.io (`apps/lobby/fly.toml`): one machine in Frankfurt
  (`fra`), never stopped and never two, since a session lives in the one
  machine's memory; its health checked at `/health`; its connections
  capped at 3,000, about what the load test puts on one shared CPU. Once,
  `fly apps create jambot-lobby`; then `pnpm lobby:deploy` from the
  repository's root, which builds the container remotely. An app made this
  way has no public address until it gets one, and its name doesn't resolve:
  once, `fly ips allocate-v4 --shared` (free; a dedicated IPv4 costs money
  and isn't needed) and `fly ips allocate-v6`. It is reached at
  `wss://jambot-lobby.fly.dev`. A session deploys it with the `lobby-deploy`
  skill, from a `FLY_API_TOKEN` in its environment (a deploy token for this
  app), since Actions can't while #4 is open. The Pages build names this
  lobby by default, from the app name in `fly.toml` (`flyLobbyUrl` in
  `tooling/pages.ts`); `VITE_LOBBY_URL` set for a build names another, and a
  player can type any.

At an event, one laptop runs `pnpm lobby`, which prints the addresses to
give; every player runs the app on their own machine and types that
address as the lobby server.

### Messages

Plain data (`protocol.ts`): version 2 of the session contract
(yggi/music-commons `contracts/session`, #553), the one version Jambot
speaks. A join names the protocol, and a host refuses one before version
2's first (30), since a cached app can be older than its host; every
protocol from 30 on is a minor of version 2, which a host admits and a
client stays with, each ignoring a kind it doesn't know (#460).

- Host to client: `welcome` (the song, if playing, with the conducts of the
  bars composed and not yet played and the scores that state them, the
  fragments they lock that the client lacks, and the default band; the bars
  ahead; the Muse; the log's tail; the token to come back by), `refused`,
  `start`, `track`, `conduct`, `score`, `forecast` (the bars that changed,
  `forecastDelta`), `muse`, `stop`, `finale`, `pong`, `closed`, `role`,
  `event`.
- Client to host: `join` (protocol, name, the code where the host asks for one, and the token when it comes back), `judged` (bar, judgement), `played` (part, bar, the notes as heard; a host hears drums and the bass), `forget`, `nudge`, `ping`, `lacked` (a bar it didn't play, and why), `leave`.
- Said by a lobby, never by a peer, and so never read off the wire: `lost`
  to a host (a client's link dropped without a `leave`), `away` and `back`
  to a client (its host's link dropped, and returned).

A host takes a client silent for 3 s to have lost its link. A client gives up
if no welcome comes within 2 s.

## When a link drops

A phone puts a PWA's sockets to sleep, or closes them, and a laptop's page
reloads.
The lobby and the session each keep to their own job:
the lobby holds who is where for a moment, and the host decides who a player is.

- **A client seat is the host's.**
  A welcome gives the client a token; `roster.ts` holds each player by id, name
  and token.
  A join that carries a token the host issued takes the old id up again, under a
  name that is free, so the Muse keeps the player's motifs and the log still
  says who played.
  A token opens its own player's seat only.
  A player whose link dropped keeps its seat for `RESUME_WINDOW` (5 minutes); one that
  said `leave` has none.
- **A client keeps playing what it has.**
  A lost link is `reconnecting`, not the end: the band rests the bars that
  don't arrive (`lacked`) and joins again by `reconnect.ts`, after 0.25, 0.5,
  1, 2 and then every 4 s, for a minute.
  A refusal, or the host closing, ends it, as they are answers and no outage.
  A page that wakes (`visibilitychange`, `pageshow`, `online`) tries at once,
  and takes a link that has said nothing since it slept for dead, since a
  socket the system closed under a sleeping page can read open for good.
- **The lobby holds a session for its host** for `LOBBY.hostGrace` (30 s).
  The host is given a secret with `hosting`; while its link is down clients
  hear `away`, and a `host` request with the secret takes the session back,
  whether the old link has been seen to close or not.
  Clients hear `back` and join again with their tokens.
  A join while the host is away is refused ("may be back in a moment"), and
  what a client tells it is dropped.
  A host that closes on purpose sends `end`, which frees the name at once.
  After the grace, or with no secret, the lobby is as before: `gone`.
- **A host keeps what a reload needs** (`snapshot.ts`, `session/storage.ts`, in
  `localStorage`): the session's name and lobby, the secret, the roster with tokens,
  the players' names, and the style, key wish and tempo nudge.
  Not the bars, which the band composes from its seed, and not the Muse's offer
  and log, which start afresh with each song.
  A snapshot is kept for `SAVED_MAX_AGE` (5 minutes).
  A reloaded page opens its session again from it, its players away until they join
  again, and a new song starts on the host's Start: the clients stop with the old
  one, and the audio can't start without a click.
- **A client keeps** the session, its name, its token and the lobby, and joins
  again when the app is opened after a phone closed it.
- **A lobby that restarted** keeps nothing, and needs to: the host opens the session
  under its name again, since a secret for a session that is gone opens a new
  one, and its roster is its own, so every client's token still holds.
  A deploy costs a few seconds of silence, and nothing else.
- **Not covered:** the tabs' BroadcastChannel lobby holds no session for a host that
  is gone, so a host reload there ends the session for its tabs; a host whose
  page is in the background is as asleep as a client is, and a session that
  wants one on a phone will need a wake lock, which nothing measures yet.

A host reads what any client sends, so it reads each message by the fields
its kind carries (`readClientMessage`), and what a judgement says by the
gates it was judged by (`admissible`), before anything is read from it. A
message that fails either is dropped, not thrown on while the band plays.
A client reads its host's messages by their fields too (`readHostMessage`):
it chose that host, but a client not built from the host's code can't take a
field's type on trust (yggi/music-commons `contracts/session`, #457).

## Capacity

Measured: over 32 bars of Funk, seed 1, a client is sent about 105 KB of
JSON in all, 5 scores 17 KB of it (`session-v2.test.ts`); the whole
forecast is 37 KB, and a bar's change to it about 0.5 KB. A client pings 4
times a second. A preset change sends the whole forecast once.

**The session manager, measured** (`apps/lobby/load.ts`): the server in a
process of its own, sessions of a host and 8 clients each, a message of
2.8 KB and a change of 0.5 KB every 2 s, more than a host sends a bar, and
pings at 4 Hz, 20 s a round, on a 4-core container:

| Clients | Sessions | Bar to client, p50 / p99 / max | Ping, p50 / p99 | Server CPU | Memory |
| ------- | -------- | ------------------------------ | --------------- | ---------- | ------ |
| 100     | 13       | 0.4 / 1.6 / 4.3 ms             | 0.3 / 1.2 ms    | 6 %        | 107 MB |
| 500     | 63       | 0.3 / 1.0 / 4.6 ms             | 0.3 / 2.1 ms    | 12 %       | 118 MB |
| 1,000   | 125      | 0.3 / 1.5 / 12 ms              | 0.4 / 3.5 ms    | 19 %       | 133 MB |
| 2,000   | 250      | 0.4 / 3.2 / 43 ms              | 0.9 / 6.3 ms    | 35 %       | 145 MB |
| 4,000   | 500      | 0.9 / 14 / 75 ms               | 2.4 / 24 ms     | 62 %       | 254 MB |

The server's CPU grows by about 16 % of a core per 1,000 clients, and it
runs on one core. The load came from one process on the same machine,
itself at 66 % by 4,000. So a small instance (1 vCPU, 512 MB) carries
about 3,000 clients with every bar well inside a beat, and bandwidth is
then 6 MB/s (50 Mbit/s): on a small host, the bandwidth allowance is the
bound. Hosting on slower cores will read lower; the load test runs
against any address to measure it there.

Estimated, not yet measured:

- **A host tab**: composing costs the same for any number of clients. With
  a relaying lobby it sends each bar once; what grows with clients is
  answering pings, 4 a second each, microseconds apiece. It must stay well
  inside the transport's slack (a tick every 25 ms, 120 ms ahead), which
  holds past 100 clients. Over WebRTC it sends each bar to each peer, and
  a tab holds tens of peer connections comfortably: about 20 to 30.
- **The music** gives out first. The Muse takes one motif a bar from all
  it hears, so beyond about 8 players playing at once the choice is noise
  until A3 (#79) weighs players. For local jamming, a host and 2 to 16
  clients is the range to design and measure for.

## Tests

- **The engine seam changes nothing solo**: the existing tests and `pnpm
e2e` pass unchanged, and a transport over bars the band composed, given
  back, lays the same steps at the same times (`transport.test.ts`).
- **Host and client agree** (`packages/session`): over a link that
  serialises, a client plays what the host's scores state at the host's
  moments, and lacks or plays silent exactly the bars it should
  (`follow-v2.test.ts`); over a simulated link with delay, jitter and loss,
  a client of bars as written passes a lost or late bar and never plays one
  late, and follows a tempo change that reached it late from the bar after
  the next (`session.test.ts`).
- **The clock** (`clock.test.ts`): within 1 ms over held-up pings, follows
  drift at no more than the slew, drops a ping that came back before it
  was sent, and is off by half the difference on a link slower one way:
  the known limit, shown.
- **The app** (`apps/web/src/session/session.test.ts`,
  `session-v2.test.ts`, `host-v2.test.ts`): a host and a client session
  wired through a lobby in memory, event for event, and the BroadcastChannel
  lobby.
- **The lobby server** (`apps/lobby/src/lobby.test.ts`): names, relaying
  each way, leaving and going, refusals, and a socket closed for missing
  pings or falling behind, each shown firing; a host whose link drops
  (away, back by the secret, the grace running out, a wrong secret, a link
  taken over) and a host that ends the session.
- **Coming back** (`roster.test.ts`, `reconnect.test.ts`, `snapshot.test.ts` in
  `packages/session`; `session.test.ts` and `websocket.test.ts` in the app):
  a token keeps a player's id and no other's, the delays and the window, what a
  snapshot reads and refuses, a client seated again over a new link, a host
  reloaded from what it kept with its clients still joined; `session.e2e.ts`
  reloads a host page and a client page against the lobby server.
- **The WebSocket lobby** (`apps/web/src/session/websocket.test.ts`):
  against the real server, the session's words each way, a lost lobby, a
  refusal that is no loss, and a host and client session joined through
  it.
- **Two pages in step** (`session.e2e.ts`): every note each sounds, on the
  clock both pages share, over the tabs and over the server from another
  browser context, through a 40 ms hold of one page's audio, a jump of
  some 30 ms (a median of 0.1 to 0.3 ms, 0.5 ms at worst once settled);
  the sessions listed; and a client's motif named in the host's Muse.

## Steps

1. The engine seams: a transport over a bar source, the Muse over
   judgements. Built.
2. `packages/session`: messages, the host's conducts and scores, the follower, the ear,
   the clock, the forecast's delta, and the simulated-link tests. Built.
3. The BroadcastChannel lobby, host mode in the app (session name, who
   joined, join by name, leave, close), and the two-page e2e. Built.
4. The WebSocket lobby: the server, its load test, its container and its
   Fly.io configuration, and the app reaching it. Built; its first deploy
   is the owner's, with the Fly.io account.
5. WebRTC data channels, the lobby as signalling.
6. The root node speaks the protocol (#20).
7. Audio over WebRTC media tracks.

## Open

- Whether clients send wishes.
  For a melody a client sends the ear's reading, not raw notes (a position from review on #89): a judgement; it would grow into the judgement plus the bar's style metrics (density, register, velocity, syncopation: the analyzer's stage 7, #3) run on the client, which the host weighs per source, where A3's confidence belongs.
  Drums travel as the notes heard (`played`, #410), since the host's Muse reads them onto the bar's steps and files the groove; the message names its part, so a pitched part the Muse files can travel the same way.
- How the host weighs several players' motifs (A3 on #79). Today the most
  notes win, so a player who plays 12 notes in every bar, the most that
  isn't mashing, wins every bar.
- Whether any client may ask the Muse to forget, whoever played the motif.
- How long each platform takes to recover a lost packet on a room's Wi-Fi.
  A bar has a beat from the host composing it to the client laying it (333
  ms at 180 bpm, 500 ms at 120), and over WebSocket one lost packet holds
  it and everything after it until TCP sends it again. Over a model of that
  stream, a bar is lacked, or entered late (#856), exactly where it was held past a beat (T13): at
  200 ms, Linux's least retransmission timeout, no bar in two minutes at up
  to 180 bpm over 2% loss; at 1 s, RFC 6298's, 8 to 12% of bars at 120 to
  180 bpm. So an unreliable channel (#93), or the host composing further
  ahead while hosting, at the cost of a control heard later, is worth it
  only on a platform whose recovery nears a beat; measuring that, with the
  client's `lacked`, is the open part.
- Who masters the MIDI clock when a root node exists (#27).
- Per-client expression beyond its own instruments and MIDI (humanising, a
  velocity curve), which would make a client's notes its own.
