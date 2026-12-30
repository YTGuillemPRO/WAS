import * as THREE from "./vendor/three.module.min.js";

const canvas = document.getElementById("gameCanvas");
const frame = document.getElementById("gameFrame");
const status = document.getElementById("gameStatus");
const qualitySelect = document.getElementById("qualitySelect");

const FIELD_X = 10;
const FIELD_Z = 7;
const BALL_R = 0.38;
const CHARACTER_R = 0.55;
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
};
const rollAxis = new THREE.Vector3();
const cameraTarget = new THREE.Vector3(0, 0.7, 0);
const desiredCameraTarget = new THREE.Vector3();
const inputDirection = { x: 0, z: 0 };
let statusTime = 0;
let previousTime = 0;

function setStatus(message, seconds = 1.5) {
  status.textContent = message;
  statusTime = seconds;
}

function reset() {
  character.position.set(-3, 0, 2);
  character.velocity.set(0, 0, 0);
  character.facing.set(1, 0, 0);
  character.phase = 0;
  character.kickTime = 0;
  ball.position.set(3, BALL_R, 0);
  ball.velocity.set(0, 0, 0);
  ballMesh.rotation.set(0, 0, 0);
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
  ball.velocity.set(direction.x * 8.2, 4.8, direction.z * 8.2);
  ball.position.x = character.position.x + direction.x * 1.05;
  ball.position.z = character.position.z + direction.z * 1.05;
  ball.position.y = Math.max(ball.position.y, BALL_R + 0.08);
  character.kickTime = 0.35;
  setStatus("Patada!");
}

function update(dt) {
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

  // Ball gravity, ground bounce and rolling friction.
  ball.velocity.y -= 9.8 * dt;
  ball.position.addScaledVector(ball.velocity, dt);
  if (ball.position.y < BALL_R) {
    ball.position.y = BALL_R;
    if (ball.velocity.y < -1.1) ball.velocity.y = -ball.velocity.y * 0.55;
    else ball.velocity.y = 0;
  }
  const onGround = ball.position.y <= BALL_R + 0.03;
  const drag = Math.exp(-(onGround ? 1.5 : 0.12) * dt);
  ball.velocity.x *= drag;
  ball.velocity.z *= drag;
  if (Math.hypot(ball.velocity.x, ball.velocity.z) < 0.08) {
    ball.velocity.x = 0;
    ball.velocity.z = 0;
  }

  const minX = -FIELD_X + BALL_R + 0.2;
  const maxX = FIELD_X - BALL_R - 0.2;
  const minZ = -FIELD_Z + BALL_R + 0.2;
  const maxZ = FIELD_Z - BALL_R - 0.2;
  if (ball.position.x < minX) {
    ball.position.x = minX;
    ball.velocity.x = Math.abs(ball.velocity.x) * 0.72;
  } else if (ball.position.x > maxX) {
    ball.position.x = maxX;
    ball.velocity.x = -Math.abs(ball.velocity.x) * 0.72;
  }
  if (ball.position.z < minZ) {
    ball.position.z = minZ;
    ball.velocity.z = Math.abs(ball.velocity.z) * 0.72;
  } else if (ball.position.z > maxZ) {
    ball.position.z = maxZ;
    ball.velocity.z = -Math.abs(ball.velocity.z) * 0.72;
  }

  // Body collision lets the character nudge the ball while running.
  if (ball.position.y < 1.25) {
    const dx = ball.position.x - character.position.x;
    const dz = ball.position.z - character.position.z;
    const rawDist = Math.hypot(dx, dz);
    const minDist = CHARACTER_R + BALL_R;
    if (rawDist < minDist) {
      const dist = rawDist || 1;
      const nx = rawDist > 0.001 ? dx / dist : character.facing.x;
      const nz = rawDist > 0.001 ? dz / dist : character.facing.z;
      ball.position.x = character.position.x + nx * (minDist + 0.02);
      ball.position.z = character.position.z + nz * (minDist + 0.02);
      const relativeSpeed = (character.velocity.x - ball.velocity.x) * nx + (character.velocity.z - ball.velocity.z) * nz;
      if (relativeSpeed > 0) {
        ball.velocity.x += nx * relativeSpeed * 0.72;
        ball.velocity.z += nz * relativeSpeed * 0.72;
        if (onGround) ball.velocity.y = Math.max(ball.velocity.y, 1.1);
      }
    }
  }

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

  const ballSpeed = Math.hypot(ball.velocity.x, ball.velocity.z);
  if (ballSpeed > 0.05) {
    rollAxis.set(ball.velocity.z, 0, -ball.velocity.x).normalize();
    ballMesh.rotateOnWorldAxis(rollAxis, (ballSpeed * dt) / BALL_R);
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
