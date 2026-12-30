import * as THREE from "./vendor/three.module.min.js";

const canvas = document.getElementById("gameCanvas");
const frame = document.getElementById("gameFrame");
const status = document.getElementById("gameStatus");
const scoreDisplay = document.getElementById("scoreDisplay");
const qualitySelect = document.getElementById("qualitySelect");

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

let renderer;
try {
  // Antialiasing and high-DPI rendering are the most expensive options here.
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "default" });
} catch (error) {
  status.textContent = "WebGL no està disponible";
  console.error(error);
  throw error;
}
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = false;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdcefe4);
scene.fog = new THREE.Fog(0xdcefe4, 26, 52);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(11, 10, 14);
camera.lookAt(0, 0.7, 0);

const hemisphere = new THREE.HemisphereLight(0xffffff, 0x315c43, 2.1);
scene.add(hemisphere);

const sun = new THREE.DirectionalLight(0xffffff, 3.1);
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
  ctx.fillStyle = "#65ad68";
  ctx.fillRect(0, 0, W, H);

  const stripe = W / 12;
  ctx.fillStyle = "rgba(255,255,255,.10)";
  for (let x = 0; x < W; x += stripe * 2) {
    ctx.fillRect(x, 0, stripe, H);
  }

  ctx.strokeStyle = "rgba(255,255,255,.82)";
  ctx.lineWidth = 5;
  ctx.strokeRect(28, 28, W - 56, H - 56);
  ctx.beginPath();
  ctx.moveTo(W / 2, 28);
  ctx.lineTo(W / 2, H - 28);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 92, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.82)";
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
  new THREE.PlaneGeometry(80, 80),
  material(0xc4ddc7)
);
outerGround.rotation.x = -Math.PI / 2;
outerGround.position.y = -0.09;
outerGround.receiveShadow = false;
scene.add(outerGround);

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

// One low-poly character, built entirely from 3D primitives.
const characterGroup = new THREE.Group();
scene.add(characterGroup);

const skinMaterial = material(0xf2bd91);
const shirtMaterial = material(0xef5b3f);
const darkMaterial = material(0x173f35);
const whiteMaterial = material(0xfffef9);
const hairMaterial = material(0x3b2d28);
const bootMaterial = material(0x173f35);

addMesh(characterGroup, new THREE.CylinderGeometry(0.36, 0.40, 0.34, 12), darkMaterial, 0, 0.80, 0);
addMesh(characterGroup, new THREE.CylinderGeometry(0.34, 0.43, 0.78, 12), shirtMaterial, 0, 1.25, 0);
addMesh(characterGroup, new THREE.CylinderGeometry(0.35, 0.39, 0.12, 12), whiteMaterial, 0, 1.35, 0);

const hair = addMesh(characterGroup, new THREE.SphereGeometry(0.33, 14, 10), hairMaterial, 0, 1.96, -0.07);
hair.scale.set(1, 1.04, 1);
const head = addMesh(characterGroup, new THREE.SphereGeometry(0.30, 18, 12), skinMaterial, 0, 1.93, 0.07);
head.scale.set(1, 1.05, 1);

[-1, 1].forEach((side) => {
  addMesh(characterGroup, new THREE.SphereGeometry(0.075, 8, 6), skinMaterial, side * 0.29, 1.93, 0.06);
  addMesh(characterGroup, new THREE.SphereGeometry(0.035, 6, 4), darkMaterial, side * 0.10, 1.97, 0.355);
});
addMesh(characterGroup, new THREE.SphereGeometry(0.055, 8, 6), skinMaterial, 0, 1.88, 0.37);

function makeArm(side) {
  const pivot = new THREE.Group();
  pivot.position.set(side * 0.43, 1.48, 0);
  pivot.rotation.z = side * -0.13;
  addMesh(pivot, new THREE.CylinderGeometry(0.11, 0.11, 0.28, 8), shirtMaterial, 0, -0.12, 0);
  addMesh(pivot, new THREE.CylinderGeometry(0.075, 0.09, 0.58, 8), skinMaterial, 0, -0.48, 0);
  addMesh(pivot, new THREE.SphereGeometry(0.10, 8, 6), skinMaterial, 0, -0.82, 0);
  characterGroup.add(pivot);
  return pivot;
}

function makeLeg(side) {
  const pivot = new THREE.Group();
  pivot.position.set(side * 0.18, 0.75, 0);
  addMesh(pivot, new THREE.CylinderGeometry(0.10, 0.12, 0.60, 8), skinMaterial, 0, -0.30, 0);
  addMesh(pivot, new THREE.CylinderGeometry(0.11, 0.12, 0.25, 8), whiteMaterial, 0, -0.52, 0);
  addMesh(pivot, new THREE.BoxGeometry(0.22, 0.16, 0.38), bootMaterial, 0, -0.65, 0.12);
  characterGroup.add(pivot);
  return pivot;
}

const leftArm = makeArm(-1);
const rightArm = makeArm(1);
const leftLeg = makeLeg(-1);
const rightLeg = makeLeg(1);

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

const character = {
  position: new THREE.Vector3(-3, 0, 2),
  velocity: new THREE.Vector3(),
  facing: new THREE.Vector3(1, 0, 0),
  phase: 0,
  kickTime: 0,
};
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

function resetBall() {
  ball.position.set(3, BALL_R, 0);
  ball.velocity.set(0, 0, 0);
  ball.angularVelocity.set(0, 0, 0);
  ball.onGround = true;
  ball.inGoal = false;
  physicsAccumulator = 0;
  ballMesh.rotation.set(0, 0, 0);
}

function reset() {
  character.position.set(-3, 0, 2);
  character.velocity.set(0, 0, 0);
  character.facing.set(1, 0, 0);
  character.phase = 0;
  character.kickTime = 0;
  goalsScored = 0;
  goalResetTimer = 0;
  if (scoreDisplay) scoreDisplay.textContent = "Goles: 0";
  resetBall();
  cameraTarget.set(0, 0.7, 0);
  setStatus("A punt per jugar en 3D", 0);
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
  let x = 0;
  let z = 0;
  if (keys.has("ArrowLeft") || keys.has("KeyA") || touchDirections.has("left")) x -= 1;
  if (keys.has("ArrowRight") || keys.has("KeyD") || touchDirections.has("right")) x += 1;
  if (keys.has("ArrowUp") || keys.has("KeyW") || touchDirections.has("up")) z -= 1;
  if (keys.has("ArrowDown") || keys.has("KeyS") || touchDirections.has("down")) z += 1;
  const length = Math.hypot(x, z);
  if (!length) {
    inputDirection.x = 0;
    inputDirection.z = 0;
    return inputDirection;
  }
  inputDirection.x = x / length;
  inputDirection.z = z / length;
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

  const direction = dist > 0.01
    ? { x: dx / dist, z: dz / dist }
    : { x: character.facing.x, z: character.facing.z };
  const kickSpeed = 8.4;
  ball.velocity.set(direction.x * kickSpeed, 5.0, direction.z * kickSpeed);
  // Topspin makes the ball roll realistically; a little sidespin adds curve.
  ball.angularVelocity.set(direction.z * 17, 2.4, -direction.x * 17);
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

function checkGoal() {
  if (ball.inGoal || goalResetTimer > 0) return;
  if (Math.abs(ball.position.x) <= FIELD_X + BALL_R * 0.5 || !isGoalMouth()) return;

  ball.inGoal = true;
  goalsScored += 1;
  goalResetTimer = 1.4;
  if (scoreDisplay) scoreDisplay.textContent = `Goles: ${goalsScored}`;
  setStatus("¡Gol!", 2);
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

function collideWithCharacter() {
  if (ball.position.y > 1.35) return;
  const dx = ball.position.x - character.position.x;
  const dz = ball.position.z - character.position.z;
  const rawDist = Math.hypot(dx, dz);
  const minDist = CHARACTER_R + BALL_R;
  if (rawDist >= minDist) return;

  const dist = rawDist || 1;
  const nx = rawDist > 0.001 ? dx / dist : character.facing.x;
  const nz = rawDist > 0.001 ? dz / dist : character.facing.z;
  ball.position.x = character.position.x + nx * (minDist + 0.02);
  ball.position.z = character.position.z + nz * (minDist + 0.02);

  const relativeX = ball.velocity.x - character.velocity.x;
  const relativeZ = ball.velocity.z - character.velocity.z;
  const normalSpeed = relativeX * nx + relativeZ * nz;
  if (normalSpeed >= 0) return;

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

  // A small rolling resistance represents grass and surface deformation.
  const horizontalSpeed = Math.hypot(ball.velocity.x, ball.velocity.z);
  if (horizontalSpeed > 0.0001) {
    const nextSpeed = Math.max(0, horizontalSpeed - 0.10 * dt);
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
  collideWithCharacter();
  checkGoal();
  if (ball.inGoal) constrainGoalNet();
  if (ball.onGround) applyGroundContact(dt);
  integrateBallRotation(dt);
}

function update(dt) {
  if (goalResetTimer > 0) {
    goalResetTimer -= dt;
    if (goalResetTimer <= 0) {
      resetBall();
      setStatus("A punt per jugar en 3D", 0);
    }
  }

  physicsAccumulator = Math.min(
    physicsAccumulator + dt,
    FIXED_TIME_STEP * MAX_PHYSICS_STEPS
  );
  let steps = 0;
  while (physicsAccumulator >= FIXED_TIME_STEP && steps < MAX_PHYSICS_STEPS) {
    stepCharacter(FIXED_TIME_STEP);
    stepBallPhysics(FIXED_TIME_STEP);
    physicsAccumulator -= FIXED_TIME_STEP;
    steps += 1;
  }
  if (steps === MAX_PHYSICS_STEPS) physicsAccumulator = 0;

  const horizontalSpeed = Math.hypot(character.velocity.x, character.velocity.z);
  const speed = 4.8;
  characterGroup.position.copy(character.position);
  characterGroup.rotation.y = Math.atan2(character.facing.x, character.facing.z);
  ballMesh.position.copy(ball.position);

  const moveAmount = Math.min(1, horizontalSpeed / speed);
  const swing = Math.sin(character.phase) * 0.55 * moveAmount;
  leftLeg.rotation.x = swing;
  rightLeg.rotation.x = -swing;
  leftArm.rotation.x = -swing * 0.65;
  rightArm.rotation.x = swing * 0.65;
  if (character.kickTime > 0) {
    const progress = 1 - character.kickTime / 0.35;
    rightLeg.rotation.x -= Math.sin(progress * Math.PI) * 1.15;
  }

  desiredCameraTarget.set(character.position.x * 0.10, 0.7, character.position.z * 0.10);
  cameraTarget.lerp(desiredCameraTarget, 1 - Math.exp(-3 * dt));
  camera.lookAt(cameraTarget);

  if (statusTime > 0) {
    statusTime -= dt;
    if (statusTime <= 0) status.textContent = "A punt per jugar en 3D";
  }
}

function loop(time) {
  const rawDt = previousTime ? (time - previousTime) / 1000 : 0;
  const dt = Math.min(rawDt, 0.05);
  previousTime = time;
  update(dt);
  monitorPerformance(rawDt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

const movementKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "Space"]);
window.addEventListener("keydown", (event) => {
  const isButton = event.target && event.target.tagName === "BUTTON";
  const isSelect = event.target && event.target.tagName === "SELECT";
  if (movementKeys.has(event.code) && !(event.code === "Space" && (isButton || isSelect))) event.preventDefault();
  keys.add(event.code);
  if (event.code === "Space" && !event.repeat && !isButton && !isSelect) kick();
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
canvas.addEventListener("click", () => {
  canvas.focus();
  kick();
});

if ("ResizeObserver" in window) new ResizeObserver(resize).observe(frame);
window.addEventListener("resize", resize);
applyQuality(quality);
reset();
requestAnimationFrame(loop);
