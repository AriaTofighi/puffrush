import http from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import WS, { WebSocketServer } from 'ws';
import { Arena, HZ, DURATION } from './arena.js';

const privateIP = (ip) => /^(127\.0\.0\.1$|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip);
const mime = {
  js: 'text/javascript',
  css: 'text/css',
  html: 'text/html',
  woff2: 'font/woff2',
  txt: 'text/plain',
};
const assets = new Map();
// Expose only the browser modules used by world.js.
const threeEntry = pathToFileURL(createRequire(import.meta.url).resolve('three'));
for (const file of ['three.module.min.js', 'three.core.min.js']) {
  assets.set('/lib/' + file, { type: mime.js, data: readFileSync(new URL(file, threeEntry)) });
}
for (const dir of ['', 'lib/']) {
  const base = new URL('./public/' + dir, import.meta.url);
  for (const file of readdirSync(base, { withFileTypes: true })) {
    const type = mime[file.name.split('.').pop()];
    if (file.isFile() && type)
      assets.set('/' + dir + file.name, { type, data: readFileSync(new URL(file.name, base)) });
  }
}

export function createGame({ lan = true, publicOrigin = '' } = {}) {
  const site = publicOrigin ? new URL(publicOrigin) : null;
  if (site && (site.protocol !== 'https:' || site.origin !== publicOrigin))
    throw new Error('PUBLIC_ORIGIN must be an HTTPS origin without a trailing slash');

  const ips = lan && !site
    ? Object.values(networkInterfaces())
        .flat()
        .filter((a) => a.family === 'IPv4' && !a.internal && privateIP(a.address))
        .map((a) => a.address)
    : [];
  const allowed = (req) => site ? req.headers.host === site.host :
    privateIP(req.socket.remoteAddress) &&
    ['localhost', '127.0.0.1', ...ips].includes((req.headers.host || '').split(':')[0]);
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz' && req.method === 'GET') return res.writeHead(200).end('ok');
    const url = req.url.split('?')[0],
      file = assets.get(url === '/' ? '/index.html' : url);
    if (!allowed(req) || !file || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': file.type,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : file.data);
  });
  const hub = new WebSocketServer({ noServer: true, maxPayload: 128, perMessageDeflate: false });
  const slots = [null, null, null, null],
    arena = new Arena();
  let leader = null,
    playing = false,
    botMask = 0,
    clock = null;
  const mask = () => slots.reduce((m, c, i) => (c ? m | (1 << i) : m), 0);
  function announce() {
    const seats = slots.filter(Boolean);
    if (!seats.length) {
      stopRound();
      botMask = 0;
    }
    botMask &= ~mask();
    if (!seats.includes(leader)) leader = seats[0] || null;
    for (const c of hub.clients) {
      if (c.readyState !== WS.OPEN) continue;
      c.send('status 1 ' + seats.length + ' ' + Number(playing));
      if (!playing && c.seat >= 0) {
        c.send('lobby ' + c.seat + ' ' + leader.seat + ' ' + mask());
        c.send('bots ' + botMask);
      }
    }
  }
  function leave(c) {
    if (c.seat < 0) return;
    if (playing) arena.leave(c.seat);
    slots[c.seat] = null;
    c.seat = -1;
    announce();
  }
  function publish() {
    const data = arena.packet();
    for (const c of slots)
      if (c?.readyState === WS.OPEN && (c.bufferedAmount < 65536 || arena.tick === DURATION))
        c.send(data);
  }
  function stopRound() {
    clearInterval(clock);
    clock = null;
    playing = false;
  }
  function start() {
    playing = true;
    arena.start(mask(), botMask & ~mask());
    slots.forEach((c, i) => c?.send('seat ' + i));
    announce();
    publish();
    let last = performance.now(),
      debt = 0;
    // Fixed simulation steps, at most one updated snapshot per pair of ticks.
    clock = setInterval(() => {
      const now = performance.now();
      debt += (Math.min(250, now - last) * HZ) / 1000;
      last = now;
      const before = arena.tick;
      while (debt >= 1 && arena.tick < DURATION) {
        arena.advance();
        debt--;
      }
      if (Math.floor(before / 2) !== Math.floor(arena.tick / 2)) publish();
      if (arena.tick === DURATION) {
        clearInterval(clock);
        clock = null;
      }
    }, 8);
  }
  server.on('upgrade', (req, socket, head) => {
    if (
      !allowed(req) ||
      req.url != '/play' ||
      req.headers.origin !== (site?.origin ?? 'http://' + req.headers.host) ||
      hub.clients.size >= 24
    )
      return socket.destroy();
    hub.handleUpgrade(req, socket, head, (c) => {
      c.seat = -1;
      c.alive = true;
      c.on('pong', () => (c.alive = true));
      c.on('close', () => leave(c));
      c.on('error', () => c.terminate());
      const host = req.headers.host.split(':')[0];
      if (site) c.send('address ' + site.origin);
      else if (ips.length)
        c.send('address http://' + (ips.includes(host) ? host : ips[0]) + ':' + server.address().port);
      c.on('message', (data, binary) => {
        if (binary) return;
        const s = data.toString();
        if (s === 'leave') return leave(c);
        if (s === 'join-local' && c.seat < 0) {
          const i = slots.indexOf(null);
          if (playing || i < 0) return c.send('full');
          slots[i] = c;
          c.seat = i;
          announce();
        } else if (s === 'start' && c === leader && !playing) start();
        else if (s === 'bots' && c === leader && !playing) {
          const open = 15 & ~mask();
          botMask = botMask & open ? 0 : open;
          announce();
        } else if (/^bot [0-3]$/.test(s) && c === leader && !playing) {
          const bit = 1 << Number(s[4]);
          if (!(mask() & bit)) {
            botMask ^= bit;
            announce();
          }
        } else if (s === 'again' && playing && arena.tick === DURATION && c.seat >= 0) {
          stopRound();
          announce();
        } else if (playing && c.seat >= 0 && /^\d{1,3}$/.test(s)) arena.input(c.seat, Number(s) & 127);
        else if (playing && c.seat >= 0 && /^steer -?\d+(?:\.\d+)?$/.test(s))
          arena.steer(c.seat, Number(s.slice(6)));
        else if (playing && c.seat >= 0 && s === 'recenter') arena.recenter(c.seat);
      });
      announce();
    });
  });
  const heartbeat = setInterval(() => {
    for (const c of hub.clients) {
      if (!c.alive) c.terminate();
      else {
        c.alive = false;
        c.ping();
      }
    }
  }, 8000).unref();
  function close() {
    stopRound();
    clearInterval(heartbeat);
    for (const c of hub.clients) c.terminate();
    hub.close();
    server.close();
  }
  return { server, ips, close, listen: (port) => server.listen(port, lan ? '0.0.0.0' : '127.0.0.1') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const local = process.argv.includes('--local');
  const publicOrigin = local ? '' : process.env.PUBLIC_ORIGIN;
  const game = createGame({ lan: !local, publicOrigin });
  game.server.on('listening', () => {
    if (publicOrigin) return console.log('Puff Rush  ' + publicOrigin);
    for (const ip of ['127.0.0.1', ...new Set(game.ips)])
      console.log('Puff Rush  http://' + ip + ':' + game.server.address().port + '/');
  });
  game.server.on('error', (err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
  process.once('SIGTERM', game.close);
  process.once('SIGINT', game.close);
  game.listen(Number(process.env.PORT || 8800));
}
