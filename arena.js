import { curve, floorY, onPad } from './public/course.js';

export const HZ = 60,
  DURATION = 90 * HZ;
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
  tick = -180;

  start(mask) {
    this.humans = mask & 15;
    this.round++;
    this.tick = -180;
    this.field.fill(0);
    this.trail.fill(0);
    this.score.fill(0);
    this.beans = pickups.map(([x, z]) => ({ x, z, wait: 0 }));
    this.p = spawns.map(([x, z], i) => {
      const active = mask & (1 << i);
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
  advance() {
    if (!this.humans || this.tick >= DURATION || ++this.tick <= 0) return;
    for (const b of this.beans) if (b.wait) b.wait--;
    // Rotate seat order when two runners reach the same tile.
    for (let n = 0; n < 4; n++) {
      const i = (n + this.tick) % 4;
      if (this.humans & (1 << i)) {
        this.move(i);
        this.territory(i);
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
    a.yaw = angle(a.yaw + a.turnSpeed * dt);
    const fx = sin(a.yaw),
      fz = -cos(a.yaw);
    const speed =
      (11.6 + 2.6 * a.pace + 6.2 * curve(a.burst / 0.45)) * (fwd && strafe ? Math.SQRT1_2 : 1);
    const dx = (fx * fwd - fz * strafe) * speed,
      dz = (fz * fwd + fx * strafe) * speed;
    const accel = grounded ? (moving ? 0.31 : 0.29) : moving ? 0.108 : 0.021;
    a.vx += (dx - a.vx) * accel;
    a.vz += (dz - a.vz) * accel;

    // Forward diagonals steer the chase camera. Backpedals and sidesteps don't.
    const travel = hypot(a.vx, a.vz);
    if (fwd > 0 && !turn && travel > 4) {
      const drift = angle(atan2(a.vx, -a.vz) - a.yaw);
      const rate = (grounded ? 3.6 : 2.4) * min(1, travel / 11.6);
      if (abs(drift) < 2.1) a.yaw = angle(a.yaw + drift * rate * dt);
    }
    const target = moving ? atan2(dx, -dz) + (fwd < 0 ? PI : 0) : a.yaw;
    a.face = angle(a.face + angle(target - a.face) * (moving ? 0.31 : 0.18));

    const tapped = down & 64;
    if (!grounded && tapped && a.vy < 0 && a.y < 1.75) a.buffer = 0.155;
    const pad = !!(grounded && moving && !a.padLock && !a.stun && onPad(a.x, a.z));
    if (grounded && (pad || tapped || a.buffer > 0)) {
      a.launched = pad;
      a.poot = !pad && a.juice > 0;
      if (a.poot) a.juice--;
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
        if (a.flip && a.spin >= 0.8) a.burst = max(a.burst, 0.42);
        a.flip = a.spin = 0;
        a.poot = a.launched = false;
      }
    }
    for (const b of this.beans)
      if (!b.wait && a.juice < 3 && a.y < 1.7 && (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < 1.32) {
        a.juice++;
        a.grabs++;
        b.wait = 330;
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
      if (victim >= 0) this.pop(victim, i);
    }
    if (this.field[at(a.x, a.z)] === i + 1) {
      if (a.trail) this.claim(i);
    } else
      disk(a.x, a.z, 0.5, (k) => {
        if (!this.trail[k] && this.field[k] !== i + 1) {
          this.trail[k] = i + 1;
          a.trail++;
        }
      });
  }
  claim(i) {
    const a = this.p[i],
      before = this.score[i];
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
    a.y = a.vx = a.vz = a.vy = a.flip = a.spin = a.burst = a.buffer = a.pace = 0;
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
      u(a.splat);
      u(+a.poot | (+a.launched << 1));
      u(a.loops);
      u(a.pops);
      u(a.popped);
      u(a.poppedBy);
      u(a.victim);
    });
    for (const b of this.beans) {
      f(b.x);
      f(b.z);
      u(b.wait);
    }
    for (const a of this.p) {
      f(a.face);
      f(a.pace);
      f(a.burst);
    }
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
