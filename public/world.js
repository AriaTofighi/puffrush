import { floorY } from './course.js';
import * as T from './lib/three.module.min.js';
const { sin, cos, PI, abs, max, min } = Math,
  TAU = PI * 2;
export const colors = ['#ff497c', '#269aff', '#ff9825', '#36d396'];
const dark = 0x241946,
  white = 0xfffaff;
const renderer = new T.WebGLRenderer({
  canvas: document.getElementById('screen'),
  antialias: !location.search.includes('gpu=low'),
  alpha: false,
  powerPreference: 'high-performance',
});

const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(58, 1, 0.06, 155);
scene.fog = new T.FogExp2(0xbbf6ff, 0.013);
const V = T.Vector3;
const sphere = new T.SphereGeometry(1, 22, 16),
  small = new T.SphereGeometry(1, 10, 7),
  cube = new T.BoxGeometry(),
  plane = new T.PlaneGeometry();
const group = (par, x = 0, y = 0, z = 0) => {
  const g = new T.Group();
  par.add(g);
  g.position.set(x, y, z);
  return g;
};
const materials = new Map();
function mat(c) {
  if (c.isMaterial) return c;
  if (!materials.has(c))
    materials.set(c, new T.MeshPhongMaterial({ color: c, shininess: 42, specular: 0x30303b }));
  return materials.get(c);
}
function obj(p, geo, c, x, y, z, w = 1, h = 1, d = 1) {
  const m = new T.Mesh(geo, mat(c));
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  p.add(m);
  return m;
}
function ball(p, c, x, y, z, w, h = w, d = w, geo = sphere) {
  return obj(p, geo, c, x, y, z, w, h, d);
}
function tube(p, c, points, r, n = 24) {
  return obj(
    p,
    new T.TubeGeometry(new T.CatmullRomCurve3(points.map((a) => new V(...a))), n, r, 10, false),
    c,
    0,
    0,
    0,
  );
}
function ring(p, c, x, y, z, r, w) {
  const m = obj(p, new T.TorusGeometry(r, w, 14, 56), c, x, y, z);
  m.rotation.x = PI / 2;
  return m;
}
const unlit = (c) => new T.MeshBasicMaterial({ color: c });
const whiteLight = unlit(0xffffff);
const hemi = new T.HemisphereLight(0xfffaff, 0xffd0ed, 1.95);
scene.add(hemi);
const sun = new T.DirectionalLight(0xfff6de, 2.04);
sun.position.set(-6, 10, 5);
scene.add(sun);
const rim = new T.DirectionalLight(0xa4edff, 1.95);
rim.position.set(4, 4, -6);
scene.add(rim);
// Smooth vinyl with a colored edge light and a broad softbox reflection.
function vinyl(c) {
  const m = new T.MeshPhongMaterial({ color: c, shininess: 36, specular: 0x4b3747 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
     float rim=pow(1.0-max(0.,dot(normal,normalize(vViewPosition))),3.0);
     outgoingLight+=rim*vec3(.31,.24,.29)*(.72+normal.y*.28);
     outgoingLight*=.9+.10*normal.y;
     #include <opaque_fragment>`,
    );
  };
  return m;
}
function texture(draw, n = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  draw(c.getContext('2d'), n);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
const shade = texture((ctx, n) => {
  let g = ctx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, '#22165491');
  g.addColorStop(0.53, '#26196250');
  g.addColorStop(1, '#30255b00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
}, 64);
const shadowMat = new T.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false });
function shadow(p, r) {
  let s = obj(p, plane, shadowMat, 0, 0.014, 0, r, r * 0.8);
  s.rotation.x = -PI / 2;
  return s;
}
const pear = sphere.clone(),
  pos = pear.attributes.position;
for (let i = 0; i < pos.count; i++) {
  const y = pos.getY(i);
  pos.setXYZ(i, pos.getX(i) * (1 - y * 0.16), y, pos.getZ(i) * (1 - y * 0.13));
}
pear.computeVertexNormals();
function player(p, i) {
  const root = group(p),
    body = group(root, 0, 0.91, 0),
    skin = vinyl(colors[i]),
    sole = vinyl([0xd82255, 0x235ed1, 0xe34b0e, 0x009679][i]);
  const iris = vinyl(0x522374),
    black = vinyl(0x180e3c);
  ball(body, skin, 0, 0.01, 0, 0.768, 0.836, 0.695, pear);
  // Twin cheeks and a contrasting little belt at the back.
  for (const side of [-1, 1]) ball(body, skin, side * 0.236, -0.341, -0.495, 0.319, 0.295, 0.239);
  ring(body, white, 0, 0.55, 0, 0.54, 0.055);
  ring(body, 0xffb915, 0, 0.6, 0, 0.49, 0.04);
  const eye = group(body, 0, 0.142, 0.586);
  ball(eye, sole, 0, 0.005, -0.018, 0.46, 0.466, 0.181);
  ball(eye, white, 0, 0, 0, 0.441, 0.447, 0.19);
  ball(eye, iris, 0.017, -0.002, 0.134, 0.304, 0.323, 0.115);
  ball(eye, black, 0.018, 0.019, 0.158, 0.27, 0.294, 0.111);
  ball(eye, whiteLight, -0.081, 0.139, 0.26, 0.086, 0.082, 0.023);
  ball(eye, whiteLight, 0.134, 0.011, 0.267, 0.039, 0.039, 0.013);
  ball(eye, 0xcc92ff, 0.064, -0.185, 0.237, 0.058, 0.023, 0.012).rotation.z = 0.4;
  for (let side of [-1, 1]) {
    const blush = ball(body, 0xff7e8b, side * 0.466, -0.16, 0.56, 0.113, 0.055, 0.034);
    blush.rotation.y = side * 0.56;
    blush.rotation.z = side * 0.09;
    ball(body, whiteLight, side * 0.487, -0.144, 0.594, 0.024, 0.012, 0.012);
  }
  ball(body, 0x591638, 0, -0.322, 0.675, 0.144, 0.106, 0.031);
  ball(body, 0xff7495, 0, -0.365, 0.699, 0.094, 0.052, 0.012);
  // Flexible two-leaf topknot.
  const sprout = group(body, 0, 0.789, -0.018);
  tube(
    sprout,
    0x126c6a,
    [
      [0, 0, 0],
      [0.01, 0.13, 0],
      [-0.025, 0.23, 0],
    ],
    0.043,
    7,
  );
  ball(sprout, 0x09b776, 0.146, 0.259, 0, 0.223, 0.094, 0.115).rotation.z = 0.47;
  ball(sprout, 0x91e633, -0.174, 0.25, -0.024, 0.218, 0.101, 0.118).rotation.z = -0.34;
  ball(sprout, 0xdcff6b, -0.203, 0.314, 0.045, 0.1, 0.024, 0.031).rotation.z = -0.34;
  const hands = [],
    feet = [];
  for (let s of [-1, 1]) {
    const arm = group(body, s * 0.645, -0.096, 0.023);
    ball(arm, skin, s * 0.115, -0.131, 0, 0.175, 0.27, 0.187).rotation.z = s * 0.5;
    ball(arm, skin, s * 0.192, -0.244, 0.033, 0.172, 0.173, 0.176);
    ball(arm, skin, s * 0.109, -0.194, 0.159, 0.083, 0.097, 0.079);
    hands.push(arm);
    const foot = group(body, s * 0.341, -0.584, 0.024);
    ball(foot, sole, 0, -0.146, 0.067, 0.24, 0.146, 0.338);
    ball(foot, white, 0, -0.083, 0.072, 0.236, 0.153, 0.33);
    ball(foot, skin, 0, 0.034, 0.038, 0.179, 0.13, 0.195);
    ball(foot, 0xffbd31, 0, -0.256, 0.106, 0.182, 0.037, 0.248);
    feet.push(foot);
  }
  const drop = shadow(root, 2.35);
  function pose(t, a, landing = 0) {
    const speed = min(1, Math.hypot(a.vx, a.vz) / 7),
      air = a.y > 0.025;
    const run = air ? 0.85 : sin(t * 16) * speed;
    const squash = landing * 0.23;
    body.scale.set(1 + squash * 0.44, 1 - squash + 0.016 * sin(t * 4), 1 + squash * 0.48);
    body.position.y = 0.91 + a.y - squash * 0.67 + (air ? 0 : 0.076 * abs(run));
    body.rotation.x = (a.spin || 0) * TAU + 0.16 * speed;
    body.rotation.z = run * 0.07 + (a.stun ? sin(t * 30) * 0.27 : 0);
    eye.scale.y = a.stun ? 0.12 : 1 - 0.94 * Math.pow(max(0, cos(t * 1.88 + i * 2)), 440);
    sprout.rotation.z = sin(t * 5) * 0.115 + run * 0.16;
    hands[0].rotation.x = run * 1.15;
    hands[1].rotation.x = -run * 1.15;
    hands[0].rotation.z = air ? -0.85 : 0;
    hands[1].rotation.z = air ? 0.85 : 0;
    feet[0].rotation.x = -run * 1.38;
    feet[1].rotation.x = run * 1.38;
    feet[0].position.z = 0.05 + run * 0.227;
    feet[1].position.z = 0.05 - run * 0.227;
    drop.scale.setScalar(max(0.84, 2.4 - a.y * 0.23));
  }
  return { root, body, pose, drop };
}
const sky = obj(
  scene,
  new T.SphereGeometry(110, 48, 32),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader:
      'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 dir;void main(){float h=normalize(dir).y;
 vec3 c=mix(vec3(.78,.968,1.),vec3(.055,.77,1.),smoothstep(-.12,.38,h));
 c=mix(c,vec3(.025,.51,.96),smoothstep(.26,.85,h));gl_FragColor=vec4(c,1.);}`,
  }),
  0,
  0,
  0,
);
const park = group(scene),
  game = group(scene);
let seed = 301;
function rnd() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
const ocean = obj(
  park,
  plane,
  new T.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader:
      'varying vec3 v; void main(){v=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);}',
    fragmentShader: `varying vec3 v;uniform float time;void main(){
 float x=v.x+.42*sin(v.z*.77+time*.8),z=v.z+.39*sin(.72*x+time*.5);
 float f=sin(x*2.1+z*.6+time)*.35+cos(z*3.5-time)*.33+sin(z*.7+x*1.7)*.25;
 vec3 c=mix(vec3(.025,.71,.88),vec3(.16,.926,.94),smoothstep(-.7,.7,f));
 c+=smoothstep(.7,.82,f)*.32;gl_FragColor=vec4(mix(c,vec3(.73,.95,1.),smoothstep(18.,85.,length(v-cameraPosition))),1.);}`,
  }),
  0,
  -1.45,
  0,
  200,
  200,
);
ocean.rotation.x = -PI / 2;
// Batch the stationary parts of the park by geometry.
const batches = new Map();
function deco(g, c, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
  const temp = new T.Object3D();
  temp.position.set(x, y, z);
  temp.scale.set(w, h, d);
  temp.rotation.set(rx, ry, rz, 'YXZ');
  temp.updateMatrix();
  if (!batches.has(g)) batches.set(g, []);
  batches.get(g).push([temp.matrix, new T.Color(c)]);
}
const palmLeaf = new T.SphereGeometry(1, 12, 8);
for (let i = 0; i < 22; i++) {
  let a = (i * TAU) / 22,
    r = 50 + rnd() * 26,
    x = r * sin(a),
    z = r * cos(a),
    y = 5 + rnd() * 8;
  for (let j = 0; j < 6; j++)
    deco(small, white, x + (j - 3) * 2.4, y + (j === 2 ? 1.8 : 0), z, 3.6, 1.6 + rnd() * 2, 3);
  deco(small, i % 2 ? 0x58cfcc : 0x49bedd, x, -7, z, 9, 8 + rnd() * 8, 8);
}
function palm(x, z, h) {
  deco(small, 0xffcb78, x, -1.4, z, 5, 1.66, 4);
  deco(small, 0x55d889, x, -0.84, z, 4.3, 1.24, 3.4);
  for (let i = 0; i < 9; i++)
    deco(
      small,
      i % 2 ? 0xba643d : 0xeb9150,
      x + 0.68 * sin(i * 0.24),
      (h * i) / 9,
      z,
      0.44,
      h * 0.09,
      0.44,
    );
  for (let k = 0; k < 9; k++) {
    let a = (k * TAU) / 9;
    deco(
      palmLeaf,
      [0x09bd89, 0x89e435, 0x2ad476][k % 3],
      x + 0.68 + sin(a) * 1.42,
      h - 0.54,
      z + cos(a) * 1.42,
      0.71,
      0.29,
      1.98,
      k % 2 ? 0.48 : -0.32,
      a,
    );
  }
  for (let k = 0; k < 3; k++)
    deco(
      small,
      0x9a4426,
      x + 0.68 + sin(k * 2) * 0.41,
      h - 0.86,
      z + cos(k * 2) * 0.41,
      0.41,
      0.48,
      0.41,
    );
}
for (let i = 0; i < 13; i++) {
  let a = (i * TAU) / 13;
  palm(sin(a) * 37, cos(a) * 29, 4 + rnd() * 5);
}
const hoop = new T.TorusGeometry(1, 0.35, 12, 48);
for (let i = 0; i < 31; i++) {
  let a = (TAU * i) / 31,
    x = sin(a) * (31 + rnd() * 7),
    z = cos(a) * (22 + rnd() * 6),
    r = 0.63 + rnd() * 1.35;
  deco(hoop, [0xff4b71, 0xffce24, 0x0abfeb, 0xff7c33][i % 4], x, -1, z, r, r, r, 1.57, 0.08, 0.4);
}
for (let s of [-1, 1]) {
  let points = [];
  for (let k = 0; k <= 90; k++) {
    let a = k * 0.095;
    points.push([s * (37 + 5 * cos(a)), 10 - k * 0.121, 5 * sin(a) - 6 * s]);
  }
  tube(park, s > 0 ? 0xff5381 : 0xffad12, points, 1.17, 92);
  deco(small, 0xbef3fc, s * 37, 3, -6 * s, 0.65, 9, 0.65);
}
function duck(x, y, z, r, a) {
  const body = group(park, x, y, z);
  body.scale.setScalar(r);
  body.rotation.y = a;
  ring(body, 0xffc31e, 0, 0, 0, 1.42, 0.57);
  ball(body, 0xffd022, 0, 1, 1.31, 0.86, 0.87, 0.84);
  ball(body, 0xff7521, 0, 0.88, 2.03, 0.54, 0.219, 0.44);
  for (let i of [-1, 1]) {
    ball(body, dark, i * 0.45, 1.19, 1.96, 0.09, 0.133, 0.094);
    ball(body, 0xff9950, i * 0.56, 0.956, 1.88, 0.13, 0.062, 0.09);
  }
  ball(body, 0xffbc16, 0, 0.37, -1.61, 0.45, 0.65, 0.44).rotation.x = -0.5;
}
duck(6, -0.29, -25, 2.65, -0.7);
duck(-11, -0.33, 25, 2.4, 2.66);
for (const [g, data] of batches) {
  const mesh = new T.InstancedMesh(g, mat(0xffffff), data.length);
  data.forEach(([tr, c], i) => {
    mesh.setMatrixAt(i, tr);
    mesh.setColorAt(i, c);
  });
  park.add(mesh);
}
const beanGeo = new T.SphereGeometry(1, 24, 18);
const verts = beanGeo.attributes.position;
for (let i = 0; i < verts.count; i++) {
  const y = verts.getY(i);
  verts.setXYZ(i, verts.getX(i) * (0.91 + 0.32 * y * y) + 0.66 * y * y, y * 1.47, verts.getZ(i));
}
beanGeo.computeVertexNormals();
const gold = vinyl(0xffad04);
const deck = new T.PlaneGeometry(54, 36, 144, 96);
deck.rotateX(-PI / 2);
const dp = deck.attributes.position;
for (let i = 0; i < dp.count; i++) dp.setY(i, floorY(dp.getX(i), dp.getZ(i)));
deck.computeVertexNormals();
const paint = new T.DataTexture(new Uint8Array(144 * 96 * 4), 144, 96);
paint.magFilter = paint.minFilter = T.LinearFilter;

const tile = texture((c, n) => {
  c.fillStyle = '#fff';
  c.fillRect(0, 0, n, n);
  c.strokeStyle = '#c7dfe8';
  c.lineWidth = 2;
  c.strokeRect(0, 0, n, n);
  c.fillStyle = '#eff8ff';
  for (let x = 8; x < n; x += 16)
    for (let z = 8; z < n; z += 16) {
      c.beginPath();
      c.arc(x, z, 2, 0, TAU);
      c.fill();
    }
});
tile.wrapS = tile.wrapT = T.RepeatWrapping;
tile.repeat.set(27, 18);
tile.anisotropy = 4;
const ground = new T.MeshPhongMaterial({ map: tile, shininess: 9, specular: 0x12121a });
ground.onBeforeCompile = (s) => {
  s.uniforms.board = { value: paint };
  s.fragmentShader =
    'uniform sampler2D board;\n' +
    s.fragmentShader.replace(
      '#include <map_fragment>',
      `
 #include <map_fragment>
 vec2 uvCourt=vec2(vMapUv.x/27.,1.-vMapUv.y/18.);
 vec3 ink=texture2D(board,uvCourt).rgb;
 diffuseColor.rgb*=ink*ink;
 vec2 q=abs((uvCourt-0.5)*vec2(54.,36.));
 vec2 a=q-vec2(14.5,8.75),b=q-vec2(0.,13.);
 vec2 r=length(a)<length(b)?a:b;
 float d=length(r);
 if(d<1.56){
   vec3 base=vec3(.02,.25,.57);
   float chevron=abs(abs(r.y-abs(r.x)*.52)-.32);
   float line=max(step(1.32,d),step(chevron,.116)*step(abs(r.x),.88));
   diffuseColor.rgb=mix(diffuseColor.rgb,mix(base,vec3(1.,.72,.03),line),.82);
 }`,
    );
};
obj(park, deck, ground, 0, 0, 0);
const rails = [];
for (const axis of [0, 1])
  for (const side of [-1, 1]) {
    const n = axis ? 18 : 27,
      wall = group(park, axis ? side * 27 : 0, 0, axis ? 0 : side * 18);
    wall.rotation.y = axis ? PI / 2 : 0;
    rails.push({ wall, axis, side });
    const art = texture((c, k) => {
      c.fillStyle = '#fffaf5';
      c.fillRect(0, 0, k, k);
      c.fillStyle = side > 0 ? '#fa4563' : '#ff6045';
      for (let j = 0; j < 6; j += 2) c.fillRect((j * k) / 6, 0, k / 6, k);
      c.fillStyle = '#05acd2';
      c.fillRect(0, k * 0.59, k, k);
      c.fillStyle = '#ffc62a';
      c.fillRect(0, k * 0.56, k, 9);
      for (const x of [128, 384]) {
        c.beginPath();
        c.moveTo(x - 20, 347);
        c.lineTo(x, 328);
        c.lineTo(x + 20, 347);
        c.lineWidth = 8;
        c.strokeStyle = 'white';
        c.stroke();
      }
      c.save();
      c.translate(220, 120);
      c.lineWidth = 25;
      for (let j = 0; j < 8; j++) {
        c.beginPath();
        c.arc(0, 0, 49, (j * PI) / 4, ((j + 1) * PI) / 4 + 0.02);
        c.strokeStyle = j % 2 ? '#f63026' : 'white';
        c.stroke();
      }
      c.restore();
    }, 512);
    art.wrapS = T.RepeatWrapping;
    art.repeat.x = n / 3;
    obj(
      wall,
      cube,
      new T.MeshLambertMaterial({ map: art }),
      0,
      1.62,
      side * (axis ? 1 : -1) * -0.21,
      2 * n,
      4,
      0.42,
    );
    const rail = obj(wall, new T.CylinderGeometry(0.18, 0.18, 2 * n, 12), 0xffbc0d, 0, 3.64, 0);
    rail.rotation.z = PI / 2;
    for (let j = -n; j < n; j += 9) {
      const zz = side * (axis ? -1 : 1) * 1.55;
      obj(wall, cube, 0x228bb2, j, 2.5, zz, 0.105, 7, 0.105);
      tube(
        wall,
        0xfffaea,
        [
          [j, 6, zz],
          [j + 4.5, 5.15, zz],
          [j + 9, 6, zz],
        ],
        0.025,
        10,
      );
    }
  }
const flags = new T.InstancedMesh(new T.ConeGeometry(0.35, 0.57, 3), mat(white), 200);
let nf = 0;
for (const { wall, axis, side } of rails) {
  const n = axis ? 18 : 27;
  for (let j = -n; j < n; j += 9)
    for (let k = 0; k < 10; k++) {
      const t = (k + 0.5) / 10,
        x = j + 9 * t,
        z = side * (axis ? 28.55 : 19.55);
      const m = new T.Matrix4()
        .makeRotationY(axis ? PI / 2 : 0)
        .multiply(new T.Matrix4().makeRotationX(PI));
      m.setPosition(axis ? z : x, 5.73 - 3.4 * t * (1 - t), axis ? x : z);
      flags.setMatrixAt(nf, m);
      flags.setColorAt(nf, new T.Color([0xffbc00, 0x00cdb2, 0xff3467, 0x177ce4][k % 4]));
      nf++;
    }
}
flags.count = nf;
park.add(flags);
const beans = new T.InstancedMesh(beanGeo, gold, 25);
beans.frustumCulled = false;
game.add(beans);
const temp = new T.Object3D(),
  actors = colors.map((c, i) => {
    const stars = group(game);
    for (let j = 0; j < 3; j++)
      obj(stars, cube, 0xffbc00, 0.66 * sin((j * TAU) / 3), 0, 0.66 * cos((j * TAU) / 3), 0.2, 0.2, 0.2);
    return { ...player(game, i), stars, land: 0 };
  });
const puff = new T.InstancedMesh(palmLeaf, mat(white), 60);
puff.frustumCulled = false;
game.add(puff);
let bursts = [],
  state,
  previous,
  at = 0,
  yaw,
  height,
  speed = 0,
  lx = 0,
  lz = 0,
  seat = 0,
  then = 0,
  raf = 0,
  scale = 1;
const low = new URLSearchParams(location.search).get('gpu') === 'low';
// Open trails (5-8) are a pale candy stripe so they read as fragile next to solid land.
const stripe = [
  [255, 226, 234],
  [218, 238, 255],
  [255, 238, 214],
  [216, 250, 234],
];
const swatch = [
  [184, 217, 233],
  [255, 58, 113],
  [34, 148, 255],
  [255, 152, 22],
  [27, 216, 149],
  [255, 165, 195],
  [130, 206, 255],
  [255, 206, 121],
  [130, 241, 195],
];
export function push(players, field, me, round, tick, mask) {
  const v = new Int16Array(field.buffer);
  const fresh = !state || state.round !== round || state.seat !== me || tick - state.tick > 10;
  const old = state;
  seat = me;
  at = performance.now();
  for (const a of players) {
    const j = 4 + a.i * 24,
      k = 175 + 3 * a.i;
    Object.assign(a, {
      y: a.h,
      vx: v[j + 4] / 1000,
      vz: v[j + 5] / 1000,
      face: v[k] / 1000,
      pace: v[k + 1] / 1000,
      burst: v[k + 2] / 1000,
    });
    const actor = actors[a.i],
      p = old?.players[a.i];
    actor.root.visible = !!(mask & (1 << a.i));
    if (fresh) {
      actor.land = 0;
      continue;
    }
    if (!actor.root.visible) continue;
    // Loop rules: a pop splashes where you were and again where you land. Closing a loop gets the biggest ring.
    if (p.popped !== a.popped) {
      actor.land = 0;
      bursts.push(
        { x: p.x, y: floorY(p.x, p.z) + p.y, z: p.z, size: 2.6, start: at },
        { x: a.x, y: floorY(a.x, a.z), z: a.z, size: 1.8, start: at },
      );
      continue;
    }
    if (p.loops !== a.loops) bursts.push({ x: a.x, y: floorY(a.x, a.z), z: a.z, size: 3.6, start: at });
    if (p.land !== a.land) actor.land = 1;
    if (p.jumps !== a.jumps || p.land !== a.land)
      bursts.push({
        x: a.x,
        y: floorY(a.x, a.z) + a.y,
        z: a.z,
        size: a.land !== p.land ? 1.7 : 0.9,
        start: at,
      });
  }
  state = { players, v, round, tick, seat };
  previous = fresh ? state : old;
  if (fresh) {
    const a = players[seat];
    yaw = a.yaw;
    height = floorY(a.x, a.z) + a.y;
    speed = lx = lz = 0;
    bursts = [];
  }
  const pixels = paint.image.data;
  let ptr = 0;
  for (let j = 374; j < field.length; j += 2) {
    const n = field[j],
      c = swatch[n] || swatch[0],
      alt = stripe[n - 5];
    for (let k = 0; k < field[j + 1]; k++) {
      const cell = ptr >> 2,
        s = alt && (((cell % 144) + ((cell / 144) | 0)) >> 1) & 1 ? alt : c;
      pixels[ptr++] = s[0];
      pixels[ptr++] = s[1];
      pixels[ptr++] = s[2];
      pixels[ptr++] = 255;
    }
  }
  paint.needsUpdate = true;
  if (!raf) {
    then = at;
    raf = requestAnimationFrame(frame);
  }
}
const mix = (a, b, f) => a + (b - a) * f,
  turn = (a, b, f) => a + Math.atan2(sin(b - a), cos(b - a)) * f;
let frames = 0,
  windowStart = 0,
  measured = 0;
function frame(now) {
  const dt = min(0.1, (now - then) * 0.001),
    t = now * 0.001,
    f = min(1, max(0, (now - at) * 0.03));
  then = now;
  const w = innerWidth,
    h = innerHeight,
    ratio = min(devicePixelRatio, Math.sqrt((low ? 650000 : 2100000) / (w * h))) * scale;
  const W = Math.round(w * ratio),
    H = Math.round(h * ratio);
  if (renderer.domElement.width !== W || renderer.domElement.height !== H) renderer.setSize(W, H, false);
  if (!windowStart) windowStart = now;
  if (now - windowStart > 2000) {
    const fps = (frames * 1000) / (now - windowStart);
    measured = fps;
    if (fps < 42) scale = max(0.65, scale - 0.12);
    else if (fps > 57) scale = min(1, scale + 0.04);
    windowStart = now;
    frames = 0;
  }
  frames++;
  ocean.material.uniforms.time.value = t;
  for (let i = 0; i < 4; i++) {
    const r = actors[i],
      p = previous.players[i],
      b = state.players[i];
    r.stars.visible = r.root.visible && !!b.stun;
    if (!r.root.visible) continue;
    const a = { ...b };
    if (b.popped === p.popped) for (const key of ['x', 'z', 'y']) a[key] = mix(p[key], b[key], f);
    a.face = turn(p.face, b.face, f);
    a.yaw = turn(p.yaw, b.yaw, f);
    a.spin = (abs(p.spin - b.spin) < 500 ? mix(p.spin, b.spin, f) : b.spin) / 1000;
    a.spin -= 0.067 * sin(a.spin * TAU);
    const ground = floorY(a.x, a.z);
    r.root.position.set(a.x, ground, a.z);
    r.root.rotation.y = PI - a.face;
    r.land = max(0, r.land - 6 * dt);
    r.pose(t, a, r.land);
    r.drop.position.y = 0.045;
    r.stars.position.set(a.x, ground + a.y + 2.3, a.z);
    r.stars.rotation.y = t * 6;
    if (i === seat) {
      const follow = 1 - Math.exp(-12 * dt);
      yaw = turn(yaw, a.yaw, 1 - Math.exp(-21 * dt));
      height = mix(height, ground + a.y, follow);
      speed = mix(speed, a.pace + (a.burst > 0 ? 0.32 : 0), 1 - Math.exp(-6 * dt));
      lx = mix(lx, a.vx * 0.061, follow);
      lz = mix(lz, a.vz * 0.061, follow);
      const x = sin(yaw),
        z = -cos(yaw),
        lift = max(0, -x * lx - z * lz),
        d = 5.55 + 0.32 * speed + 0.75 * lift;
      camera.position.set(a.x - x * d, 3.6 + height * 0.95 + 2.4 * lift, a.z - z * d);
      camera.aspect = w / h;
      camera.fov = (360 / PI) * Math.atan(Math.tan(((87 + 4 * speed) * PI) / 360) / max(1.22, w / h));
      camera.updateProjectionMatrix();
      camera.lookAt(a.x + lx + x * 1.48, 1.12 + height * 0.74, a.z + lz + z * 1.48);
      for (const rail of rails)
        rail.wall.visible =
          rail.side * (rail.axis ? camera.position.x : camera.position.z) < (rail.axis ? 26.78 : 17.78);
    }
  }
  let count = 0;
  for (let i = 0; i < 25; i++) {
    const j = 100 + i * 3,
      v = state.v;
    if (v[j + 2]) continue;
    const x = v[j] / 1000,
      z = v[j + 1] / 1000;
    temp.position.set(x, floorY(x, z) + 0.81 + 0.12 * sin(t * 3 + i), z);
    temp.scale.set(0.31, 0.35, 0.26);
    temp.rotation.set(0, t * 2 + i, -0.4);
    temp.updateMatrix();
    beans.setMatrixAt(count++, temp.matrix);
  }
  beans.count = count;
  beans.instanceMatrix.needsUpdate = true;
  bursts = bursts.filter((b) => now - b.start < 460).slice(-10);
  count = 0;
  for (const b of bursts)
    for (let k = 0; k < 6; k++) {
      const u = (now - b.start) / 460,
        d = b.size * u;
      temp.position.set(b.x + sin((k * TAU) / 6) * d, b.y + 0.2 + 0.55 * u, b.z + cos((k * TAU) / 6) * d);
      temp.scale.setScalar(0.39 * (1 - u));
      temp.updateMatrix();
      puff.setMatrixAt(count++, temp.matrix);
    }
  puff.count = count;
  puff.instanceMatrix.needsUpdate = true;
  renderer.render(scene, camera);
  raf = requestAnimationFrame(frame);
}
export function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
  state = previous = null;
  windowStart = frames = 0;
}
export function fps() {
  return Math.round(
    measured || (windowStart ? (frames * 1000) / max(1, performance.now() - windowStart) : 0),
  );
}
