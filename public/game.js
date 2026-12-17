import { pads } from './course.js';
import { unlock, toggle, fx as playEffect } from './audio.js';
const $ = (s) => document.getElementById(s),
  names = ['Pip', 'Bloop', 'Mochi', 'Sprig'],
  colors = ['#ff4277', '#2097ff', '#ff9819', '#18d695'];
const keys = {
  KeyW: 1,
  ArrowUp: 1,
  KeyS: 2,
  ArrowDown: 2,
  KeyA: 16,
  ArrowLeft: 4,
  KeyD: 32,
  ArrowRight: 8,
  KeyQ: 4,
  KeyE: 8,
  Space: 64,
};
const held = new Set(),
  screen = $('screen'),
  map = $('map').getContext('2d', { alpha: false });
const field = document.createElement('canvas');
field.width = 144;
field.height = 96;
const brush = field.getContext('2d'),
  pixels = brush.createImageData(144, 96),
  buffer = new Uint32Array(pixels.data.buffer);
const trails = ['#fda0bc', '#8cc8ff', '#ffcc8c', '#8cecc6'];
const cells = new Uint8Array(144 * 96);
const palette = ['#e8eef8', ...colors, ...trails].map((hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0xff000000 | ((n & 255) << 16) | (n & 65280) | (n >> 16);
});
let ws,
  seat = -1,
  ready = false,
  joined = 0,
  last = null,
  want = false,
  active = false,
  messageUntil = 0;
const send = (m) => {
  if (ws?.readyState === 1) ws.send(String(m));
};
function fx(...args) {
  if (!document.hidden && document.hasFocus()) playEffect(...args);
}
let world;
function reset() {
  held.clear();
  if (seat >= 0) send(0);
}
let waiting = false,
  owner = false,
  inMatch = false;
function lobby(info) {
  const [, mine, host, mask] = info.map(Number);
  seat = mine;
  world?.stop();
  waiting = true;
  owner = mine === host;
  want = false;
  last = null;
  $('end').hidden = $('home').hidden = $('help').hidden = $('sound').hidden = true;
  $('lobby').hidden = false;
  $('invite').textContent = $('address').textContent || 'Join from another tab on this computer';
  $('roster').innerHTML = names
    .map((name, i) => {
      const human = mask & (1 << i);
      return (
        '<div class="' +
        (human ? '' : 'empty') +
        '"><i style="--team:' +
        colors[i] +
        '"></i>' +
        (human ? name : 'Open seat') +
        '<small>' +
        (human
          ? [i === host ? 'Host' : 'Player', i === mine ? 'You' : ''].filter(Boolean).join(' · ')
          : '') +
        '</small></div>'
      );
    })
    .join('');
  $('start').disabled = !owner;
  $('start').lastElementChild.textContent = owner
    ? 'Start match'
    : 'Waiting for ' + names[host] + ' to start';
}
$('start').onclick = () => send('start');
$('leaveRoom').onclick = menu;
function menu() {
  waiting = false;
  $('lobby').hidden = true;
  reset();
  if (seat >= 0) send('leave');
  seat = -1;
  want = false;
  last = null;
  active = false;
  world?.stop();
  $('arena').hidden = $('help').hidden = $('end').hidden = true;
  $('home').hidden = $('sound').hidden = false;
  $('call').textContent = '';
  $('action').textContent = '';
  status();
}
let lowGPU = new URLSearchParams(location.search).get('gpu') === 'low';
function status() {
  $('status').textContent = ready
    ? inMatch
      ? 'Match in progress · Wait for lobby'
      : joined === 4
        ? 'Match full · 4 players'
        : joined
          ? 'Splash Park · ' + joined + ' of 4 players'
          : lowGPU
            ? 'Power saver · WebGL 2'
            : 'Splash Park · 90 seconds · 1–4 players'
    : 'Waiting for the match server…';
  $('play').lastElementChild.textContent = want ? 'Joining…' : inMatch ? 'In match' : 'Join lobby';
}
async function join() {
  unlock();
  if (seat >= 0 || inMatch || joined === 4) return;
  if (want) return;
  want = true;
  status();
  try {
    world ??= await import('./world.js');
  } catch (e) {
    want = false;
    status();
    $('status').textContent = 'WebGL 2 unavailable · Try Chrome with hardware acceleration';
    console.error(e);
    return;
  }
  if (!want) return;
  active = true;
  if (ready) send('join-local');
}
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play');
  ws.binaryType = 'arraybuffer';
  ws.onclose = () => {
    ready = false;
    menu();
    $('status').textContent = 'Reconnecting…';
    setTimeout(connect, 1000);
  };
  ws.onmessage = ({ data }) => {
    if (typeof data === 'string') {
      const [kind, x, y, mode] = data.split(' ');
      if (kind === 'lobby') {
        lobby(data.split(' '));
        return;
      }
      if (kind === 'status') {
        const was = ready;
        ready = x === '1';
        joined = +y;
        inMatch = mode === '1';
        if (!ready && seat >= 0) menu();
        if (ready && !was && want && active) send('join-local');
        status();
      }
      if (kind === 'address') $('address').textContent = (x.startsWith('https://') ? 'Join · ' : 'Join on Wi-Fi · ') + x;
      if (kind === 'full') menu();
      if (kind === 'seat') {
        waiting = false;
        $('lobby').hidden = true;
        seat = +x;
        want = false;
        last = null;
        messageUntil = 0;
        reset();

        $('home').hidden = $('help').hidden = $('sound').hidden = true;
        $('arena').hidden = false;
        $('call').textContent = 'Joining…';
      }
    } else if (seat >= 0 && !waiting) {
      const bytes = new Uint8Array(data);
      if (bytes.length >= 374 && bytes.length <= 30000) {
        snapshot(data);
      }
    }
  };
}
setInterval(() => {
  if (world && !$('perf').hidden)
    $('perf').textContent = world.fps() + ' fps · ' + screen.width + '×' + screen.height;
}, 500);
function mapPaint(data, players, human) {
  let pos = 0;
  for (let j = 374; j < data.length; j += 2) {
    const run = data[j + 1];
    buffer.fill(palette[data[j]], pos, pos + run);
    cells.fill(data[j], pos, pos + run);
    pos += run;
  }
  brush.putImageData(pixels, 0, 0);
  map.imageSmoothingEnabled = true;
  map.drawImage(field, 0, 0, 288, 192);
  for (const [x, z] of pads) {
    map.save();
    map.translate(144 + (16 * x) / 3, 96 + (16 * z) / 3);
    map.rotate(Math.PI / 4);
    map.strokeStyle = '#332542';
    map.fillStyle = '#ffdb32';
    map.lineWidth = 2;
    map.fillRect(-3, -3, 6, 6);
    map.strokeRect(-3, -3, 6, 6);
    map.restore();
  }
  for (let i = 0; i < 4; i++) {
    if (!(human & (1 << i))) continue;
    const a = players[i];
    map.save();
    map.translate(144 + (16 * a.x) / 3, 96 + (16 * a.z) / 3);
    map.rotate(a.yaw);
    map.fillStyle = i === seat ? 'white' : colors[i];
    map.strokeStyle = '#211843';
    map.lineWidth = 3;
    map.beginPath();
    if (i === seat) {
      map.moveTo(0, -12);
      map.lineTo(8, 8);
      map.lineTo(0, 5);
      map.lineTo(-8, 8);
      map.closePath();
    } else map.arc(0, 0, 5.5, 0, Math.PI * 2);
    map.fill();
    map.stroke();
    map.restore();
  }
}
function toast(m, ms = 570) {
  messageUntil = performance.now() + ms;
  $('action').textContent = m;
}
const pct = (n) => ((n * 100) / 13824).toFixed(1) + '%';
// A rival standing within a few metres of your open trail is about to pop you.
function threat(players, human, a) {
  if (!a.trail) return -1;
  const r = 9;
  for (const b of players) {
    if (b.i === seat || !(human & (1 << b.i)) || b.stun) continue;
    const u = Math.floor((b.x + 27) / 0.375),
      w = Math.floor((b.z + 18) / 0.375);
    for (let j = Math.max(0, w - r); j <= Math.min(95, w + r); j++)
      for (let i = Math.max(0, u - r); i <= Math.min(143, u + r); i++)
        if ((i - u) ** 2 + (j - w) ** 2 <= r * r && cells[j * 144 + i] === 5 + seat) return b.i;
  }
  return -1;
}
function snapshot(data) {
  const v = new Int16Array(data),
    tick = v[1] - 180,
    round = v[2],
    human = v[3],
    players = [];
  for (let i = 0; i < 4; i++) {
    const j = 4 + 24 * i;
    players.push({
      i,
      x: v[j] / 1000,
      z: v[j + 1] / 1000,
      h: v[j + 2] / 1000,
      yaw: v[j + 3] / 1000,
      trail: v[j + 7],
      spin: v[j + 8],
      home: v[j + 9] / 1000,
      stun: v[j + 10],
      claimed: v[j + 11],
      juice: v[j + 12],
      score: v[j + 13],
      jumps: v[j + 14],
      land: v[j + 15],
      grab: v[j + 16],
      splat: v[j + 17],
      flags: v[j + 18],
      loops: v[j + 19],
      pops: v[j + 20],
      popped: v[j + 21],
      by: v[j + 22],
      victim: v[j + 23],
    });
  }
  const a = players[seat],
    prior = last?.round === round ? last : null;
  const remaining = Math.max(0, Math.ceil((5400 - Math.max(0, tick)) / 60)),
    cd = Math.ceil(-tick / 60);
  const ranked = players.filter((r) => human & (1 << r.i)).sort((a, b) => b.score - a.score || a.i - b.i);
  const row = (r, stats) =>
    '<div class="' +
    (r.i === seat ? 'me' : '') +
    '"><i style="--color:' +
    colors[r.i] +
    '"></i>' +
    (r.i === seat ? 'You' : names[r.i]) +
    (stats
      ? '<small>' +
        r.loops +
        (r.loops === 1 ? ' loop' : ' loops') +
        ' · ' +
        r.pops +
        (r.pops === 1 ? ' pop' : ' pops') +
        '</small>'
      : '') +
    '<b>' +
    pct(r.score) +
    '</b></div>';
  const rows = ranked.map((r) => row(r)).join('');
  if (rows !== last?.rows) $('board').innerHTML = rows;
  mapPaint(new Uint8Array(data), players, human);
  world.push(players, new Uint8Array(data), seat, round, tick, human);
  const danger = threat(players, human, a);
  $('timer').textContent = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0');
  $('timer').style.color = remaining > 10 ? 'white' : '#ff8297';
  $('call').textContent = tick < 0 ? cd : tick < 36 ? 'GO!' : a.stun ? 'Popped!' : '';
  if (!prior || prior.a.juice !== a.juice)
    $('juice').innerHTML = Array.from(
      { length: 3 },
      (_, i) => '<span class="' + (i < a.juice ? 'full' : '') + '"></span>',
    ).join('');
  $('hint').textContent = a.juice ? 'Space · poot dash' : 'No beans · Space hops';
  if (tick <= 0 && cd !== prior?.cd) fx(cd > 0 ? 'bell' : 'go');
  if (prior) {
    let p = prior.a;
    if (p.jumps !== a.jumps) {
      fx('jump');
      if (a.flags & 3) fx('launch', { n: a.flags & 2 ? 2 : 0 });
      if (a.flags & 2) toast('Launch!', 480);
    }
    if (p.home < 0.5 && a.home >= 0.5) fx('sprint');
    if (p.grab !== a.grab) {
      fx('bean');
      toast('+1 bean', 360);
    }
    if (!p.spin && a.spin) fx('flip');
    if (a.land !== p.land) fx('land', { n: a.splat });
    if (a.loops !== p.loops && a.claimed > 0) {
      fx('chain', { n: 3 });
      fx('claim');
      toast('Loop closed! +' + pct(a.claimed), 900);
    }
    if (a.pops !== p.pops) {
      fx('launch', { n: 2 });
      toast('Popped ' + names[a.victim - 1] + '!', 900);
    }
    if (a.popped !== p.popped) {
      fx('stun');
      toast(a.by ? 'Popped by ' + names[a.by - 1] + '!' : 'Popped!', 1100);
    }
    if (danger >= 0 && prior.danger < 0) fx('warn');
  }
  if (performance.now() > messageUntil)
    $('action').textContent =
      danger >= 0 ? names[danger] + ' is near your trail!' : a.trail ? 'Get back to your colour!' : '';
  $('action').classList.toggle('danger', danger >= 0 && performance.now() > messageUntil);
  $('tips').hidden = tick > 640;
  if (tick >= 5400) {
    if ($('end').hidden) {
      reset();
      $('end').hidden = false;
      $('results').innerHTML = ranked.map((r) => row(r, true)).join('');
      const first = ranked[0].i;
      $('winner').textContent =
        ranked[0].score === ranked[1]?.score
          ? 'It’s a tie!'
          : first === seat
            ? 'You win!'
            : names[first] + ' wins!';
      fx('win');
    }
  } else $('end').hidden = true;
  last = { round, a, cd, rows, players, danger };
}
function change() {
  let mask = 0;
  for (const key of held) mask |= keys[key] || 0;
  send(mask);
}
function sound() {
  unlock();
  $('sound').lastChild.textContent = toggle() ? ' Sound on' : ' Sound off';
}
function guide() {
  if (seat < 0) $('help').hidden = !$('help').hidden;
}
$('play').onclick = join;
$('guide').onclick = $('close').onclick = guide;
$('again').onclick = () => send('again');
$('back').onclick = menu;
$('sound').onclick = sound;
window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!keys[k] && !['Escape', 'KeyH', 'KeyM', 'KeyP', 'Enter', 'NumpadEnter'].includes(k)) return;
  e.preventDefault();
  if (e.repeat) return;
  unlock();
  if (waiting && k !== 'Escape') {
    if (owner && (k === 'Enter' || k === 'NumpadEnter')) send('start');
    return;
  }
  if (k === 'KeyM') {
    sound();
    return;
  }
  if (k === 'KeyP') {
    $('perf').hidden = !$('perf').hidden;
    return;
  }
  if (k === 'KeyH') {
    guide();
    return;
  }
  if (k === 'Escape') {
    if (!$('help').hidden) guide();
    else menu();
    return;
  }
  if (k === 'Enter' || k === 'NumpadEnter') {
    if (!$('help').hidden) guide();
    else if (!$('end').hidden) send('again');
    else if (seat < 0) join();
    return;
  }
  if (seat < 0 || !$('end').hidden) return;
  held.add(k);
  change();
});
window.addEventListener('keyup', (e) => {
  if (held.delete(e.code) && seat >= 0) change();
});
window.addEventListener('blur', reset);
window.addEventListener('pagehide', () => {
  reset();
  send('leave');
});
connect();
