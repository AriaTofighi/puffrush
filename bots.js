const W = 144;
const H = 96;
const CELL = 0.375;
const X = 27;
const Z = 18;
const SAFE_X = 24;
const SAFE_Z = 15.5;
const WALL_X = 26;
const WALL_Z = 17;

const { abs, min, max, sin, cos, hypot, atan2, sqrt, floor, ceil, random, PI } = Math;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrapAngle = (a) => atan2(sin(a), cos(a));
const cellIdx = (x, z) =>
  min(H - 1, max(0, floor((z + Z) / CELL))) * W + min(W - 1, max(0, floor((x + X) / CELL)));

// Distinct personalities by seat index:
// 0, 3: Greedy / Opportunist — ambitious loops, loves orbs & beans
// 1:    Hunter               — aggressively hunts nearby rival trails & poot-dashes to cut
// 2:    Scrappy              — fast medium loops, grabs beans & orbs, rushes home when threatened
const PROFILES = [
  {
    name: 'greedy',
    minTrail: 75,
    maxTrail: 115,
    huntDist: 14,
    huntMaxTrail: 36,
    orbDist: 24,
    threatDist: 7.5,
    maxAwayTicks: 360,
    beanWeight: 2.5,
    rivalWeight: 2.0,
  },
  {
    name: 'hunter',
    minTrail: 55,
    maxTrail: 85,
    huntDist: 20,
    huntMaxTrail: 45,
    orbDist: 24,
    threatDist: 7.2,
    maxAwayTicks: 300,
    beanWeight: 1.3,
    rivalWeight: 1.5,
  },
  {
    name: 'scrappy',
    minTrail: 50,
    maxTrail: 75,
    huntDist: 13,
    huntMaxTrail: 32,
    orbDist: 18,
    threatDist: 9.0,
    maxAwayTicks: 225,
    beanWeight: 2.2,
    rivalWeight: 1.4,
  },
  {
    name: 'greedy',
    minTrail: 75,
    maxTrail: 115,
    huntDist: 14,
    huntMaxTrail: 36,
    orbDist: 24,
    threatDist: 7.5,
    maxAwayTicks: 360,
    beanWeight: 2.5,
    rivalWeight: 2.0,
  },
];

const arenaMemory = new WeakMap();

function rollTrailLen(p) {
  return p.minTrail + floor(random() * (p.maxTrail - p.minTrail + 1));
}

function createBotState(i) {
  const p = PROFILES[i & 3];
  return {
    round: -1,
    nextScanTick: -999,
    tx: 0,
    tz: 0,
    mode: 0, // 0=exitHome, 1=loop, 2=returnHome, 3=hunt, 4=orb
    targetTrailLen: rollTrailLen(p),
    homeX: 0,
    homeZ: 0,
    homeDist: 0,
    homeCx: 0,
    homeCz: 0,
    homeCount: 0,
    threatD2: -1,
    huntFound: false,
    huntX: 0,
    huntZ: 0,
    huntDist: Infinity,
    wpX0: 0,
    wpZ0: 0,
    wpX1: 0,
    wpZ1: 0,
    wpX2: 0,
    wpZ2: 0,
    wpCount: 0,
    wpIdx: 0,
    exitX: 0,
    exitZ: 0,
    hasExit: false,
    wasOut: false,
    awayTicks: 0,
    dashCd: 0,
    stuckTicks: 0,
    lastCheckX: 0,
    lastCheckZ: 0,
    lastCheckTick: -999,
    unstickTicks: 0,
    unstickX: 0,
    unstickZ: 0,
  };
}

function resetBotState(s, i, round) {
  const p = PROFILES[i & 3];
  s.round = round;
  s.nextScanTick = -999;
  s.mode = 0;
  s.targetTrailLen = rollTrailLen(p);
  s.threatD2 = -1;
  s.huntFound = false;
  s.wpCount = 0;
  s.wpIdx = 0;
  s.hasExit = false;
  s.wasOut = false;
  s.awayTicks = 0;
  s.dashCd = 0;
  s.stuckTicks = 0;
  s.lastCheckTick = -999;
  s.unstickTicks = 0;
}

function getBotState(arena, i) {
  let states = arenaMemory.get(arena);
  if (!states) {
    states = [createBotState(0), createBotState(1), createBotState(2), createBotState(3)];
    arenaMemory.set(arena, states);
  }
  const s = states[i];
  const round = arena.round || 0;
  if (s.round !== round) resetBotState(s, i, round);
  return s;
}

function scanHome(arena, i, s, stride) {
  const me = i + 1;
  const a = arena.p[i];
  const ax = a.x;
  const az = a.z;
  const field = arena.field;
  let bestD2 = Infinity;
  let nearX = 0;
  let nearZ = 0;
  let sumX = 0;
  let sumZ = 0;
  let count = 0;

  for (let gz = 0; gz < H; gz += stride) {
    const row = gz * W;
    const cz = (gz + 0.5) * CELL - Z;
    const dz = cz - az;
    const dz2 = dz * dz;
    for (let gx = 0; gx < W; gx += stride) {
      if (field[row + gx] !== me) continue;
      const cx = (gx + 0.5) * CELL - X;
      sumX += cx;
      sumZ += cz;
      count++;
      const dx = cx - ax;
      const d2 = dx * dx + dz2;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearX = cx;
        nearZ = cz;
      }
    }
  }

  if (count === 0) {
    if (stride > 1) {
      scanHome(arena, i, s, 1);
      return;
    }
    s.homeX = 0;
    s.homeZ = 0;
    s.homeDist = hypot(ax, az);
    s.homeCx = 0;
    s.homeCz = 0;
    s.homeCount = 0;
    return;
  }

  s.homeX = nearX;
  s.homeZ = nearZ;
  s.homeDist = sqrt(bestD2);
  s.homeCx = sumX / count;
  s.homeCz = sumZ / count;
  s.homeCount = count;
}

function scanTrailThreat(arena, i, threatDist) {
  const me = i + 1;
  const trail = arena.trail;
  const active = ((arena.humans || 0) | (arena.bots || 0)) & 15;
  const r2 = threatDist * threatDist;
  const radCells = ceil(threatDist / CELL);
  let minD2 = Infinity;

  for (let r = 0; r < 4; r++) {
    if (r === i || !(active & (1 << r))) continue;
    const foe = arena.p[r];
    if (!foe || foe.y < -10 || foe.stun > 0.25) continue;
    const rx = foe.x;
    const rz = foe.z;
    const cgx = floor((rx + X) / CELL);
    const cgz = floor((rz + Z) / CELL);
    const gx0 = max(0, cgx - radCells);
    const gx1 = min(W - 1, cgx + radCells);
    const gz0 = max(0, cgz - radCells);
    const gz1 = min(H - 1, cgz + radCells);

    for (let gz = gz0; gz <= gz1; gz += 2) {
      const row = gz * W;
      const cz = (gz + 0.5) * CELL - Z;
      const dz = cz - rz;
      const dz2 = dz * dz;
      if (dz2 >= r2) continue;
      for (let gx = gx0; gx <= gx1; gx += 2) {
        if (trail[row + gx] !== me) continue;
        const dx = (gx + 0.5) * CELL - X - rx;
        const d2 = dx * dx + dz2;
        if (d2 < minD2) {
          minD2 = d2;
          if (d2 < 16) return d2;
        }
      }
    }
  }
  return minD2 < r2 ? minD2 : -1;
}

function scanRivalTrail(arena, i, s, huntDist) {
  const me = i + 1;
  const active = ((arena.humans || 0) | (arena.bots || 0)) & 15;
  let anyRivalTrail = false;
  for (let r = 0; r < 4; r++) {
    if (r !== i && (active & (1 << r)) && arena.p[r] && arena.p[r].trail > 0) {
      anyRivalTrail = true;
      break;
    }
  }
  if (!anyRivalTrail) {
    s.huntFound = false;
    s.huntDist = Infinity;
    return;
  }

  const a = arena.p[i];
  const ax = a.x;
  const az = a.z;
  const trail = arena.trail;
  const maxD2 = huntDist * huntDist;
  const radCells = ceil(huntDist / CELL);
  const cgx = floor((ax + X) / CELL);
  const cgz = floor((az + Z) / CELL);
  const gx0 = max(0, cgx - radCells);
  const gx1 = min(W - 1, cgx + radCells);
  const gz0 = max(0, cgz - radCells);
  const gz1 = min(H - 1, cgz + radCells);

  let bestD2 = maxD2;
  let bestX = 0;
  let bestZ = 0;
  let found = false;

  for (let gz = gz0; gz <= gz1; gz += 2) {
    const row = gz * W;
    const cz = (gz + 0.5) * CELL - Z;
    const dz = cz - az;
    const dz2 = dz * dz;
    if (dz2 >= bestD2) continue;
    for (let gx = gx0; gx <= gx1; gx += 2) {
      const t = trail[row + gx];
      if (t === 0 || t === me) continue;
      const cx = (gx + 0.5) * CELL - X;
      const dx = cx - ax;
      const d2 = dx * dx + dz2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestX = cx;
        bestZ = cz;
        found = true;
      }
    }
  }

  s.huntFound = found;
  if (found) {
    s.huntX = bestX;
    s.huntZ = bestZ;
    s.huntDist = sqrt(bestD2);
  } else {
    s.huntDist = Infinity;
  }
}

function pickHomeExit(arena, i, s, p) {
  const a = arena.p[i];
  const me = i + 1;
  const field = arena.field;
  const beans = arena.beans;
  const active = ((arena.humans || 0) | (arena.bots || 0)) & 15;
  const needJuice = a.juice < 3;
  const fx = sin(a.yaw);
  const fz = -cos(a.yaw);

  let bestScore = -1e9;
  let bestX = clamp(-a.x * 0.25, -SAFE_X, SAFE_X);
  let bestZ = clamp(-a.z * 0.25, -SAFE_Z, SAFE_Z);
  const jitter = (random() - 0.5) * 0.45;

  for (let k = 0; k < 8; k++) {
    const ang = (k * PI) / 4 + jitter;
    const dx = sin(ang);
    const dz = -cos(ang);
    let score = (dx * fx + dz * fz) * 0.65 + random() * 0.35;

    // Sample 3m, 6m, 9.5m ahead to prefer non-owned / rival land inside safe bounds
    let exitDist = 5.5;
    for (let step = 1; step <= 3; step++) {
      const dist = step * 3.1;
      const px = a.x + dx * dist;
      const pz = a.z + dz * dist;
      if (abs(px) > SAFE_X || abs(pz) > SAFE_Z) {
        score -= 5.5;
        continue;
      }
      const owner = field[cellIdx(px, pz)];
      if (owner === me) {
        score -= step === 1 ? 0.6 : 1.1;
        exitDist = max(exitDist, dist + 2.5);
      } else if (owner === 0) {
        score += 1.4;
      } else {
        score += p.rivalWeight;
      }
    }

    // Prefer heading toward available beans when juice < 3
    if (needJuice && beans) {
      const tx = a.x + dx * 6.5;
      const tz = a.z + dz * 6.5;
      for (let b = 0; b < beans.length; b++) {
        const bean = beans[b];
        if (bean.wait) continue;
        const d2 = (bean.x - tx) ** 2 + (bean.z - tz) ** 2;
        if (d2 < 25) score += p.beanWeight * (1 - d2 / 25);
      }
    }

    // Avoid exiting directly into a close rival
    const px5 = a.x + dx * 5;
    const pz5 = a.z + dz * 5;
    for (let r = 0; r < 4; r++) {
      if (r === i || !(active & (1 << r))) continue;
      const foe = arena.p[r];
      if (!foe || foe.y < -10 || foe.stun > 0.3) continue;
      const d2 = (foe.x - px5) ** 2 + (foe.z - pz5) ** 2;
      if (d2 < 36) score -= 2.4 * (1 - d2 / 36);
    }

    if (score > bestScore) {
      bestScore = score;
      bestX = clamp(a.x + dx * exitDist, -SAFE_X, SAFE_X);
      bestZ = clamp(a.z + dz * exitDist, -SAFE_Z, SAFE_Z);
    }
  }

  s.exitX = bestX;
  s.exitZ = bestZ;
  s.hasExit = true;
}

function buildLoopWaypoints(arena, i, s, p) {
  const a = arena.p[i];
  const me = i + 1;
  const field = arena.field;
  const beans = arena.beans;
  const active = ((arena.humans || 0) | (arena.bots || 0)) & 15;

  // Outward normal: blend direction away from home centroid with current heading
  let nx = sin(a.yaw);
  let nz = -cos(a.yaw);
  if (s.homeCount > 0) {
    const ox = a.x - s.homeCx;
    const oz = a.z - s.homeCz;
    const olen = hypot(ox, oz);
    if (olen > 0.75) {
      nx = nx * 0.55 + (ox / olen) * 0.45;
      nz = nz * 0.55 + (oz / olen) * 0.45;
    }
  }
  // Nudge outward normal inward if close to arena walls
  if (a.x > SAFE_X - 4 && nx > 0) nx -= (a.x - (SAFE_X - 4)) * 0.35;
  else if (a.x < -SAFE_X + 4 && nx < 0) nx += (-SAFE_X + 4 - a.x) * 0.35;
  if (a.z > SAFE_Z - 3.5 && nz > 0) nz -= (a.z - (SAFE_Z - 3.5)) * 0.35;
  else if (a.z < -SAFE_Z + 3.5 && nz < 0) nz += (-SAFE_Z + 3.5 - a.z) * 0.35;

  const nlen = hypot(nx, nz);
  if (nlen > 0.01) {
    nx /= nlen;
    nz /= nlen;
  } else {
    nx = -a.x / max(1, hypot(a.x, a.z));
    nz = -a.z / max(1, hypot(a.x, a.z));
  }

  // Convert trail cell budget into real-world metres (~7.1 cells per metre of travel)
  const remainingCells = max(24, s.targetTrailLen - a.trail);
  const pathMeters = remainingCells / 7.2;
  const outDist = clamp(pathMeters * 0.34, 2.5, 6.2);
  const sideDist = clamp(pathMeters * 0.45, 3.2, 7.8);

  let bestScore = -1e9;
  let bx0 = 0;
  let bz0 = 0;
  let bx1 = 0;
  let bz1 = 0;
  let bx2 = 0;
  let bz2 = 0;

  for (let side = -1; side <= 1; side += 2) {
    const tx = -nz * side;
    const tz = nx * side;

    const rx0 = a.x + nx * (outDist * 0.85) + tx * (sideDist * 0.25);
    const rz0 = a.z + nz * (outDist * 0.85) + tz * (sideDist * 0.25);
    const rx1 = a.x + nx * (outDist * 0.95) + tx * (sideDist * 0.95);
    const rz1 = a.z + nz * (outDist * 0.95) + tz * (sideDist * 0.95);
    const rx2 = a.x + nx * (outDist * 0.2) + tx * (sideDist * 1.12);
    const rz2 = a.z + nz * (outDist * 0.2) + tz * (sideDist * 1.12);

    const cx0 = clamp(rx0, -SAFE_X, SAFE_X);
    const cz0 = clamp(rz0, -SAFE_Z, SAFE_Z);
    const cx1 = clamp(rx1, -SAFE_X, SAFE_X);
    const cz1 = clamp(rz1, -SAFE_Z, SAFE_Z);
    const cx2 = clamp(rx2, -SAFE_X, SAFE_X);
    const cz2 = clamp(rz2, -SAFE_Z, SAFE_Z);

    // Penalize wall clipping so loops curve cleanly into open court
    const clipPenalty =
      (abs(rx0 - cx0) + abs(rz0 - cz0) + abs(rx1 - cx1) + abs(rz1 - cz1) + abs(rx2 - cx2) + abs(rz2 - cz2)) * 1.6;
    let score = -clipPenalty + random() * 0.4;

    // Score territory value at the 3 arc points
    const o0 = field[cellIdx(cx0, cz0)];
    const o1 = field[cellIdx(cx1, cz1)];
    const o2 = field[cellIdx(cx2, cz2)];
    score += o0 === me ? -1.2 : o0 === 0 ? 1.2 : p.rivalWeight;
    score += o1 === me ? -1.4 : o1 === 0 ? 1.5 : p.rivalWeight * 1.2;
    score += o2 === me ? -0.4 : o2 === 0 ? 1.0 : p.rivalWeight;

    // Bonus for nearby available beans along the arc when juice < 3
    if (a.juice < 3 && beans) {
      for (let b = 0; b < beans.length; b++) {
        const bean = beans[b];
        if (bean.wait) continue;
        const d0 = (bean.x - cx0) ** 2 + (bean.z - cz0) ** 2;
        const d1 = (bean.x - cx1) ** 2 + (bean.z - cz1) ** 2;
        const md = d0 < d1 ? d0 : d1;
        if (md < 16) score += p.beanWeight * (1 - md / 16);
      }
    }

    // Penalty for rivals lurking near the arc
    for (let r = 0; r < 4; r++) {
      if (r === i || !(active & (1 << r))) continue;
      const foe = arena.p[r];
      if (!foe || foe.y < -10 || foe.stun > 0.3) continue;
      const d1 = (foe.x - cx1) ** 2 + (foe.z - cz1) ** 2;
      if (d1 < 49) score -= 2.5 * (1 - d1 / 49);
    }

    if (score > bestScore) {
      bestScore = score;
      bx0 = cx0;
      bz0 = cz0;
      bx1 = cx1;
      bz1 = cz1;
      bx2 = cx2;
      bz2 = cz2;
    }
  }

  // Gently magnetize wp0 or wp1 onto an adjacent available bean when juice < 3
  if (a.juice < 3 && beans) {
    let bestB0 = 10.24; // 3.2m^2
    let bestB1 = 10.24;
    let mx0 = bx0;
    let mz0 = bz0;
    let mx1 = bx1;
    let mz1 = bz1;
    for (let b = 0; b < beans.length; b++) {
      const bean = beans[b];
      if (bean.wait || abs(bean.x) > SAFE_X || abs(bean.z) > SAFE_Z) continue;
      const d0 = (bean.x - bx0) ** 2 + (bean.z - bz0) ** 2;
      if (d0 < bestB0) {
        bestB0 = d0;
        mx0 = bean.x;
        mz0 = bean.z;
      }
      const d1 = (bean.x - bx1) ** 2 + (bean.z - bz1) ** 2;
      if (d1 < bestB1) {
        bestB1 = d1;
        mx1 = bean.x;
        mz1 = bean.z;
      }
    }
    bx0 = mx0;
    bz0 = mz0;
    bx1 = mx1;
    bz1 = mz1;
  }

  s.wpX0 = bx0;
  s.wpZ0 = bz0;
  s.wpX1 = bx1;
  s.wpZ1 = bz1;
  s.wpX2 = bx2;
  s.wpZ2 = bz2;
  s.wpCount = 3;
  s.wpIdx = 0;
}

export function thinkBot(arena, i) {
  const a = arena.p && arena.p[i];
  if (!a || arena.tick < 0) return;

  const s = getBotState(arena, i);
  if (s.dashCd > 0) s.dashCd--;

  // 1. Stunned: release controls and reset active loop state
  if (a.stun > 0) {
    s.wpCount = 0;
    s.wpIdx = 0;
    s.hasExit = false;
    s.wasOut = false;
    s.awayTicks = 0;
    s.stuckTicks = 0;
    s.unstickTicks = 0;
    arena.input(i, 0);
    return;
  }

  const p = PROFILES[i & 3];
  const tick = arena.tick;
  const onHome = arena.field[cellIdx(a.x, a.z)] === i + 1;

  if (a.trail > 0) {
    s.wasOut = true;
    s.awayTicks++;
  } else {
    if (s.wasOut) {
      // Just banked a loop — roll a fresh loop target and clear waypoints
      s.wasOut = false;
      s.awayTicks = 0;
      s.wpCount = 0;
      s.wpIdx = 0;
      s.hasExit = false;
      s.targetTrailLen = rollTrailLen(p);
      s.nextScanTick = tick;
    } else if (onHome) {
      s.awayTicks = 0;
    }
  }

  // Anti-stuck watchdog (checks movement progress every 18 ticks)
  if (s.unstickTicks > 0) {
    s.unstickTicks--;
  } else if (tick - s.lastCheckTick >= 18) {
    const moved = hypot(a.x - s.lastCheckX, a.z - s.lastCheckZ);
    if (s.lastCheckTick >= 0 && moved < 1.3 && a.y <= 0) {
      s.stuckTicks += 18;
      if (s.stuckTicks >= 36) {
        s.stuckTicks = 0;
        s.unstickTicks = 28;
        s.wpCount = 0;
        s.hasExit = false;
        s.unstickX = clamp((random() - 0.5) * 14, -SAFE_X, SAFE_X);
        s.unstickZ = clamp((random() - 0.5) * 10, -SAFE_Z, SAFE_Z);
      }
    } else {
      s.stuckTicks = 0;
    }
    s.lastCheckX = a.x;
    s.lastCheckZ = a.z;
    s.lastCheckTick = tick;
  }

  // 2. Throttled grid scans (every 6 ticks, staggered by seat)
  const needScan = tick >= s.nextScanTick;
  const effThreatDist = a.power === 1 && a.powerTime > 0.5 ? p.threatDist * 0.6 : p.threatDist;
  if (needScan) {
    s.nextScanTick = tick + 6 + (s.nextScanTick < 0 ? i : 0);
    scanHome(arena, i, s, 3);
    s.threatD2 = a.trail > 0 ? scanTrailThreat(arena, i, effThreatDist) : -1;
    if (a.trail < p.huntMaxTrail) {
      scanRivalTrail(arena, i, s, p.huntDist);
    } else {
      s.huntFound = false;
      s.huntDist = Infinity;
    }
  } else {
    // Keep cached distance to home roughly fresh between scans
    s.homeDist = hypot(s.homeX - a.x, s.homeZ - a.z);
  }

  // Check special power-up orb availability
  const orb = arena.orb;
  const orbActive = !!(orb && orb.kind > 0 && orb.wait === 0);
  const orbDist = orbActive ? hypot(orb.x - a.x, orb.z - a.z) : Infinity;

  // Determine return-home urgency
  const threatened = a.trail > 0 && s.threatD2 >= 0;
  const endRush = a.trail > 0 && tick > 5180;
  const loopDone = a.trail > 0 && s.wpCount > 0 && s.wpIdx >= s.wpCount;
  const effTrailLimit = a.power === 2 ? s.targetTrailLen * 1.45 : s.targetTrailLen;
  const mustReturn =
    a.trail > 0 &&
    (threatened || a.trail >= effTrailLimit || endRush || s.awayTicks > p.maxAwayTicks || loopDone);

  let tx = s.tx;
  let tz = s.tz;
  let wantDash = false;
  let dashAlign = 0.4;

  const canContestOrb = orbActive && ((a.trail < 55 && orbDist <= p.orbDist) || (s.mode === 4 && orbDist < 7));
  const preferOrbOverHunt =
    canContestOrb &&
    (p.name === 'greedy'
      ? !s.huntFound || s.huntDist > 5.5
      : p.name === 'scrappy'
        ? !s.huntFound || orbDist + 2 < s.huntDist
        : !s.huntFound || (orbDist < 6 && s.huntDist > 7));

  if (s.unstickTicks > 0 && !mustReturn) {
    tx = s.unstickX;
    tz = s.unstickZ;
  } else if (mustReturn) {
    // 3. Return Home / Survival
    if (s.homeCount === 0) scanHome(arena, i, s, 3);
    s.mode = 2;
    tx = clamp(s.homeX, -WALL_X, WALL_X);
    tz = clamp(s.homeZ, -WALL_Z, WALL_Z);
    const homeDist = hypot(tx - a.x, tz - a.z);
    if ((threatened || (endRush && tick > 5260)) && homeDist > 2.2) {
      wantDash = true;
      dashAlign = 0.45;
    }
  } else if (preferOrbOverHunt) {
    // 5. Contest Special Power-Up Orb (prioritized by Greedy, or when closer/clear)
    s.mode = 4;
    tx = clamp(orb.x, -WALL_X, WALL_X);
    tz = clamp(orb.z, -WALL_Z, WALL_Z);
    if (orbDist >= 4 && orbDist <= 11 && (a.juice > 0 || a.power === 3)) {
      wantDash = true;
      dashAlign = 0.35;
    }
  } else if (a.trail < p.huntMaxTrail && s.huntFound) {
    // 4. Hunt Rival Trail
    s.mode = 3;
    tx = clamp(s.huntX, -WALL_X, WALL_X);
    tz = clamp(s.huntZ, -WALL_Z, WALL_Z);
    const dist = hypot(tx - a.x, tz - a.z);
    if (dist >= 3 && dist <= 9) {
      wantDash = true;
      dashAlign = 0.35;
    }
  } else if (canContestOrb) {
    // 5. Contest Special Power-Up Orb
    s.mode = 4;
    tx = clamp(orb.x, -WALL_X, WALL_X);
    tz = clamp(orb.z, -WALL_Z, WALL_Z);
    if (orbDist >= 4 && orbDist <= 11 && (a.juice > 0 || a.power === 3)) {
      wantDash = true;
      dashAlign = 0.35;
    }
  } else if (a.trail === 0 && onHome) {
    // 6a. Leave home smoothly toward rival land / neutral area / beans
    s.mode = 0;
    if (!s.hasExit || hypot(s.exitX - a.x, s.exitZ - a.z) < 2.0) {
      pickHomeExit(arena, i, s, p);
    }
    tx = s.exitX;
    tz = s.exitZ;
  } else {
    // 6b. Carve multi-waypoint curved loop around territory edge
    s.mode = 1;
    if (s.wpCount === 0) {
      buildLoopWaypoints(arena, i, s, p);
    }
    // Advance waypoints when reached (skipping collapsed ones)
    while (s.wpIdx < s.wpCount) {
      const wx = s.wpIdx === 0 ? s.wpX0 : s.wpIdx === 1 ? s.wpX1 : s.wpX2;
      const wz = s.wpIdx === 0 ? s.wpZ0 : s.wpIdx === 1 ? s.wpZ1 : s.wpZ2;
      if (hypot(wx - a.x, wz - a.z) < 2.15) {
        s.wpIdx++;
      } else {
        tx = wx;
        tz = wz;
        break;
      }
    }
    if (s.wpIdx >= s.wpCount) {
      s.mode = 2;
      tx = clamp(s.homeX, -WALL_X, WALL_X);
      tz = clamp(s.homeZ, -WALL_Z, WALL_Z);
    }
  }

  s.tx = tx;
  s.tz = tz;

  // 7. Smooth steering & forward motion (+ single-tick Space pulse when dashing)
  const desired = atan2(tx - a.x, a.z - tz);
  const diff = wrapAngle(desired - a.yaw);
  arena.steer(i, clamp(diff, -0.14, 0.14));

  let keys = 1;
  if (wantDash && a.y <= 0 && s.dashCd <= 0 && abs(diff) < dashAlign && (a.juice > 0 || a.power === 3)) {
    keys |= 64;
    s.dashCd = 28;
  }

  arena.input(i, keys);
}
