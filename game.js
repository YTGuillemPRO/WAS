import * as THREE from "./vendor/three.module.min.js";

const canvas = document.getElementById("gameCanvas");
const frame = document.getElementById("gameFrame");
const status = document.getElementById("gameStatus");
const scoreDisplay = document.getElementById("scoreDisplay");
const qualitySelect = document.getElementById("qualitySelect");
const viewButton = document.getElementById("viewButton");
const xrButton = document.getElementById("xrButton");
const fullscreenButton = document.getElementById("fullscreenButton");

const FIELD_X = 10;
const FIELD_Z = 7;
const BALL_R = 0.38;
const CHARACTER_R = 0.55;
const GRAVITY = 9.81;
const FIXED_TIME_STEP = 1 / 120;
const MAX_PHYSICS_STEPS = 8;
const GOAL_HALF = 2.4;
const GOAL_HEIGHT = 2.4;
const GOAL_DEPTH = 1.5;
const keys = new Set();
const touchDirections = new Set();
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Start conservatively on devices that report limited hardware.
const lowPowerHint = typeof navigator !== "undefined" && (
  (navigator.hardwareConcurrency || 8) <= 4 ||
  (navigator.deviceMemory || 8) <= 4
);
let qualityMode = "auto";
let quality = lowPowerHint ? "low" : "balanced";
let currentPixelRatio = 1;
let qualitySampleTime = 0;
let qualitySampleFrames = 0;
let lowFpsStreak = 0;
let vrMode = true;
let xrSession = null;
let viewModeBeforeXR = false;
const xrMove = { forward: 0, strafe: 0 };
let xrTurn = 0;

let renderer;
try {
  // Antialiasing and high-DPI rendering are the most expensive options here.
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "default" });
} catch (error) {
  status.textContent = "WebGL no està disponible";
  console.error(error);
  throw error;
}
if (renderer.xr) {
  renderer.xr.enabled = true;
  if (renderer.xr.setReferenceSpaceType) renderer.xr.setReferenceSpaceType("local-floor");
}
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = false;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x071422);
scene.fog = new THREE.Fog(0x071422, 30, 68);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);
const cameraRig = new THREE.Group();
scene.add(cameraRig);
cameraRig.add(camera);
camera.position.set(13, 11, 16);
camera.lookAt(0, 0.7, 0);

const viewFacing = new THREE.Vector3(1, 0, 0);
const viewDirection = new THREE.Vector3(1, 0, 0);

const hemisphere = new THREE.HemisphereLight(0xb9d7ff, 0x123b27, 1.9);
scene.add(hemisphere);

const sun = new THREE.DirectionalLight(0xfff1d6, 3.0);
sun.position.set(6, 12, 8);
sun.castShadow = false;
sun.shadow.mapSize.set(512, 512);
sun.shadow.camera.left = -14;
sun.shadow.camera.right = 14;
sun.shadow.camera.top = 14;
sun.shadow.camera.bottom = -14;
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 40;
sun.shadow.bias = -0.0005;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun);
scene.add(sun.target);

// A cool rim light gives the kits and floodlights a night-stadium feel.
const fillLight = new THREE.DirectionalLight(0x55dfff, 0.85);
fillLight.position.set(-8, 7, -6);
scene.add(fillLight);

// Lambert materials are substantially cheaper than PBR materials for this scene.
function material(color, options = {}) {
  const lambertOptions = { ...options };
  delete lambertOptions.roughness;
  return new THREE.MeshLambertMaterial({ color, ...lambertOptions });
}

function addMesh(parent, geometry, meshMaterial, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, meshMaterial);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function createFieldTexture() {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 512;
  textureCanvas.height = 360;
  const ctx = textureCanvas.getContext("2d");
  const W = 1024;
  const H = 720;
  ctx.scale(textureCanvas.width / W, textureCanvas.height / H);
  ctx.fillStyle = "#147a4b";
  ctx.fillRect(0, 0, W, H);

  const stripe = W / 12;
  ctx.fillStyle = "rgba(115,255,184,.10)";
  for (let x = 0; x < W; x += stripe * 2) {
    ctx.fillRect(x, 0, stripe, H);
  }

  ctx.strokeStyle = "rgba(235,255,244,.88)";
  ctx.lineWidth = 5;
  ctx.strokeRect(28, 28, W - 56, H - 56);
  ctx.beginPath();
  ctx.moveTo(W / 2, 28);
  ctx.lineTo(W / 2, H - 28);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 92, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(235,255,244,.88)";
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 7, 0, Math.PI * 2);
  ctx.fill();

  [-1, 1].forEach((side) => {
    const x = side < 0 ? 28 : W - 218;
    ctx.strokeRect(x, 190, 190, H - 380);
    ctx.strokeRect(x, 265, 105, H - 530);
  });

  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 1;
  return texture;
}

const outerGround = new THREE.Mesh(
  new THREE.PlaneGeometry(100, 100),
  material(0x091b25)
);
outerGround.rotation.x = -Math.PI / 2;
outerGround.position.y = -0.22;
outerGround.receiveShadow = false;
scene.add(outerGround);

const fieldBase = new THREE.Mesh(
  new THREE.BoxGeometry(FIELD_X * 2 + 2.8, 0.18, FIELD_Z * 2 + 2.8),
  material(0x0a2b25)
);
fieldBase.position.y = -0.15;
fieldBase.receiveShadow = true;
scene.add(fieldBase);

const field = new THREE.Mesh(
  new THREE.PlaneGeometry(FIELD_X * 2 + 2, FIELD_Z * 2 + 2),
  material(0xffffff, { map: createFieldTexture() })
);
field.rotation.x = -Math.PI / 2;
field.position.y = -0.03;
field.receiveShadow = true;
scene.add(field);

// Two goals with posts, crossbars and lightweight wireframe nets.
const goalPostMaterial = material(0xfffef9);
const goalNetMaterial = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  wireframe: true,
  transparent: true,
  opacity: 0.28,
  side: THREE.DoubleSide,
});

function createGoal(side) {
  const group = new THREE.Group();
  const frontX = side * FIELD_X;
  const backX = side * (FIELD_X + GOAL_DEPTH);
  const postGeometry = new THREE.CylinderGeometry(0.07, 0.07, GOAL_HEIGHT, 8);
  const barGeometry = new THREE.CylinderGeometry(0.07, 0.07, GOAL_HALF * 2, 8);

  [frontX, backX].forEach((x) => {
    [-GOAL_HALF, GOAL_HALF].forEach((z) => {
      addMesh(group, postGeometry, goalPostMaterial, x, GOAL_HEIGHT / 2, z);
    });
    const bar = addMesh(group, barGeometry, goalPostMaterial, x, GOAL_HEIGHT, 0);
    bar.rotation.x = Math.PI / 2;
  });

  const backNet = addMesh(
    group,
    new THREE.PlaneGeometry(GOAL_HALF * 2, GOAL_HEIGHT, 8, 4),
    goalNetMaterial,
    backX,
    GOAL_HEIGHT / 2,
    0
  );
  backNet.rotation.y = Math.PI / 2;
  backNet.castShadow = false;

  [-1, 1].forEach((zSide) => {
    const sideNet = addMesh(
      group,
      new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_HEIGHT, 4, 4),
      goalNetMaterial,
      side * (FIELD_X + GOAL_DEPTH / 2),
      GOAL_HEIGHT / 2,
      zSide * GOAL_HALF
    );
    sideNet.castShadow = false;
  });

  const topNet = addMesh(
    group,
    new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_HALF * 2, 4, 8),
    goalNetMaterial,
    side * (FIELD_X + GOAL_DEPTH / 2),
    GOAL_HEIGHT,
    0
  );
  topNet.rotation.x = -Math.PI / 2;
  topNet.castShadow = false;
  scene.add(group);
}

createGoal(-1);
createGoal(1);

// Lightweight stadium dressing: stands, a instanced crowd and floodlights.
// The crowd is one draw call, so the extra atmosphere stays cheap on slow PCs.
const stadiumDetails = new THREE.Group();
scene.add(stadiumDetails);
const standMaterial = material(0x102b35);
const standTrimMaterial = new THREE.MeshBasicMaterial({ color: 0x1c5962 });
const floodlightMaterial = new THREE.MeshBasicMaterial({ color: 0xd9fbff });

function createStadium() {
  const stands = [
    [0, -10.4, 30, 2.0],
    [0, 10.4, 30, 2.0],
    [-14.2, 0, 2.0, 20],
    [14.2, 0, 2.0, 20],
  ];
  stands.forEach(([x, z, width, depth]) => {
    const stand = addMesh(
      stadiumDetails,
      new THREE.BoxGeometry(width, 0.8, depth),
      standMaterial,
      x,
      0.35,
      z
    );
    stand.castShadow = false;
    const trim = addMesh(
      stadiumDetails,
      new THREE.BoxGeometry(width + 0.08, 0.07, depth + 0.08),
      standTrimMaterial,
      x,
      0.78,
      z
    );
    trim.castShadow = false;
  });

  const crowdColors = [0xffb703, 0xff7657, 0x5ee7ff, 0xf4fff8, 0x9b8cff];
  const crowd = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.20, 0.32, 0.20),
    material(0xffffff),
    96
  );
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 96; i += 1) {
    const side = i % 4;
    let x;
    let z;
    if (side < 2) {
      x = -13 + (i % 24) * 1.12;
      z = side === 0 ? -10.15 : 10.15;
    } else {
      x = side === 2 ? -14.0 : 14.0;
      z = -8 + (i % 16) * 1.05;
    }
    dummy.position.set(x, 0.96 + (i % 3) * 0.07, z);
    dummy.rotation.y = side < 2 ? 0 : Math.PI / 2;
    dummy.updateMatrix();
    crowd.setMatrixAt(i, dummy.matrix);
    crowd.setColorAt(i, new THREE.Color(crowdColors[i % crowdColors.length]));
  }
  crowd.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  crowd.castShadow = false;
  stadiumDetails.add(crowd);
  return crowd;
}

const crowd = createStadium();

[
  [-13, -9],
  [13, -9],
  [-13, 9],
  [13, 9],
].forEach(([x, z]) => {
  const pole = addMesh(
    stadiumDetails,
    new THREE.CylinderGeometry(0.055, 0.09, 5.5, 6),
    material(0x284653),
    x,
    2.75,
    z
  );
  pole.castShadow = false;
  const panel = addMesh(
    stadiumDetails,
    new THREE.BoxGeometry(1.2, 0.42, 0.12),
    floodlightMaterial,
    x,
    5.5,
    z
  );
  panel.rotation.y = Math.atan2(-x, -z);
  panel.castShadow = false;
});

// Corner flags add a little motion and make the pitch easy to read.
const cornerFlagMaterial = new THREE.MeshBasicMaterial({
  color: 0xffd166,
  side: THREE.DoubleSide,
});
const cornerFlags = [];
[
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
].forEach(([xSide, zSide]) => {
  const x = xSide * (FIELD_X + 0.65);
  const z = zSide * (FIELD_Z + 0.65);
  const pole = addMesh(
    stadiumDetails,
    new THREE.CylinderGeometry(0.025, 0.025, 1.0, 6),
    goalPostMaterial,
    x,
    0.5,
    z
  );
  pole.castShadow = false;
  const flag = addMesh(
    stadiumDetails,
    new THREE.PlaneGeometry(0.48, 0.26),
    cornerFlagMaterial,
    x + 0.24,
    0.86,
    z
  );
  flag.castShadow = false;
  cornerFlags.push(flag);
});

// Footballers are built from articulated 3D primitives, not flat sprites.
function createNumberTexture(number, color) {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 128;
  textureCanvas.height = 128;
  const ctx = textureCanvas.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = color;
  ctx.font = "bold 82px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(number), 64, 68);
  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createLabelTexture(text, color) {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 256;
  textureCanvas.height = 64;
  const ctx = textureCanvas.getContext("2d");
  ctx.fillStyle = "rgba(5, 18, 28, .88)";
  ctx.fillRect(4, 4, 248, 56);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = color;
  ctx.font = "bold 30px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 33);
  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createFootballer(options) {
  const group = new THREE.Group();
  scene.add(group);

  const shirt = material(options.shirt);
  const shorts = material(options.shorts);
  const socks = material(options.socks);
  const skin = material(options.skin);
  const hair = material(options.hair);
  const boots = material(options.boots);
  const accent = material(options.accent);
  const dark = material(0x101820);
  const white = material(0xf4fff8);
  const parts = {};

  addMesh(group, new THREE.CylinderGeometry(0.34, 0.39, 0.30, 10), shorts, 0, 0.79, 0);
  addMesh(group, new THREE.CylinderGeometry(0.32, 0.40, 0.72, 10), shirt, 0, 1.25, 0);
  addMesh(group, new THREE.BoxGeometry(0.56, 0.08, 0.035), accent, 0, 1.38, 0.37);
  const collar = addMesh(group, new THREE.TorusGeometry(0.19, 0.025, 6, 12), white, 0, 1.64, 0);
  collar.rotation.x = Math.PI / 2;
  addMesh(group, new THREE.CylinderGeometry(0.12, 0.14, 0.18, 8), skin, 0, 1.67, 0);

  const head = addMesh(group, new THREE.SphereGeometry(0.30, 16, 12), skin, 0, 1.96, 0.04);
  head.scale.set(1, 1.05, 1);
  const hairCap = addMesh(group, new THREE.SphereGeometry(0.315, 12, 8), hair, 0, 2.10, -0.06);
  hairCap.scale.set(1, 0.62, 1);

  if (options.hairStyle === "curls") {
    [
      [-0.22, 2.16, 0.02],
      [0, 2.23, -0.02],
      [0.22, 2.16, 0.02],
      [-0.28, 2.05, -0.08],
      [0.28, 2.05, -0.08],
    ].forEach(([x, y, z]) => {
      addMesh(group, new THREE.SphereGeometry(0.12, 8, 6), hair, x, y, z);
    });
  } else if (options.hairStyle === "long") {
    addMesh(group, new THREE.BoxGeometry(0.50, 0.42, 0.18), hair, 0, 1.88, -0.25);
    addMesh(group, new THREE.BoxGeometry(0.10, 0.30, 0.20), hair, -0.27, 1.91, -0.10);
    addMesh(group, new THREE.BoxGeometry(0.10, 0.30, 0.20), hair, 0.27, 1.91, -0.10);
  }

  [-1, 1].forEach((side) => {
    addMesh(group, new THREE.SphereGeometry(0.07, 8, 6), skin, side * 0.29, 1.96, 0.04);
    addMesh(group, new THREE.SphereGeometry(0.032, 6, 4), dark, side * 0.10, 2.00, 0.325);
    const eyebrow = addMesh(group, new THREE.BoxGeometry(0.11, 0.025, 0.025), hair, side * 0.10, 2.075, 0.325);
    eyebrow.rotation.z = side * 0.12;
  });
  addMesh(group, new THREE.SphereGeometry(0.05, 8, 6), skin, 0, 1.94, 0.35);
  addMesh(group, new THREE.BoxGeometry(0.13, 0.018, 0.018), dark, 0, 1.85, 0.335);

  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.41, 1.48, 0);
    pivot.rotation.z = side * -0.13;
    addMesh(pivot, new THREE.CylinderGeometry(0.11, 0.11, 0.28, 8), shirt, 0, -0.12, 0);
    addMesh(pivot, new THREE.CylinderGeometry(0.075, 0.09, 0.58, 8), skin, 0, -0.48, 0);
    addMesh(pivot, new THREE.SphereGeometry(0.10, 8, 6), skin, 0, -0.82, 0);
    group.add(pivot);
    return pivot;
  }

  function makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.17, 0.76, 0);
    addMesh(pivot, new THREE.CylinderGeometry(0.12, 0.13, 0.28, 8), shorts, 0, -0.14, 0);
    addMesh(pivot, new THREE.CylinderGeometry(0.085, 0.10, 0.32, 8), skin, 0, -0.42, 0);
    addMesh(pivot, new THREE.CylinderGeometry(0.10, 0.11, 0.20, 8), socks, 0, -0.61, 0);
    addMesh(pivot, new THREE.BoxGeometry(0.22, 0.16, 0.38), boots, 0, -0.70, 0.12);
    group.add(pivot);
    return pivot;
  }

  parts.leftArm = makeArm(-1);
  parts.rightArm = makeArm(1);
  parts.leftLeg = makeLeg(-1);
  parts.rightLeg = makeLeg(1);

  const numberMaterial = new THREE.MeshBasicMaterial({
    map: createNumberTexture(options.number, options.numberColor),
    transparent: true,
    side: THREE.DoubleSide,
  });
  const frontNumber = addMesh(group, new THREE.PlaneGeometry(0.25, 0.30), numberMaterial, 0, 1.25, 0.405);
  frontNumber.castShadow = false;
  const backNumber = addMesh(group, new THREE.PlaneGeometry(0.25, 0.30), numberMaterial, 0, 1.25, -0.405);
  backNumber.rotation.y = Math.PI;
  backNumber.castShadow = false;

  const label = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createLabelTexture(options.label, options.labelColor),
    transparent: true,
    depthWrite: false,
  }));
  label.position.set(0, 2.55, 0);
  label.scale.set(1.25, 0.31, 1);
  group.add(label);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 0.56, 24),
    new THREE.MeshBasicMaterial({
      color: options.ring,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.012;
  scene.add(ring);

  return { group, parts, ring, label };
}

// Desktop VR hands and optional WebXR controller models share the same camera rig.
const vrHands = new THREE.Group();
camera.add(vrHands);
const vrSkin = material(0xf2bd91);
const vrSleeve = material(0xff6b4a);
[-1, 1].forEach((side) => {
  const hand = new THREE.Group();
  hand.position.set(side * 0.32, -0.32, -0.62);
  const palm = addMesh(hand, new THREE.SphereGeometry(0.085, 8, 6), vrSkin);
  palm.scale.set(1, 0.75, 1.25);
  palm.castShadow = false;
  const sleeve = addMesh(hand, new THREE.BoxGeometry(0.13, 0.13, 0.28), vrSleeve, 0, -0.08, 0.18);
  sleeve.castShadow = false;
  vrHands.add(hand);
});
vrHands.visible = false;

const xrControllers = [];
if (renderer.xr && renderer.xr.getController) {
  [0, 1].forEach((index) => {
    const controller = renderer.xr.getController(index);
    controller.visible = false;
    controller.addEventListener("selectstart", kick);
    const controllerHand = addMesh(
      controller,
      new THREE.BoxGeometry(0.09, 0.09, 0.20),
      material(0x5ee7ff),
      0,
      0,
      -0.08
    );
    controllerHand.castShadow = false;
    cameraRig.add(controller);
    xrControllers.push(controller);
  });
}

function createBallTexture() {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 256;
  textureCanvas.height = 128;
  const ctx = textureCanvas.getContext("2d");
  const W = 512;
  const H = 256;
  ctx.scale(textureCanvas.width / W, textureCanvas.height / H);
  ctx.fillStyle = "#fffef9";
  ctx.fillRect(0, 0, W, H);

  function pentagon(x, y, radius) {
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const angle = -Math.PI / 2 + (i / 5) * Math.PI * 2;
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = "#173f35";
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      pentagon(col * 64 + (row % 2) * 32, row * 58 + 28, 17);
    }
  }
  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 1;
  return texture;
}

const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(BALL_R, 20, 14),
  material(0xffffff, { map: createBallTexture() })
);
ballMesh.castShadow = true;
ballMesh.receiveShadow = false;
scene.add(ballMesh);

const ballShadow = new THREE.Mesh(
  new THREE.CircleGeometry(BALL_R * 1.1, 16),
  new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  })
);
ballShadow.rotation.x = -Math.PI / 2;
ballShadow.position.y = 0.006;
scene.add(ballShadow);

const character = {
  position: new THREE.Vector3(-3, 0, 2),
  velocity: new THREE.Vector3(),
  facing: new THREE.Vector3(1, 0, 0),
  phase: 0,
  kickTime: 0,
  visual: createFootballer({
    shirt: 0xff6b4a,
    shorts: 0x14213d,
    socks: 0xf4fff8,
    skin: 0xf2bd91,
    hair: 0x3b2d28,
    boots: 0x111827,
    accent: 0xffd166,
    number: 7,
    numberColor: "#ffffff",
    label: "TU",
    labelColor: "#ff8a65",
    ring: 0xff7657,
    hairStyle: "fade",
  }),
};

const teammate = {
  position: new THREE.Vector3(-1, 0, -3),
  velocity: new THREE.Vector3(),
  facing: new THREE.Vector3(1, 0, 0),
  phase: 0,
  kickTime: 0,
  aiKickCooldown: 1.2,
  visual: createFootballer({
    shirt: 0x2387ff,
    shorts: 0x102a43,
    socks: 0x2387ff,
    skin: 0x8d5524,
    hair: 0x11181f,
    boots: 0xe9f5ff,
    accent: 0x5ee7ff,
    number: 10,
    numberColor: "#e9f5ff",
    label: "NICO",
    labelColor: "#5ee7ff",
    ring: 0x5ee7ff,
    hairStyle: "curls",
  }),
};

// A small points burst makes a goal feel like a broadcast celebration.
const confettiCount = 72;
const confettiPositions = new Float32Array(confettiCount * 3);
const confettiVelocities = Array.from({ length: confettiCount }, () => new THREE.Vector3());
const confettiGeometry = new THREE.BufferGeometry();
confettiGeometry.setAttribute("position", new THREE.BufferAttribute(confettiPositions, 3));
const confetti = new THREE.Points(
  confettiGeometry,
  new THREE.PointsMaterial({
    color: 0xffd166,
    size: 0.12,
    transparent: true,
    opacity: 1,
    depthWrite: false,
  })
);
confetti.visible = false;
scene.add(confetti);
let confettiTime = 0;

const ball = {
  position: new THREE.Vector3(3, BALL_R, 0),
  velocity: new THREE.Vector3(),
  angularVelocity: new THREE.Vector3(),
  onGround: true,
  inGoal: false,
};
const rollAxis = new THREE.Vector3();
const magnusForce = new THREE.Vector3();
const cameraTarget = new THREE.Vector3(0, 0.7, 0);
const desiredCameraTarget = new THREE.Vector3();
const inputDirection = { x: 0, z: 0 };
let statusTime = 0;
let previousTime = 0;
let physicsAccumulator = 0;
let goalsScored = 0;
let goalResetTimer = 0;

function setStatus(message, seconds = 1.5) {
  status.textContent = message;
  statusTime = seconds;
}

function homeStatus() {
  return vrMode ? "A punt per jugar en VR" : "A punt per jugar en 3D";
}

function isFullscreenActive() {
  const nativeFullscreen = document.fullscreenElement || document.webkitFullscreenElement;
  const fallback = Boolean(
    document.body &&
    document.body.classList &&
    document.body.classList.contains &&
    document.body.classList.contains("fullscreen-fallback")
  );
  return Boolean(nativeFullscreen || fallback);
}

function updateFullscreenUI() {
  const active = isFullscreenActive();
  if (document.body && document.body.classList && document.body.classList.toggle) {
    document.body.classList.toggle("fullscreen-active", active);
  }
  if (fullscreenButton) {
    fullscreenButton.textContent = active ? "⛶ Sortir" : "⛶ Pantalla completa";
    if (fullscreenButton.setAttribute) fullscreenButton.setAttribute("aria-pressed", String(active));
  }
}

function enableFullscreenFallback() {
  if (document.body && document.body.classList && document.body.classList.add) {
    document.body.classList.add("fullscreen-fallback");
  }
  updateFullscreenUI();
  setStatus("Pantalla completa · mode compatibilitat", 1.4);
  resize();
}

async function toggleFullscreen() {
  const nativeFullscreen = document.fullscreenElement || document.webkitFullscreenElement;
  const fallbackActive = Boolean(
    document.body &&
    document.body.classList &&
    document.body.classList.contains &&
    document.body.classList.contains("fullscreen-fallback")
  );

  if (nativeFullscreen) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
    } catch (error) {
      console.error(error);
    }
    updateFullscreenUI();
    resize();
    return;
  }

  if (fallbackActive) {
    if (document.body.classList.remove) document.body.classList.remove("fullscreen-fallback");
    updateFullscreenUI();
    resize();
    return;
  }

  const root = document.documentElement;
  try {
    if (root && root.requestFullscreen) {
      await root.requestFullscreen({ navigationUI: "hide" });
    } else if (root && root.webkitRequestFullscreen) {
      await root.webkitRequestFullscreen();
    } else {
      enableFullscreenFallback();
      return;
    }
    updateFullscreenUI();
    resize();
  } catch (error) {
    // Iframes and embedded previews can reject the Fullscreen API.
    console.error(error);
    enableFullscreenFallback();
  }
}

function isImmersive() {
  return vrMode || Boolean(renderer.xr && renderer.xr.isPresenting);
}

function getViewDirection() {
  if (renderer.xr && renderer.xr.isPresenting) {
    camera.getWorldDirection(viewDirection);
    viewDirection.y = 0;
    if (viewDirection.lengthSq() < 0.001) viewDirection.copy(viewFacing);
    viewDirection.normalize();
  } else {
    viewDirection.copy(viewFacing);
  }
  return viewDirection;
}

function rotateView(angle) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const x = viewFacing.x;
  const z = viewFacing.z;
  viewFacing.set(x * cosine + z * sine, 0, -x * sine + z * cosine).normalize();
}

function updateVrUI() {
  if (document.body && document.body.classList) document.body.classList.toggle("vr-active", isImmersive());
  if (viewButton) {
    viewButton.textContent = vrMode ? "◉ Càmera TV" : "◉ Vista VR";
    if (viewButton.setAttribute) viewButton.setAttribute("aria-pressed", String(vrMode));
  }
  if (xrButton) {
    xrButton.textContent = renderer.xr && renderer.xr.isPresenting ? "Surt de VR" : "Entra en VR";
  }
}

function setViewMode(enabled) {
  if (renderer.xr && renderer.xr.isPresenting) {
    setStatus("Surt de la sessió VR per canviar de càmera", 1.5);
    return;
  }
  vrMode = enabled;
  if (vrMode) viewFacing.copy(character.facing);
  else cameraRig.rotation.y = 0;
  updateVrUI();
  setStatus(vrMode ? "Vista VR · arrossega per mirar" : "Càmera TV", 1.4);
}

function pollXRInput(dt) {
  xrMove.forward = 0;
  xrMove.strafe = 0;
  xrTurn = 0;
  if (!renderer.xr || !renderer.xr.isPresenting) return;
  const session = xrSession || (renderer.xr.getSession ? renderer.xr.getSession() : null);
  if (!session || !session.inputSources) return;
  const deadzone = (value) => Math.abs(value || 0) > 0.15 ? value : 0;
  for (const source of session.inputSources) {
    const gamepad = source.gamepad;
    if (!gamepad || !gamepad.axes) continue;
    const axes = gamepad.axes;
    const x = deadzone(axes.length >= 4 ? axes[2] : axes[0]);
    const y = deadzone(axes.length >= 4 ? axes[3] : axes[1]);
    if (source.handedness === "left") {
      xrMove.strafe += x;
      xrMove.forward += -y;
    } else if (source.handedness === "right") {
      xrTurn += x;
    }
  }
  if (Math.abs(xrTurn) > 0.15) cameraRig.rotation.y -= xrTurn * dt * 2.0;
}

async function setupXRSupport() {
  if (!xrButton) return;
  if (typeof navigator === "undefined" || !navigator.xr || !navigator.xr.isSessionSupported) {
    xrButton.hidden = true;
    return;
  }
  try {
    const supported = await navigator.xr.isSessionSupported("immersive-vr");
    xrButton.hidden = !supported;
  } catch {
    xrButton.hidden = true;
  }
}

async function toggleXR() {
  if (typeof navigator === "undefined" || !navigator.xr || !renderer.xr || !renderer.xr.setSession) {
    setStatus("WebXR no està disponible en aquest navegador", 2);
    return;
  }
  try {
    if (renderer.xr.isPresenting) {
      const currentSession = renderer.xr.getSession();
      if (currentSession) await currentSession.end();
      return;
    }
    const session = await navigator.xr.requestSession("immersive-vr", {
      optionalFeatures: ["local-floor", "bounded-floor"],
    });
    viewModeBeforeXR = vrMode;
    vrMode = true;
    xrSession = session;
    session.addEventListener("end", () => {
      xrSession = null;
      cameraRig.rotation.y = 0;
      vrMode = viewModeBeforeXR;
      updateVrUI();
      setStatus("Sessió VR finalitzada", 1.5);
    });
    await renderer.xr.setSession(session);
    camera.position.set(0, 0, 0);
    vrHands.visible = false;
    updateVrUI();
    setStatus("VR actiu · mou el stick i pateja", 2.5);
  } catch (error) {
    console.error(error);
    setStatus("No s'ha pogut iniciar VR", 2);
  }
}

function resetBall() {
  ball.position.set(3, BALL_R, 0);
  ball.velocity.set(0, 0, 0);
  ball.angularVelocity.set(0, 0, 0);
  ball.onGround = true;
  ball.inGoal = false;
  physicsAccumulator = 0;
  ballMesh.rotation.set(0, 0, 0);
}

function resetBody(body, x, z) {
  body.position.set(x, 0, z);
  body.velocity.set(0, 0, 0);
  body.facing.set(1, 0, 0);
  body.phase = 0;
  body.kickTime = 0;
  body.visual.group.position.copy(body.position);
  body.visual.group.rotation.y = Math.PI / 2;
  body.visual.ring.position.set(x, 0.012, z);
}

function reset() {
  resetBody(character, -3, 2);
  resetBody(teammate, -1, -3);
  viewFacing.set(1, 0, 0);
  cameraRig.rotation.y = 0;
  teammate.aiKickCooldown = 1.2;
  goalsScored = 0;
  goalResetTimer = 0;
  confettiTime = 0;
  confetti.visible = false;
  if (scoreDisplay) scoreDisplay.textContent = "Gols: 0";
  resetBall();
  cameraTarget.set(0, 0.7, 0);
  updateVrUI();
  updateFullscreenUI();
  setStatus(homeStatus(), 0);
}

function resize() {
  const rect = frame.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  renderer.setPixelRatio(currentPixelRatio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.fov = camera.aspect < 1 ? 55 : 45;
  camera.updateProjectionMatrix();
}

function applyQuality(level) {
  quality = level;
  const dpr = window.devicePixelRatio || 1;
  currentPixelRatio = level === "low"
    ? Math.min(dpr, 0.75)
    : level === "balanced"
      ? Math.min(dpr, 1.25)
      : Math.min(dpr, 1.75);

  const shadows = level !== "low";
  renderer.shadowMap.enabled = shadows;
  sun.castShadow = shadows;
  if (shadows) {
    const shadowSize = level === "high" ? 1024 : 512;
    if (sun.shadow.mapSize.x !== shadowSize) {
      sun.shadow.mapSize.set(shadowSize, shadowSize);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    renderer.shadowMap.type = level === "high" ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    renderer.shadowMap.needsUpdate = true;
  }

  // Keep the pitch and players readable, but skip decorative stadium layers
  // when the automatic quality controller detects a slow device.
  stadiumDetails.visible = level !== "low";
  crowd.visible = level !== "low";
  confetti.visible = level !== "low" && confettiTime > 0;

  // Shadow toggles can require a one-time shader refresh.
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((item) => { if (item) item.needsUpdate = true; });
  });
  resize();
}

function monitorPerformance(rawDt) {
  if (qualityMode !== "auto" || rawDt <= 0 || rawDt > 1) return;
  qualitySampleTime += rawDt;
  qualitySampleFrames += 1;
  if (qualitySampleTime < 2) return;

  const fps = qualitySampleFrames / qualitySampleTime;
  qualitySampleTime = 0;
  qualitySampleFrames = 0;
  if (fps < 42 && quality !== "low") {
    lowFpsStreak += 1;
    if (lowFpsStreak >= 2) {
      applyQuality(quality === "high" ? "balanced" : "low");
      lowFpsStreak = 0;
    }
  } else {
    lowFpsStreak = 0;
  }
}

function directionFromInput() {
  let forwardAmount = 0;
  let strafeAmount = 0;
  if (keys.has("ArrowLeft") || keys.has("KeyA") || touchDirections.has("left")) strafeAmount -= 1;
  if (keys.has("ArrowRight") || keys.has("KeyD") || touchDirections.has("right")) strafeAmount += 1;
  if (keys.has("ArrowUp") || keys.has("KeyW") || touchDirections.has("up")) forwardAmount += 1;
  if (keys.has("ArrowDown") || keys.has("KeyS") || touchDirections.has("down")) forwardAmount -= 1;
  forwardAmount += xrMove.forward;
  strafeAmount += xrMove.strafe;

  const length = Math.hypot(forwardAmount, strafeAmount);
  if (!length) {
    inputDirection.x = 0;
    inputDirection.z = 0;
    return inputDirection;
  }

  if (isImmersive()) {
    const view = getViewDirection();
    inputDirection.x = view.x * forwardAmount - view.z * strafeAmount;
    inputDirection.z = view.z * forwardAmount + view.x * strafeAmount;
  } else {
    inputDirection.x = strafeAmount;
    inputDirection.z = -forwardAmount;
  }
  const directionLength = Math.hypot(inputDirection.x, inputDirection.z) || 1;
  inputDirection.x /= directionLength;
  inputDirection.z /= directionLength;
  return inputDirection;
}

function kick() {
  const dx = ball.position.x - character.position.x;
  const dz = ball.position.z - character.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist > 2.15) {
    setStatus("Apropa’t a la pilota");
    return;
  }

  let direction = dist > 0.01
    ? { x: dx / dist, z: dz / dist }
    : { x: character.facing.x, z: character.facing.z };
  if (isImmersive()) {
    const view = getViewDirection();
    if (dist > 0.01) {
      // A little aim assist keeps the VR kick usable without losing looking control.
      const aimX = view.x * 0.65 + (dx / dist) * 0.35;
      const aimZ = view.z * 0.65 + (dz / dist) * 0.35;
      const aimLength = Math.hypot(aimX, aimZ) || 1;
      direction = { x: aimX / aimLength, z: aimZ / aimLength };
    } else {
      direction = { x: view.x, z: view.z };
    }
  }
  const runSpeed = Math.hypot(character.velocity.x, character.velocity.z);
  const kickSpeed = 8.4 * (1 + Math.min(runSpeed / 28, 0.18));
  const lift = 5.0 + Math.min(runSpeed * 0.06, 0.35);
  ball.velocity.set(direction.x * kickSpeed, lift, direction.z * kickSpeed);
  // Running kicks carry a little of the player's momentum into the ball.
  ball.angularVelocity.set(
    direction.z * 17 + character.velocity.z * 0.35,
    2.4,
    -direction.x * 17 - character.velocity.x * 0.35
  );
  ball.position.x = character.position.x + direction.x * 1.05;
  ball.position.z = character.position.z + direction.z * 1.05;
  ball.position.y = Math.max(ball.position.y, BALL_R + 0.12);
  ball.onGround = false;
  character.kickTime = 0.35;
  setStatus("Patada!");
}

function stepCharacter(dt) {
  const direction = directionFromInput();
  const speed = 4.8;
  const smoothing = 1 - Math.exp(-12 * dt);
  character.velocity.x += (direction.x * speed - character.velocity.x) * smoothing;
  character.velocity.z += (direction.z * speed - character.velocity.z) * smoothing;
  character.position.addScaledVector(character.velocity, dt);
  character.position.x = clamp(character.position.x, -FIELD_X + 0.8, FIELD_X - 0.8);
  character.position.z = clamp(character.position.z, -FIELD_Z + 0.8, FIELD_Z - 0.8);

  if (direction.x || direction.z) {
    character.facing.set(direction.x, 0, direction.z).normalize();
  }

  const horizontalSpeed = Math.hypot(character.velocity.x, character.velocity.z);
  character.phase += dt * (4 + horizontalSpeed * 2);
  if (character.kickTime > 0) character.kickTime = Math.max(0, character.kickTime - dt);
}

function stepTeammate(dt) {
  const ballDistance = Math.hypot(
    ball.position.x - teammate.position.x,
    ball.position.z - teammate.position.z
  );
  const playerBallDistance = Math.hypot(
    ball.position.x - character.position.x,
    ball.position.z - character.position.z
  );

  let targetX = ball.position.x;
  let targetZ = ball.position.z;
  if (ball.inGoal || goalResetTimer > 0) {
    targetX = -1;
    targetZ = -3;
  } else if (playerBallDistance < 1.5 && ballDistance > 2.2) {
    // Support the player instead of crowding them when they have possession.
    targetX = character.position.x - character.facing.x * 1.4;
    targetZ = character.position.z - character.facing.z * 1.4;
  }

  const targetDx = targetX - teammate.position.x;
  const targetDz = targetZ - teammate.position.z;
  const targetLength = Math.hypot(targetDx, targetDz);
  const directionX = targetLength > 0.08 ? targetDx / targetLength : 0;
  const directionZ = targetLength > 0.08 ? targetDz / targetLength : 0;
  const speed = 3.6;
  const smoothing = 1 - Math.exp(-10 * dt);
  teammate.velocity.x += (directionX * speed - teammate.velocity.x) * smoothing;
  teammate.velocity.z += (directionZ * speed - teammate.velocity.z) * smoothing;
  teammate.position.addScaledVector(teammate.velocity, dt);
  teammate.position.x = clamp(teammate.position.x, -FIELD_X + 0.8, FIELD_X - 0.8);
  teammate.position.z = clamp(teammate.position.z, -FIELD_Z + 0.8, FIELD_Z - 0.8);
  if (directionX || directionZ) {
    teammate.facing.set(directionX, 0, directionZ).normalize();
  }

  teammate.aiKickCooldown = Math.max(0, teammate.aiKickCooldown - dt);
  if (
    ballDistance < 1.25 &&
    playerBallDistance > ballDistance + 0.35 &&
    teammate.aiKickCooldown <= 0 &&
    ball.position.y < 1.1 &&
    !ball.inGoal
  ) {
    const goalDx = FIELD_X - ball.position.x;
    const goalDz = -ball.position.z;
    const goalLength = Math.hypot(goalDx, goalDz) || 1;
    const directionXToGoal = goalDx / goalLength;
    const directionZToGoal = goalDz / goalLength;
    ball.velocity.set(directionXToGoal * 7.4, 4.2, directionZToGoal * 7.4);
    ball.angularVelocity.set(directionZToGoal * 15, 2.0, -directionXToGoal * 15);
    ball.position.x = teammate.position.x + directionXToGoal * 0.95;
    ball.position.z = teammate.position.z + directionZToGoal * 0.95;
    ball.position.y = Math.max(ball.position.y, BALL_R + 0.12);
    ball.onGround = false;
    teammate.kickTime = 0.35;
    teammate.aiKickCooldown = 2.4;
    setStatus("Nico ha patejat!", 0.8);
  }

  const horizontalSpeed = Math.hypot(teammate.velocity.x, teammate.velocity.z);
  teammate.phase += dt * (4 + horizontalSpeed * 2);
  if (teammate.kickTime > 0) {
    teammate.kickTime = Math.max(0, teammate.kickTime - dt);
  }
}

function separateCharacters() {
  const dx = teammate.position.x - character.position.x;
  const dz = teammate.position.z - character.position.z;
  const distance = Math.hypot(dx, dz);
  const minDistance = 1.0;
  if (distance >= minDistance) return;
  const nx = distance > 0.001 ? dx / distance : 1;
  const nz = distance > 0.001 ? dz / distance : 0;
  const overlap = (minDistance - distance) * 0.5;
  character.position.x -= nx * overlap;
  character.position.z -= nz * overlap;
  teammate.position.x += nx * overlap;
  teammate.position.z += nz * overlap;
  character.position.x = clamp(character.position.x, -FIELD_X + 0.8, FIELD_X - 0.8);
  character.position.z = clamp(character.position.z, -FIELD_Z + 0.8, FIELD_Z - 0.8);
  teammate.position.x = clamp(teammate.position.x, -FIELD_X + 0.8, FIELD_X - 0.8);
  teammate.position.z = clamp(teammate.position.z, -FIELD_Z + 0.8, FIELD_Z - 0.8);
}

function applyAirResistance(dt) {
  const speed = ball.velocity.length();
  if (speed < 0.0001) return;
  // Linear plus quadratic drag approximates air resistance at soccer-ball speeds.
  const drag = 0.012 * speed + 0.004 * speed * speed;
  const scale = Math.max(0, 1 - (drag / speed) * dt);
  ball.velocity.multiplyScalar(scale);
}

function bounceGround() {
  if (ball.position.y > BALL_R) {
    ball.onGround = false;
    return;
  }
  ball.position.y = BALL_R;
  if (ball.velocity.y > 0) {
    ball.onGround = false;
    return;
  }

  const impactSpeed = -ball.velocity.y;
  if (impactSpeed > 0.65) {
    const restitution = clamp(0.62 - impactSpeed * 0.012, 0.42, 0.62);
    const normalDelta = (1 + restitution) * impactSpeed;
    ball.velocity.y = impactSpeed * restitution;

    // Friction at the contact point changes both translation and spin.
    const contactX = ball.velocity.x + ball.angularVelocity.z * BALL_R;
    const contactZ = ball.velocity.z - ball.angularVelocity.x * BALL_R;
    const contactSpeed = Math.hypot(contactX, contactZ);
    if (contactSpeed > 0.001) {
      const tx = contactX / contactSpeed;
      const tz = contactZ / contactSpeed;
      // For a solid sphere, a tangential impulse changes slip by 3.5 times
      // the linear velocity change (I = 2/5 mr²).
      const frictionDelta = Math.min(contactSpeed / 3.5, 0.32 * normalDelta);
      ball.velocity.x -= tx * frictionDelta;
      ball.velocity.z -= tz * frictionDelta;
      ball.angularVelocity.x += 2.5 * tz * frictionDelta;
      ball.angularVelocity.z -= 2.5 * tx * frictionDelta;
    }
    ball.onGround = false;
  } else {
    ball.velocity.y = 0;
    ball.onGround = true;
  }
}

function isGoalMouth() {
  return (
    Math.abs(ball.position.z) < GOAL_HALF - BALL_R &&
    ball.position.y < GOAL_HEIGHT - BALL_R
  );
}

function collideWithGoalPosts() {
  const postRadius = 0.07;
  const minDist = BALL_R + postRadius;
  [-1, 1].forEach((side) => {
    [side * FIELD_X, side * (FIELD_X + GOAL_DEPTH)].forEach((x) => {
      [-GOAL_HALF, GOAL_HALF].forEach((z) => {
        if (ball.position.y > GOAL_HEIGHT + BALL_R) return;
        const dx = ball.position.x - x;
        const dz = ball.position.z - z;
        const dist = Math.hypot(dx, dz);
        if (dist >= minDist) return;
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        ball.position.x = x + nx * minDist;
        ball.position.z = z + nz * minDist;
        const normalSpeed = ball.velocity.x * nx + ball.velocity.z * nz;
        if (normalSpeed < 0) {
          ball.velocity.x -= 1.65 * normalSpeed * nx;
          ball.velocity.z -= 1.65 * normalSpeed * nz;
          ball.angularVelocity.y += normalSpeed * 0.18;
        }
      });
    });

    [side * FIELD_X, side * (FIELD_X + GOAL_DEPTH)].forEach((x) => {
      if (
        Math.abs(ball.position.x - x) < minDist &&
        Math.abs(ball.position.z) < GOAL_HALF &&
        Math.abs(ball.position.y - GOAL_HEIGHT) < minDist
      ) {
        const direction = ball.position.y >= GOAL_HEIGHT ? 1 : -1;
        ball.position.y = GOAL_HEIGHT + direction * minDist;
        if (ball.velocity.y * direction < 0) ball.velocity.y *= -0.55;
      }
    });
  });
}

function celebrate() {
  confettiTime = 2.4;
  const originX = (Math.sign(ball.position.x) || 1) * FIELD_X;
  for (let i = 0; i < confettiCount; i += 1) {
    confettiPositions[i * 3] = originX + (Math.random() - 0.5) * 1.2;
    confettiPositions[i * 3 + 1] = 1.0 + Math.random() * 1.8;
    confettiPositions[i * 3 + 2] = (Math.random() - 0.5) * 3.5;
    confettiVelocities[i].set(
      (Math.random() - 0.5) * 3.5,
      2.5 + Math.random() * 3.5,
      (Math.random() - 0.5) * 3.5
    );
  }
  confettiGeometry.attributes.position.needsUpdate = true;
  confetti.material.opacity = 1;
  confetti.visible = quality !== "low";
}

function updateConfetti(dt) {
  if (confettiTime <= 0) return;
  confettiTime = Math.max(0, confettiTime - dt);
  if (confettiTime <= 0 || quality === "low") {
    confetti.visible = false;
    return;
  }
  confetti.visible = true;
  for (let i = 0; i < confettiCount; i += 1) {
    confettiVelocities[i].y -= 4.5 * dt;
    confettiPositions[i * 3] += confettiVelocities[i].x * dt;
    confettiPositions[i * 3 + 1] += confettiVelocities[i].y * dt;
    confettiPositions[i * 3 + 2] += confettiVelocities[i].z * dt;
    if (confettiPositions[i * 3 + 1] < 0.05) {
      confettiPositions[i * 3 + 1] = 0.05;
      confettiVelocities[i].y *= -0.25;
    }
  }
  confettiGeometry.attributes.position.needsUpdate = true;
  confetti.material.opacity = Math.min(1, confettiTime);
}

function checkGoal() {
  if (ball.inGoal || goalResetTimer > 0) return;
  if (Math.abs(ball.position.x) <= FIELD_X + BALL_R * 0.5 || !isGoalMouth()) return;

  ball.inGoal = true;
  goalsScored += 1;
  goalResetTimer = 1.4;
  if (scoreDisplay) scoreDisplay.textContent = `Gols: ${goalsScored}`;
  setStatus("GOL!", 2);
  celebrate();
  ball.velocity.multiplyScalar(0.72);
}

function constrainGoalNet() {
  if (!ball.inGoal) return;
  const side = Math.sign(ball.position.x) || 1;
  const backX = side * (FIELD_X + GOAL_DEPTH - BALL_R);
  if ((side > 0 && ball.position.x > backX) || (side < 0 && ball.position.x < backX)) {
    ball.position.x = backX;
    if ((side > 0 && ball.velocity.x > 0) || (side < 0 && ball.velocity.x < 0)) {
      ball.velocity.x *= -0.22;
    }
    ball.velocity.z *= 0.82;
  }

  const zLimit = GOAL_HALF - BALL_R;
  if (ball.position.z > zLimit) {
    ball.position.z = zLimit;
    if (ball.velocity.z > 0) ball.velocity.z *= -0.22;
  } else if (ball.position.z < -zLimit) {
    ball.position.z = -zLimit;
    if (ball.velocity.z < 0) ball.velocity.z *= -0.22;
  }

  const topLimit = GOAL_HEIGHT - BALL_R;
  if (ball.position.y > topLimit) {
    ball.position.y = topLimit;
    if (ball.velocity.y > 0) ball.velocity.y *= -0.22;
  }
}

function bounceWalls() {
  const minZ = -FIELD_Z + BALL_R + 0.2;
  const maxZ = FIELD_Z - BALL_R - 0.2;

  if (!ball.inGoal) {
    const minX = -FIELD_X + BALL_R + 0.2;
    const maxX = FIELD_X - BALL_R - 0.2;
    if (ball.position.x < minX) {
      const canEnterGoal = isGoalMouth() && ball.velocity.x < 0;
      if (!canEnterGoal) {
        ball.position.x = minX;
        if (ball.velocity.x < 0) {
          const tangentSpeed = ball.velocity.z;
          ball.velocity.x = -ball.velocity.x * 0.68;
          ball.velocity.z *= 0.94;
          ball.angularVelocity.y -= tangentSpeed * 0.06;
        }
      }
    } else if (ball.position.x > maxX) {
      const canEnterGoal = isGoalMouth() && ball.velocity.x > 0;
      if (!canEnterGoal) {
        ball.position.x = maxX;
        if (ball.velocity.x > 0) {
          const tangentSpeed = ball.velocity.z;
          ball.velocity.x = -ball.velocity.x * 0.68;
          ball.velocity.z *= 0.94;
          ball.angularVelocity.y += tangentSpeed * 0.06;
        }
      }
    }
  }

  if (ball.position.z < minZ) {
    ball.position.z = minZ;
    if (ball.velocity.z < 0) {
      const tangentSpeed = ball.velocity.x;
      ball.velocity.z = -ball.velocity.z * 0.68;
      ball.velocity.x *= 0.94;
      ball.angularVelocity.y += tangentSpeed * 0.06;
    }
  } else if (ball.position.z > maxZ) {
    ball.position.z = maxZ;
    if (ball.velocity.z > 0) {
      const tangentSpeed = ball.velocity.x;
      ball.velocity.z = -ball.velocity.z * 0.68;
      ball.velocity.x *= 0.94;
      ball.angularVelocity.y -= tangentSpeed * 0.06;
    }
  }
}

function collideWithCharacter(body) {
  if (ball.position.y > 1.35) return;
  const dx = ball.position.x - body.position.x;
  const dz = ball.position.z - body.position.z;
  const rawDist = Math.hypot(dx, dz);
  const minDist = CHARACTER_R + BALL_R;
  if (rawDist >= minDist) return;

  const dist = rawDist || 1;
  const nx = rawDist > 0.001 ? dx / dist : body.facing.x;
  const nz = rawDist > 0.001 ? dz / dist : body.facing.z;
  ball.position.x = body.position.x + nx * (minDist + 0.02);
  ball.position.z = body.position.z + nz * (minDist + 0.02);

  const relativeX = ball.velocity.x - body.velocity.x;
  const relativeZ = ball.velocity.z - body.velocity.z;
  const normalSpeed = relativeX * nx + relativeZ * nz;
  if (normalSpeed >= 0) return;

  const bodySpeed = Math.hypot(body.velocity.x, body.velocity.z);
  if (ball.onGround && bodySpeed > 0.35 && normalSpeed > -2.4) {
    // A moving player nudges a grounded ball instead of treating it like a wall.
    // This creates controllable dribbles while preserving hard collision impulses.
    const pushSpeed = Math.min(2.0, bodySpeed * 0.55 + -normalSpeed * 0.18);
    const targetX = body.velocity.x + nx * pushSpeed;
    const targetZ = body.velocity.z + nz * pushSpeed;
    const blend = 0.32;
    const nextX = ball.velocity.x + (targetX - ball.velocity.x) * blend;
    const nextZ = ball.velocity.z + (targetZ - ball.velocity.z) * blend;
    ball.velocity.x = nextX;
    ball.velocity.z = nextZ;
    ball.angularVelocity.x += (nextZ / BALL_R - ball.angularVelocity.x) * blend;
    ball.angularVelocity.z += (-nextX / BALL_R - ball.angularVelocity.z) * blend;
    return;
  }

  // Impulse against a moving, effectively infinite-mass character.
  const restitution = 0.58;
  const normalDelta = -(1 + restitution) * normalSpeed;
  ball.velocity.x += nx * normalDelta;
  ball.velocity.z += nz * normalDelta;

  const tangentX = -nz;
  const tangentZ = nx;
  const tangentSpeed = relativeX * tangentX + relativeZ * tangentZ;
  const frictionDelta = clamp(-tangentSpeed * 0.16, -0.7, 0.7);
  ball.velocity.x += tangentX * frictionDelta;
  ball.velocity.z += tangentZ * frictionDelta;
  ball.angularVelocity.y += tangentSpeed * 0.28;

  if (normalSpeed < -1.5) {
    ball.velocity.y = Math.max(ball.velocity.y, 1.0);
    ball.onGround = false;
  }
}

function applyGroundContact(dt) {
  // Continuing contact friction couples rolling and spin instead of merely
  // slowing the ball down. This also lets backspin and topspin affect roll.
  const contactX = ball.velocity.x + ball.angularVelocity.z * BALL_R;
  const contactZ = ball.velocity.z - ball.angularVelocity.x * BALL_R;
  const contactSpeed = Math.hypot(contactX, contactZ);
  if (contactSpeed > 0.0001) {
    const tx = contactX / contactSpeed;
    const tz = contactZ / contactSpeed;
    const frictionDelta = Math.min(contactSpeed / 3.5, 0.30 * GRAVITY * dt);
    ball.velocity.x -= tx * frictionDelta;
    ball.velocity.z -= tz * frictionDelta;
    ball.angularVelocity.x += 2.5 * tz * frictionDelta;
    ball.angularVelocity.z -= 2.5 * tx * frictionDelta;
  }

  // Rolling resistance grows with speed, like grass deformation at speed.
  const horizontalSpeed = Math.hypot(ball.velocity.x, ball.velocity.z);
  if (horizontalSpeed > 0.0001) {
    const rollingResistance = 0.08 + Math.min(horizontalSpeed * 0.012, 0.12);
    const nextSpeed = Math.max(0, horizontalSpeed - rollingResistance * dt);
    const scale = nextSpeed / horizontalSpeed;
    ball.velocity.x *= scale;
    ball.velocity.z *= scale;
  }
  ball.angularVelocity.y *= Math.exp(-1.8 * dt);

  if (
    Math.hypot(ball.velocity.x, ball.velocity.z) < 0.015 &&
    Math.abs(ball.angularVelocity.x) < 0.05 &&
    Math.abs(ball.angularVelocity.z) < 0.05
  ) {
    ball.velocity.x = 0;
    ball.velocity.z = 0;
    ball.angularVelocity.x = 0;
    ball.angularVelocity.z = 0;
  }
}

function integrateBallRotation(dt) {
  const angularSpeed = ball.angularVelocity.length();
  if (angularSpeed < 0.0001) return;
  rollAxis.copy(ball.angularVelocity).multiplyScalar(1 / angularSpeed);
  ballMesh.rotateOnWorldAxis(rollAxis, angularSpeed * dt);
}

function stepBallPhysics(dt) {
  ball.velocity.y -= GRAVITY * dt;
  applyAirResistance(dt);

  if (!ball.onGround) {
    // Magnus effect: spin can bend the flight path slightly.
    magnusForce.crossVectors(ball.angularVelocity, ball.velocity).multiplyScalar(0.012);
    ball.velocity.addScaledVector(magnusForce, dt);
    ball.angularVelocity.multiplyScalar(Math.exp(-0.18 * dt));
  }

  ball.position.addScaledVector(ball.velocity, dt);
  ball.onGround = false;
  bounceGround();
  bounceWalls();
  collideWithGoalPosts();
  collideWithCharacter(character);
  collideWithCharacter(teammate);
  checkGoal();
  if (ball.inGoal) constrainGoalNet();
  if (ball.onGround) applyGroundContact(dt);
  integrateBallRotation(dt);
}

function animateFootballer(body) {
  const visual = body.visual;
  const horizontalSpeed = Math.hypot(body.velocity.x, body.velocity.z);
  const maxSpeed = body === teammate ? 3.6 : 4.8;
  const moveAmount = Math.min(1, horizontalSpeed / maxSpeed);
  const swing = Math.sin(body.phase) * 0.55 * moveAmount;
  const bob = Math.sin(body.phase * 0.55) * 0.018 * (1 - moveAmount);
  const parts = visual.parts;

  visual.group.position.copy(body.position);
  visual.group.position.y += bob;
  visual.group.rotation.y = Math.atan2(body.facing.x, body.facing.z);
  parts.leftLeg.rotation.x = swing;
  parts.rightLeg.rotation.x = -swing;
  parts.leftArm.rotation.x = -swing * 0.65;
  parts.rightArm.rotation.x = swing * 0.65;
  parts.leftArm.rotation.z = 0.13 + Math.sin(body.phase * 0.7) * 0.025 * (1 - moveAmount);
  parts.rightArm.rotation.z = -0.13 - Math.sin(body.phase * 0.7) * 0.025 * (1 - moveAmount);

  if (body.kickTime > 0) {
    const progress = 1 - body.kickTime / 0.35;
    const kickSwing = Math.sin(progress * Math.PI);
    parts.rightLeg.rotation.x -= kickSwing * 1.15;
    parts.rightArm.rotation.x += kickSwing * 0.35;
  }

  visual.ring.position.set(body.position.x, 0.012, body.position.z);
  visual.ring.scale.setScalar(1 + Math.sin(body.phase * 2) * 0.04 * moveAmount);
}

function update(dt) {
  pollXRInput(dt);
  if (isImmersive() && !(renderer.xr && renderer.xr.isPresenting)) {
    if (keys.has("KeyQ")) rotateView(dt * 1.8);
    if (keys.has("KeyE")) rotateView(-dt * 1.8);
  }

  if (goalResetTimer > 0) {
    goalResetTimer -= dt;
    if (goalResetTimer <= 0) {
      resetBall();
      setStatus(homeStatus(), 0);
    }
  }

  physicsAccumulator = Math.min(
    physicsAccumulator + dt,
    FIXED_TIME_STEP * MAX_PHYSICS_STEPS
  );
  let steps = 0;
  while (physicsAccumulator >= FIXED_TIME_STEP && steps < MAX_PHYSICS_STEPS) {
    stepCharacter(FIXED_TIME_STEP);
    stepTeammate(FIXED_TIME_STEP);
    separateCharacters();
    stepBallPhysics(FIXED_TIME_STEP);
    physicsAccumulator -= FIXED_TIME_STEP;
    steps += 1;
  }
  if (steps === MAX_PHYSICS_STEPS) physicsAccumulator = 0;

  animateFootballer(character);
  animateFootballer(teammate);
  cornerFlags.forEach((flag, index) => {
    flag.rotation.y = Math.sin(character.phase * 0.35 + index) * 0.16;
  });
  updateConfetti(dt);
  ballMesh.position.copy(ball.position);
  ballShadow.position.set(ball.position.x, 0.006, ball.position.z);
  const ballHeight = Math.max(0, ball.position.y - BALL_R);
  ballShadow.scale.setScalar(1 + ballHeight * 0.16);
  ballShadow.material.opacity = clamp(0.24 - ballHeight * 0.035, 0.08, 0.24);

  const xrPresenting = Boolean(renderer.xr && renderer.xr.isPresenting);
  const immersive = isImmersive();
  character.visual.group.visible = !immersive;
  vrHands.visible = immersive && !xrPresenting;
  xrControllers.forEach((controller) => { controller.visible = xrPresenting; });

  if (xrPresenting) {
    // WebXR owns the headset pose; the rig only supplies player locomotion.
    cameraRig.position.set(character.position.x, 0, character.position.z);
  } else if (vrMode) {
    cameraRig.position.set(character.position.x, 0, character.position.z);
    cameraRig.rotation.y = 0;
    camera.position.set(0, 1.62, 0);
    const view = getViewDirection();
    desiredCameraTarget.set(
      character.position.x + view.x * 5,
      1.15,
      character.position.z + view.z * 5
    );
    camera.lookAt(desiredCameraTarget);
  } else {
    cameraRig.position.set(0, 0, 0);
    cameraRig.rotation.y = 0;
    camera.position.set(13, 11, 16);
    desiredCameraTarget.set(
      (character.position.x + ball.position.x) * 0.055,
      0.75,
      (character.position.z + ball.position.z) * 0.055
    );
    cameraTarget.lerp(desiredCameraTarget, 1 - Math.exp(-3 * dt));
    camera.lookAt(cameraTarget);
  }

  if (statusTime > 0) {
    statusTime -= dt;
    if (statusTime <= 0) status.textContent = homeStatus();
  }
}

function loop(time) {
  const rawDt = previousTime ? (time - previousTime) / 1000 : 0;
  const dt = Math.min(rawDt, 0.05);
  previousTime = time;
  update(dt);
  monitorPerformance(rawDt);
  renderer.render(scene, camera);
  // WebGLRenderer's animation loop also drives WebXR sessions.
  if (typeof renderer.setAnimationLoop !== "function") requestAnimationFrame(loop);
}

const movementKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "Space"]);
window.addEventListener("keydown", (event) => {
  const isButton = event.target && event.target.tagName === "BUTTON";
  const isSelect = event.target && event.target.tagName === "SELECT";
  if (movementKeys.has(event.code) && !(event.code === "Space" && (isButton || isSelect))) event.preventDefault();
  keys.add(event.code);
  if (event.code === "Space" && !event.repeat && !isButton && !isSelect) kick();
  if (event.code === "KeyF" && !event.repeat && !isSelect) toggleFullscreen();
  if (event.code === "KeyR" && !event.repeat && !isSelect) reset();
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("blur", () => keys.clear());

document.querySelectorAll("[data-direction]").forEach((button) => {
  const direction = button.dataset.direction;
  const start = (event) => {
    event.preventDefault();
    touchDirections.add(direction);
    button.classList.add("active");
    if (button.setPointerCapture) button.setPointerCapture(event.pointerId);
  };
  const end = () => {
    touchDirections.delete(direction);
    button.classList.remove("active");
  };
  button.addEventListener("pointerdown", start);
  button.addEventListener("pointerup", end);
  button.addEventListener("pointercancel", end);
  button.addEventListener("lostpointercapture", end);
});

if (qualitySelect) {
  qualitySelect.addEventListener("change", () => {
    qualityMode = qualitySelect.value;
    qualitySampleTime = 0;
    qualitySampleFrames = 0;
    lowFpsStreak = 0;
    applyQuality(qualityMode === "auto" ? (lowPowerHint ? "low" : "balanced") : qualityMode);
    const selected = qualitySelect.options[qualitySelect.selectedIndex];
    setStatus(`Qualitat: ${selected ? selected.text : qualityMode}`, 1.2);
  });
}

document.getElementById("kickButton").addEventListener("click", kick);
document.getElementById("touchKickButton").addEventListener("click", kick);
document.getElementById("resetButton").addEventListener("click", reset);
if (viewButton) viewButton.addEventListener("click", () => setViewMode(!vrMode));
if (xrButton) xrButton.addEventListener("click", toggleXR);
if (fullscreenButton) fullscreenButton.addEventListener("click", toggleFullscreen);
if (document.addEventListener) {
  document.addEventListener("fullscreenchange", () => {
    updateFullscreenUI();
    resize();
  });
  document.addEventListener("webkitfullscreenchange", () => {
    updateFullscreenUI();
    resize();
  });
}
setupXRSupport();

let lookPointer = null;
let lookLastX = 0;
let lookLastY = 0;
let lookTravel = 0;
canvas.addEventListener("pointerdown", (event) => {
  if (!isImmersive() || (renderer.xr && renderer.xr.isPresenting)) return;
  lookPointer = event.pointerId;
  lookLastX = event.clientX;
  lookLastY = event.clientY;
  lookTravel = 0;
  canvas.focus();
  if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener("pointermove", (event) => {
  if (lookPointer !== event.pointerId || !isImmersive()) return;
  const dx = event.clientX - lookLastX;
  const dy = event.clientY - lookLastY;
  lookLastX = event.clientX;
  lookLastY = event.clientY;
  lookTravel += Math.abs(dx) + Math.abs(dy);
  rotateView(-dx * 0.005);
});
canvas.addEventListener("pointerup", (event) => {
  if (lookPointer !== event.pointerId) return;
  const shouldKick = lookTravel < 6;
  lookPointer = null;
  if (shouldKick) kick();
});
canvas.addEventListener("pointercancel", () => { lookPointer = null; });
canvas.addEventListener("click", () => {
  if (isImmersive()) return;
  canvas.focus();
  kick();
});

if ("ResizeObserver" in window) new ResizeObserver(resize).observe(frame);
window.addEventListener("resize", resize);
applyQuality(quality);
reset();
update(0);
if (typeof renderer.setAnimationLoop === "function") renderer.setAnimationLoop(loop);
else requestAnimationFrame(loop);
