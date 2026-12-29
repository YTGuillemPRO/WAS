// ============================================================
// WAS 3D — We Are Soccer Network playable 3D soccer game
// 5v5 matches vs CPU · Three.js · keyboard + touch controls
// ============================================================
import * as THREE from "three";

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ---------- Constants ----------
const FIELD_X = 32;          // half length (goals at ±32)
const FIELD_Z = 21;          // half width
const GOAL_HALF = 4.5;       // goal half width
const GOAL_H = 2.6;
const BALL_R = 0.34;
const PLAYER_R = 0.55;

const OPPONENTS = [
  { name: "Detroit Reds", short: "DET", shirt: 0xd92038, shorts: 0x141414, badge: "" },
  { name: "Michigan Blues", short: "MIC", shirt: 0x2563eb, shorts: 0xf5f5f5, badge: "blue" },
  { name: "Golden Stars", short: "GLD", shirt: 0xf5b301, shorts: 0x141414, badge: "gold" },
];
const DIFFS = [
  { oppSpeed: 6.9, oppSprint: 9.6, shootErr: 2.7, stealRate: 0.55, passIQ: 0.35, shootRange: 14 },
  { oppSpeed: 7.9, oppSprint: 11.0, shootErr: 1.7, stealRate: 0.85, passIQ: 0.60, shootRange: 16.5 },
  { oppSpeed: 8.7, oppSprint: 12.2, shootErr: 1.0, stealRate: 1.30, passIQ: 0.85, shootRange: 19 },
];
const FORMATION = [
  ["GK", -28, 0], ["DF", -15, -8], ["DF", -15, 8], ["MF", -3, 0], ["FW", 9, 0],
];

// ---------- Game state ----------
const G = {
  mode: "menu", // menu | playing | paused | goal | ended
  duration: 120, difficulty: 1, opponent: 0,
  elapsed: 0, scores: [0, 0], shots: [0, 0],
  possTime: [0, 0], goalT: 0, concedTeam: 0, celebrateTeam: -1,
  switchT: 0, charge: 0, charging: false, stamina: 100,
  lastMinute: -1, lastPossLabel: "",
};
let controlled = null;
const players = [];
const ball = {
  mesh: null, pos: V3(0, BALL_R, 0), vel: V3(),
  owner: null, ignore: null, ignoreT: 0, lastTouch: 0, postCd: 0, bounceCd: 0,
};

// ---------- Audio (generated, no assets) ----------
const Snd = {
  ctx: null, muted: false, master: null, noiseBuf: null,
  init() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // crowd ambience loop
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 420;
    const g = this.ctx.createGain(); g.gain.value = 0.028;
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start();
  },
  whistle(count = 1, longLast = false) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < count; i++) {
      const t = t0 + i * 0.32;
      const dur = longLast && i === count - 1 ? 0.65 : 0.18;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = "square";
      o.frequency.setValueAtTime(2350, t);
      o.frequency.exponentialRampToValueAtTime(2050, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
      g.gain.setValueAtTime(0.11, t + dur - 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.05);
    }
  },
  kick(power = 0.6) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(165, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.12);
    g.gain.setValueAtTime(0.22 * power + 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.16);
  },
  post() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = "triangle"; o.frequency.value = 920;
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.45);
  },
  cheer() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.Q.value = 0.6;
    bp.frequency.setValueAtTime(450, t);
    bp.frequency.exponentialRampToValueAtTime(1300, t + 0.25);
    bp.frequency.exponentialRampToValueAtTime(700, t + 2.2);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 2.5);
  },
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
    $("muteBtn").textContent = m ? "🔇" : "🔊";
  },
};

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
$("gameMount").appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05090f);
scene.fog = new THREE.Fog(0x06110b, 75, 170);

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 400);
camera.position.set(0, 26, 38);
const camLook = V3(0, 0, 0);

const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x1c2b1c, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.9);
sun.position.set(26, 40, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -45; sun.shadow.camera.right = 45;
sun.shadow.camera.top = 35; sun.shadow.camera.bottom = -35;
sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0004;
scene.add(sun);
[[-32, 22], [32, -22]].forEach(([x, z]) => {
  const spot = new THREE.SpotLight(0xfff4d6, 0.55, 160, 0.75, 1);
  spot.position.set(x, 26, z);
  spot.target.position.set(0, 0, 0);
  scene.add(spot); scene.add(spot.target);
});

// ---------- Canvas texture helpers ----------
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

const pitchTex = canvasTex(1024, 680, (g, W, H) => {
  const PX = (x) => ((x + 34) / 68) * W;
  const PZ = (z) => ((z + 22.5) / 45) * H;
  const SX = W / 68, SZ = H / 45;
  g.fillStyle = "#0d3d20"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#1e8a3e";
  g.fillRect(PX(-FIELD_X), PZ(-FIELD_Z), FIELD_X * 2 * SX, FIELD_Z * 2 * SZ);
  // mow stripes
  for (let i = 0; i < 16; i++) {
    if (i % 2) continue;
    g.fillStyle = "rgba(255,255,255,0.055)";
    g.fillRect(PX(-FIELD_X + i * 4), PZ(-FIELD_Z), 4 * SX, FIELD_Z * 2 * SZ);
  }
  g.strokeStyle = "rgba(255,255,255,0.92)"; g.lineWidth = 4;
  g.strokeRect(PX(-FIELD_X), PZ(-FIELD_Z), FIELD_X * 2 * SX, FIELD_Z * 2 * SZ);
  // halfway + centre circle
  g.beginPath(); g.moveTo(PX(0), PZ(-FIELD_Z)); g.lineTo(PX(0), PZ(FIELD_Z)); g.stroke();
  g.beginPath(); g.arc(PX(0), PZ(0), 9 * SX, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#fff";
  g.beginPath(); g.arc(PX(0), PZ(0), 5, 0, Math.PI * 2); g.fill();
  // boxes both ends
  [-1, 1].forEach((s) => {
    const gx = s * FIELD_X;
    g.strokeRect(Math.min(PX(gx), PX(gx - s * 11)), PZ(-13), 11 * SX, 26 * SZ);
    g.strokeRect(Math.min(PX(gx), PX(gx - s * 4.5)), PZ(-7.5), 4.5 * SX, 15 * SZ);
    g.beginPath(); g.arc(PX(gx - s * 8), PZ(0), 4, 0, Math.PI * 2); g.fill();
  });
  // corner arcs
  [[-FIELD_X, -FIELD_Z], [FIELD_X, -FIELD_Z], [-FIELD_X, FIELD_Z], [FIELD_X, FIELD_Z]].forEach(([x, z]) => {
    g.beginPath(); g.arc(PX(x), PZ(z), 1 * SX, 0, Math.PI * 2); g.stroke();
  });
});
pitchTex.colorSpace = THREE.SRGBColorSpace;

const crowdTex = canvasTex(512, 256, (g, W, H) => {
  g.fillStyle = "#0a1410"; g.fillRect(0, 0, W, H);
  const cols = ["#c9d4c5", "#8fa398", "#57705f", "#d8c9a3", "#7d94b8", "#b8574a", "#e5e8e2", "#3f5a49"];
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = cols[(Math.random() * cols.length) | 0];
    g.fillRect(Math.random() * W, Math.random() * H, 2.6, 3.4);
  }
  for (let i = 0; i < 7; i++) { // banners
    g.fillStyle = ["#14532d", "#f5c518", "#ffffff", "#14532d"][(Math.random() * 4) | 0];
    g.fillRect(Math.random() * (W - 90), Math.random() * H * 0.7, 78, 15);
  }
});
crowdTex.wrapS = crowdTex.wrapT = THREE.RepeatWrapping;
crowdTex.repeat.set(7, 1);

function boardTexture(bg, fg, main, sub, stripe) {
  return canvasTex(1024, 110, (g, W, H) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = stripe; g.fillRect(0, 0, W, 10);
    g.fillStyle = fg; g.textAlign = "center";
    g.font = "700 58px Oswald, Arial, sans-serif";
    g.fillText(main, W / 2, 66);
    g.font = "600 24px Oswald, Arial, sans-serif";
    g.globalAlpha = 0.75;
    g.fillText(sub, W / 2, 98);
  });
}
const boardTexs = [
  boardTexture("#0b3d1e", "#ffffff", "WAS 3D", "WE ARE SOCCER NETWORK", "#f5c518"),
  boardTexture("#f5c518", "#141414", "GOAL!", "LIVE EVERY SUNDAY", "#14532d"),
  boardTexture("#f2f5f1", "#14532d", "MICHIGAN SOCCER", "ALL MICHIGAN · ALL THE TIME", "#22c55e"),
  boardTexture("#111111", "#22c55e", "@WEARESOCCERSHOW", "FOLLOW THE SHOW", "#ffffff"),
];
const ballTex = canvasTex(256, 128, (g, W, H) => {
  g.fillStyle = "#f8f8f8"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#141414";
  for (let i = 0; i < 16; i++) {
    const x = Math.random() * W, y = Math.random() * H, r = rand(9, 15);
    g.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      k === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath(); g.fill();
  }
});
const netTex = canvasTex(128, 128, (g, W, H) => {
  g.clearRect(0, 0, W, H);
  g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 1.6;
  for (let i = 0; i <= 8; i++) {
    g.beginPath(); g.moveTo((i * W) / 8, 0); g.lineTo((i * W) / 8, H); g.stroke();
    g.beginPath(); g.moveTo(0, (i * H) / 8); g.lineTo(W, (i * H) / 8); g.stroke();
  }
});
netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
netTex.repeat.set(6, 2);

// ---------- Stadium ----------
{
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(110, 80), new THREE.MeshStandardMaterial({ color: 0x0a3018, roughness: 1 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.03; apron.receiveShadow = true;
  scene.add(apron);

  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(68, 45), new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.95 }));
  pitch.rotation.x = -Math.PI / 2; pitch.receiveShadow = true;
  scene.add(pitch);

  // ad boards
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });
  const faceMats = boardTexs.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }));
  function board(len, x, z, rotY, idx) {
    const m = faceMats[idx % faceMats.length];
    const mats = [edgeMat, edgeMat, edgeMat, edgeMat, m, m];
    const b = new THREE.Mesh(new THREE.BoxGeometry(len, 1.05, 0.35), mats);
    b.position.set(x, 0.52, z); b.rotation.y = rotY;
    scene.add(b);
  }
  for (let i = 0; i < 4; i++) {
    const cx = -24.75 + i * 16.5;
    board(16.2, cx, -22.9, 0, i);
    board(16.2, cx, 22.9, 0, i + 1);
  }
  for (let i = 0; i < 3; i++) {
    const cz = -14 + i * 14;
    board(13.7, -36.2, cz, Math.PI / 2, i + 2);
    board(13.7, 36.2, cz, Math.PI / 2, i);
  }

  // stands
  const standMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 1 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0d1512, roughness: 1 });
  function stand(wdt, hgt, dep, x, y, z, rx, rz) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(wdt, hgt, dep), [darkMat, darkMat, darkMat, darkMat, standMat, standMat]);
    s.position.set(x, y, z); s.rotation.x = rx; s.rotation.z = rz;
    scene.add(s);
  }
  stand(84, 10, 7, 0, 5.4, -30.5, 0.22, 0);
  stand(84, 10, 7, 0, 5.4, 30.5, -0.22, 0);
  stand(7, 10, 62, -42.5, 5.4, 0, 0, -0.22);
  stand(7, 10, 62, 42.5, 5.4, 0, 0, 0.22);

  // floodlights
  const lampTex = canvasTex(256, 128, (g, W, H) => {
    g.fillStyle = "#15181c"; g.fillRect(0, 0, W, H);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
      const grd = g.createRadialGradient(32 + c * 64, 32 + r * 64, 2, 32 + c * 64, 32 + r * 64, 26);
      grd.addColorStop(0, "#ffffff"); grd.addColorStop(0.5, "#fff3c4"); grd.addColorStop(1, "rgba(255,240,180,0)");
      g.fillStyle = grd;
      g.beginPath(); g.arc(32 + c * 64, 32 + r * 64, 26, 0, Math.PI * 2); g.fill();
    }
  });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.6, metalness: 0.5 });
  [[-40, -28], [40, -28], [-40, 28], [40, 28]].forEach(([x, z]) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 16, 10), poleMat);
    pole.position.set(x, 8, z);
    scene.add(pole);
    const head = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.7, 0.3), poleMat);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.5), new THREE.MeshBasicMaterial({ map: lampTex }));
    face.position.z = 0.17;
    head.add(plate); head.add(face);
    head.position.set(x, 16.4, z);
    head.lookAt(0, 1, 0);
    scene.add(head);
  });

  // stars
  const starGeo = new THREE.BufferGeometry();
  const sp = new Float32Array(420 * 3);
  for (let i = 0; i < 420; i++) {
    const a = Math.random() * Math.PI * 2, r = rand(90, 150);
    sp[i * 3] = Math.cos(a) * r;
    sp[i * 3 + 1] = rand(38, 110);
    sp[i * 3 + 2] = Math.sin(a) * r;
  }
  starGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xbcd3ff, size: 1.4, sizeAttenuation: true, transparent: true, opacity: 0.8 })));
}

function buildGoal(side) {
  const grp = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.35, metalness: 0.1 });
  const post = (x, z, h, r = 0.09) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 12), white);
    p.position.set(x, h / 2, z); p.castShadow = true; grp.add(p);
  };
  post(0, -GOAL_HALF, GOAL_H); post(0, GOAL_HALF, GOAL_H);
  post(side * 2.3, -GOAL_HALF, GOAL_H, 0.05); post(side * 2.3, GOAL_HALF, GOAL_H, 0.05);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, GOAL_HALF * 2 + 0.18, 12), white);
  bar.rotation.x = Math.PI / 2; bar.position.set(0, GOAL_H, 0); bar.castShadow = true;
  grp.add(bar);
  [-GOAL_HALF, GOAL_HALF].forEach((z) => {
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 8), white);
    top.rotation.z = Math.PI / 2; top.position.set(side * 1.15, GOAL_H, z);
    grp.add(top);
  });
  const netMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HALF * 2, GOAL_H), netMat);
  back.rotation.y = Math.PI / 2; back.position.set(side * 2.3, GOAL_H / 2, 0);
  grp.add(back);
  [-GOAL_HALF, GOAL_HALF].forEach((z) => {
    const sMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, GOAL_H), netMat);
    sMesh.position.set(side * 1.15, GOAL_H / 2, z);
    grp.add(sMesh);
  });
  const topNet = new THREE.Mesh(new THREE.PlaneGeometry(2.3, GOAL_HALF * 2), netMat);
  topNet.rotation.x = -Math.PI / 2; topNet.position.set(side * 1.15, GOAL_H, 0);
  grp.add(topNet);
  grp.position.x = side * FIELD_X;
  scene.add(grp);
}
buildGoal(-1);
buildGoal(1);

// ---------- Players ----------
const SKINS = [0xf2c89b, 0xe0ac84, 0xc68642, 0x8d5524, 0xffdbac, 0xa0663a];
const HAIRS = [0x1a120b, 0x3b2314, 0x0d0d0d, 0x6b4423, 0xb08d57, 0x241a12];

function createPlayerMesh(kit, idx) {
  const grp = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: SKINS[idx % SKINS.length], roughness: 0.75 });
  const hairMat = new THREE.MeshStandardMaterial({ color: HAIRS[idx % HAIRS.length], roughness: 0.95 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: kit.shirt, roughness: 0.85 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: kit.shorts, roughness: 0.9 });
  const accentMat = new THREE.MeshStandardMaterial({ color: kit.accent, roughness: 0.6 });

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.37, 0.78, 14), shirtMat);
  torso.position.y = 1.48;
  grp.add(torso);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.335, 0.15, 14), accentMat);
  band.position.y = 1.66;
  grp.add(band);
  const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.39, 0.44, 14), shortsMat);
  shorts.position.y = 1.03;
  grp.add(shorts);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 18, 14), skinMat);
  head.position.set(0.02, 2.10, 0);
  grp.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.285, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
  hair.position.set(-0.03, 2.13, 0); hair.rotation.z = -0.35;
  grp.add(hair);

  const legGeo = new THREE.CylinderGeometry(0.085, 0.105, 0.92, 8);
  legGeo.translate(0, -0.46, 0);
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.5 });
  const mkLeg = (z) => {
    const leg = new THREE.Mesh(legGeo, skinMat);
    leg.position.set(0, 0.95, z);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.10, 0.14), shoeMat);
    shoe.position.set(0.06, -0.92, 0);
    leg.add(shoe);
    grp.add(leg);
    return leg;
  };
  const legL = mkLeg(0.17), legR = mkLeg(-0.17);

  const armGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.78, 8);
  armGeo.translate(0, -0.39, 0);
  const mkArm = (z) => {
    const arm = new THREE.Mesh(armGeo, skinMat);
    arm.position.set(0, 1.80, z);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.30, 8), shirtMat);
    sleeve.position.y = -0.12;
    arm.add(sleeve);
    grp.add(arm);
    return arm;
  };
  const armL = mkArm(0.44), armR = mkArm(-0.44);

  grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(grp);
  return { grp, legL, legR, armL, armR, shirtMat, shortsMat };
}

function createPlayers() {
  const wasKit = (role) => role === "GK"
    ? { shirt: 0xf5c518, shorts: 0x111111, accent: 0x111111 }
    : { shirt: 0x16c24d, shorts: 0x0b0f0c, accent: 0xffffff };
  const oppKit = (role) => role === "GK"
    ? { shirt: 0x7c3aed, shorts: 0x111111, accent: 0xffffff }
    : { shirt: OPPONENTS[G.opponent].shirt, shorts: OPPONENTS[G.opponent].shorts, accent: 0xffffff };

  [0, 1].forEach((team) => {
    const dir = team === 0 ? 1 : -1;
    FORMATION.forEach(([role, lx, lz], i) => {
      const kit = team === 0 ? wasKit(role) : oppKit(role);
      const mesh = createPlayerMesh(kit, team * 5 + i);
      const p = {
        team, role, dir, idx: i,
        home: V3(dir * lx, 0, lz),
        pos: V3(dir * lx, 0, lz), vel: V3(),
        facing: dir > 0 ? 0 : Math.PI,
        phase: Math.random() * 6, aiT: rand(0, 0.3),
        tackleCd: 0, kickCd: 0, lungeT: 0, lungeDir: V3(), protectT: 0, contest: 0,
        mesh,
      };
      players.push(p);
    });
  });
}
createPlayers();

// markers
const marker = new THREE.Group();
const markerRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.88, 0.07, 10, 32),
  new THREE.MeshBasicMaterial({ color: 0xf5c518 })
);
markerRing.rotation.x = Math.PI / 2; markerRing.position.y = 0.07;
const markerCone = new THREE.Mesh(
  new THREE.ConeGeometry(0.34, 0.75, 4),
  new THREE.MeshBasicMaterial({ color: 0xf5c518 })
);
markerCone.rotation.x = Math.PI; markerCone.rotation.y = Math.PI / 4;
marker.add(markerRing); marker.add(markerCone);
marker.visible = false;
scene.add(marker);

const carrierRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.8, 0.05, 8, 28),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 })
);
carrierRing.rotation.x = Math.PI / 2; carrierRing.position.y = 0.06;
carrierRing.visible = false;
scene.add(carrierRing);

// ---------- Ball ----------
ball.mesh = new THREE.Mesh(
  new THREE.SphereGeometry(BALL_R, 24, 18),
  new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.55 })
);
ball.mesh.castShadow = true;
ball.mesh.position.copy(ball.pos);
scene.add(ball.mesh);

// ---------- Confetti ----------
const CONF_N = 320;
const confGeo = new THREE.BufferGeometry();
const confPos = new Float32Array(CONF_N * 3);
const confCol = new Float32Array(CONF_N * 3);
const confVel = new Float32Array(CONF_N * 3);
const CONF_COLORS = [[0.13, 0.77, 0.37], [0.96, 0.77, 0.09], [1, 1, 1], [0.09, 0.64, 0.29]];
for (let i = 0; i < CONF_N; i++) {
  const c = CONF_COLORS[i % CONF_COLORS.length];
  confCol[i * 3] = c[0]; confCol[i * 3 + 1] = c[1]; confCol[i * 3 + 2] = c[2];
}
confGeo.setAttribute("position", new THREE.BufferAttribute(confPos, 3));
confGeo.setAttribute("color", new THREE.BufferAttribute(confCol, 3));
const confetti = new THREE.Points(confGeo, new THREE.PointsMaterial({ size: 0.24, vertexColors: true, transparent: true, opacity: 0, depthWrite: false }));
confetti.frustumCulled = false; confetti.visible = false;
scene.add(confetti);
let confLife = 0;
function spawnConfetti(origin) {
  for (let i = 0; i < CONF_N; i++) {
    confPos[i * 3] = origin.x + rand(-0.5, 0.5);
    confPos[i * 3 + 1] = origin.y + rand(0, 1.5);
    confPos[i * 3 + 2] = origin.z + rand(-0.5, 0.5);
    const a = Math.random() * Math.PI * 2, r = rand(1, 7);
    confVel[i * 3] = Math.cos(a) * r;
    confVel[i * 3 + 1] = rand(6, 13);
    confVel[i * 3 + 2] = Math.sin(a) * r;
  }
  confGeo.attributes.position.needsUpdate = true;
  confLife = 2.4;
  confetti.visible = true;
  confetti.material.opacity = 1;
}
function updateConfetti(dt) {
  if (confLife <= 0) return;
  confLife -= dt;
  for (let i = 0; i < CONF_N; i++) {
    confVel[i * 3 + 1] -= 8.5 * dt;
    const drag = Math.max(0, 1 - 0.7 * dt);
    confVel[i * 3] *= drag; confVel[i * 3 + 2] *= drag;
    confPos[i * 3] += confVel[i * 3] * dt;
    confPos[i * 3 + 1] += confVel[i * 3 + 1] * dt;
    confPos[i * 3 + 2] += confVel[i * 3 + 2] * dt;
    if (confPos[i * 3 + 1] < 0.05) confPos[i * 3 + 1] = 0.05;
  }
  confGeo.attributes.position.needsUpdate = true;
  confetti.material.opacity = clamp(confLife, 0, 1);
  if (confLife <= 0) confetti.visible = false;
}

// ---------- Helpers ----------
const tmpV = V3(), tmpV2 = V3();
function distXZ(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
function teamPlayers(team) { return players.filter((p) => p.team === team); }
function gkOf(team) { return players.find((p) => p.team === team && p.role === "GK"); }
function nearestOpp(p) {
  let best = null, bd = 1e9;
  for (const o of players) {
    if (o.team === p.team) continue;
    const d = distXZ(o.pos, p.pos);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
function sortedByBall(team, outfieldOnly = false) {
  return teamPlayers(team)
    .filter((p) => !outfieldOnly || p.role !== "GK")
    .sort((a, b) => distXZ(a.pos, ball.pos) - distXZ(b.pos, ball.pos));
}
function moveToward(p, target, speed, stopDist = 0.5) {
  const dx = target.x - p.pos.x, dz = target.z - p.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < stopDist || d < 0.001) return V3();
  const f = d > 4 ? 1 : clamp(d / 4, 0.15, 1);
  return V3((dx / d) * speed * f, 0, (dz / d) * speed * f);
}

// ---------- Possession actions ----------
function gainPossession(p) {
  ball.owner = p;
  ball.lastTouch = p.team;
  ball.vel.copy(p.vel);
  p.protectT = 0.6;
  p.contest = 0;
}
function doPass(p) {
  if (ball.owner !== p) return;
  let pdir;
  if (p === controlled && inputVec.lengthSq() > 0.01) pdir = tmpV.copy(inputVec).normalize();
  else pdir = tmpV.set(Math.cos(p.facing), 0, Math.sin(p.facing));
  let mates = teamPlayers(p.team).filter((m) => m !== p && m.role !== "GK");
  if (!mates.length) mates = teamPlayers(p.team).filter((m) => m !== p);
  let best = null, bestScore = -1e9;
  for (const m of mates) {
    const to = tmpV2.set(m.pos.x - ball.pos.x, 0, m.pos.z - ball.pos.z);
    const dist = to.length(); to.normalize();
    const cosA = to.dot(pdir);
    const forward = (m.pos.x - p.pos.x) * p.dir > 0 ? 0.6 : 0;
    const score = cosA * 3 - dist * 0.03 + forward;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  if (!best) return;
  const lead = V3(best.pos.x + best.vel.x * 0.22, 0, best.pos.z + best.vel.z * 0.22);
  const dir = V3(lead.x - ball.pos.x, 0, lead.z - ball.pos.z);
  const dist = dir.length(); dir.normalize();
  const speed = clamp(11 + dist * 0.55, 13, 23);
  ball.owner = null;
  ball.ignore = p; ball.ignoreT = 0.35;
  ball.vel.set(dir.x * speed, 1.1, dir.z * speed);
  ball.lastTouch = p.team;
  p.kickCd = 0.4;
  Snd.kick(clamp(dist / 26, 0.3, 1));
}
function doShoot(p, power) {
  if (ball.owner !== p) return;
  const d = DIFFS[G.difficulty];
  const gk = gkOf(1 - p.team);
  const goalX = p.dir * (FIELD_X + 3);
  let aimZ;
  if (p === controlled && inputVec.lengthSq() > 0.1) {
    aimZ = Math.sign(inputVec.z || (Math.random() - 0.5)) * rand(2.8, 3.9);
  } else {
    const corner = gk.pos.z > 0 ? -3.3 : 3.3;
    const err = p.team === 1 ? d.shootErr : 1.5;
    aimZ = corner + rand(-err, err);
  }
  aimZ = clamp(aimZ, -4.2, 4.2);
  const dir = V3(goalX - ball.pos.x, 0, aimZ - ball.pos.z).normalize();
  const pw = clamp(power, 0.3, 1);
  const speed = 19 + 15 * pw;
  ball.owner = null;
  ball.ignore = p; ball.ignoreT = 0.3;
  ball.vel.set(dir.x * speed, 2.2 + 6.5 * pw, dir.z * speed);
  ball.lastTouch = p.team;
  p.kickCd = 0.5;
  if (p.team === 0) G.shots[0]++;
  Snd.kick(0.7 + pw * 0.5);
}
function doTackle(p) {
  if (p.tackleCd > 0) return;
  p.tackleCd = 0.75;
  const toBall = V3(ball.pos.x - p.pos.x, 0, ball.pos.z - p.pos.z);
  const dist = toBall.length();
  if (dist > 0.01) toBall.normalize();
  p.lungeDir.copy(toBall);
  p.lungeT = 0.16;
  if (ball.owner && ball.owner.team !== p.team && dist < 2.4) {
    const facing = V3(Math.cos(p.facing), 0, Math.sin(p.facing));
    const cosA = facing.dot(toBall);
    const chance = cosA > 0.3 ? 0.8 : 0.45;
    if (Math.random() < chance) {
      if (dist < 1.25) {
        gainPossession(p);
      } else {
        ball.owner = null;
        ball.ignore = p; ball.ignoreT = 0.2;
        ball.vel.set(toBall.x * 3.5, 1.6, toBall.z * 3.5);
        ball.lastTouch = p.team;
      }
      Snd.kick(0.5);
    }
  }
}
function userAction() { // pass button / K key
  if (G.mode !== "playing" || !controlled) return;
  if (ball.owner === controlled) doPass(controlled);
  else doTackle(controlled);
}
function switchPlayer(manual = false) {
  if (!controlled) return;
  const sorted = sortedByBall(0, true);
  if (!sorted.length) return;
  if (ball.owner && ball.owner.team === 0 && ball.owner.role !== "GK") { controlled = ball.owner; return; }
  if (manual) {
    const cur = controlled;
    const others = sorted.filter((p) => p !== cur);
    if (others.length) controlled = others[0];
  } else {
    controlled = sorted[0];
  }
}

// ---------- AI ----------
function aiDesired(p) {
  const d = DIFFS[G.difficulty];
  const isOpp = p.team === 1;
  const runSpeed = isOpp ? d.oppSpeed : 8.0;
  const sprintSpeed = isOpp ? d.oppSprint : 10.8;
  const ownGoalX = -p.dir * FIELD_X;
  const atkGoalX = p.dir * FIELD_X;
  const owner = ball.owner;

  // --- I have the ball (AI carrier) ---
  if (owner === p) {
    if (p.role === "GK") {
      const mates = sortedByBall(p.team, true);
      if (mates.length) return moveToward(p, mates[0].pos, 2, 0.4);
      return V3();
    }
    const gk = gkOf(1 - p.team);
    const aimZ = gk.pos.z > 0 ? -3 : 3;
    const target = V3(atkGoalX, 0, aimZ);
    const dir = V3(target.x - p.pos.x, 0, target.z - p.pos.z).normalize();
    const opp = nearestOpp(p);
    const od = distXZ(opp.pos, p.pos);
    if (od < 5) {
      const away = V3(p.pos.x - opp.pos.x, 0, p.pos.z - opp.pos.z).normalize();
      dir.add(away.multiplyScalar((1 - od / 5) * 1.5)).normalize();
    }
    const clear = !(od < 4.5);
    const sp = (clear ? sprintSpeed : runSpeed) * 0.95;
    return V3(dir.x * sp, 0, dir.z * sp);
  }

  // --- Goalkeeper ---
  if (p.role === "GK") {
    const gx = ownGoalX + p.dir * 1.7;
    const gz = clamp(ball.pos.z * 0.62, -4.3, 4.3);
    if (!owner && distXZ(p.pos, ball.pos) < 6.5) return moveToward(p, ball.pos, 9.5, 0.3);
    if (owner && owner.team !== p.team && distXZ(p.pos, owner.pos) < 9) {
      return moveToward(p, V3((gx + owner.pos.x) / 2, 0, owner.pos.z), 9, 0.4);
    }
    return moveToward(p, V3(gx, 0, gz), 8.6, 0.3);
  }

  // --- Outfield shape ---
  const sorted = sortedByBall(p.team, true);
  const rank = sorted.indexOf(p);
  const anchor = V3(
    clamp(p.home.x + ball.pos.x * 0.28, -30, 30),
    0,
    clamp(p.home.z * 0.45 + ball.pos.z * 0.38, -19, 19)
  );

  if (!owner) {
    // loose ball: nearest two chase the interception point
    if (rank < 2) {
      const pred = V3(ball.pos.x + ball.vel.x * 0.25, 0, ball.pos.z + ball.vel.z * 0.25);
      return moveToward(p, pred, sprintSpeed, 0.3);
    }
    return moveToward(p, anchor, runSpeed * 0.85, 0.8);
  }

  if (owner.team === p.team) {
    // attacking support
    const push = p.role === "FW" ? 7 : p.role === "MF" ? 4.5 : 2;
    anchor.x = clamp(anchor.x + p.dir * push, -30, 30);
    if (p.role === "FW") {
      tmpV.set(atkGoalX * 0.55, 0, clamp(p.home.z * 1.3, -13, 13));
      anchor.lerp(tmpV, 0.45);
    }
    return moveToward(p, anchor, runSpeed * 0.92, 0.7);
  }

  // defending
  if (rank === 0) {
    const tp = V3(owner.pos.x + owner.vel.x * 0.15, 0, owner.pos.z + owner.vel.z * 0.15);
    return moveToward(p, tp, sprintSpeed, 0.4);
  }
  // goalside shape
  anchor.x = clamp((p.home.x + ball.pos.x) / 2 - p.dir * 3, -30, 30);
  if (rank === 1) anchor.lerp(V3(ball.pos.x, 0, ball.pos.z), 0.35);
  return moveToward(p, anchor, runSpeed * 0.95, 0.7);
}

function aiCarrierDecisions(p, dt) {
  if (ball.owner !== p || p === controlled) return;
  p.aiT -= dt;
  const d = DIFFS[G.difficulty];
  if (p.role === "GK") {
    if (p.aiT <= 0) { p.aiT = rand(0.5, 1); doPass(p); }
    return;
  }
  if (p.aiT > 0) return;
  p.aiT = rand(0.16, 0.38);
  const gk = gkOf(1 - p.team);
  const distGoal = Math.hypot(FIELD_X * 1 - p.pos.x * p.dir, gk.pos.z * 0.3 - p.pos.z);
  const realDist = distXZ(p.pos, V3(p.dir * FIELD_X, 0, clamp(ball.pos.z, -4, 4)));
  void distGoal;
  const opp = nearestOpp(p);
  const od = distXZ(opp.pos, p.pos);
  const range = p.team === 1 ? d.shootRange : 15;
  if (realDist < range && Math.random() < 0.75) {
    doShoot(p, rand(0.35, 0.7));
  } else if (od < 3.4 && Math.random() < d.passIQ + 0.2) {
    doPass(p);
  } else if (Math.random() < 0.08) {
    doPass(p);
  }
}

// ---------- Input ----------
const keys = new Set();
const inputVec = V3();
const joy = { x: 0, z: 0 };
let touchSprint = false;
let shootHeld = false;

window.addEventListener("keydown", (e) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (e.code === "KeyP" || e.code === "Escape") togglePause();
  if (G.mode !== "playing") return;
  if (e.code === "Space" || e.code === "KeyJ") startShootHold();
  if (e.code === "KeyK" || e.code === "KeyX") userAction();
  if (e.code === "KeyQ" || e.code === "KeyL") { switchPlayer(true); G.switchT = 0.3; }
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if (e.code === "Space" || e.code === "KeyJ") releaseShootHold();
});
window.addEventListener("blur", () => { keys.clear(); releaseShootHold(); });

function refreshInput() {
  let x = 0, z = 0;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) x -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) x += 1;
  if (keys.has("KeyW") || keys.has("ArrowUp")) z -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) z += 1;
  x += joy.x; z += joy.z;
  const len = Math.hypot(x, z);
  if (len > 1) { x /= len; z /= len; }
  inputVec.set(x, 0, z);
}
function sprintWanted() {
  return keys.has("ShiftLeft") || keys.has("ShiftRight") || touchSprint;
}

function startShootHold() {
  if (shootHeld || G.mode !== "playing") return;
  shootHeld = true;
  if (controlled && ball.owner === controlled) {
    G.charging = true; G.charge = 0;
    $("shotMeter").style.visibility = "visible";
  } else if (controlled) {
    doTackle(controlled);
  }
}
function releaseShootHold() {
  if (!shootHeld) return;
  shootHeld = false;
  if (G.charging && controlled && ball.owner === controlled && G.mode === "playing") {
    doShoot(controlled, 0.3 + G.charge * 0.7);
  }
  G.charging = false; G.charge = 0;
  $("shotBar").style.width = "0%";
  $("shotMeter").style.visibility = "hidden";
}

// touch controls
const isTouch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
if (isTouch) document.body.classList.add("touch");

const joyZone = $("joystickZone"), joyBase = $("joystickBase"), joyStick = $("joystickStick");
let joyPointerId = null, joyOrigin = { x: 0, y: 0 };
joyZone.addEventListener("pointerdown", (e) => {
  if (joyPointerId !== null) return;
  joyPointerId = e.pointerId;
  joyZone.setPointerCapture(e.pointerId);
  joyOrigin = { x: e.clientX, y: e.clientY };
  joyBase.style.display = "block";
  joyBase.style.left = e.clientX + "px";
  joyBase.style.top = e.clientY + "px";
});
joyZone.addEventListener("pointermove", (e) => {
  if (e.pointerId !== joyPointerId) return;
  let dx = e.clientX - joyOrigin.x, dy = e.clientY - joyOrigin.y;
  const len = Math.hypot(dx, dy), max = 48;
  if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
  joyStick.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  joy.x = dx / max; joy.z = dy / max;
});
function joyEnd(e) {
  if (e.pointerId !== joyPointerId) return;
  joyPointerId = null;
  joy.x = 0; joy.z = 0;
  joyBase.style.display = "none";
  joyStick.style.transform = "translate(-50%,-50%)";
}
joyZone.addEventListener("pointerup", joyEnd);
joyZone.addEventListener("pointercancel", joyEnd);

function bindTouchBtn(id, down, up) {
  const el = $(id);
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); el.classList.add("active"); down(); });
  const end = (e) => { e.preventDefault(); el.classList.remove("active"); if (up) up(); };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}
bindTouchBtn("btnShoot", startShootHold, releaseShootHold);
bindTouchBtn("btnPass", userAction);
bindTouchBtn("btnSwitch", () => { switchPlayer(true); G.switchT = 0.3; });
bindTouchBtn("btnSprint", () => { touchSprint = true; }, () => { touchSprint = false; });

// ---------- Match flow ----------
function announce(title, sub = "", dur = 2200) {
  const a = $("announce");
  $("announceTitle").textContent = title;
  $("announceSub").textContent = sub;
  a.classList.remove("hidden");
  // restart CSS animation
  a.style.animation = "none"; void a.offsetWidth; a.style.animation = "";
  clearTimeout(a._t);
  a._t = setTimeout(() => a.classList.add("hidden"), dur);
}
function updateScoreboard() {
  $("scoreWAS").textContent = G.scores[0];
  $("scoreOPP").textContent = G.scores[1];
}
function setPossessionLabel() {
  let txt;
  if (ball.owner) txt = ball.owner.team === 0 ? "WAS have the ball" : `${OPPONENTS[G.opponent].short} have the ball`;
  else txt = "Loose ball";
  if (txt !== G.lastPossLabel) {
    G.lastPossLabel = txt;
    $("possessionLabel").textContent = txt;
  }
}
function kickoff(teamWithBall) {
  for (const p of players) {
    p.pos.copy(p.home);
    p.vel.set(0, 0, 0);
    p.facing = p.dir > 0 ? 0 : Math.PI;
    p.tackleCd = 0; p.kickCd = 0; p.lungeT = 0; p.contest = 0; p.protectT = 0;
  }
  ball.owner = null; ball.ignore = null; ball.ignoreT = 0;
  ball.pos.set(0, BALL_R, 0); ball.vel.set(0, 0, 0);
  ball.lastTouch = teamWithBall;
  const mf = players.find((p) => p.team === teamWithBall && p.role === "MF");
  mf.pos.set(-mf.dir * 1.4, 0, 0);
  gainPossession(mf);
  if (teamWithBall === 0) controlled = mf;
  else switchPlayer(true);
}

function startMatch() {
  Snd.init();
  G.scores = [0, 0]; G.shots = [0, 0]; G.possTime = [0, 0];
  G.elapsed = 0; G.stamina = 100; G.lastMinute = -1;
  G.celebrateTeam = -1;
  updateScoreboard();
  kickoff(0);
  G.mode = "playing";
  $("menu").classList.add("hidden");
  $("pauseMenu").classList.add("hidden");
  $("endMenu").classList.add("hidden");
  $("hud").classList.remove("hidden");
  if (isTouch) $("touchControls").classList.remove("hidden");
  camLook.set(0, 0, 0);
  camera.position.set(2, 26, 38);
  announce("KICK OFF", `WAS vs ${OPPONENTS[G.opponent].name}`, 1800);
  Snd.whistle(1);
  setPossessionLabel();
}

function onGoal(scoringTeam) {
  G.scores[scoringTeam]++;
  G.concedTeam = 1 - scoringTeam;
  G.celebrateTeam = scoringTeam;
  updateScoreboard();
  G.mode = "goal";
  G.goalT = 2.8;
  const opp = OPPONENTS[G.opponent];
  if (scoringTeam === 0) announce("GOAL!", `WAS ${G.scores[0]} – ${G.scores[1]} ${opp.short} · You score!`);
  else announce("GOAL…", `${opp.short} score · WAS ${G.scores[0]} – ${G.scores[1]}`);
  Snd.whistle(1);
  Snd.cheer();
  spawnConfetti(ball.pos.clone());
  setPossessionLabel();
}

function endMatch() {
  G.mode = "ended";
  G.celebrateTeam = G.scores[0] > G.scores[1] ? 0 : G.scores[1] > G.scores[0] ? 1 : -1;
  Snd.whistle(3, true);
  const opp = OPPONENTS[G.opponent];
  $("finalWAS").textContent = G.scores[0];
  $("finalOPP").textContent = G.scores[1];
  const fb = $("finalOppBadge");
  fb.textContent = opp.short;
  fb.className = "final-badge opp " + opp.badge;
  $("endTitle").textContent = G.scores[0] > G.scores[1] ? "Victory! 🏆" : G.scores[0] === G.scores[1] ? "Draw!" : "Defeat";
  $("statShots").textContent = G.shots[0];
  const tot = G.possTime[0] + G.possTime[1];
  $("statPossession").textContent = tot > 0.5 ? Math.round((G.possTime[0] / tot) * 100) + "%" : "50%";
  $("statGoals").textContent = G.scores[0];
  $("endMenu").classList.remove("hidden");
  $("touchControls").classList.add("hidden");
  if (G.scores[0] > G.scores[1]) spawnConfetti(V3(0, 4, 0));
}

function togglePause() {
  if (G.mode === "playing") {
    G.mode = "paused";
    $("pauseMenu").classList.remove("hidden");
    releaseShootHold();
  } else if (G.mode === "paused") {
    G.mode = "playing";
    $("pauseMenu").classList.add("hidden");
  }
}
function quitToMenu() {
  G.mode = "menu";
  G.celebrateTeam = -1;
  $("pauseMenu").classList.add("hidden");
  $("endMenu").classList.add("hidden");
  $("hud").classList.add("hidden");
  $("touchControls").classList.add("hidden");
  $("menu").classList.remove("hidden");
  kickoff(0);
  ball.owner = null;
  ball.pos.set(0, BALL_R, 0);
}

// ---------- Physics ----------
function stepBallFree(dt) {
  const p = ball.pos, v = ball.vel;
  p.addScaledVector(v, dt);
  v.y -= 24 * dt;
  if (p.y < BALL_R) {
    p.y = BALL_R;
    if (Math.abs(v.y) > 1.2) v.y = -v.y * 0.45;
    else v.y = 0;
  }
  const airDrag = Math.exp(-0.12 * dt);
  v.x *= airDrag; v.z *= airDrag;
  if (p.y <= BALL_R + 0.001) {
    const fr = Math.exp(-0.85 * dt);
    v.x *= fr; v.z *= fr;
    if (Math.hypot(v.x, v.z) < 0.06) { v.x = 0; v.z = 0; }
  }
  // side walls
  if (p.z > FIELD_Z - BALL_R) { p.z = FIELD_Z - BALL_R; if (v.z > 0) { v.z *= -0.6; wallSound(); } }
  if (p.z < -FIELD_Z + BALL_R) { p.z = -FIELD_Z + BALL_R; if (v.z < 0) { v.z *= -0.6; wallSound(); } }
  // end walls (outside goal mouth / in goal mode net)
  const inMouth = Math.abs(p.z) < GOAL_HALF && p.y < GOAL_H;
  if (G.mode === "goal") {
    if (p.x > FIELD_X + 2) { p.x = FIELD_X + 2; v.x *= -0.25; }
    if (p.x < -FIELD_X - 2) { p.x = -FIELD_X - 2; v.x *= -0.25; }
  } else if (!inMouth) {
    if (p.x > FIELD_X - BALL_R) { p.x = FIELD_X - BALL_R; if (v.x > 0) { v.x *= -0.6; wallSound(); } }
    if (p.x < -FIELD_X + BALL_R) { p.x = -FIELD_X + BALL_R; if (v.x < 0) { v.x *= -0.6; wallSound(); } }
  }
  // posts
  if (ball.postCd > 0) ball.postCd -= dt;
  [-FIELD_X, FIELD_X].forEach((gx) => {
    [-GOAL_HALF, GOAL_HALF].forEach((gz) => {
      const dx = p.x - gx, dz = p.z - gz;
      const d2 = dx * dx + dz * dz, minD = BALL_R + 0.1;
      if (d2 < minD * minD && p.y < GOAL_H + 0.2) {
        const d = Math.sqrt(d2) || 0.001;
        const nx = dx / d, nz = dz / d;
        p.x = gx + nx * minD; p.z = gz + nz * minD;
        const vn = v.x * nx + v.z * nz;
        if (vn < 0) {
          v.x -= 1.75 * vn * nx; v.z -= 1.75 * vn * nz;
          if (Math.abs(vn) > 3.5 && ball.postCd <= 0) { Snd.post(); ball.postCd = 0.4; }
        }
      }
    });
  });
  // crossbar
  [-FIELD_X, FIELD_X].forEach((gx) => {
    if (Math.abs(p.z) < GOAL_HALF && Math.abs(p.x - gx) < BALL_R + 0.1 && Math.abs(p.y - GOAL_H) < BALL_R + 0.1) {
      if (v.y > 0 && p.y < GOAL_H) v.y *= -0.6;
      else if (v.x !== 0) v.x *= -0.7;
      if (ball.postCd <= 0) { Snd.post(); ball.postCd = 0.4; }
    }
  });
  // rolling rotation
  const hs = Math.hypot(v.x, v.z);
  if (hs > 0.1) {
    tmpV.set(v.z / hs, 0, -v.x / hs);
    ball.mesh.rotateOnWorldAxis(tmpV, (hs * dt) / BALL_R);
  }
  ball.bounceCd -= dt;
}
function wallSound() {
  if (ball.bounceCd > 0) return;
  ball.bounceCd = 0.25;
  Snd.kick(0.25);
}

function stepBallOwned(dt) {
  const o = ball.owner;
  const fx = Math.cos(o.facing), fz = Math.sin(o.facing);
  const speed = Math.hypot(o.vel.x, o.vel.z);
  const touch = speed > 1 ? 0.95 + Math.sin(o.phase * 2) * 0.13 : 0.85;
  const tx = o.pos.x + fx * touch, tz = o.pos.z + fz * touch;
  const k = 1 - Math.exp(-18 * dt);
  ball.pos.x += (tx - ball.pos.x) * k;
  ball.pos.z += (tz - ball.pos.z) * k;
  ball.pos.y = BALL_R + (speed > 3 ? Math.abs(Math.sin(o.phase * 2)) * 0.07 : 0);
  ball.vel.copy(o.vel);
  ball.lastTouch = o.team;
}

function checkPickups() {
  if (ball.owner || G.mode !== "playing") return;
  let best = null, bd = 1e9;
  for (const p of players) {
    if (p === ball.ignore && ball.ignoreT > 0) continue;
    if (p.kickCd > 0 && p === ball.ignore) continue;
    const reach = p.role === "GK" ? 1.3 : 1.0;
    const d = distXZ(p.pos, ball.pos);
    if (d < reach && d < bd) { bd = d; best = p; }
  }
  if (!best) return;
  if (ball.pos.y > 1.8) return;
  const speed = ball.vel.length();
  if (speed > 15 && best.role !== "GK") {
    // block / deflect
    const nx = (ball.pos.x - best.pos.x) / (bd || 1);
    const nz = (ball.pos.z - best.pos.z) / (bd || 1);
    const vn = ball.vel.x * nx + ball.vel.z * nz;
    if (vn < 0) {
      ball.vel.x -= 1.6 * vn * nx;
      ball.vel.z -= 1.6 * vn * nz;
      ball.vel.y = Math.abs(ball.vel.y) * 0.3 + 2;
      ball.lastTouch = best.team;
      ball.ignore = best; ball.ignoreT = 0.25;
      Snd.kick(0.4);
    }
    return;
  }
  gainPossession(best);
}

function contestSteals(dt) {
  if (!ball.owner) return;
  const carrier = ball.owner;
  if (carrier.protectT > 0) { carrier.contest = 0; return; }
  let thief = null, td = 1e9;
  for (const p of players) {
    if (p.team === carrier.team) continue;
    const d = distXZ(p.pos, carrier.pos);
    if (d < td) { td = d; thief = p; }
  }
  if (thief && td < 1.35) {
    const rate = thief.team === 1 ? DIFFS[G.difficulty].stealRate : 0.95;
    carrier.contest += dt * rate;
    if (carrier.contest >= 1) {
      const dx = carrier.pos.x - thief.pos.x, dz = carrier.pos.z - thief.pos.z;
      const dl = Math.hypot(dx, dz) || 1;
      ball.owner = null;
      ball.vel.set((dx / dl) * 5 + carrier.vel.x * 0.3, 1.6, (dz / dl) * 5 + carrier.vel.z * 0.3);
      ball.lastTouch = thief.team;
      ball.ignore = carrier; ball.ignoreT = 0.3;
      carrier.contest = 0;
      Snd.kick(0.5);
    }
  } else {
    carrier.contest = Math.max(0, carrier.contest - dt * 1.6);
  }
}

function separatePlayers() {
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz), min = 1.05;
      if (d > 0.001 && d < min) {
        const push = ((min - d) / 2);
        const nx = dx / d, nz = dz / d;
        a.pos.x -= nx * push; a.pos.z -= nz * push;
        b.pos.x += nx * push; b.pos.z += nz * push;
      }
    }
  }
}

function userDesiredVelocity(dt) {
  const sprint = sprintWanted() && inputVec.lengthSq() > 0.01;
  let speed = 8.8;
  if (sprint && G.stamina > 1) {
    speed = 12.6;
    G.stamina = Math.max(0, G.stamina - 27 * dt);
  } else {
    G.stamina = Math.min(100, G.stamina + 16 * dt);
  }
  if (ball.owner === controlled) speed *= 0.94;
  return V3(inputVec.x * speed, 0, inputVec.z * speed);
}

function updatePlayer(p, dt) {
  let desired;
  if (p === controlled && G.mode === "playing") desired = userDesiredVelocity(dt);
  else desired = aiDesired(p);

  if (p.lungeT > 0) {
    desired = V3(p.lungeDir.x * 15.5, 0, p.lungeDir.z * 15.5);
    p.lungeT -= dt;
  }
  const k = Math.min(1, dt * 9);
  p.vel.lerp(desired, k);
  if (G.mode === "goal") p.vel.multiplyScalar(Math.max(0, 1 - dt * 4));
  p.pos.addScaledVector(p.vel, dt);
  p.pos.x = clamp(p.pos.x, -FIELD_X + 0.8, FIELD_X - 0.8);
  p.pos.z = clamp(p.pos.z, -FIELD_Z + 0.8, FIELD_Z - 0.8);

  const spd = Math.hypot(p.vel.x, p.vel.z);
  let targetFacing = p.facing;
  if (spd > 0.8) targetFacing = Math.atan2(p.vel.z, p.vel.x);
  else if (p.role === "GK") targetFacing = Math.atan2(ball.pos.z - p.pos.z, ball.pos.x - p.pos.x);
  p.facing = lerpAngle(p.facing, targetFacing, Math.min(1, dt * 10));

  // cooldowns
  if (p.tackleCd > 0) p.tackleCd -= dt;
  if (p.kickCd > 0) p.kickCd -= dt;
  if (p.protectT > 0) p.protectT -= dt;

  aiCarrierDecisions(p, dt);
}

function updateVisuals(p, dt, t) {
  const spd = Math.hypot(p.vel.x, p.vel.z);
  p.phase += dt * (2 + spd * 1.5);
  const amp = clamp(spd / 9, 0, 1) * 0.8;
  const s = Math.sin(p.phase);
  p.mesh.legL.rotation.z = s * amp;
  p.mesh.legR.rotation.z = -s * amp;
  p.mesh.armL.rotation.z = -s * amp * 0.7;
  p.mesh.armR.rotation.z = s * amp * 0.7;
  let bob;
  if (G.mode === "goal" && G.celebrateTeam === p.team) {
    bob = Math.abs(Math.sin(t * 8 + p.phase)) * 0.55;
    p.mesh.armL.rotation.x = -2.5;
    p.mesh.armR.rotation.x = 2.5;
  } else {
    bob = spd > 0.5 ? Math.abs(Math.sin(p.phase)) * 0.08 : Math.sin(t * 2 + p.phase) * 0.025;
    p.mesh.armL.rotation.x = 0;
    p.mesh.armR.rotation.x = 0;
  }
  p.mesh.grp.position.set(p.pos.x, bob, p.pos.z);
  p.mesh.grp.rotation.y = -p.facing;
}

function stepGame(dt) {
  refreshInput();
  G.elapsed += dt;

  // clock display (0–90')
  const minute = Math.min(90, Math.floor((G.elapsed / G.duration) * 90) + 1);
  if (minute !== G.lastMinute) {
    G.lastMinute = minute;
    $("matchClock").textContent = minute + "'";
  }

  // players
  for (const p of players) updatePlayer(p, dt);
  separatePlayers();

  // ball
  if (ball.owner) {
    stepBallOwned(dt);
    G.possTime[ball.owner.team] += dt;
  } else {
    stepBallFree(dt);
    checkPickups();
  }
  if (ball.ignoreT > 0) ball.ignoreT -= dt;
  contestSteals(dt);

  // auto player switching
  G.switchT -= dt;
  if (controlled && ball.owner !== controlled && G.switchT <= 0 && !G.charging) {
    const sorted = sortedByBall(0, true);
    if (sorted.length) {
      const curD = distXZ(controlled.pos, ball.pos);
      const bestD = distXZ(sorted[0].pos, ball.pos);
      const ownerIsMate = ball.owner && ball.owner.team === 0 && ball.owner.role !== "GK";
      if (ownerIsMate) controlled = ball.owner;
      else if (bestD < curD - 2.5 || controlled.role === "GK") controlled = sorted[0];
    }
  }

  // shot charging
  if (G.charging) {
    G.charge = clamp(G.charge + dt / 0.85, 0, 1);
    $("shotBar").style.width = (G.charge * 100).toFixed(0) + "%";
  }

  // goal?
  if (G.mode === "playing") {
    if (ball.pos.x > FIELD_X + 0.1 && Math.abs(ball.pos.z) < GOAL_HALF && ball.pos.y < GOAL_H) onGoal(0);
    else if (ball.pos.x < -FIELD_X - 0.1 && Math.abs(ball.pos.z) < GOAL_HALF && ball.pos.y < GOAL_H) onGoal(1);
    else if (G.elapsed >= G.duration) endMatch();
  }

  setPossessionLabel();
  $("staminaBar").style.width = G.stamina.toFixed(0) + "%";
}

// ---------- Radar ----------
const radarCtx = $("radar").getContext("2d");
function drawRadar() {
  const c = radarCtx, W = 180, H = 118;
  c.clearRect(0, 0, W, H);
  const mx = (x) => 8 + ((x + FIELD_X) / (FIELD_X * 2)) * (W - 16);
  const mz = (z) => 8 + ((z + FIELD_Z) / (FIELD_Z * 2)) * (H - 16);
  c.strokeStyle = "rgba(255,255,255,0.35)"; c.lineWidth = 1.5;
  c.strokeRect(8, 8, W - 16, H - 16);
  c.beginPath(); c.moveTo(W / 2, 8); c.lineTo(W / 2, H - 8); c.stroke();
  c.beginPath(); c.arc(W / 2, H / 2, 14, 0, Math.PI * 2); c.stroke();
  for (const p of players) {
    c.fillStyle = p.team === 0 ? "#22c55e" : "#f43f5e";
    c.beginPath(); c.arc(mx(p.pos.x), mz(p.pos.z), p === controlled ? 4.5 : 3.2, 0, Math.PI * 2); c.fill();
    if (p === controlled) {
      c.strokeStyle = "#f5c518"; c.lineWidth = 1.6;
      c.beginPath(); c.arc(mx(p.pos.x), mz(p.pos.z), 6.5, 0, Math.PI * 2); c.stroke();
    }
  }
  c.fillStyle = "#ffffff";
  c.beginPath(); c.arc(mx(ball.pos.x), mz(ball.pos.z), 3, 0, Math.PI * 2); c.fill();
}

// ---------- Camera ----------
let shake = 0;
function updateCamera(dt, t) {
  if (G.mode === "menu") {
    const a = t * 0.07;
    camera.position.set(Math.sin(a) * 40, 21, Math.cos(a) * 40);
    camera.lookAt(0, 0, 0);
    camLook.set(0, 0, 0);
    return;
  }
  const tx = clamp(ball.pos.x * 0.6, -15, 15);
  const tz = clamp(ball.pos.z * 0.3, -8, 8);
  tmpV.set(tx * 0.8, 25.5, 36);
  const k = 1 - Math.exp(-2.6 * dt);
  camera.position.lerp(tmpV, k);
  tmpV2.set(tx, 0, tz);
  camLook.lerp(tmpV2, 1 - Math.exp(-3.5 * dt));
  if (G.mode === "goal") {
    shake = Math.max(0, shake - dt * 1.4);
    camera.position.x += rand(-1, 1) * shake * 0.25;
    camera.position.y += rand(-1, 1) * shake * 0.2;
  } else shake = 0.6;
  camera.lookAt(camLook);
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (G.mode === "playing") {
    stepGame(dt);
    drawRadar();
  } else if (G.mode === "goal") {
    G.goalT -= dt;
    for (const p of players) {
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 4));
      p.pos.addScaledVector(p.vel, dt);
    }
    if (ball.owner) { /* shouldn't happen */ }
    else stepBallFree(dt);
    if (G.goalT <= 0) {
      if (G.elapsed >= G.duration) {
        endMatch();
      } else {
        kickoff(G.concedTeam);
        G.mode = "playing";
        G.celebrateTeam = -1;
        Snd.whistle(1);
        setPossessionLabel();
      }
    }
  }

  for (const p of players) updateVisuals(p, dt, t);
  updateConfetti(dt);
  updateCamera(dt, t);

  // markers
  if (controlled && (G.mode === "playing" || G.mode === "goal")) {
    marker.visible = true;
    marker.position.set(controlled.pos.x, 0, controlled.pos.z);
    markerCone.position.y = 3.05 + Math.sin(t * 5) * 0.16;
    markerCone.rotation.y = Math.PI / 4 + t * 1.5;
  } else marker.visible = false;

  if (ball.owner && ball.owner.team === 1 && G.mode === "playing") {
    carrierRing.visible = true;
    carrierRing.position.set(ball.owner.pos.x, 0.06, ball.owner.pos.z);
  } else carrierRing.visible = false;

  ball.mesh.position.copy(ball.pos);
  renderer.render(scene, camera);
}

// ---------- UI wiring ----------
function setupRow(rowId, cb) {
  const row = $(rowId);
  row.querySelectorAll(".opt").forEach((btn) => {
    btn.addEventListener("click", () => {
      row.querySelectorAll(".opt").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      cb(parseInt(btn.dataset.value, 10));
      btn.blur();
    });
  });
}
function applyOpponent(idx) {
  G.opponent = idx;
  const opp = OPPONENTS[idx];
  for (const p of players) {
    if (p.team === 1 && p.role !== "GK") {
      p.mesh.shirtMat.color.setHex(opp.shirt);
      p.mesh.shortsMat.color.setHex(opp.shorts);
    }
  }
  const b = $("oppBadge");
  b.textContent = opp.short;
  b.className = "team-badge opp " + opp.badge;
  const fb = $("finalOppBadge");
  fb.textContent = opp.short;
  fb.className = "final-badge opp " + opp.badge;
}
setupRow("durationRow", (v) => { G.duration = v; });
setupRow("difficultyRow", (v) => { G.difficulty = v; });
setupRow("opponentRow", (v) => { applyOpponent(v); });

$("startBtn").addEventListener("click", (e) => { startMatch(); e.currentTarget.blur(); });
$("againBtn").addEventListener("click", (e) => { startMatch(); e.currentTarget.blur(); });
$("menuBtn").addEventListener("click", () => quitToMenu());
$("resumeBtn").addEventListener("click", () => togglePause());
$("restartBtn").addEventListener("click", () => startMatch());
$("quitBtn").addEventListener("click", () => quitToMenu());
$("pauseBtn").addEventListener("click", () => togglePause());
$("muteBtn").addEventListener("click", () => Snd.setMuted(!Snd.muted));

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// init demo scene behind menu
kickoff(0);
ball.owner = null;
ball.pos.set(0, BALL_R, 0);
controlled = players.find((p) => p.team === 0 && p.role === "MF");
applyOpponent(0);
loop();
