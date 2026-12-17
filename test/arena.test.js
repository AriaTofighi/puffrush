import test from 'node:test';
import assert from 'node:assert/strict';
import { Arena, at, DURATION } from '../arena.js';

function match(mask = 7) {
  const a = new Arena();
  a.start(mask);
  for (let i = 0; i < 180; i++) a.advance();
  assert.equal(a.tick, 0);
  return a;
}
function walk(a, x, z) {
  const p = a.p[0];
  a.input(0, 1);
  for (let i = 0; i < 600 && Math.hypot(x - p.x, z - p.z) > 0.55; i++) {
    p.yaw = Math.atan2(x - p.x, p.z - z);
    a.advance();
  }
  a.input(0, 0);
}
function verify(a) {
  const data = a.packet();
  assert.equal(data.readUInt16LE(0), data.length);
  assert.equal(data.readUInt16LE(6), a.humans);
  let k = 0;
  for (let j = 374; j < data.length; j += 2) {
    for (let n = 0; n < data[j + 1]; n++, k++)
      assert.equal(data[j], a.trail[k] ? 4 + a.trail[k] : a.field[k]);
  }
  assert.equal(k, 144 * 96);
  a.p.forEach((p, i) => {
    assert.equal(a.score[i], a.field.filter((v) => v === i + 1).length);
    assert.equal(data.readUInt16LE(34 + i * 48), a.score[i]);
    assert.equal(p.trail, a.trail.filter((v) => v === i + 1).length);
    assert.ok(p.juice >= 0 && p.juice <= 3);
  });
}

test('open trails score only when closed and collect enclosed rival land', () => {
  const a = match(),
    p = a.p[0],
    start = a.score[0];
  a.paint(1, -17, 9, 1);
  walk(a, -22, 5);
  assert.ok(p.trail > 0);
  assert.equal(a.score[0], start);
  walk(a, -13, 5);
  walk(a, -13, 13);
  walk(a, -21, 13);
  assert.equal(p.loops, 1);
  assert.equal(p.trail, 0);
  assert.ok(p.claimed > 350);
  assert.equal(a.field[at(-17, 9)], 1);
  verify(a);
});
test('cutting a trail returns the victim home, rewards a bean and clears the trail', () => {
  const a = match(),
    [p, q] = a.p;
  walk(a, -22, 4);
  walk(a, -14, 4);
  q.x = -18;
  q.z = 4;
  q.juice = 0;
  a.advance();
  assert.equal(p.popped, 1);
  assert.equal(q.pops, 1);
  assert.equal(q.juice, 1);
  assert.ok(p.stun > 0);
  assert.equal(p.trail, 0);
  assert.equal(a.field[at(p.x, p.z)], 1);
  a.leave(1);
  assert.equal(a.score[1], 0);
  assert.equal(a.humans, 5);
  verify(a);
});
test('a swallowed player gets new ground', () => {
  const a = match();
  a.field.forEach((v, k) => {
    if (v === 2) a.own(k, -1);
  });
  a.paint(1, -17, 9, 1);
  walk(a, -22, 5);
  walk(a, -13, 5);
  walk(a, -13, 13);
  walk(a, -21, 13);
  assert.ok(a.p[1].popped && a.score[1] > 0);
  verify(a);
});
test('a tapped poot uses a bean, an empty hop does not flip, pads launch for free', () => {
  for (const juice of [0, 1]) {
    const a = match(1),
      p = a.p[0];
    Object.assign(p, { x: -9, z: 8, yaw: Math.PI / 2, juice });
    a.input(0, 65);
    a.input(0, 1);
    a.advance();
    assert.equal(p.juice, 0);
    assert.equal(p.flip, juice);
    for (let n = 0; n < 60 && !p.lands; n++) a.advance();
    assert.equal(p.splat, juice ? 2 : 1);
  }
  const a = match(1);
  for (const bean of a.beans) bean.wait = 330;
  a.input(0, 1);
  for (let i = 0; i < 60 && !a.p[0].launched; i++) a.advance();
  assert.ok(a.p[0].launched);
  assert.equal(a.p[0].juice, 1);
});
test('a four-player round freezes at 90 seconds and the lobby can start again', () => {
  const a = match(15);
  let seed = 7;
  for (let i = 0; i < DURATION; i++) {
    if (i % 10 === 0)
      for (let k = 0; k < 4; k++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        a.input(k, (seed >>> 8) & 127);
      }
    a.advance();
    if (i % 180 === 0) verify(a);
  }
  assert.equal(a.tick, 5400);
  const final = a.packet();
  a.advance();
  assert.deepEqual(a.packet(), final);
  a.start(5);
  assert.equal(a.round, 2);
  assert.equal(a.tick, -180);
  assert.deepEqual(a.score, [199, 0, 199, 0]);
  verify(a);
});
test('runner faces travel direction on reverse/strafe and camera respects manual orbit and recenter', () => {
  const a = match(1),
    p = a.p[0];
  p.x = 0;
  p.z = 0;
  p.yaw = 0;
  p.face = 0;
  // Moving backward (S) turns the runner to face toward the camera without whipping camera yaw around.
  a.input(0, 2);
  for (let i = 0; i < 30; i++) a.advance();
  assert.ok(Math.abs(Math.abs(p.face) - Math.PI) < 0.15);
  assert.equal(p.yaw, 0);
  // Manual camera steer orbits yaw and suppresses auto-follow while held.
  a.input(0, 0);
  a.steer(0, 0.5);
  assert.ok(Math.abs(p.yaw - 0.5) < 1e-6);
  const faceBefore = p.face;
  for (let i = 0; i < 10; i++) a.advance();
  assert.ok(Math.abs(p.face - faceBefore) < 0.05);
  // Recenter smoothly swings camera yaw toward runner facing direction.
  a.recenter(0);
  for (let i = 0; i < 40; i++) a.advance();
  const diff = Math.atan2(Math.sin(p.face - p.yaw), Math.cos(p.face - p.yaw));
  assert.ok(Math.abs(diff) < 0.1);
});
test('AI bots fill empty seats, carve loops, and stay packet-valid across a full round', () => {
  const a = new Arena();
  a.start(1, 15); // seat 0 human, seats 1..3 bots (human takes priority on seat 0)
  assert.equal(a.bots, 14);
  assert.equal(a.humans, 15);
  for (let i = 0; i < 180; i++) a.advance();
  for (let i = 0; i < DURATION; i++) {
    a.advance();
    if (i % 600 === 0) verify(a);
  }
  const botLoops = a.p.slice(1).reduce((s, p) => s + p.loops, 0);
  assert.ok(botLoops >= 6, 'expected bots to close multiple loops, got ' + botLoops);
  assert.equal(a.rush, true);
  verify(a);
});
test('Bubble Shield saves from trail cut, Wide Roller widens trail, Fizzy Turbo dashes for free', () => {
  // 1) Bubble Shield absorbs trail cut
  const a = match(3),
    [p, q] = a.p;
  p.power = 1;
  p.powerTime = 10;
  walk(a, -22, 4);
  walk(a, -14, 4);
  const trailBefore = p.trail;
  q.x = -18;
  q.z = 4;
  a.advance();
  assert.equal(p.popped, 0);
  assert.equal(p.power, 0);
  assert.equal(p.shieldBreaks, 1);
  assert.ok(p.trail >= trailBefore);
  // 2) Wide Roller paints a wider trail than normal
  const normal = match(1);
  walk(normal, -22, 6);
  const roller = match(1);
  roller.p[0].power = 2;
  roller.p[0].powerTime = 8;
  walk(roller, -22, 6);
  assert.ok(roller.p[0].trail > normal.p[0].trail * 1.4);
  // 3) Fizzy Turbo allows poot dash with 0 beans
  const turbo = match(1);
  Object.assign(turbo.p[0], { x: -9, z: 8, yaw: Math.PI / 2, juice: 0, power: 3, powerTime: 6 });
  turbo.input(0, 65);
  turbo.input(0, 1);
  turbo.advance();
  assert.equal(turbo.p[0].poot, true);
  assert.equal(turbo.p[0].juice, 0);
  verify(turbo);
});
test('poot bump knocks back rival and steals a bean, big loops reward streak, bean and leader crown', () => {
  const a = match(3),
    [p, q] = a.p;
  // Poot bump steals a bean
  Object.assign(p, { x: 3, z: 3, vx: 18, vz: 0, burst: 0.7, juice: 0 });
  Object.assign(q, { x: 4.0, z: 3, vx: 0, vz: 0, juice: 2 });
  a.advance();
  assert.equal(p.bumps, 1);
  assert.equal(q.bumps, 1);
  assert.equal(p.juice, 1);
  assert.equal(q.juice, 1);
  assert.ok(q.vx > 8);
  // Big loop + stolen rival land + streak + leader crown
  const b = match(3);
  for (const bean of b.beans) bean.wait = 999;
  b.paint(1, -17, 9, 2.5);
  b.p[0].juice = 0;
  walk(b, -22, 5);
  walk(b, -12, 5);
  walk(b, -12, 13);
  walk(b, -21, 13);
  assert.equal(b.p[0].streak, 1);
  assert.equal(b.p[0].bigLoops, 1);
  assert.equal(b.p[0].juice, 1);
  assert.equal(b.p[0].stolenFrom, 2);
  assert.ok(b.p[0].stolen > 0);
  assert.equal(b.leader, 0);
  verify(b);
});
