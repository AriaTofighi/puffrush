# Puff Rush

![Puff Rush title screen with a pink, one-eyed runner and the Join lobby button](docs/title-screen.png)

A 90-second territory game for one to four players on a home network. Run out from your colour, draw a striped trail and get home to claim the enclosed land. Cross a rival's open trail to pop them and earn a bean. The most land at the buzzer wins.

## Run

Clone the repository, open the project directory in a terminal and run this with Node.js 20 or newer.

```sh
node server.js
```

Open [Puff Rush](http://127.0.0.1:8800/) in a WebGL 2 browser. The terminal prints another link for friends on the same Wi-Fi. Only the host needs Node. All libraries, fonts and game assets are included, so no package install or Internet connection is needed after cloning. You can also use `npm start`.

- **Enter** joins the lobby. The first player is host. Wait for friends to join, then press **Enter** again to start. Try a solo round or open a second tab to practice. Empty seats stay empty.
- **WASD** moves. **Q/E** or the left and right arrows turn the camera. You slide faster on your own colour.
- **Space** spends one bean on a poot dash or hops if you have none. Hold back to backflip during a dash. Gold launch pads are free.
- **H** opens help at the title screen. **M** toggles sound. **P** shows frame rate and resolution. **Esc** leaves the match. After results, **Enter** returns everyone to the lobby.

Use [power saver](http://127.0.0.1:8800/?gpu=low) on slower machines or append `?gpu=low` to the Wi-Fi link.

## Hosting

The server listens on port 8800 and accepts loopback and private IPv4 clients by default. Use a trusted LAN. Anyone there can join an open seat. This server uses plain HTTP and WebSockets and has no accounts. Do not forward its port to the Internet. If friends cannot connect, check that both devices are on the same network and guest isolation is off.

Run `node server.js --local` for a single computer, set the `PORT` environment variable to change ports, and press Ctrl+C to stop. Restart after editing assets. A static site alone cannot run the multiplayer server.

## Development

Run `node --test` to exercise the game rules and a two-player WebSocket lobby.

- `server.js` serves the public files and manages seats, a 60 Hz simulation and 30 Hz state updates.
- `arena.js` owns movement, pickups, trail collisions, flood-fill scoring and binary snapshots.
- `public/course.js` shares terrain between physics and rendering.
- `public/game.js`, `world.js` and `audio.js` handle browser input, the HUD, local Three.js rendering and synthesized audio.

Third-party licences are included with Three.js and the Fredoka and Nunito fonts in `public/lib/` and with ws in `vendor/ws/`.
