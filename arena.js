import { curve, floorY, onPad } from './public/course.js';
import { thinkBot } from './bots.js';

export const HZ = 60,
  DURATION = 90 * HZ,
  RUSH_TICK = 65 * HZ;
const dt = 1 / HZ,
  W = 144,
  H = 96,
  N = W * H,
  cell = 0.375,
  X = 27,
  Z = 18;
const { abs, min, max, sin, cos, hypot, atan2, PI } = Math;
const angle = (x) => atan2(sin(x), cos(x));
const limit = (x, r) => min(r, max(-r, x));
export const at = (x, z) =>
  min(H - 1, max(0, Math.floor((z + Z) / cell))) * W + min(W - 1, max(0, Math.floor((x + X) / cell)));
const cellX = (k) => ((k % W) + 0.5) * cell - X,
  cellZ = (k) => (Math.floor(k / W) + 0.5) * cell - Z;
const spawns = [
  [-22, 13],
  [22, 13],
  [-22, -13],
  [22, -13],
];
const pickups = [
  [0, 0],
  [-8, 0],
  [8, 0],
  [0, -7],
  [0, 7],
  [-14.5, 0],
  [14.5, 0],
  [-22, 0],
  [22, 0],
  [-19, -11],
  [19, 11],
  [19, -11],
  [-19, 11],
  [-8, -7],
  [8, 7],
  [8, -7],
  [-8, 7],
  [-8, -14],
  [8, 14],
  [8, -14],
  [-8, 14],
  [-21, -6],
  [21, 6],
  [21, -6],
  [-21, 6],
];

const orbSpots = [
  [0, 0],
  [-14.5, 0],
  [14.5, 0],
  [0, -10],
  [0, 10],
];

function runner(i, active) {
  const [x, z] = active ? spawns[i] : [31, 31];
  const yaw = active ? atan2(-x, z) : 0;
  return {
    x,
    z,
    y: active ? 0 : -30,
    yaw,
    face: yaw,
    vx: 0,
    vz: 0,
    vy: 0,
    turnSpeed: 0,
    pace: 0,
    burst: 0,
    buffer: 0,
    padLock: 0,
    stun: 0,
    camHold: 0,
    camSnap: 0,
    bumpLock: 0,
    shieldGrace: 0,
    power: 0,
    powerTime: 0,
    streak: 0,
    streakTimer: 0,
    bigLoops: 0,
    stolen: 0,
    stolenFrom: 0,
    bumps: 0,
    bumpedBy: 0,
    shieldBreaks: 0,
    splashLand: 0,
    spin: 0,
    flip: 0,
    juice: active ? 1 : 0,
    keys: 0,
    taps: 0,
    jumps: 0,
    lands: 0,
    grabs: 0,
    splat: 0,
    trail: 0,
    loops: 0,
    claimed: 0,
    pops: 0,
    popped: 0,
    poppedBy: 0,
    victim: 0,
    poot: false,
    launched: false,
  };
}
function disk(x, z, radius, visit) {
  const u = (x + X) / cell - 0.5,
    v = (z + Z) / cell - 0.5,
    r = radius / cell;
  for (let j = max(0, Math.ceil(v - r)); j <= min(H - 1, v + r); j++)
    for (let i = max(0, Math.ceil(u - r)); i <= min(W - 1, u + r); i++)
      if ((i - u) ** 2 + (j - v) ** 2 <= r * r) visit(j * W + i);
}

export class Arena {
  field = new Uint8Array(N);
  trail = new Uint8Array(N);
  outside = new Uint8Array(N);
  stack = new Uint16Array(N);
  score = [0, 0, 0, 0];
  round = 0;
  humans = 0;
  bots = 0;
  leader = -1;
  rush = false;
  tick = -180;
  orb = { x: 0, z: 0, kind: 1, wait: 15 * HZ, seq: 0 };

  start(mask, bots = 0) {
    this.bots = bots & 15 & ~mask;
    this.humans = (mask | this.bots) & 15;
    this.round++;
    this.tick = -180;
    this.leader = -1;
    this.rush = false;
    this.orb = { x: orbSpots[0][0], z: orbSpots[0][1], kind: 1, wait: 15 * HZ, seq: 0 };
    this.field.fill(0);
    this.trail.fill(0);
    this.score.fill(0);
    this.beans = pickups.map(([x, z]) => ({ x, z, wait: 0 }));
    this.p = spawns.map(([x, z], i) => {
      const active = this.humans & (1 << i);
      if (active) this.paint(i, x, z, 3);
      return runner(i, active);
    });
  }

  own(k, i) {
    const old = this.field[k];
    if (old === i + 1) return;
    if (old) this.score[old - 1]--;
    this.field[k] = i + 1;
    if (i >= 0) this.score[i]++;
  }
  paint(i, x, z, r) {
    disk(x, z, r, (k) => this.own(k, i));
  }
  clearTrail(i) {
    for (let k = 0; k < N; k++) if (this.trail[k] === i + 1) this.trail[k] = 0;
    this.p[i].trail = 0;
  }
  leave(i) {
    if (!(this.humans & (1 << i))) return;
    this.humans &= ~(1 << i);
    this.bots &= ~(1 << i);
    this.clearTrail(i);
    for (let k = 0; k < N; k++) if (this.field[k] === i + 1) this.own(k, -1);
    this.p[i] = runner(i, false);
  }
  input(i, keys) {
    // Preserve a quick press and release between simulation ticks.
    const a = this.p[i];
    a.taps |= keys & ~a.keys;
    a.keys = keys;
  }
  steer(i, delta) {
    const a = this.p[i];
    if (!a || !Number.isFinite(delta)) return;
    a.yaw = angle(a.yaw + limit(delta, 0.8));
    a.camHold = 1.6;
    a.camSnap = 0;
  }
  recenter(i) {
    const a = this.p[i];
    if (!a) return;
    a.camHold = 0;
    a.camSnap = 0.45;
  }
  advance() {
    if (!this.humans || this.tick >= DURATION || ++this.tick <= 0) return;
    this.rush = this.tick >= RUSH_TICK;
    for (const b of this.beans) if (b.wait) b.wait--;
    if (this.orb.wait > 0) this.orb.wait--;
    // Rotate seat order when two runners reach the same tile.
    for (let n = 0; n < 4; n++) {
      const i = (n + this.tick) % 4;
      if (this.humans & (1 << i)) {
        if (this.bots & (1 << i)) thinkBot(this, i);
        this.move(i);
      }
    }
    this.resolveBumps();
    for (let n = 0; n < 4; n++) {
      const i = (n + this.tick) % 4;
      if (this.humans & (1 << i)) this.territory(i);
    }
    this.updateLeader();
  }
  updateLeader() {
    let best = -1,
      top = 220,
      tie = false;
    for (let i = 0; i < 4; i++) {
      if (!(this.humans & (1 << i))) continue;
      const s = this.score[i];
      if (s > top) {
        top = s;
        best = i;
        tie = false;
      } else if (s === top && best >= 0) tie = true;
    }
    this.leader = tie ? -1 : best;
  }
  knockback(fromX, fromZ, radius, force, skip) {
    const r2 = radius * radius;
    for (let j = 0; j < 4; j++) {
      if (j === skip || !(this.humans & (1 << j))) continue;
      const b = this.p[j];
      if (b.stun > 0) continue;
      const dx = b.x - fromX,
        dz = b.z - fromZ,
        d2 = dx * dx + dz * dz;
      if (d2 > 0.0001 && d2 < r2) {
        const d = Math.sqrt(d2),
          scale = force * (1 - (d / radius) * 0.45);
        b.vx += (dx / d) * scale;
        b.vz += (dz / d) * scale;
        b.vy = max(b.vy, 5.2);
      }
    }
  }
  resolveBumps() {
    for (let i = 0; i < 4; i++) {
      if (!(this.humans & (1 << i))) continue;
      const a = this.p[i];
      if (a.stun > 0 || a.burst <= 0.25 || a.bumpLock > 0) continue;
      for (let j = 0; j < 4; j++) {
        if (j === i || !(this.humans & (1 << j))) continue;
        const b = this.p[j];
        if (b.stun > 0 || b.bumpLock > 0 || abs(a.y - b.y) > 1.8) continue;
        const dx = b.x - a.x,
          dz = b.z - a.z,
          d2 = dx * dx + dz * dz;
        if (d2 >= 1.55 * 1.55) continue;
        const d = max(0.01, Math.sqrt(d2)),
          nx = dx / d,
          nz = dz / d;
        b.x = limit(b.x + nx * 0.45, X - 0.55);
        b.z = limit(b.z + nz * 0.45, Z - 0.55);
        b.vx = nx * 16.5;
        b.vz = nz * 16.5;
        b.vy = max(b.vy, 5.8);
        a.vx -= nx * 4.5;
        a.vz -= nz * 4.5;
        if (b.juice > 0 && a.juice < 3) {
          b.juice--;
          a.juice++;
        }
        a.bumpLock = b.bumpLock = 0.65;
        a.bumps = (a.bumps + 1) & 7;
        b.bumps = (b.bumps + 1) & 7;
        b.bumpedBy = i + 1;
        a.bumpedBy = 0;
        break;
      }
    }
  }
  move(i) {
    const a = this.p[i];
    let m = a.keys,
      down = a.taps;
    a.taps = 0;
    a.burst = max(0, a.burst - dt);
    a.buffer = max(0, a.buffer - dt);
    a.padLock = max(0, a.padLock - dt);
    a.camHold = max(0, a.camHold - dt);
    a.bumpLock = max(0, a.bumpLock - dt);
    a.shieldGrace = max(0, a.shieldGrace - dt);
    if (a.powerTime > 0) {
      a.powerTime = max(0, a.powerTime - dt);
      if (a.powerTime <= 0) a.power = 0;
    }
    if (a.streakTimer > 0) {
      a.streakTimer = max(0, a.streakTimer - dt);
      if (a.streakTimer <= 0) a.streak = 0;
    }
    if (a.stun > 0) {
      a.stun = max(0, a.stun - dt);
      m = down = a.buffer = 0;
    }
    const turn = Number(!!(m & 8)) - Number(!!(m & 4));
    const fwd = Number(!!(m & 1)) - Number(!!(m & 2));
    const strafe = Number(!!(m & 32)) - Number(!!(m & 16));
    const moving = fwd || strafe,
      grounded = a.y <= 0;
    const home = this.field[at(a.x, a.z)] === i + 1;
    if (grounded) a.pace += ((home && moving ? 1 : 0) - a.pace) * 0.12;
    a.turnSpeed += (turn * 3.48 - a.turnSpeed) * (turn ? 0.36 : 0.48);
    if (turn) {
      a.camHold = 1.6;
      a.camSnap = 0;
    }
    a.yaw = angle(a.yaw + a.turnSpeed * dt);
    if (a.camSnap > 0) {
      const diff = angle(a.face - a.yaw);
      a.yaw = angle(a.yaw + diff * min(1, 10 * dt));
      a.camSnap = abs(diff) < 0.02 ? 0 : max(0, a.camSnap - dt);
    }
    const fx = sin(a.yaw),
      fz = -cos(a.yaw);
    const speed =
      (11.6 +
        2.6 * a.pace +
        min(6, a.streak) * 0.42 +
        (a.power === 3 ? 2.6 : 0) +
        (this.rush ? 1.15 : 0) +
        6.2 * curve(a.burst / 0.45)) *
      (fwd && strafe ? Math.SQRT1_2 : 1);
    const dx = (fx * fwd - fz * strafe) * speed,
      dz = (fz * fwd + fx * strafe) * speed;
    const accel = grounded ? (moving ? 0.31 : 0.29) : moving ? 0.108 : 0.021;
    a.vx += (dx - a.vx) * accel;
    a.vz += (dz - a.vz) * accel;

    // Gentle camera follow on forward and lateral curves; pauses after manual orbit and never whips on reverse.
    const travel = hypot(a.vx, a.vz);
    if (fwd >= 0 && !turn && a.camHold <= 0 && a.camSnap <= 0 && travel > 4) {
      const drift = angle(atan2(a.vx, -a.vz) - a.yaw);
      if (abs(drift) < 2.05) {
        const base = fwd > 0 ? (grounded ? 1.05 : 0.68) : grounded ? 0.38 : 0.22;
        const rate = base * min(1, travel / 11.6);
        a.yaw = angle(a.yaw + drift * rate * dt);
      }
    }
    const target = moving ? atan2(dx, -dz) : a.face;
    a.face = angle(a.face + angle(target - a.face) * (moving ? 0.26 : 0.12));

    const tapped = down & 64;
    if (!grounded && tapped && a.vy < 0 && a.y < 1.75) a.buffer = 0.155;
    const pad = !!(grounded && moving && !a.padLock && !a.stun && onPad(a.x, a.z));
    if (grounded && (pad || tapped || a.buffer > 0)) {
      const turbo = a.power === 3;
      a.launched = pad;
      a.poot = !pad && (a.juice > 0 || turbo);
      if (a.poot && !turbo) a.juice--;
      a.flip = pad || a.poot ? (fwd < 0 ? -1 : 1) : 0;
      a.spin = 0;
      a.vy = pad ? 16.4 : a.poot ? 11.2 : 8.4;
      a.jumps++;
      a.buffer = 0;
      if (pad || a.poot) {
        const ux = moving ? dx : fx,
          uz = moving ? dz : fz,
          dash = (pad ? 19 : 18) / hypot(ux, uz);
        a.vx = ux * dash;
        a.vz = uz * dash;
        a.burst = pad ? 1.26 : 0.8;
        if (pad) a.padLock = 1.55;
      }
    }
    if (a.flip) {
      const flight = (a.vy + Math.sqrt(a.vy * a.vy + 59 * a.y)) / 29.5;
      a.spin = min(
        1,
        a.spin + dt * max(1 / (a.launched ? 0.85 : 0.62), (1 - a.spin) / max(0.12, flight - 0.04)),
      );
    }
    const before = floorY(a.x, a.z);
    a.x += a.vx * dt;
    a.z += a.vz * dt;
    if (abs(a.x) > X - 0.55) {
      a.x = limit(a.x, X - 0.55);
      a.vx = 0;
    }
    if (abs(a.z) > Z - 0.55) {
      a.z = limit(a.z, Z - 0.55);
      a.vz = 0;
    }
    const airborne = a.y > 0 || a.vy > 0;
    a.vy -= 29.5 * dt;
    a.y += a.vy * dt;
    if (airborne) a.y += before - floorY(a.x, a.z);
    if (a.y <= 0) {
      a.y = a.vy = 0;
      if (airborne) {
        a.splat = a.launched ? 3 : a.poot ? 2 : 1;
        a.lands++;
        if (a.launched) {
          a.splashLand = (a.splashLand + 1) & 3;
          this.knockback(a.x, a.z, 4.8, 13.5, i);
          if (this.field[at(a.x, a.z)] === i + 1) this.paint(i, a.x, a.z, 1.9);
        }
        if (a.flip && a.spin >= 0.8) a.burst = max(a.burst, 0.42);
        a.flip = a.spin = 0;
        a.poot = a.launched = false;
      }
    }
    for (const b of this.beans)
      if (!b.wait && a.juice < 3 && a.y < 1.7 && (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < 1.32) {
        a.juice++;
        a.grabs++;
        b.wait = this.rush ? 130 : 330;
      }
    if (
      !this.orb.wait &&
      this.orb.kind > 0 &&
      a.stun <= 0 &&
      a.y < 2.2 &&
      (a.x - this.orb.x) ** 2 + (a.z - this.orb.z) ** 2 < 1.65 ** 2
    ) {
      a.power = this.orb.kind;
      a.powerTime = this.orb.kind === 1 ? 12 : this.orb.kind === 2 ? 8 : 7;
      this.orb.seq++;
      this.orb.kind = (this.orb.seq % 3) + 1;
      const [ox, oz] = orbSpots[this.orb.seq % orbSpots.length];
      this.orb.x = ox;
      this.orb.z = oz;
      this.orb.wait = this.rush ? 9 * HZ : 14 * HZ;
    }
  }

  territory(i) {
    const a = this.p[i];
    if (a.stun > 0) return;
    if (a.y < 2) {
      let victim = -1;
      disk(a.x, a.z, 0.5, (k) => {
        if (this.trail[k] && this.trail[k] !== i + 1) victim = this.trail[k] - 1;
      });
      if (victim >= 0) {
        const v = this.p[victim];
        if (v.shieldGrace > 0) {
          // Recently saved by Bubble Shield; brief grace avoids double-cut on same tick.
        } else if (v.power === 1 && v.powerTime > 0) {
          v.power = 0;
          v.powerTime = 0;
          v.shieldGrace = 0.85;
          v.shieldBreaks = (v.shieldBreaks + 1) & 7;
          const dx = a.x - v.x,
            dz = a.z - v.z,
            d = max(0.01, hypot(dx, dz));
          a.vx = (dx / d) * 14;
          a.vz = (dz / d) * 14;
          a.vy = max(a.vy, 5);
        } else this.pop(victim, i);
      }
    }
    if (this.field[at(a.x, a.z)] === i + 1) {
      if (a.trail) this.claim(i);
    } else {
      const brush = a.power === 2 ? 0.95 : 0.5;
      disk(a.x, a.z, brush, (k) => {
        if (!this.trail[k] && this.field[k] !== i + 1) {
          this.trail[k] = i + 1;
          a.trail++;
        }
      });
    }
  }
  claim(i) {
    const a = this.p[i],
      before = this.score[i],
      rivalBefore = [...this.score];
    for (let k = 0; k < N; k++)
      if (this.trail[k] === i + 1) {
        this.trail[k] = 0;
        this.own(k, i);
      }
    a.trail = 0;
    // Flood from the perimeter. Land unreachable without crossing us is enclosed.
    const { outside, stack, field } = this;
    outside.fill(0);
    let size = 0;
    const reach = (k) => {
      if (!outside[k] && field[k] !== i + 1) {
        outside[k] = 1;
        stack[size++] = k;
      }
    };
    for (let x = 0; x < W; x++) {
      reach(x);
      reach(N - W + x);
    }
    for (let z = 0; z < N; z += W) {
      reach(z);
      reach(z + W - 1);
    }
    while (size) {
      const k = stack[--size],
        u = k % W;
      if (u > 0) reach(k - 1);
      if (u < W - 1) reach(k + 1);
      if (k >= W) reach(k - W);
      if (k < N - W) reach(k + W);
    }
    for (let k = 0; k < N; k++) if (!outside[k]) this.own(k, i);
    a.loops++;
    a.claimed = this.score[i] - before;
    let stolenTotal = 0,
      bestVictim = -1,
      bestLoss = 0;
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const loss = rivalBefore[r] - this.score[r];
      if (loss > 0) {
        stolenTotal += loss;
        if (loss > bestLoss) {
          bestLoss = loss;
          bestVictim = r;
        }
      }
    }
    a.stolen = min(127, Math.round((stolenTotal * 1000) / N));
    a.stolenFrom = bestLoss >= 35 ? bestVictim + 1 : 0;
    if (a.claimed > 0) {
      a.streak = min(6, a.streak + 1);
      a.streakTimer = 9.5;
    }
    if (a.claimed >= 420) {
      a.bigLoops = (a.bigLoops + 1) & 7;
      a.juice = min(3, a.juice + 1);
      a.burst = max(a.burst, 0.72);
      this.knockback(a.x, a.z, 5.8, 12.5, i);
    }
    for (let k = 0; k < 4; k++) if (k !== i && this.humans & (1 << k) && !this.score[k]) this.pop(k, i);
  }
  pop(i, by) {
    const a = this.p[i],
      c = this.p[by];
    this.clearTrail(i);
    a.popped++;
    a.poppedBy = by + 1;
    c.pops++;
    c.victim = i + 1;
    c.juice = min(3, c.juice + 1);
    if (!this.score[i]) this.paint(i, ...spawns[i], 3);
    const mine = (k) => this.field[k] === i + 1;
    let best = -1,
      edge = -1,
      near = Infinity,
      nearEdge = Infinity;
    for (let k = 0; k < N; k++) {
      if (!mine(k)) continue;
      const d = (cellX(k) - a.x) ** 2 + (cellZ(k) - a.z) ** 2;
      const u = k % W;
      if (
        d < near &&
        u >= 3 &&
        u < W - 3 &&
        k >= 3 * W &&
        k < N - 3 * W &&
        mine(k - 3) &&
        mine(k + 3) &&
        mine(k - 3 * W) &&
        mine(k + 3 * W)
      ) {
        near = d;
        best = k;
      }
      if (d < nearEdge) {
        nearEdge = d;
        edge = k;
      }
    }
    if (best < 0) best = edge;
    a.x = limit(cellX(best), X - 0.55);
    a.z = limit(cellZ(best), Z - 0.55);
    a.y = a.vx = a.vz = a.vy = a.flip = a.spin = a.burst = a.buffer = a.pace = a.camHold = a.camSnap = 0;
    a.streak = a.streakTimer = a.power = a.powerTime = a.shieldGrace = 0;
    a.poot = a.launched = false;
    a.stun = 1.1;
  }

  // Four player records, 25 beans and pose data, then (visible owner, run length).
  packet() {
    const out = Buffer.allocUnsafe(374 + 2 * N);
    let pos = 0;
    const u = (n) => {
      out.writeUInt16LE(n & 65535, pos);
      pos += 2;
    };
    const f = (n) => u(Math.round(n * 1000));
    u(0);
    u(this.tick + 180);
    u(this.round);
    u(this.humans);
    this.p.forEach((a, i) => {
      f(a.x);
      f(a.z);
      f(a.y);
      f(a.yaw);
      f(a.vx);
      f(a.vz);
      f(a.vy);
      u(a.trail);
      f(a.spin * a.flip);
      f(a.pace);
      f(a.stun);
      u(a.claimed);
      u(a.juice);
      u(this.score[i]);
      u(a.jumps);
      u(a.lands);
      u(a.grabs);
      u(
        (a.splat & 3) |
          ((min(127, Math.round(a.powerTime * 10)) & 127) << 2) |
          ((a.stolen & 127) << 9),
      );
      u(
        +a.poot |
          (+a.launched << 1) |
          (((this.bots >> i) & 1) << 2) |
          ((a.power & 3) << 3) |
          ((a.streak & 7) << 5) |
          ((a.bumps & 7) << 8) |
          ((a.shieldBreaks & 7) << 11) |
          ((a.splashLand & 3) << 14),
      );
      u(a.loops);
      u(a.pops);
      u(a.popped);
      u((a.poppedBy & 7) | ((a.stolenFrom & 7) << 3) | ((a.bumpedBy & 7) << 6));
      u((a.victim & 7) | ((a.bigLoops & 7) << 3));
    });
    for (const b of this.beans) {
      f(b.x);
      f(b.z);
      u(b.wait);
    }
    const orbMeta =
      (this.orb.kind & 7) |
      ((this.orb.wait > 0 ? 1 : 0) << 3) |
      ((this.rush ? 1 : 0) << 4) |
      ((this.bots & 15) << 5) |
      (((this.leader + 1) & 7) << 9);
    const metaSlots = [
      Math.round(this.orb.x * 1000),
      Math.round(this.orb.z * 1000),
      orbMeta,
      min(65535, this.orb.wait),
    ];
    this.p.forEach((a, i) => {
      f(a.face);
      u(metaSlots[i]);
      f(a.burst);
    });
    const shown = (k) => (this.trail[k] ? 4 + this.trail[k] : this.field[k]);
    for (let k = 0; k < N;) {
      const value = shown(k);
      let end = k + 1;
      while (end < N && end < k + 255 && shown(end) === value) end++;
      out[pos++] = value;
      out[pos++] = end - k;
      k = end;
    }
    out.writeUInt16LE(pos, 0);
    return out.subarray(0, pos);
  }
}
