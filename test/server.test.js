import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createGame } from '../server.js';
import WS from 'ws';

test('two clients share state and only the lobby host can start', { timeout: 5000 }, async (t) => {
  const game = createGame({ lan: false });
  t.after(() => game.close());
  game.listen(0);
  await once(game.server, 'listening');
  const host = '127.0.0.1:' + game.server.address().port;
  const origin = 'http://' + host;
  assert.equal((await fetch(origin + '/arena.js')).status, 404);
  for (const file of [
    '/',
    '/style.css',
    '/game.js',
    '/audio.js',
    '/course.js',
    '/world.js',
    '/lib/three.module.min.js',
    '/lib/three.core.min.js',
  ]) {
    assert.equal((await fetch(origin + file)).status, 200);
  }
  for (const pkg of ['three', 'ws']) {
    assert.equal((await fetch(origin + '/node_modules/' + pkg + '/package.json')).status, 404);
  }
  const connect = () => new WS('ws://' + host + '/play', { origin });
  const wait = (c, pattern) =>
    new Promise((resolve) => {
      const onMessage = (b, binary) => {
        if (pattern ? !binary && pattern.test(b.toString()) : binary) {
          c.off('message', onMessage);
          resolve(b);
        }
      };
      c.on('message', onMessage);
    });
  const a = connect(),
    b = connect();
  await Promise.all([once(a, 'open'), once(b, 'open')]);
  a.send('join-local');
  await wait(a, /^lobby 0 0 1$/);
  b.send('join-local');
  await wait(b, /^lobby 1 0 3$/);
  b.send('start');
  a.send('leave');
  await wait(b, /^lobby 1 1 2$/);
  a.send('join-local');
  await wait(a, /^lobby 0 1 3$/);
  const packets = Promise.all([wait(a), wait(b)]);
  b.send('start');
  const [left, right] = await packets;
  assert.deepEqual(left, right);
  assert.equal(left.readUInt16LE(6), 3);
  a.close();
  b.close();
});
test('host can toggle optional bots in the lobby and launch with them', { timeout: 5000 }, async (t) => {
  const game = createGame({ lan: false });
  t.after(() => game.close());
  game.listen(0);
  await once(game.server, 'listening');
  const host = '127.0.0.1:' + game.server.address().port;
  const origin = 'http://' + host;
  const c = new WS('ws://' + host + '/play', { origin });
  const wait = (pattern) =>
    new Promise((resolve) => {
      const onMessage = (b, binary) => {
        if (pattern ? !binary && pattern.test(b.toString()) : binary) {
          c.off('message', onMessage);
          resolve(b);
        }
      };
      c.on('message', onMessage);
    });
  await once(c, 'open');
  c.send('join-local');
  await wait(/^bots 0$/);
  c.send('bots');
  await wait(/^bots 14$/);
  c.send('bot 2');
  await wait(/^bots 10$/);
  const pkt = wait();
  c.send('start');
  const buf = await pkt;
  // Seat 0 human + seats 1 and 3 bots => active mask 1 | 2 | 8 = 11.
  assert.equal(buf.readUInt16LE(6), 11);
  c.close();
});

test('hosted games accept only the configured host and HTTPS origin', async (t) => {
  const publicOrigin = 'https://play.example.com';
  const game = createGame({ lan: false, publicOrigin });
  t.after(() => game.close());
  game.listen(0);
  await once(game.server, 'listening');
  const base = '127.0.0.1:' + game.server.address().port;
  assert.equal((await fetch('http://' + base + '/healthz')).status, 200);
  assert.equal((await fetch('http://' + base + '/')).status, 404);
  const connect = (origin, host = 'play.example.com') =>
    new WS('ws://' + base + '/play', { origin, headers: { Host: host } });
  await once(connect('https://other.example.com'), 'error');
  await once(connect(publicOrigin, 'other.example.com'), 'error');
  const player = connect(publicOrigin);
  const [address] = await once(player, 'message');
  assert.equal(address.toString(), 'address ' + publicOrigin);
  player.close();
});
