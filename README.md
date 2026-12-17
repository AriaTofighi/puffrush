# Puff Rush

![Puff Rush title screen with a pink, one-eyed runner and the Join lobby button](docs/title-screen.png)

A 90-second territory game for one to four players on a home network. Run out from your colour, draw a striped trail and get home to claim the enclosed land. Cross a rival's open trail to pop them and earn a bean. The most land at the buzzer wins.

## Run

Clone the repository, open the project directory in a terminal and run this with Node.js 20 or newer.

```sh
npm install
npm start
```

Open [Puff Rush](http://127.0.0.1:8800/) in a WebGL 2 browser. The terminal prints another link for friends on the same Wi-Fi. Only the host needs Node. After installation, the host serves the game, Three.js and fonts locally. No Internet connection is needed to play.

- **Enter** joins the lobby. The first player is host. Wait for friends to join, press **B** (or click open seats) to toggle optional AI bots, then press **Enter** again to start.
- **WASD** moves relative to the camera. **Q/E**, the left and right arrows, or mouse drag orbit the camera; scroll zooms, **C** cycles camera views (Dynamic / High Arena / Close Chase), and **R** recenters behind your runner. You slide faster on your own colour.
- **Space** spends one bean on a poot dash (ram rivals to bump them and steal a bean!) or hops if you have none. Hold back to backflip during a dash. Gold launch pads are free and land with a knockback splashdown.
- **Power-ups & Finale**: Glowing orbs spawn on the hills for Bubble Shield, Wide Roller, or Fizzy Turbo. Chain loops for speed streaks, close big loops for bonus beans, and fight through the final 25-second **Splash Rush**!
- **H** opens help at the title screen. **M** toggles sound. **P** shows frame rate and resolution. **Esc** leaves the match. After results, **Enter** returns everyone to the lobby.

Use [power saver](http://127.0.0.1:8800/?gpu=low) on slower machines or append `?gpu=low` to the Wi-Fi link.

## Hosting

The server listens on port 8800 and accepts loopback and private IPv4 clients by default. Use a trusted LAN. Anyone there can join an open seat. This server uses plain HTTP and WebSockets and has no accounts. Do not forward its port to the Internet. If friends cannot connect, check that both devices are on the same network and guest isolation is off.

Run `npm start -- --local` for a single computer, set the `PORT` environment variable to change ports, and press Ctrl+C to stop. Restart after editing assets. A static site alone cannot run the multiplayer server.

## Development

Use `npm ci` for a clean install of the exact versions in `package-lock.json`. Run `npm test` to exercise the game rules and a two-player WebSocket lobby.

- `server.js` serves the public files and manages seats, a 60 Hz simulation and 30 Hz state updates.
- `arena.js` owns movement, pickups, trail collisions, flood-fill scoring and binary snapshots.
- `public/course.js` shares terrain between physics and rendering.
- `public/game.js`, `world.js` and `audio.js` handle browser input, the HUD, local Three.js rendering and synthesized audio.

Three.js and ws include their licences in their npm packages. The browser assets in `public/lib/` include the Three.js, Fredoka and Nunito licences.

## Coolify

Deploy the Dockerfile as one instance with internal port 8800. Set the runtime variable `PUBLIC_ORIGIN` to the exact HTTPS address, such as `https://play.example.com` without a trailing slash. Route that domain through the HTTPS proxy with WebSocket upgrades enabled. Keep the container port private. The health check uses `/healthz`.

Anyone with access can join the same four-seat lobby. A restart ends the current match. Leave `PUBLIC_ORIGIN` unset for normal LAN play.
