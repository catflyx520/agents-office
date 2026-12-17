// Ink-wash Three.js scene for the office map. It only draws and animates: the Office controller in app.js owns
// the roster, chat and statuses and drives this through the methods createInkScene returns. No network, no storage.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { deskSlots } from './inkLayout.js';
import { tr } from './i18n.js';

// Colors are authored as display values and written straight to the screen.
THREE.ColorManagement.enabled = false;

// Floor size, sea level, wall height, where the moon gate sits along the left wall, and how close counts as "near".
const X = 780, Y = 600, SEA = -78, WALL = 140, GATE = 190, NEAR = 120, INK = 0x2b2826, PAPER = '#f1e9d8';
const LAMP = { idle: '#b9b0a0', working: '#d9a441', done: '#5f8f6a' };
const SEAL = { idle: '闲', working: '忙', done: '成' };
const QUIPS = ['行到水穷处，坐看云起时', '海上生明月，上线共此时', '此 Bug 只应天上有', '且容我先泡一壶茶', '山重水复疑无路，重启一下又一村', '春眠不觉晓，测试挂多少', '两岸猿声啼不住，需求已改万重山'];
const MEOWS = ['喵？', '呼噜呼噜…', '（伸了个懒腰）'];
// Paper tone at the middle and the edge, and the color of the sun (or moon), for each time of day.
const SKY = {
  dawn: ['#f6e6cf', '#ecd3b4', 'rgba(224,122,66,.86)'],
  day: ['#f4ecdb', '#e6dac2', 'rgba(200,64,47,.88)'],
  dusk: ['#f3dcbd', '#dfbb96', 'rgba(188,58,40,.9)'],
  night: ['#cfccc2', '#aeaca4', 'rgba(251,247,234,.96)'],
};

const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;
const WORLD_VERTEX = `varying vec3 vN; varying vec3 vW; varying float vH;
void main() { vN = normalize(mat3(modelMatrix) * normal); vH = position.y + 0.5; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

function paint(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  return new THREE.CanvasTexture(canvas);
}

// Paper, the faintest far ridges and the sun or moon: a fixed backdrop behind the 3D scene.
function backdrop([middle, edge, body]) {
  return paint(1200, 760, (g, w, h) => {
    const bg = g.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, w * 0.7);
    bg.addColorStop(0, middle); bg.addColorStop(1, edge);
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const ridge = (p, top) => {
      const fade = g.createLinearGradient(0, top, 0, 300);
      fade.addColorStop(0, 'rgba(111,119,114,.3)'); fade.addColorStop(1, 'rgba(111,119,114,0)');
      g.fillStyle = fade; g.beginPath(); g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 4) g.quadraticCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3]);
      g.lineTo(p[p.length - 2], 300); g.lineTo(p[0], 300); g.closePath(); g.fill();
    };
    ridge([0, 210, 80, 120, 170, 150, 240, 60, 330, 130, 400, 90, 470, 160, 560, 110, 640, 170], 60);
    ridge([620, 190, 720, 70, 820, 140, 900, 40, 1000, 120, 1080, 90, 1200, 170], 40);
    g.fillStyle = body; g.beginPath(); g.arc(940, 86, 32, 0, Math.PI * 2); g.fill();
  });
}

// `stage` holds the canvas and a `.ink-tags` layer. Hooks: `start` [x, y] for the visitor, `pick(id)` when a
// name tag is clicked, `gateLine()` for what the moon gate says to a visitor who tries to leave.
// Throws when WebGL is unavailable, so the caller can keep its classic scene.
export function createInkScene(stage, hooks = {}) {
  const tagLayer = stage.querySelector('.ink-tags');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const skies = {};
  function setPhase(phase) {
    const key = SKY[phase] ? phase : 'day';
    scene.background = skies[key] = skies[key] || backdrop(SKY[key]);
  }
  setPhase('day');

  // The view looks a little above the floor so the peaks behind the house stay in frame.
  const center = new THREE.Vector3(X / 2, 110, Y / 2);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 6000);
  camera.position.copy(center).add(new THREE.Vector3(1120, 768, 1120));
  camera.lookAt(center);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(center);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minPolarAngle = 0.35; controls.maxPolarAngle = Math.PI / 2 - 0.12;
  // Stay on the open side of the house, so the walls never hide the room and the mountains stay behind it.
  controls.minAzimuthAngle = 0.1; controls.maxAzimuthAngle = Math.PI / 2 - 0.1;
  controls.minZoom = 0.6; controls.maxZoom = 3;

  // Landscape pieces are placed by `side` (to the right of the default view) and `depth` (behind the house).
  const place = (side, depth) => [X / 2 + (side - depth) * 0.7071, Y / 2 - (side + depth) * 0.7071];

  // Post pass: wobble every edge like a brush stroke and multiply in paper grain.
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const brush = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uPx; varying vec2 vUv;${NOISE}
void main() {
  vec2 px = vUv * uRes / uPx;
  vec2 d = vec2(noise(px * 0.045), noise(px * 0.045 + 37.0)) - 0.5;
  d += 0.5 * (vec2(noise(px * 0.11 + 11.0), noise(px * 0.11 + 71.0)) - 0.5);
  vec4 c = texture2D(tDiffuse, vUv + d * 3.2 * uPx / uRes);
  c.rgb *= 0.9 + 0.14 * (0.5 * noise(px * 0.9) + 0.5 * noise(px * 2.3));
  gl_FragColor = vec4(c.rgb, 1.0);
}`,
  });
  composer.addPass(brush);

  // Ink wash material: `amount` is how much ink sits on the paper (or on a mineral pigment `base`).
  // Faces turned away from the light hold more ink, and noise makes the wash blotchy.
  const washes = new Map();
  function wash(amount, base = PAPER) {
    const key = amount + base;
    if (!washes.has(key)) washes.set(key, new THREE.ShaderMaterial({
      uniforms: { uAmt: { value: amount }, uBase: { value: new THREE.Color(base) } },
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      vertexShader: WORLD_VERTEX,
      fragmentShader: `uniform float uAmt; uniform vec3 uBase; varying vec3 vN; varying vec3 vW;${NOISE}
void main() {
  float nl = dot(normalize(vN), normalize(vec3(-0.3, 0.9, 0.45))) * 0.5 + 0.5;
  float tone = 1.0 - smoothstep(0.3, 0.95, nl);
  float blot = 0.8 + 0.4 * noise(vW.xz * 0.05 + vW.y * 0.07);
  float w = clamp(uAmt * (0.45 + 1.25 * tone) * blot, 0.0, 0.96);
  gl_FragColor = vec4(mix(uBase, vec3(0.149, 0.133, 0.118), w), 1.0);
}`,
    }));
    return washes.get(key);
  }
  const LINE = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.8 });
  const flatInk = new THREE.MeshBasicMaterial({ color: 0x1f1d1b });
  const flatInkBoth = new THREE.MeshBasicMaterial({ color: 0x2b2826, side: THREE.DoubleSide });

  // World helpers take floor coordinates (x, y) and height z, like the design mock; Three.js is y-up.
  function solid(geo, mat, px, py, pz, edgeAngle = 1, parent = scene) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    parent.add(mesh);
    if (edgeAngle) {
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, edgeAngle), LINE);
      lines.position.copy(mesh.position);
      parent.add(lines);
    }
    return mesh;
  }
  function box(x, y, z, dx, dy, dz, mat, edges = true, parent = scene) {
    return solid(new THREE.BoxGeometry(dx, dz, dy), mat, x + dx / 2, z + dz / 2, y + dy / 2, edges ? 1 : 0, parent);
  }
  function decal(texture, x, z, w, h) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture }));
    mesh.position.set(x + w / 2, z + h / 2, 0.6);
    scene.add(mesh);
  }

  // The sea: a pale wash with broken wave strokes drifting across it, fading into blank paper far out.
  const sea = new THREE.Mesh(new THREE.CircleGeometry(1500, 64).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector2(X / 2, Y / 2) } },
    transparent: true, depthWrite: false,
    vertexShader: WORLD_VERTEX,
    fragmentShader: `uniform float uT; uniform vec2 uC; varying vec3 vW;${NOISE}
void main() {
  vec2 p = vW.xz;
  float band = sin((p.x + p.y) * 0.05 + noise(p * 0.012 + uT * 0.05) * 6.0 + uT * 0.6);
  float stroke = smoothstep(0.86, 0.98, band) * smoothstep(0.35, 0.7, noise(p * 0.02 - uT * 0.03));
  vec3 col = mix(vec3(0.945, 0.914, 0.847), vec3(0.27, 0.43, 0.5), 0.24 + 0.26 * noise(p * 0.004 + 3.0));
  col = mix(col, vec3(0.149, 0.133, 0.118), stroke * 0.5);
  gl_FragColor = vec4(col, 1.0 - smoothstep(560.0, 1300.0, length(p - uC)));
}`,
  }));
  sea.position.set(X / 2, SEA, Y / 2);
  sea.renderOrder = -3;
  scene.add(sea);

  // Peaks: boneless washes, darker toward the summit, dissolving into mist at the foot.
  function peak(x, z, radius, height, tone, seed) {
    const geo = new THREE.ConeGeometry(1, 1, 11, 6, true);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = 0.5 - p.getY(i); // 0 at the summit, 1 at the foot
      if (t < 0.01) continue;
      const rough = (Math.sin(p.getX(i) * 127.1 + p.getY(i) * 311.7 + p.getZ(i) * 74.7 + seed) * 43758.5453) % 1;
      const k = Math.pow(t, -0.3) * (1 + 0.28 * rough);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) + 0.04 * rough, p.getZ(i) * k);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uTone: { value: tone } },
      transparent: true,
      vertexShader: WORLD_VERTEX,
      fragmentShader: `uniform float uTone; varying vec3 vN; varying vec3 vW; varying float vH;${NOISE}
void main() {
  float nl = dot(normalize(vN), normalize(vec3(-0.3, 0.9, 0.45))) * 0.5 + 0.5;
  float shade = 1.0 - smoothstep(0.25, 0.9, nl);
  float blot = 0.7 + 0.6 * noise(vW.xz * 0.012 + vW.y * 0.02);
  float w = clamp(uTone * (0.5 + 1.0 * shade) * blot * (0.5 + 0.7 * vH), 0.0, 0.94);
  float a = smoothstep(0.05, 0.55, vH + 0.25 * (noise(vW.xz * 0.01) - 0.5));
  if (a < 0.03) discard;
  gl_FragColor = vec4(mix(vec3(0.945, 0.914, 0.847), vec3(0.16, 0.2, 0.2), w), a);
}`,
    }));
    mesh.scale.set(radius, height, radius * 0.8);
    mesh.position.set(x, SEA + height / 2, z);
    mesh.renderOrder = -2;
    scene.add(mesh);
  }
  function mountain(side, depth, radius, height, tone, seed) {
    [[0, 0, 1, 1], [-0.75, 0.2, 0.62, 0.6], [0.7, -0.15, 0.55, 0.48]].forEach(([ds, dd, kr, kh], i) => {
      const [x, z] = place(side + ds * radius, depth + dd * radius);
      peak(x, z, radius * kr, height * kh, tone, seed + i * 7.3);
    });
  }
  mountain(-760, 400, 190, 280, 0.55, 1);
  mountain(-430, 620, 220, 340, 0.52, 2);
  mountain(-60, 740, 240, 300, 0.44, 3);
  mountain(330, 680, 230, 330, 0.5, 4);
  mountain(700, 470, 200, 290, 0.52, 5);
  mountain(1010, 170, 170, 230, 0.5, 6);
  mountain(-1060, 140, 170, 220, 0.5, 7);

  // The house stands on a cliff above the sea, with dark rocks around its foot.
  box(-4, -4, SEA - 10, X - 4, Y - 4, 74, wash(0.62));
  box(-104, GATE - 44, SEA - 10, 100, 88, 74, wash(0.62));
  for (let i = 0; i < 6; i++) {
    peak(X + 16, 50 + i * 104, 44 + (i % 3) * 8, 84 - (i % 2) * 14, 0.9, 20 + i);
    peak(70 + i * 130, Y + 16, 44 + ((i + 1) % 3) * 8, 84 - ((i + 1) % 2) * 14, 0.9, 40 + i);
  }

  // Stone terrace with faint tile lines, and a small landing outside the moon gate
  box(-12, -12, -14, X + 12, Y + 12, 13.5, wash(0.5));
  box(-12, -12, -0.5, X + 12, Y + 12, 0.5, wash(0.05), false);
  box(-110, GATE - 50, -14, 98, 100, 13.5, wash(0.5));
  box(-110, GATE - 50, -0.5, 98, 100, 0.5, wash(0.05), false);
  {
    const pts = [];
    for (let v = 52; v < X; v += 52) pts.push(v, 0.3, 0, v, 0.3, Y);
    for (let v = 50; v < Y; v += 50) pts.push(0, 0.3, v, X, 0.3, v);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.16 })));
  }

  // Left wall with a real moon gate cut through it, back wall, dark tile caps
  {
    const shape = new THREE.Shape();
    shape.moveTo(-12, 0); shape.lineTo(Y, 0); shape.lineTo(Y, WALL); shape.lineTo(-12, WALL); shape.closePath();
    const gate = new THREE.Path();
    gate.absarc(GATE, 52, 46, 0, Math.PI * 2, true);
    shape.holes.push(gate);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 12, bevelEnabled: false, curveSegments: 40 });
    geo.rotateY(-Math.PI / 2);
    solid(geo, wash(0.04), 0, 0, 0, 30);
    const ring = new THREE.TorusGeometry(47.5, 2.4, 8, 56);
    ring.rotateY(Math.PI / 2);
    solid(ring, flatInk, 0.5, 52, GATE, 0);
  }
  box(0, -12, 0, X, 12, WALL, wash(0.04));
  box(-18, -18, WALL, 24, Y + 21, 8, wash(0.85));
  box(6, -18, WALL, X - 3, 24, 8, wash(0.85));

  // Back wall: lattice windows, hanging scroll, name plaque
  const lattice = paint(304, 216, (g, w, h) => {
    g.fillStyle = '#f6f1e3'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(38,34,30,.7)'; g.lineWidth = 3;
    for (let i = -h; i < w + h; i += 30) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
      g.beginPath(); g.moveTo(i + h, 0); g.lineTo(i, h); g.stroke();
    }
    g.strokeStyle = '#2b2826'; g.lineWidth = 12; g.strokeRect(0, 0, w, h);
  });
  [60, 180, 580, 680].forEach((x) => decal(lattice, x, 56, 84, 60));
  decal(paint(160, 352, (g, w, h) => {
    g.fillStyle = '#f8f4e8'; g.fillRect(0, 0, w, h);
    const mist = g.createLinearGradient(0, 0, 0, h);
    mist.addColorStop(0.22, 'rgba(70,82,76,0)'); mist.addColorStop(0.48, 'rgba(70,82,76,.6)');
    mist.addColorStop(0.62, 'rgba(70,82,76,.15)'); mist.addColorStop(0.78, 'rgba(70,82,76,0)');
    g.fillStyle = mist; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b5362a'; g.fillRect(118, 300, 22, 22);
    g.strokeStyle = '#2b2826'; g.lineWidth = 4; g.strokeRect(0, 0, w, h);
  }), 300, 30, 44, 96);
  box(297, 0, 126, 50, 2.5, 3, wash(0.9));
  box(297, 0, 27, 50, 2.5, 3, wash(0.9));
  decal(paint(384, 104, (g, w, h) => {
    g.fillStyle = '#2b2826'; g.fillRect(0, 0, w, h);
    g.fillStyle = PAPER; g.font = '700 46px Georgia, "Songti SC", serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Agents Office', w / 2, h / 2 + 2);
  }), 400, 90, 126, 34);

  // Straw mat in the open middle
  box(300, 250, 0, 210, 180, 1.2, wash(0.1, '#e6d7ae'));

  // Bamboo: jointed stalks with flat ink leaves, swaying a little
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(9, -4, 22, 0); leafShape.quadraticCurveTo(9, 3, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape);
  const bamboos = [];
  function bamboo(x, y, seed) {
    const group = new THREE.Group();
    let s = seed;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let k = 0; k < 3; k++) {
      const stalk = new THREE.Group();
      stalk.position.set((rnd() - 0.5) * 22, 0, (rnd() - 0.5) * 22);
      stalk.rotation.set((rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.12);
      const joints = 4 + Math.floor(rnd() * 2);
      for (let j = 0; j < joints; j++) {
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 30, 6), flatInk);
        seg.position.y = j * 33 + 15;
        stalk.add(seg);
        if (j < 1) continue;
        for (let n = 0; n < 3; n++) {
          const leaf = new THREE.Mesh(leafGeo, flatInkBoth);
          leaf.position.y = j * 33 + 31;
          leaf.rotation.set(0, rnd() * Math.PI * 2, (rnd() - 0.65) * 1.1);
          stalk.add(leaf);
        }
      }
      group.add(stalk);
    }
    group.position.set(x, 0, y);
    scene.add(group);
    bamboos.push(group);
  }
  bamboo(22, 22, 7);
  bamboo(X - 16, 18, 31);
  bamboo(-94, GATE - 34, 53);

  // Clouds: blank paper with a grey underside, drifting across the peaks and low over the water.
  const cloudTexture = paint(512, 256, (g) => {
    const puff = (x, y, r, rgb, alpha) => {
      const fill = g.createRadialGradient(x, y, r * 0.15, x, y, r);
      fill.addColorStop(0, `rgba(${rgb},${alpha})`); fill.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    };
    const lumps = [[110, 150, 70], [190, 120, 90], [280, 110, 100], [370, 135, 80], [430, 160, 55], [250, 165, 105]];
    lumps.forEach(([x, y, r]) => puff(x, y + 22, r, '96,106,104', 0.24));
    lumps.forEach(([x, y, r]) => puff(x, y, r, '248,243,231', 0.96));
  });
  const clouds = [[-600, 560, 50, 520, 9], [100, 640, 140, 600, 6], [720, 520, 30, 460, 8], [-220, 800, 280, 420, 5], [520, 760, 240, 380, 7], [-950, 220, -20, 420, 10], [300, -720, -66, 440, 12], [-560, -700, -68, 360, 11]]
    .map(([side, depth, height, width, speed]) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTexture, transparent: true, depthWrite: false }));
      sprite.scale.set(width, width / 2, 1);
      scene.add(sprite);
      return { sprite, side, depth, height, speed };
    });

  // Three cranes circling above the house
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -3); wingShape.quadraticCurveTo(12, -6, 27, 0); wingShape.quadraticCurveTo(12, 2, 0, 3);
  const wingGeo = new THREE.ShapeGeometry(wingShape).rotateX(-Math.PI / 2);
  const flock = new THREE.Group(), wings = [];
  [[0, 0, 0], [-24, 4, -28], [24, -3, -32]].forEach(([x, y, z]) => {
    const crane = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(2.4, 8, 6), flatInk);
    body.scale.set(1, 1, 5.5);
    crane.add(body);
    [1, -1].forEach((side) => {
      const wing = new THREE.Mesh(wingGeo, flatInkBoth);
      wing.scale.x = side;
      crane.add(wing);
      wings.push(wing);
    });
    crane.position.set(x, y, z);
    flock.add(crane);
  });
  flock.scale.setScalar(1.5);
  scene.add(flock);
  const flight = (a) => {
    const [x, z] = place(540 * Math.cos(a), 220 + 150 * Math.sin(a));
    return new THREE.Vector3(x, 250 + 18 * Math.sin(a * 2), z);
  };

  // A glow that sits on a working lantern
  const haloTexture = paint(128, 128, (g) => {
    const glow = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    glow.addColorStop(0, 'rgba(217,164,65,.75)'); glow.addColorStop(1, 'rgba(217,164,65,0)');
    g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
  });

  // Low writing table with laptop, cup and a status lantern, built as one group so it can leave with its owner.
  // Returns the seat, where a visitor stands, and the lantern.
  const stations = [];
  function station(x0, y0, dir, color, cushion) {
    const group = new THREE.Group();
    scene.add(group);
    const W = (a, b) => (dir === 'x' ? [x0 + a, y0 + b] : [x0 + b, y0 + a]);
    const L = (a, b, z, da, db, dz, mat, edges) => (dir === 'x' ? box(x0 + a, y0 + b, z, da, db, dz, mat, edges, group) : box(x0 + b, y0 + a, z, db, da, dz, mat, edges, group));
    const H = 20, seat = W(31, 48);
    if (cushion) solid(new THREE.CylinderGeometry(15, 15, 3, 28), wash(0.45), seat[0], 1.5, seat[1], 30, group);
    [[49, 4], [87, 4], [49, 89], [87, 89]].forEach((q) => L(q[0], q[1], 0, 3, 3, H, wash(0.7)));
    L(46, 0, H, 46, 96, 3, wash(0.3));
    L(66, 10, H + 3, 16, 20, 0.6, wash(0.02, '#f8f4e8'));
    L(47, 34, H + 3, 10, 28, 1.2, wash(0.1));
    L(57, 34, H + 3, 1.6, 28, 16, wash(0.22));
    L(58.6, 44, H + 8, 0.6, 8, 8, wash(0.14, color), false);
    L(70, 72, H + 3, 5, 5, 4, wash(0.05, '#f8f4e8'));
    const lantern = L(78, 82, H + 3, 7, 7, 10, wash(0.14, LAMP.idle));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture, transparent: true, depthWrite: false }));
    halo.scale.set(54, 54, 1);
    halo.position.copy(lantern.position);
    halo.visible = false;
    group.add(halo);
    const desk = { group, seat, stand: W(120, 50), lantern, halo, facing: dir === 'x' ? Math.PI / 2 : 0 };
    stations.push(desk);
    return desk;
  }

  // Brush figure: dark robe, pigment sash, pale head with an ink outline, topknot. Faces local +z.
  function figure(color, seated) {
    const group = new THREE.Group();
    const h = seated ? 34 : 52, top = 6.5, bottom = seated ? 16 : 13;
    const robe = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, 24), wash(0.95));
    robe.position.y = h / 2;
    group.add(robe);
    const radiusAt = (y) => bottom + (top - bottom) * (y / h);
    const sashY = h * 0.6;
    const sash = new THREE.Mesh(new THREE.CylinderGeometry(radiusAt(sashY + 2.2) + 0.7, radiusAt(sashY - 2.2) + 0.7, 4.4, 24), wash(0.14, color));
    sash.position.y = sashY;
    group.add(sash);
    [-1, 1].forEach((side) => {
      const sleeve = new THREE.Mesh(new THREE.SphereGeometry(5, 12, 10), wash(0.8));
      sleeve.scale.set(0.85, 2.2, 1);
      sleeve.position.set(side * (radiusAt(sashY) + 2), sashY + 3, 1);
      group.add(sleeve);
    });
    const headY = h + 6.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(8, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf3ead8 }));
    head.position.y = headY;
    group.add(head);
    const outline = new THREE.Mesh(new THREE.SphereGeometry(8.9, 24, 16), new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide }));
    outline.position.y = headY;
    group.add(outline);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(8.6, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), flatInk);
    hair.position.y = headY;
    hair.rotation.x = -0.4;
    group.add(hair);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(3.3, 12, 10), flatInk);
    bun.position.set(0, headY + 9, -2);
    group.add(bun);
    [-1, 1].forEach((side) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 6), flatInk);
      eye.position.set(side * 2.9, headY - 0.5, 7.6);
      group.add(eye);
    });
    group.userData.height = headY + 9;
    group.userData.sash = sash;
    scene.add(group);
    return group;
  }

  // A fisherman's boat crossing the sea in front of the cliff
  const boat = new THREE.Group();
  {
    const hull = new THREE.Shape();
    hull.moveTo(-36, 9); hull.quadraticCurveTo(0, -9, 36, 9); hull.lineTo(22, 6); hull.lineTo(-22, 6); hull.closePath();
    boat.add(new THREE.Mesh(new THREE.ExtrudeGeometry(hull, { depth: 14, bevelEnabled: false }).translate(0, 0, -7), flatInk));
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 56, 6), flatInk);
    mast.position.set(4, 32, 0);
    boat.add(mast);
    const sail = new THREE.Shape();
    sail.moveTo(6, 10); sail.lineTo(6, 58); sail.quadraticCurveTo(34, 40, 30, 10); sail.closePath();
    const sailGeo = new THREE.ShapeGeometry(sail);
    boat.add(new THREE.Mesh(sailGeo, new THREE.MeshBasicMaterial({ color: 0xf6f0e2, side: THREE.DoubleSide })));
    boat.add(new THREE.LineSegments(new THREE.EdgesGeometry(sailGeo), LINE));
    const fisher = figure('#8a8478', true);
    fisher.scale.setScalar(0.5);
    fisher.position.set(-16, 4, 0);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(15, 7, 16), flatInk);
    hat.position.y = fisher.userData.height - 2;
    fisher.add(hat);
    boat.add(fisher);
    boat.rotation.y = Math.PI / 4;
    boat.scale.setScalar(1.3);
    scene.add(boat);
  }

  // Name tags are HTML laid over the canvas and re-projected every frame. `status` is the standing line above a
  // tag (what a teammate is working on); a quip covers it for a moment and then gives way to it again.
  const tags = [];
  function refresh(entry) {
    if (entry.timer) return;
    entry.say.textContent = entry.status;
    entry.say.hidden = !entry.status;
  }
  function quip(entry, text, ms = 2600) {
    clearTimeout(entry.timer);
    entry.say.textContent = text;
    entry.say.hidden = false;
    entry.timer = setTimeout(() => { entry.timer = null; refresh(entry); }, ms);
  }
  function tag(name, seal, target, onClick) {
    const el = document.createElement('div');
    el.className = 'ink-tag';
    const say = document.createElement('div');
    say.className = 'ink-say';
    say.hidden = true;
    const label = document.createElement(onClick ? 'button' : 'div');
    label.className = 'ink-name';
    label.hidden = !name && !seal;
    const mark = document.createElement('span');
    mark.className = 'ink-seal';
    mark.textContent = seal;
    const text = document.createTextNode(name);
    label.append(mark, text);
    if (onClick) { label.type = 'button'; label.addEventListener('click', onClick); }
    el.append(say, label);
    tagLayer.append(el);
    const entry = { el, say, mark, name: text, target, status: '', timer: null };
    tags.push(entry);
    return entry;
  }

  // Walkers move toward a floor target at a steady pace, then on to the next stop of their path. A stop is
  // { at: [x, y], say }; arriving at one with `say` shows it on the walker's tag and holds for a beat.
  function walker(color, x, y) {
    const body = figure(color, false);
    body.position.set(x, 0, y);
    body.rotation.y = Math.PI / 4;
    return { body, target: new THREE.Vector3(x, 0, y), path: [], stop: null, wait: 0, tag: null };
  }
  function step(actor, dt, speed) {
    const to = actor.target.clone().sub(actor.body.position).setY(0), dist = to.length();
    let moving = dist > 0.5;
    if (moving) {
      actor.body.position.add(to.multiplyScalar(Math.min(1, (speed * dt) / dist)));
      actor.body.rotation.y = Math.atan2(to.x, to.z);
    } else if (actor.stop) {
      if (actor.stop.say && actor.tag) { quip(actor.tag, actor.stop.say); actor.wait = 0.5; }
      actor.stop = null;
    } else if (actor.wait > 0) {
      actor.wait -= dt;
    } else if (actor.path.length) {
      actor.stop = actor.path.shift();
      actor.target.set(actor.stop.at[0], 0, actor.stop.at[1]);
      moving = true;
    }
    actor.body.position.y = moving ? Math.abs(Math.sin(performance.now() / 70)) * 1.6 : 0;
    return moving || !!actor.stop || actor.wait > 0 || actor.path.length > 0;
  }

  // The team. The PM stands by its own desk and walks out to hand over work; every other teammate takes the
  // next free desk. Once the office has opened, a new teammate walks in through the moon gate and sits down.
  // shortcut: walkers go in straight lines through furniture; add path finding if that starts to matter.
  // shortcut: teammates beyond the last desk (14 on this floor) are not drawn; grow the floor if a team gets there.
  const slots = deskSlots(X, Y), owners = slots.map(() => null);
  const pmDesk = station(40, 40, 'x', '#b5362a', false);
  const agents = {};
  const newcomers = [];
  let opened = false;
  function hire(member, walkIn) {
    let entry;
    const pick = () => {
      if (hooks.pick) hooks.pick(member.id);
      quip(entry.tag, tr(QUIPS[Math.floor(Math.random() * QUIPS.length)]));
    };
    if (member.id === 'pm') {
      const actor = walker(member.color, pmDesk.stand[0], pmDesk.stand[1]);
      entry = agents.pm = { color: member.color, state: 'idle', desk: pmDesk, actor, body: actor.body };
      entry.tag = actor.tag = tag(member.name, SEAL.idle, actor.body, pick);
      return;
    }
    const slot = owners.indexOf(null);
    if (slot < 0) return;
    owners[slot] = member.id;
    const desk = station(slots[slot].x, slots[slot].y, slots[slot].dir, member.color, true);
    const sit = () => {
      const body = figure(member.color, true);
      body.position.set(desk.seat[0], 3, desk.seat[1]);
      body.rotation.y = desk.facing;
      return body;
    };
    entry = agents[member.id] = { color: member.color, state: 'idle', desk, slot };
    if (!walkIn) {
      entry.body = sit();
      entry.tag = tag(member.name, SEAL.idle, entry.body, pick);
      return;
    }
    const guest = entry.guest = walker(member.color, -70, GATE);
    entry.body = guest.body;
    entry.tag = tag(member.name, '新', guest.body, pick);
    quip(entry.tag, tr('新人报到'));
    guest.path = [{ at: [36, GATE] }, { at: desk.seat }];
    guest.arrive = () => {
      scene.remove(guest.body);
      entry.guest = null;
      entry.body = entry.tag.target = sit();
      entry.tag.mark.textContent = SEAL[entry.state];
    };
    newcomers.push(guest);
  }
  function fire(id) {
    const entry = agents[id];
    scene.remove(entry.body);
    if (entry.slot === undefined) setLamp(pmDesk, 'idle');
    else {
      scene.remove(entry.desk.group);
      stations.splice(stations.indexOf(entry.desk), 1);
      owners[entry.slot] = null;
    }
    if (entry.guest) newcomers.splice(newcomers.indexOf(entry.guest), 1);
    clearTimeout(entry.tag.timer);
    entry.tag.el.remove();
    tags.splice(tags.indexOf(entry.tag), 1);
    delete agents[id];
  }
  function setLamp(desk, state) {
    desk.lantern.material = wash(0.14, LAMP[state]);
    desk.halo.visible = state === 'working';
  }
  function setStatus(id, status, label) {
    const entry = agents[id], state = LAMP[status] ? status : 'idle';
    if (!entry) return;
    entry.state = state;
    setLamp(entry.desk, state);
    entry.tag.mark.textContent = SEAL[state];
    entry.tag.status = label || '';
    refresh(entry.tag);
  }
  // `list` is the roster in display order: [{ id, name, color }], the PM under the id 'pm'.
  function setTeam(list) {
    const wanted = new Map(list.map((member) => [member.id, member])), kept = {};
    Object.keys(agents).forEach((id) => {
      const member = wanted.get(id);
      if (member && member.color === agents[id].color) return;
      if (member) kept[id] = [agents[id].state, agents[id].tag.status];
      fire(id);
    });
    list.forEach((member) => {
      if (agents[member.id]) { agents[member.id].tag.name.textContent = member.name; return; }
      hire(member, opened && !kept[member.id]);
      if (kept[member.id]) setStatus(member.id, ...kept[member.id]);
    });
    if (list.length) opened = true;
  }
  // The manager walks to a teammate's desk, says `label` there, and goes home after the last hand-over.
  function delegate(fromId, toId, label) {
    const from = agents[fromId], to = agents[toId];
    if (!from || !from.actor || !to || from === to) return;
    const path = from.actor.path;
    if (path.length && path[path.length - 1].home) path.pop();
    path.push({ at: to.desk.stand, say: label }, { at: from.desk.stand, home: true });
  }

  // The visitor
  const inside = (v, max) => Math.max(10, Math.min(max - 10, Number.isFinite(v) ? v : max * 0.6));
  const start = hooks.start || [];
  const you = walker('#c9962e', inside(start[0], X), inside(start[1], Y));
  const youTag = tag('YOU', '客', you.body);
  const gateTag = tag('', '', { position: new THREE.Vector3(0, 0, GATE), userData: { height: 104 } });
  let input = [0, 0], nearId = null, atGate = false;
  // shortcut: no collision with furniture, only the terrace edge; add it if walking through desks bothers people.
  function walkVisitor() {
    const [ahead, side] = input;
    if (!ahead && !side) { you.target.copy(you.body.position).setY(0); return; }
    const fwd = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const move = fwd.clone().multiplyScalar(ahead).add(new THREE.Vector3(-fwd.z, 0, fwd.x).multiplyScalar(side)).normalize();
    you.target.copy(you.body.position).setY(0).addScaledVector(move, 40);
    you.target.x = inside(you.target.x, X);
    you.target.z = inside(you.target.z, Y);
    // Pushing out through the moon gate gets a remark, once per visit to the gate.
    const p = you.body.position;
    if (p.x < 18 && Math.abs(p.z - GATE) < 46 && move.x < -0.3) {
      if (!atGate && hooks.gateLine) quip(gateTag, hooks.gateLine(), 4200);
      atGate = true;
    }
  }
  function teleport(id) {
    const entry = agents[id];
    if (!entry) return;
    you.body.position.set(inside(entry.desk.stand[0] + 14, X), 0, inside(entry.desk.stand[1] + 26, Y));
    you.target.copy(you.body.position);
  }

  // The office cat wanders, naps, and greets the visitor.
  const cat = { body: new THREE.Group(), target: new THREE.Vector3(330, 0, 300), path: [], nap: 2, greeted: false };
  {
    const part = (geo, x, y, z, mat = flatInk) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); cat.body.add(m); return m; };
    part(new THREE.SphereGeometry(6, 16, 12), 0, 6, 0).scale.set(0.85, 0.8, 1.5);
    part(new THREE.SphereGeometry(4.6, 14, 10), 0, 10, 8);
    [-1, 1].forEach((side) => {
      part(new THREE.ConeGeometry(1.8, 4, 4), side * 2.6, 14.5, 8);
      part(new THREE.SphereGeometry(0.8, 6, 5), side * 1.8, 10.6, 12.2, new THREE.MeshBasicMaterial({ color: 0xf3ead8 }));
    });
    part(new THREE.CylinderGeometry(0.9, 0.9, 12, 6), 0, 11, -9).rotation.x = -0.5;
    cat.body.position.copy(cat.target);
    cat.body.userData.height = 16;
    scene.add(cat.body);
  }
  const catTag = tag('墨团', '猫', cat.body, () => quip(catTag, tr(MEOWS[Math.floor(Math.random() * MEOWS.length)])));

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight, ratio = renderer.getPixelRatio();
    if (!w || !h) return;
    // Keep the whole house and the peaks behind it in view: at least 840 world units tall and 1150 wide.
    const view = Math.max(840, (1150 * h) / w);
    camera.left = (-view * w) / h / 2; camera.right = (view * w) / h / 2;
    camera.top = view / 2; camera.bottom = -view / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    brush.uniforms.uRes.value.set(w * ratio, h * ratio);
    brush.uniforms.uPx.value = ratio;
  }
  new ResizeObserver(resize).observe(stage);

  const point = new THREE.Vector3();
  const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    // Walkers never overshoot their target, so a long frame (slow device, background tab) just lets them catch up.
    const dt = Math.min(0.5, (now - last) / 1000), t = now / 1000;
    last = now;
    walkVisitor();
    step(you, dt, 150);
    if (agents.pm) step(agents.pm.actor, dt, 380); // brisk: a wave of hand-overs arrives all at once
    for (let i = newcomers.length - 1; i >= 0; i--) {
      if (!step(newcomers[i], dt, 150)) newcomers.splice(i, 1)[0].arrive();
    }
    if (!step(cat, dt, 55) && (cat.nap -= dt) < 0) {
      cat.target.set(40 + Math.random() * (X - 80), 0, 160 + Math.random() * (Y - 200));
      cat.nap = 2 + Math.random() * 5;
    }
    const here = you.body.position;
    const purring = flatDistance(cat.body.position, here) < 50;
    if (purring && !cat.greeted) quip(catTag, tr('喵～'));
    cat.greeted = purring;
    if (here.x > 90 || Math.abs(here.z - GATE) > 110) atGate = false;
    nearId = null;
    let reach = NEAR;
    for (const id in agents) {
      const d = flatDistance(agents[id].body.position, here);
      if (d < reach) { reach = d; nearId = id; }
    }

    sea.material.uniforms.uT.value = t;
    clouds.forEach((c) => {
      c.side += c.speed * dt;
      if (c.side > 1300) c.side = -1300;
      const [x, z] = place(c.side, c.depth);
      c.sprite.position.set(x, c.height, z);
    });
    flock.position.copy(flight(t / 9));
    const heading = flight(t / 9 + 0.02).sub(flock.position);
    flock.rotation.y = Math.atan2(heading.x, heading.z);
    wings.forEach((wing, i) => { wing.rotation.z = wing.scale.x * Math.sin(t * 5 + i) * 0.55; });
    const [bx, bz] = place(((t * 10 + 700) % 2200) - 1100, -560);
    boat.position.set(bx, SEA + 2 + Math.sin(t * 1.3) * 1.5, bz);
    boat.rotation.z = Math.sin(t * 1.1) * 0.04;
    bamboos.forEach((b, i) => { b.rotation.z = Math.sin(now / 1400 + i * 2) * 0.03; });
    stations.forEach((d) => { d.halo.material.opacity = 0.7 + 0.3 * Math.sin(now / 260); });

    controls.update();
    composer.render();
    const w = stage.clientWidth, h = stage.clientHeight;
    tags.forEach((entry) => {
      point.copy(entry.target.position).setY(entry.target.position.y + entry.target.userData.height + 4).project(camera);
      entry.el.style.transform = `translate(${((point.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-point.y * 0.5 + 0.5) * h).toFixed(1)}px) translate(-50%, -100%)`;
    });
  }
  requestAnimationFrame(frame);

  return {
    setTeam, setStatus, delegate, teleport, setPhase,
    // Walk the visitor: `ahead` and `side` are -1, 0 or 1, relative to the camera.
    steer(ahead, side) { input = [ahead, side]; },
    near: () => nearId,
    position: () => [you.body.position.x, you.body.position.z],
    // The standing line above the visitor, such as "press E to chat".
    prompt(text) { youTag.status = text || ''; refresh(youTag); },
    setPlayer(name, color) {
      youTag.name.textContent = name;
      you.body.userData.sash.material = wash(0.14, color);
    },
  };
}
