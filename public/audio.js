// Puff Rush sound design: every sound is synthesised live with Web Audio.
// No samples, no network. Public API: unlock(), toggle(), fx(event, opts?)
// plus optional volume(v), isOn() and render(event, opts) for offline tests.
//
// Events: jump flip bean land stun claim bell go win
// Optional: warn (trail in danger), sprint, launch, chain, power, shield, bump, rush
// opts (all optional): {n} intensity/combo step, {gain} 0..1 extra scale
// (e.g. distance falloff), {pan} -1..1.

let ctx,
  bus,
  on = true,
  level = 0.8,
  noise,
  voices = 0;
const MAX_VOICES = 28,
  last = {},
  gap = {
    jump: 0.045,
    bean: 0.03,
    land: 0.06,
    flip: 0.08,
    sprint: 0.15,
    warn: 0.1,
    claim: 0.05,
    chain: 0.05,
    power: 0.08,
    shield: 0.12,
    bump: 0.07,
    rush: 0.5,
  };
let beanStep = 0,
  beanAt = -9;

export function unlock() {
  if (!ctx && (window.AudioContext || window.webkitAudioContext)) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    bus = master(ctx, ctx.destination);
  }
  if (ctx && on && ctx.state === 'suspended') ctx.resume();
}

export function toggle() {
  on = !on;
  if (ctx) {
    const g = bus.gain,
      t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(on ? level : 0, t + 0.04);
    // Suspend when muted so the audio thread idles.
    if (on) ctx.resume();
    else setTimeout(() => !on && ctx.suspend(), 80);
  }
  return on;
}

export function isOn() {
  return on;
}

export function volume(v) {
  if (typeof v === 'number') {
    level = Math.min(1, Math.max(0, v));
    if (ctx && on) bus.gain.setTargetAtTime(level, ctx.currentTime, 0.02);
  }
  return level;
}

export function fx(event, opts = {}) {
  if (!ctx || !on || ctx.state === 'closed') return;
  const play = SOUNDS[event];
  if (!play) return;
  const t = ctx.currentTime;
  if (t - (last[event] ?? -9) < (gap[event] ?? 0.03)) return; // drop rapid repeats
  if (voices >= MAX_VOICES) return; // hard voice cap
  last[event] = t;
  if (event === 'bean') {
    beanStep = t - beanAt < 1.1 ? beanStep + 1 : 0;
    beanAt = t;
  }
  play(voice(ctx, bus, opts), t + 0.005, opts);
}

// Offline render for testing: returns a Promise<AudioBuffer>.
export function render(event, opts = {}, seconds = 1.6) {
  const O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const c = new O(2, Math.ceil(44100 * seconds), 44100);
  const out = master(c, c.destination);
  out.gain.value = level;
  const keep = beanStep;
  if (event === 'bean') beanStep = opts.n ?? 0;
  SOUNDS[event]?.(voice(c, out, opts), 0, opts);
  beanStep = keep;
  return c.startRendering();
}

// ---------- plumbing ----------

function master(c, dest) {
  const g = c.createGain();
  g.gain.value = on ? level : 0;
  const lim = c.createDynamicsCompressor(); // gentle bus limiter
  lim.threshold.value = -14;
  lim.knee.value = 6;
  lim.ratio.value = 12;
  lim.attack.value = 0.002;
  lim.release.value = 0.12;
  g.connect(lim).connect(dest);
  return g;
}

function noiseBuf(c) {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  const b = c.createBuffer(1, c.sampleRate, c.sampleRate),
    d = b.getChannelData(0);
  let seed = 22222;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = seed / 1073741823.5 - 1;
  }
  return (noise = b);
}

// A voice is a per-call output node with gain/pan; helpers schedule into it.
function voice(c, out, o) {
  const g = c.createGain();
  g.gain.value = Math.min(1, Math.max(0, o.gain ?? 1));
  let dest = g;
  if (o.pan && c.createStereoPanner) {
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, o.pan));
    g.connect(p);
    dest = p;
  }
  dest.connect(out);
  const v = { c, out: g, end: 0, live: 0 };
  const done = () => {
    if (--v.live === 0) {
      g.disconnect();
      dest !== g && dest.disconnect();
      if (c === ctx) voices--;
    }
  };
  v.track = (src) => {
    if (v.live++ === 0 && c === ctx) voices++;
    src.onended = () => {
      src.disconnect();
      done();
    };
  };
  return v;
}

const R = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];

// Envelope gain node: quick attack, exponential decay.
function env(v, t, peak, att, len, to) {
  const g = v.c.createGain(),
    p = g.gain;
  p.setValueAtTime(0.0001, t);
  p.exponentialRampToValueAtTime(peak, t + att);
  p.exponentialRampToValueAtTime(0.0001, t + len);
  g.connect(to || v.out);
  return g;
}

// Pitched tone with a list of [time, freq] glide points (exponential).
function tone(
  v,
  t,
  { type = 'sine', f = [[0, 440]], peak = 0.1, att = 0.006, len = 0.2, to, detune = 0 },
) {
  const o = v.c.createOscillator();
  o.type = type;
  o.detune.value = detune;
  o.frequency.setValueAtTime(f[0][1], t);
  for (const [dt, hz] of f.slice(1)) o.frequency.exponentialRampToValueAtTime(hz, t + dt);
  o.connect(env(v, t, peak, att, len, to));
  v.track(o);
  o.start(t);
  o.stop(t + len + 0.03);
  return o;
}

// Filtered noise burst with a filter sweep of [time, freq] points.
function hiss(
  v,
  t,
  { kind = 'bandpass', f = [[0, 1000]], q = 1, peak = 0.1, att = 0.01, len = 0.2, to },
) {
  const s = v.c.createBufferSource();
  s.buffer = noiseBuf(v.c);
  s.loop = true;
  const flt = v.c.createBiquadFilter();
  flt.type = kind;
  flt.Q.value = q;
  flt.frequency.setValueAtTime(f[0][1], t);
  for (const [dt, hz] of f.slice(1)) flt.frequency.exponentialRampToValueAtTime(hz, t + dt);
  s.connect(flt).connect(env(v, t, peak, att, len, to));
  v.track(s);
  s.start(t, Math.random() * 0.8);
  s.stop(t + len + 0.03);
}

// Amplitude flutter (for raspberries/wobbles): returns a node to feed into.
function flutter(v, t, len, rate, depth, to) {
  const vca = v.c.createGain();
  vca.gain.value = 1 - depth;
  const lfo = v.c.createOscillator(),
    amt = v.c.createGain();
  lfo.type = 'triangle';
  lfo.frequency.setValueAtTime(rate[0], t);
  lfo.frequency.linearRampToValueAtTime(rate[1], t + len);
  amt.gain.value = depth;
  lfo.connect(amt).connect(vca.gain);
  vca.connect(to || v.out);
  v.track(lfo);
  lfo.start(t);
  lfo.stop(t + len + 0.03);
  return vca;
}

// ---------- the sounds ----------

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const hz = (root, semis) => root * 2 ** (semis / 12);

const SOUNDS = {
  // Soft, silly raspberry: buzzy lips through a warm lowpass with a flutter.
  jump(v, t) {
    const len = R(0.16, 0.24),
      base = R(88, 128);
    const shape = pick([
      [
        [0, 1],
        [0.6, 1.5],
        [1, 1.9],
      ], // pbbbt! rising
      [
        [0, 1.3],
        [0.5, 1.7],
        [1, 1.1],
      ], // up-and-over
      [
        [0, 1.6],
        [0.35, 1.2],
        [1, 1.45],
      ], // squelch-bounce
      [
        [0, 1.1],
        [0.3, 1.6],
        [0.7, 1.25],
        [1, 1.7],
      ], // wobble
    ]).map(([p, m]) => [p * len, base * m]);
    const lp = v.c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 3.2;
    lp.frequency.setValueAtTime(R(500, 650), t);
    lp.frequency.exponentialRampToValueAtTime(R(1100, 1500), t + len * 0.45);
    lp.frequency.exponentialRampToValueAtTime(420, t + len);
    const lips = flutter(v, t, len, [R(26, 34), R(36, 48)], 0.55, lp);
    lp.connect(v.out);
    tone(v, t, { type: 'sawtooth', f: shape, peak: 0.16, att: 0.018, len, to: lips });
    tone(v, t, {
      type: 'square',
      f: shape.map(([d, f]) => [d, f * 1.005]),
      peak: 0.05,
      att: 0.02,
      len: len * 0.9,
      to: lips,
    });
    hiss(v, t, {
      kind: 'bandpass',
      f: [
        [0, 900],
        [len, 1800],
      ],
      q: 0.8,
      peak: 0.035,
      att: 0.015,
      len: len * 0.7,
      to: lips,
    });
    // tiny springy "boing" underneath so it reads as a hop
    tone(v, t + 0.01, {
      f: [
        [0, base * 2.4],
        [0.12, base * 5],
      ],
      peak: 0.05,
      att: 0.01,
      len: 0.14,
    });
  },

  // Quick airy whoosh: swept bandpass noise, slight pan swing.
  flip(v, t) {
    const dir = Math.random() < 0.5 ? -1 : 1;
    let to;
    if (v.c.createStereoPanner) {
      const p = v.c.createStereoPanner();
      p.pan.setValueAtTime(-0.35 * dir, t);
      p.pan.linearRampToValueAtTime(0.35 * dir, t + 0.22);
      p.connect(v.out);
      to = p;
    }
    hiss(v, t, {
      f: [
        [0, 450],
        [0.09, R(2400, 3000)],
        [0.24, 700],
      ],
      q: 1.4,
      peak: 0.24,
      att: 0.05,
      len: 0.26,
      to,
    });
    hiss(v, t + 0.02, {
      kind: 'highpass',
      f: [
        [0, 3000],
        [0.2, 6000],
      ],
      q: 0.5,
      peak: 0.03,
      att: 0.06,
      len: 0.2,
      to,
    });
  },

  // Satisfying musical pickup: stepping up a pentatonic scale on streaks.
  bean(v, t) {
    const step = PENTA[Math.min(beanStep, PENTA.length - 1)],
      root = 784; // G5
    const a = hz(root, step),
      b = hz(root, step + 7);
    tone(v, t, {
      type: 'triangle',
      f: [
        [0, a * 0.94],
        [0.02, a],
      ],
      peak: 0.1,
      att: 0.004,
      len: 0.16,
    });
    tone(v, t + 0.055, { f: [[0, b]], peak: 0.085, att: 0.004, len: 0.3 });
    tone(v, t + 0.055, { f: [[0, b * 2]], peak: 0.02, att: 0.003, len: 0.12 }); // sparkle
    tone(v, t, { f: [[0, a / 2]], peak: 0.03, att: 0.004, len: 0.08 }); // body
  },

  // Rubbery splat: thump + wet splat + rubbery wobble. n=2 flip, n=3 perfect.
  land(v, t, o) {
    const n = o.n ?? 1,
      k = n >= 3 ? 1.25 : n >= 2 ? 1.12 : 1;
    tone(v, t, {
      f: [
        [0, 210],
        [0.11, 52],
      ],
      peak: 0.24 * k,
      att: 0.004,
      len: 0.16,
    });
    hiss(v, t, {
      kind: 'lowpass',
      f: [
        [0, 2600],
        [0.13, 260],
      ],
      q: 2.5,
      peak: 0.12 * k,
      att: 0.003,
      len: 0.15,
    });
    const wob = flutter(v, t + 0.02, 0.22, [17, 9], 0.7);
    tone(v, t + 0.02, {
      type: 'triangle',
      f: [
        [0, R(150, 175)],
        [0.08, 118],
        [0.22, 92],
      ],
      peak: 0.09,
      att: 0.01,
      len: 0.22,
      to: wob,
    });
    if (n >= 2)
      tone(v, t + 0.07, {
        type: 'triangle',
        f: [[0, n >= 3 ? 1175 : 988]],
        peak: 0.04,
        att: 0.004,
        len: 0.18,
      });
    if (n >= 3)
      tone(v, t + 0.13, { type: 'triangle', f: [[0, 1568]], peak: 0.035, att: 0.004, len: 0.24 });
  },

  // Dizzy: wobbling descending "wheee-ooo" with little tweets.
  stun(v, t) {
    const wob = flutter(v, t, 0.45, [9, 6], 0.45);
    tone(v, t, {
      type: 'triangle',
      f: [
        [0, 620],
        [0.18, 380],
        [0.45, 150],
      ],
      peak: 0.08,
      att: 0.01,
      len: 0.45,
      to: wob,
    });
    for (let i = 0; i < 3; i++)
      tone(v, t + 0.12 + i * 0.1, {
        f: [
          [0, 2100 - i * 160],
          [0.04, 2500 - i * 160],
        ],
        peak: 0.022,
        att: 0.003,
        len: 0.06,
      });
  },

  // Trail warning: two-tone chirp plus fizz.
  warn(v, t) {
    const s = v.c.createBiquadFilter();
    s.type = 'lowpass';
    s.frequency.value = 2400;
    s.connect(v.out);
    for (let i = 0; i < 2; i++) {
      tone(v, t + i * 0.11, {
        type: 'square',
        f: [[0, i ? 659 : 880]],
        peak: 0.045,
        att: 0.004,
        len: 0.085,
        to: s,
      });
    }
    hiss(v, t, {
      kind: 'highpass',
      f: [
        [0, 4500],
        [0.3, 7000],
      ],
      q: 0.7,
      peak: 0.025,
      att: 0.02,
      len: 0.32,
    });
  },

  // Loop claim: cork pop + round boom + debris fizz. Distinct from landing.
  claim(v, t, o) {
    const tick = o.warn !== false; // short lead-in tick so it reads before the boom
    const t0 = tick ? t + 0.07 : t;
    if (tick) tone(v, t, { type: 'square', f: [[0, 1320]], peak: 0.03, att: 0.002, len: 0.045 });
    tone(v, t0, {
      f: [
        [0, 1500],
        [0.05, 340],
      ],
      peak: 0.11,
      att: 0.002,
      len: 0.07,
    }); // pop!
    tone(v, t0 + 0.01, {
      f: [
        [0, 150],
        [0.35, 38],
      ],
      peak: 0.17,
      att: 0.006,
      len: 0.42,
    }); // boom
    hiss(v, t0, {
      kind: 'lowpass',
      f: [
        [0, 5000],
        [0.08, 1400],
        [0.45, 180],
      ],
      q: 0.7,
      peak: 0.11,
      att: 0.003,
      len: 0.48,
    });
    hiss(v, t0 + 0.05, {
      kind: 'bandpass',
      f: [
        [0, 2500],
        [0.3, 900],
      ],
      q: 3,
      peak: 0.04,
      att: 0.02,
      len: 0.32,
    }); // fizz
  },

  bell(v, t) {
    tone(v, t, { type: 'triangle', f: [[0, 587]], peak: 0.16, att: 0.004, len: 0.22 });
    tone(v, t, { f: [[0, 1174]], peak: 0.03, att: 0.003, len: 0.12 });
  },

  go(v, t) {
    for (const [i, f] of [784, 988, 1175].entries())
      tone(v, t + i * 0.012, { type: 'triangle', f: [[0, f]], peak: 0.08, att: 0.006, len: 0.45 });
    hiss(v, t, {
      f: [
        [0, 800],
        [0.3, 3500],
      ],
      q: 1,
      peak: 0.05,
      att: 0.08,
      len: 0.32,
    });
  },

  win(v, t) {
    [392, 494, 587, 784, 988].forEach((f, i) => {
      tone(v, t + i * 0.115, { type: 'triangle', f: [[0, f]], peak: 0.11, att: 0.006, len: 0.5 });
      tone(v, t + i * 0.115, { f: [[0, f * 2]], peak: 0.025, att: 0.004, len: 0.2 });
    });
    tone(v, t + 0.58, { type: 'triangle', f: [[0, 1175]], peak: 0.08, att: 0.01, len: 0.8 });
  },

  // ----- optional events -----

  // Sprint start: puffy breath burst with a low rising push.
  sprint(v, t) {
    hiss(v, t, {
      f: [
        [0, 700],
        [0.16, 1700],
      ],
      q: 0.9,
      peak: 0.12,
      att: 0.03,
      len: 0.2,
    });
    tone(v, t, {
      type: 'triangle',
      f: [
        [0, 140],
        [0.15, 230],
      ],
      peak: 0.05,
      att: 0.02,
      len: 0.16,
    });
  },

  // Launch / boost: spring "thwoomp" rising up into a whoosh.
  launch(v, t, o) {
    const k = 1 + 0.15 * Math.min(2, o.n ?? 0);
    const lp = v.c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 6;
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(3200, t + 0.3);
    lp.connect(v.out);
    tone(v, t, {
      type: 'sawtooth',
      f: [
        [0, 90 * k],
        [0.32, 420 * k],
      ],
      peak: 0.09,
      att: 0.01,
      len: 0.34,
      to: lp,
    });
    tone(v, t, {
      f: [
        [0, 120],
        [0.06, 60],
      ],
      peak: 0.16,
      att: 0.003,
      len: 0.1,
    });
    hiss(v, t + 0.04, {
      f: [
        [0, 600],
        [0.3, 4200],
      ],
      q: 1.2,
      peak: 0.1,
      att: 0.08,
      len: 0.36,
    });
  },

  // Chain / combo: rising arpeggio; pass {n} (1,2,3...) to climb higher.
  chain(v, t, o) {
    const n = Math.max(1, Math.min(8, o.n ?? 1)),
      root = hz(523, (n - 1) * 2);
    [0, 4, 7, 12].forEach((s, i) => {
      tone(v, t + i * 0.045, {
        type: 'triangle',
        f: [[0, hz(root, s)]],
        peak: 0.075,
        att: 0.004,
        len: 0.18,
      });
    });
    tone(v, t + 0.18, { f: [[0, hz(root, 19)]], peak: 0.04, att: 0.004, len: 0.3 });
  },

  // Power-up pickup: ascending triad sparkle + rising shimmer. n: 1=shield, 2=roller, 3=turbo.
  power(v, t, o) {
    const n = Math.max(1, Math.min(3, o.n ?? 1)),
      root = [587, 659, 784][n - 1],
      type = n === 1 ? 'sine' : 'triangle';
    tone(v, t, {
      f: [
        [0, root * 0.5],
        [0.06, root],
      ],
      peak: 0.06,
      att: 0.005,
      len: 0.12,
    });
    [0, 4, 7, 12].forEach((s, i) => {
      const at = t + i * 0.055,
        freq = hz(root, s),
        top = i === 3;
      tone(v, at, {
        type,
        f: [
          [0, freq * 0.97],
          [0.018, freq],
        ],
        peak: top ? 0.1 : 0.085,
        att: 0.004,
        len: top ? 0.28 : 0.16,
        detune: n === 3 ? 6 : 0,
      });
      if (i >= 2)
        tone(v, at + 0.01, {
          f: [[0, freq * 2]],
          peak: top ? 0.035 : 0.025,
          att: 0.004,
          len: top ? 0.22 : 0.11,
        });
    });
    hiss(v, t + 0.02, {
      f: [
        [0, 1400],
        [0.32, 4800 + (n - 1) * 700],
      ],
      q: 2.2,
      peak: 0.055,
      att: 0.05,
      len: 0.42,
    });
  },

  // Bubble Shield save / pop: wet upward bubble chirp + snap into glassy shimmer.
  shield(v, t) {
    tone(v, t, {
      f: [
        [0, 190],
        [0.032, 480],
      ],
      peak: 0.075,
      att: 0.002,
      len: 0.048,
    });
    tone(v, t + 0.006, {
      f: [
        [0, 270],
        [0.034, 940],
        [0.052, 1420],
      ],
      peak: 0.14,
      att: 0.002,
      len: 0.062,
    }); // bubble pop!
    hiss(v, t + 0.036, {
      f: [
        [0, 3400],
        [0.045, 1350],
      ],
      q: 2.2,
      peak: 0.085,
      att: 0.002,
      len: 0.055,
    }); // snap
    const shim = flutter(v, t + 0.042, 0.275, [14, 9], 0.32);
    tone(v, t + 0.042, { f: [[0, 1175]], peak: 0.075, att: 0.008, len: 0.275, to: shim });
    tone(v, t + 0.048, {
      f: [[0, 1568]],
      peak: 0.06,
      att: 0.01,
      len: 0.265,
      detune: 7,
      to: shim,
    });
    tone(v, t + 0.055, { f: [[0, 2349]], peak: 0.024, att: 0.008, len: 0.22 });
    hiss(v, t + 0.042, {
      kind: 'highpass',
      f: [
        [0, 3800],
        [0.24, 6500],
      ],
      q: 0.7,
      peak: 0.032,
      att: 0.015,
      len: 0.25,
    });
  },

  // Rubbery belly bounce / comic poot-bump: squish-dip then springy boing.
  bump(v, t) {
    const base = R(135, 165);
    tone(v, t, {
      f: [
        [0, base * 1.15],
        [0.035, base * 0.65],
        [0.11, base * 1.9],
        [0.21, base * 1.35],
      ],
      peak: 0.15,
      att: 0.004,
      len: 0.22,
    });
    const wob = flutter(v, t + 0.015, 0.2, [22, 13], 0.45);
    tone(v, t + 0.015, {
      type: 'triangle',
      f: [
        [0, base * 1.4],
        [0.04, base * 0.95],
        [0.115, base * 2.45],
        [0.2, base * 1.75],
      ],
      peak: 0.085,
      att: 0.006,
      len: 0.2,
      to: wob,
    });
    hiss(v, t, {
      f: [
        [0, 620],
        [0.075, 1280],
      ],
      q: 2.2,
      peak: 0.06,
      att: 0.004,
      len: 0.085,
    });
  },

  // "SPLASH RUSH!" final-25s fanfare: 3-note rising brassy triad + crisp air sweep.
  rush(v, t) {
    const lp = v.c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.4;
    lp.frequency.setValueAtTime(1100, t);
    lp.frequency.exponentialRampToValueAtTime(2800, t + 0.26);
    lp.frequency.exponentialRampToValueAtTime(1600, t + 0.68);
    lp.connect(v.out);
    [587, 784, 988].forEach((f, i) => {
      const at = t + i * 0.12,
        len = i === 2 ? 0.46 : 0.14;
      tone(v, at, { type: 'triangle', f: [[0, f]], peak: 0.095, att: 0.006, len });
      tone(v, at, {
        type: 'sawtooth',
        f: [[0, f]],
        peak: 0.055,
        att: 0.008,
        len,
        detune: 5,
        to: lp,
      });
    });
    // Chord bloom on the top note
    tone(v, t + 0.24, { type: 'triangle', f: [[0, 392]], peak: 0.065, att: 0.01, len: 0.46 });
    tone(v, t + 0.24, { type: 'triangle', f: [[0, 784]], peak: 0.06, att: 0.01, len: 0.46 });
    tone(v, t + 0.24, { type: 'triangle', f: [[0, 1175]], peak: 0.065, att: 0.012, len: 0.46 });
    tone(v, t + 0.24, {
      type: 'sawtooth',
      f: [[0, 1175]],
      peak: 0.035,
      att: 0.012,
      len: 0.46,
      detune: -5,
      to: lp,
    });
    hiss(v, t, {
      f: [
        [0, 750],
        [0.26, 3600],
        [0.64, 2200],
      ],
      q: 1.3,
      peak: 0.065,
      att: 0.05,
      len: 0.66,
    });
    hiss(v, t + 0.23, {
      kind: 'highpass',
      f: [
        [0, 3200],
        [0.35, 5800],
      ],
      q: 0.6,
      peak: 0.032,
      att: 0.02,
      len: 0.38,
    });
  },
};
