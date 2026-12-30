// ============================================================
// WAS 3D — WE ARE SOCCER PARK (first-person VR-style soccer)
// You are the player: physical touches, 1v1/2v2/3v3 park matches vs CPU.
// Three.js · mouse-drag / arrows look · WASD move · touch controls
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
const FIELD_X = 24;          // half length of the park court (goals at ±24)
const FIELD_Z = 15;          // half width
const GOAL_HALF = 3.4;       // goal half width
const GOAL_H = 2.1;
const BALL_R = 0.34;
const PLAYER_R = 0.55;

const OPPONENTS = [
  { name: "Detroit Reds", short: "DET", shirt: 0xd92038, shorts: 0x141414, badge: "" },
  { name: "Michigan Blues", short: "MIC", shirt: 0x2563eb, shorts: 0xf5f5f5, badge: "blue" },
  { name: "Golden Stars", short: "GLD", shirt: 0xf5b301, shorts: 0x141414, badge: "gold" },
];
const DIFFS = [
  { oppSpeed: 5.7, oppSprint: 8.0, shootErr: 2.2, stealRate: 0.5, passIQ: 0.35, shootRange: 12 },
  { oppSpeed: 6.6, oppSprint: 9.2, shootErr: 1.4, stealRate: 0.8, passIQ: 0.60, shootRange: 14.5 },
  { oppSpeed: 7.4, oppSprint: 10.2, shootErr: 0.9, stealRate: 1.2, passIQ: 0.85, shootRange: 17 },
];
// Team-local coordinates (x toward the opponent goal). The LAST WAS entry is YOU.
const FORMATS = {
  1: {
    was: [["GK", -21, 0], ["FW", 3, 0, true]],
    opp: [["GK", -21, 0], ["FW", 3, 0]],
  },
  2: {
    was: [["GK", -21, 0], ["MF", -5, -4], ["FW", 4, 1, true]],
    opp: [["GK", -21, 0], ["MF", 5, 4], ["FW", 4, -1]],
  },
  3: {
    was: [["GK", -21, 0], ["DF", -10, -6], ["MF", -3, 5], ["FW", 5, 0, true]],
    opp: [["GK", -21, 0], ["DF", 10, 6], ["MF", 3, -5], ["FW", 4, 0]],
  },
};

// ---------- Game state ----------
const G = {
  mode: "menu", // menu | playing | paused | goal | ended
  duration: 120, difficulty: 1, opponent: 0, format: 2, camMode: "fp", playMode: "match", training: false, trainingVariant: "target", beach: false, wet: false, lockerOpen: false, stationCooldown: 0, ninja: null, juggles: 0, perf: "auto", perfLevel: 2,
  elapsed: 0, scores: [0, 0], shots: [0, 0],
  possTime: [0, 0], goalT: 0, concedTeam: 0, celebrateTeam: -1,
  switchT: 0, charge: 0, charging: false, stamina: 100,
  lastMinute: -1, lastPossLabel: "", lastPrompt: "",
};
let youP = null;
let userControl = false;
let camYaw = 0, camPitch = -0.52, manualLookT = 0;
let bobPhase = 0, userTouchCd = 0, pokeCd = 0, kickAnimT = 0, kickPower = 1;
const players = [];
const isTouch = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
const ball = {
  mesh: null, pos: V3(0, BALL_R, 0), vel: V3(),
  owner: null, ignore: null, ignoreT: 0, lastTouch: 0, postCd: 0, bounceCd: 0,
};

const initialPerfLevel = (isTouch || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory && navigator.deviceMemory <= 3)) ? 1 : 2;
G.perfLevel = initialPerfLevel;
let fpsShown = 60;
let perfGoodStreak = 0;
const decorShadowMeshes = [];

// ---------- Skins / Locker (inspired by WASPackOpener: packs, rarities, wardrobe) ----------
const hexInt = (c) => parseInt(String(c).replace("#", ""), 16);
const SKIN_TIER_NAMES = ["Common", "Rare", "Epic", "Legendary", "Icon"];
const JERSEY_SKINS = [
  { id: "wasp", name: "WAS Classic", tier: 0, cost: 0, base: "#16c24d", accent: "#ffffff", shorts: "#0b0f0c", pattern: "classic" },
  { id: "sky", name: "Sky", tier: 1, cost: 0, base: "#00bfff", accent: "#ecffff", shorts: "#0b2461", pattern: "stripes" },
  { id: "cherry", name: "Cherry", tier: 1, cost: 600, base: "#ff306d", accent: "#fff1f2", shorts: "#141414", pattern: "hoops" },
  { id: "mint", name: "Mint", tier: 1, cost: 900, base: "#23ffc5", accent: "#ffffff", shorts: "#123332", pattern: "checker" },
  { id: "orca", name: "Orca", tier: 2, cost: 1250, base: "#e7f3ff", accent: "#101cf2", shorts: "#101cf2", pattern: "waves" },
  { id: "plasma", name: "Plasma", tier: 2, cost: 1400, base: "#a448ff", accent: "#ecfeff", shorts: "#141414", pattern: "lightning" },
  { id: "inferno", name: "Inferno", tier: 2, cost: 1700, base: "#ff5522", accent: "#ffd337", shorts: "#2b0a12", pattern: "flames" },
  { id: "sakura", name: "Sakura", tier: 2, cost: 1900, base: "#ff92c6", accent: "#fff0f6", shorts: "#7c2d4e", pattern: "flowers" },
  { id: "sunburst", name: "Sunburst", tier: 2, cost: 2200, base: "#ffad18", accent: "#fff7d6", shorts: "#141414", pattern: "sunburst" },
  { id: "venom", name: "Venom", tier: 3, cost: 2600, base: "#adff26", accent: "#122921", shorts: "#122921", pattern: "chevrons" },
  { id: "champion", name: "Champion", tier: 4, cost: 3000, level: 5, base: "#fff583", accent: "#41385b", shorts: "#41385b", pattern: "champion" },
  { id: "orbit", name: "Orbit", tier: 4, cost: 4500, level: 8, base: "#773aff", accent: "#c1fdff", shorts: "#171238", pattern: "orbit" },
  { id: "aurora", name: "Aurora", tier: 4, cost: 6000, level: 10, base: "#47ffdf", accent: "#784af0", shorts: "#101542", pattern: "aurora" },
  { id: "lightning", name: "LIGHT · CC #001", tier: 4, cost: 8000, level: 12, base: "#f8fafc", accent: "#101cf2", shorts: "#101cf2", pattern: "lightningcc" },
  { id: "owner", name: "GUILLEM · OWNER", tier: 4, cost: null, packOnly: true, base: "#d8a429", accent: "#3a2a05", shorts: "#141414", pattern: "owner" },
];
const BALL_SKINS = [
  { id: "classic", name: "Classic WAS", tier: 0, cost: 0, base: "#f8f8f8", accent: "#141414", pattern: "classic" },
  { id: "aurora-ball", name: "Aurora Ball", tier: 2, cost: 1200, base: "#7c3aed", accent: "#47ffdf", pattern: "aurora" },
  { id: "ice-ball", name: "Ice Ball", tier: 2, cost: 1300, base: "#dff6ff", accent: "#0284c7", pattern: "ice" },
  { id: "inferno-ball", name: "Inferno Ball", tier: 2, cost: 1500, base: "#ff5522", accent: "#ffd337", pattern: "inferno" },
  { id: "galaxy-ball", name: "Galaxy Ball", tier: 3, cost: 2400, base: "#2e1065", accent: "#c4b5fd", pattern: "galaxy" },
  { id: "gold-ball", name: "24K Ball", tier: 3, cost: 3000, base: "#f5b301", accent: "#141414", pattern: "gold" },
];
const BOOT_ITEMS = [
  { id: "carbon", name: "Carbon", tier: 0, cost: 0, color: "#202338" },
  { id: "polar", name: "Polar", tier: 0, cost: 0, color: "#efffff" },
  { id: "volt", name: "Volt", tier: 1, cost: 450, color: "#bdff10" },
  { id: "hotpink", name: "Hot Pink", tier: 1, cost: 600, color: "#ff2391" },
  { id: "popsicle", name: "Popsicle", tier: 2, cost: 950, color: "#ff84ae" },
  { id: "gold24k", name: "24K Gold", tier: 3, cost: 1400, color: "#ffbb26" },
];
const SOCK_ITEMS = [
  { id: "white", name: "White", tier: 0, cost: 0, color: "#f4f7ff" },
  { id: "midnight", name: "Midnight", tier: 0, cost: 0, color: "#16204a" },
  { id: "ocean", name: "Ocean", tier: 1, cost: 200, color: "#26cbff" },
  { id: "candy", name: "Candy", tier: 1, cost: 300, color: "#fa4678" },
  { id: "lime", name: "Lime", tier: 2, cost: 350, color: "#63ffb2" },
];
const LOOK_HAIRS = [
  { id: "classic", name: "Classic", tier: 0, cost: 0, color: "#291d20", style: 0 },
  { id: "copper", name: "Copper Curls", tier: 0, cost: 0, color: "#a64d22", style: 3 },
  { id: "blonde", name: "Blonde Spikes", tier: 1, cost: 400, color: "#ffda68", style: 1 },
  { id: "icefade", name: "Ice Fade", tier: 2, cost: 650, color: "#cdefff", style: 4 },
  { id: "violet", name: "Violet Hawk", tier: 2, cost: 900, color: "#a044ff", style: 2 },
];
const HAT_ITEMS = [
  { id: "none", name: "None", tier: 0, cost: 0, color: "#595871", style: 0 },
  { id: "cap", name: "Street Cap", tier: 1, cost: 500, color: "#fc3656", style: 1 },
  { id: "beanie", name: "Frost Beanie", tier: 2, cost: 700, color: "#32cdff", style: 2 },
  { id: "tophat", name: "Top Hat", tier: 2, cost: 1100, color: "#251e52", style: 3 },
  { id: "halo", name: "Halo", tier: 3, cost: 2000, color: "#ffe876", style: 5 },
  { id: "crown", name: "Royal Crown", tier: 3, cost: 2200, color: "#ffcb28", style: 4 },
];
const GLASSES_ITEMS = [
  { id: "none", name: "None", tier: 0, cost: 0, color: "#595871", style: 0 },
  { id: "shades", name: "Shades", tier: 1, cost: 350, color: "#13142a", style: 1 },
  { id: "cyber", name: "Cyber Visor", tier: 2, cost: 750, color: "#00edff", style: 2 },
  { id: "sunset", name: "Sunset Visor", tier: 2, cost: 850, color: "#ff509a", style: 3 },
];
const SKIN_CATALOG = { jersey: JERSEY_SKINS, ball: BALL_SKINS, boots: BOOT_ITEMS, socks: SOCK_ITEMS, hair: LOOK_HAIRS, hat: HAT_ITEMS, glasses: GLASSES_ITEMS };
function catalogItem(type, id) {
  const list = SKIN_CATALOG[type] || [];
  return list.find((i) => i.id === id) || list[0];
}
const PROFILE_KEY = "wasParkProfileV1";
function loadProfile() {
  const def = {
    coins: 500, xp: 0,
    owned: { jersey: ["wasp", "sky"], ball: ["classic"], boots: ["carbon", "polar"], socks: ["white", "midnight"], hair: ["classic", "copper"], hat: ["none"], glasses: ["none"] },
    equipped: { jersey: "wasp", ball: "classic", boots: "carbon", socks: "white", hair: "classic", hat: "none", glasses: "none" },
  };
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null"); } catch (e) { saved = null; }
  if (!saved || typeof saved !== "object") return def;
  const merged = { ...def, ...saved, owned: { ...def.owned, ...(saved.owned || {}) }, equipped: { ...def.equipped, ...(saved.equipped || {}) } };
  for (const type of Object.keys(SKIN_CATALOG)) {
    merged.owned[type] = [...new Set((merged.owned[type] || []).filter((id) => SKIN_CATALOG[type].some((i) => i.id === id)))];
    if (!merged.owned[type].length) merged.owned[type] = [SKIN_CATALOG[type][0].id];
    if (!merged.owned[type].includes(merged.equipped[type])) merged.equipped[type] = merged.owned[type][0];
  }
  merged.coins = Math.max(0, parseInt(merged.coins, 10) || 0);
  merged.xp = Math.max(0, parseInt(merged.xp, 10) || 0);
  return merged;
}
const profile = loadProfile();
function saveProfile() { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch (e) { /* private mode */ } }
function playerLevel() { return Math.floor((profile.xp || 0) / 100) + 1; }
function hasItem(type, id) { return (profile.owned[type] || []).includes(id); }
function grantItem(type, id) {
  if (!profile.owned[type]) profile.owned[type] = [];
  if (profile.owned[type].includes(id)) return false;
  profile.owned[type].push(id);
  saveProfile();
  return true;
}
function equippedLookIds() { return { hair: profile.equipped.hair, hat: profile.equipped.hat, glasses: profile.equipped.glasses, boots: profile.equipped.boots, socks: profile.equipped.socks }; }
function lookItems(ids) {
  const d = ids || equippedLookIds();
  return {
    hair: catalogItem("hair", d.hair), hat: catalogItem("hat", d.hat), glasses: catalogItem("glasses", d.glasses),
    boots: catalogItem("boots", d.boots), socks: catalogItem("socks", d.socks),
  };
}
function lookIdsForSeed(seed) {
  const sd = Math.abs(Math.floor(seed || 1));
  const hatChoices = [0, 0, 1, 2, 5, 4];
  const glassChoices = [0, 0, 1, 2, 3];
  return {
    hair: LOOK_HAIRS[sd % LOOK_HAIRS.length].id,
    hat: HAT_ITEMS[hatChoices[sd % hatChoices.length]].id,
    glasses: GLASSES_ITEMS[glassChoices[(sd + 1) % glassChoices.length]].id,
    boots: BOOT_ITEMS[sd % BOOT_ITEMS.length].id,
    socks: SOCK_ITEMS[(sd + 2) % SOCK_ITEMS.length].id,
  };
}
function updateProfileUI() {
  const coinsTxt = `🪙 ${profile.coins || 0}`;
  const levelTxt = `⭐ LV ${playerLevel()}`;
  const pairs = [["coinCount", coinsTxt], ["levelCount", levelTxt], ["lockerCoins", coinsTxt], ["lockerLevel", levelTxt]];
  for (const [id, txt] of pairs) { const el = $(id); if (el) el.textContent = txt; }
}
function showRewardLine(coins, xp) {
  const el = $("rewardLine");
  if (!el) return;
  el.textContent = `+${coins} 🪙 · +${xp} XP`;
  el.classList.remove("hidden");
}
function awardReward(coins = 0, xp = 0, showLine = false) {
  const oldLevel = playerLevel();
  profile.coins = Math.max(0, (profile.coins || 0) + coins);
  profile.xp = (profile.xp || 0) + xp;
  saveProfile();
  updateProfileUI();
  const newLevel = playerLevel();
  if (newLevel > oldLevel) {
    try { Snd.horn(); } catch (e) { /* audio not ready */ }
    say(`⭐ ¡Nivel ${newLevel}! Mira las skins nuevas en el Locker 🎽`);
    if (youP) spawnConfetti(V3(youP.pos.x, 3, youP.pos.z));
  }
  if (showLine) showRewardLine(coins, xp);
  return { coins, xp, level: newLevel, leveled: newLevel > oldLevel };
}
function jerseyCanvas(skin) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const base = skin.base, acc = skin.accent, ink = "#0b1131";
  const rect = (col, x, y, w, h) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const poly = (col, pts) => { g.fillStyle = col; g.beginPath(); pts.forEach((pt, i) => i ? g.lineTo(pt[0], pt[1]) : g.moveTo(pt[0], pt[1])); g.closePath(); g.fill(); };
  rect(base, 0, 0, 256, 256);
  switch (skin.pattern) {
    case "stripes":
      for (let x = 10; x < 256; x += 68) { rect(acc, x, 0, 32, 256); rect("#005892", x + 36, 0, 4, 256); }
      break;
    case "hoops":
      for (let y = 6; y < 256; y += 42) rect("#f8fafc", 0, y, 256, 15);
      poly(acc, [[-30, 230], [210, -30], [280, -30], [40, 270]]);
      poly(ink, [[0, 206], [170, 0], [212, 0], [42, 248]]);
      break;
    case "checker":
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) rect(acc, x * 32, y * 32, 32, 32);
      break;
    case "lightning":
      for (const x of [-50, 35, 120, 205]) {
        poly(acc, [[x, 0], [x + 66, 0], [x + 26, 96], [x + 58, 90], [x - 18, 256], [x + 12, 138], [x - 28, 146]]);
        poly(base, [[x + 54, 0], [x + 72, 0], [x + 30, 96], [x + 52, 92]]);
      }
      break;
    case "flames":
      rect("#3a1027", 0, 0, 256, 256);
      for (let x = -10; x < 270; x += 34) {
        const h = 120 + ((x * 37) % 110);
        poly(base, [[x, 256], [x + 16, 256 - h], [x + 34, 256]]);
        poly(acc, [[x + 8, 256], [x + 16, 256 - h * 0.55], [x + 26, 256]]);
      }
      break;
    case "waves":
      for (let y = -30; y < 280; y += 62) {
        g.fillStyle = acc; g.beginPath(); g.moveTo(0, y + 58);
        for (let x = 0; x <= 256; x += 32) g.lineTo(x, y + Math.sin(x / 24) * 14);
        for (let x = 256; x >= 0; x -= 32) g.lineTo(x, y + 38 + Math.sin(x / 24) * 14);
        g.closePath(); g.fill();
      }
      break;
    case "flowers":
      g.font = "34px serif"; g.fillStyle = "#982458"; g.textAlign = "center";
      for (let i = 0; i < 22; i++) g.fillText("✿", (i * 83) % 242 + 7, (i * 47) % 240 + 34);
      break;
    case "chevrons":
      for (let y = -18; y < 250; y += 44) poly(ink, [[0, y], [128, y + 48], [256, y], [256, y + 20], [128, y + 68], [0, y + 20]]);
      break;
    case "sunburst":
      for (let i = 0; i < 16; i++) {
        const a1 = i * Math.PI / 8, a2 = a1 + 0.23;
        poly(i % 2 ? acc : base, [[128, 118], [128 + 280 * Math.cos(a1), 118 + 280 * Math.sin(a1)], [128 + 280 * Math.cos(a2), 118 + 280 * Math.sin(a2)]]);
      }
      break;
    case "champion":
      for (let y = -20; y < 250; y += 42) poly("#41385b", [[0, y], [128, y + 46], [256, y], [256, y + 20], [128, y + 66], [0, y + 20]]);
      rect(acc, 12, 0, 7, 256); rect(acc, 237, 0, 7, 256);
      g.fillStyle = "#41385b"; g.font = "26px Arial"; g.textAlign = "center"; g.fillText("★ ★ ★", 128, 84);
      break;
    case "orbit":
      rect("#0b0b24", 0, 0, 256, 256);
      g.strokeStyle = acc; g.lineWidth = 11;
      for (let r = 42; r < 310; r += 38) { g.beginPath(); g.ellipse(128, 128, r, r * 0.48, -0.7, 0, Math.PI * 2); g.stroke(); }
      g.fillStyle = "#ffffff"; g.font = "30px Arial"; g.textAlign = "center"; g.fillText("★", 128, 84);
      break;
    case "aurora":
      rect("#101542", 0, 0, 256, 256);
      for (let x = 0; x < 256; x += 16) {
        const w = Math.sin(x / 32) * 38;
        rect(x % 32 ? "#784af0" : "#326bce", x, 44 + w, 13, 160);
        rect(acc, x, 34 + w, 8, 48);
        rect("#d9fff5", x, 34 + w, 8, 8);
      }
      break;
    case "lightningcc":
      rect("#ffffff", 0, 0, 256, 256);
      for (const side of [0, 1]) {
        const ex = side ? 256 : 0, dir = side ? -1 : 1;
        poly("#101cf2", [[ex, 0], [ex + dir * 104, 0], [ex, 62]]);
        poly("#ed1034", [[ex, 0], [ex + dir * 46, 0], [ex + dir * 30, 8], [ex, 14]]);
        poly("#ef123e", [[ex, 84], [ex + dir * 30, 146], [ex + dir * 44, 256], [ex, 256]]);
        poly("#101cf2", [[ex, 96], [ex + dir * 38, 150], [ex + dir * 26, 256], [ex, 256]]);
      }
      g.fillStyle = "#101cf2"; g.beginPath(); g.arc(128, -76, 112, 0, Math.PI * 2); g.fill();
      break;
    case "owner":
      for (let y = -18; y < 250; y += 44) poly("#41385b", [[0, y], [128, y + 48], [256, y], [256, y + 20], [128, y + 68], [0, y + 20]]);
      g.fillStyle = "#fff3c4"; g.font = "54px serif"; g.textAlign = "center"; g.fillText("♛", 128, 130);
      break;
    default: // classic WAS green with center band
      rect(acc, 110, 0, 36, 256);
      rect("#f5c518", 104, 0, 5, 256); rect("#f5c518", 147, 0, 5, 256);
  }
  poly(ink, [[104, 0], [152, 0], [128, 34]]);
  rect(ink, 0, 240, 256, 16);
  rect("#f5c518", 0, 243, 256, 5);
  g.fillStyle = acc; g.font = "700 30px Arial"; g.textAlign = "center"; g.fillText("★", 128, 98);
  return c;
}
const jerseyTexCache = new Map();
function jerseyTexture(skin) {
  const sk = typeof skin === "string" ? catalogItem("jersey", skin) : skin;
  if (!jerseyTexCache.has(sk.id)) {
    const tex = new THREE.CanvasTexture(jerseyCanvas(sk));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    jerseyTexCache.set(sk.id, tex);
  }
  return jerseyTexCache.get(sk.id);
}
function ballCanvas(skin) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d");
  const base = skin.base, acc = skin.accent;
  g.fillStyle = base; g.fillRect(0, 0, 256, 128);
  const pentagon = (x, y, r, col) => {
    g.fillStyle = col; g.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2 - Math.PI / 2;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      k === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath(); g.fill();
  };
  switch (skin.pattern) {
    case "aurora":
      for (let y = 0; y < 128; y += 18) {
        g.fillStyle = y % 36 ? acc : "#326bce";
        g.beginPath(); g.moveTo(0, y + 10);
        for (let x = 0; x <= 256; x += 32) g.lineTo(x, y + Math.sin(x / 26 + y) * 6);
        g.lineTo(256, y + 24); g.lineTo(0, y + 24); g.closePath(); g.fill();
      }
      break;
    case "inferno":
      g.fillStyle = "#ffd337";
      for (let x = 0; x < 256; x += 24) { g.beginPath(); g.moveTo(x, 128); g.lineTo(x + 12, 58 + (x % 3) * 14); g.lineTo(x + 24, 128); g.closePath(); g.fill(); }
      break;
    case "ice":
      g.fillStyle = acc;
      for (let i = 0; i < 26; i++) {
        const x = (i * 61) % 256, y = (i * 37) % 118;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + 18, y + 8); g.lineTo(x + 4, y + 20); g.closePath(); g.fill();
      }
      break;
    case "galaxy":
      for (let i = 0; i < 70; i++) {
        g.fillStyle = i % 3 ? "#ffffff" : acc;
        g.beginPath(); g.arc((i * 47) % 256, (i * 31) % 128, i % 4 === 0 ? 2.4 : 1.3, 0, Math.PI * 2); g.fill();
      }
      pentagon(64, 64, 22, acc); pentagon(192, 52, 18, "#ffffff");
      break;
    case "gold":
      for (let i = 0; i < 10; i++) pentagon((i * 71) % 256, (i * 43) % 118 + 8, 15, acc);
      g.fillStyle = "#ffffff";
      for (let i = 0; i < 24; i++) { g.beginPath(); g.arc((i * 53) % 256, (i * 29) % 128, 2, 0, Math.PI * 2); g.fill(); }
      break;
    default:
      for (let i = 0; i < 16; i++) pentagon((i * 67) % 256, (i * 41) % 118 + 8, rand(9, 15), acc);
  }
  return c;
}
const ballTexCache = new Map();
function ballTexture(skin) {
  const sk = typeof skin === "string" ? catalogItem("ball", skin) : skin;
  if (!ballTexCache.has(sk.id)) {
    const tex = new THREE.CanvasTexture(ballCanvas(sk));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    ballTexCache.set(sk.id, tex);
  }
  return ballTexCache.get(sk.id);
}
function clearGroup(grp) {
  while (grp.children.length) {
    const child = grp.children[0];
    grp.remove(child);
    child.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); } });
  }
}
function gearBox(parent, w, h, d, color, x, y, z, opts = {}) {
  const mat = opts.basic ? new THREE.MeshBasicMaterial({ color: hexInt(color) }) : new THREE.MeshStandardMaterial({ color: hexInt(color), roughness: 0.55 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.rz) m.rotation.z = opts.rz;
  parent.add(m);
  return m;
}
function gearCyl(parent, rt, rb, h, color, x, y, z) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 12), new THREE.MeshStandardMaterial({ color: hexInt(color), roughness: 0.6 }));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function gearSphere(parent, r, color, x, y, z, sy = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), new THREE.MeshStandardMaterial({ color: hexInt(color), roughness: 0.8 }));
  m.position.set(x, y, z);
  m.scale.y = sy;
  parent.add(m);
  return m;
}
function buildAccessories(grp, look) {
  clearGroup(grp);
  const hair = look.hair, hat = look.hat, glasses = look.glasses;
  // hair styles (head center ≈ (0.02, 2.10, 0), forward = +x)
  if (hair.style === 1) {
    for (let i = -2; i <= 2; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.34, 6), new THREE.MeshStandardMaterial({ color: hexInt(hair.color), roughness: 0.85 }));
      cone.position.set(0.02, 2.42, i * 0.13);
      cone.rotation.x = -i * 0.22;
      grp.add(cone);
    }
  } else if (hair.style === 2) {
    gearBox(grp, 0.56, 0.32, 0.11, hair.color, 0.0, 2.44, 0);
  } else if (hair.style === 3) {
    [[-0.14, 2.34, 0.16], [0.1, 2.38, 0.12], [-0.16, 2.3, -0.14], [0.12, 2.36, -0.15], [0.0, 2.42, 0.0]].forEach(([x, y, z]) => gearSphere(grp, 0.12, hair.color, x, y, z));
  } else if (hair.style === 4) {
    gearSphere(grp, 0.285, hair.color, 0.0, 2.17, 0, 0.55);
  }
  // hats
  if (hat.style === 1) {
    gearBox(grp, 0.52, 0.2, 0.52, hat.color, 0.02, 2.4, 0);
    gearBox(grp, 0.36, 0.05, 0.42, hat.color, 0.34, 2.36, 0);
  } else if (hat.style === 2) {
    gearSphere(grp, 0.3, hat.color, 0.02, 2.34, 0, 0.62);
    gearCyl(grp, 0.3, 0.3, 0.09, hat.color, 0.02, 2.26, 0);
  } else if (hat.style === 3) {
    gearCyl(grp, 0.24, 0.24, 0.36, hat.color, 0.02, 2.58, 0);
    gearCyl(grp, 0.39, 0.39, 0.045, hat.color, 0.02, 2.41, 0);
  } else if (hat.style === 4) {
    gearCyl(grp, 0.27, 0.29, 0.2, hat.color, 0.02, 2.46, 0);
    for (let j = 0; j < 6; j++) {
      const a = j / 6 * Math.PI * 2;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 5), new THREE.MeshStandardMaterial({ color: hexInt(hat.color), roughness: 0.35, metalness: 0.4 }));
      cone.position.set(Math.cos(a) * 0.21, 2.65, Math.sin(a) * 0.21);
      grp.add(cone);
    }
  } else if (hat.style === 5) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.04, 8, 24), new THREE.MeshBasicMaterial({ color: hexInt(hat.color) }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0.02, 2.62, 0);
    grp.add(ring);
  }
  // glasses / visors on the face (+x side)
  if (glasses.style === 1) gearBox(grp, 0.07, 0.14, 0.44, glasses.color, 0.28, 2.13, 0);
  else if (glasses.style === 2) gearBox(grp, 0.06, 0.11, 0.48, glasses.color, 0.29, 2.14, 0, { basic: true });
  else if (glasses.style === 3) gearBox(grp, 0.06, 0.12, 0.48, glasses.color, 0.29, 2.14, 0, { basic: true });
}
function applyLookToMesh(mesh, ids) {
  if (!mesh || !mesh.hairMat) return;
  const look = lookItems(ids);
  mesh.hairMat.color.setHex(hexInt(look.hair.color));
  if (mesh.shoeMat) mesh.shoeMat.color.setHex(hexInt(look.boots.color));
  if (mesh.sockMat) mesh.sockMat.color.setHex(hexInt(look.socks.color));
  if (mesh.gearGroup) buildAccessories(mesh.gearGroup, look);
}
function applyCosmetics() {
  const jersey = catalogItem("jersey", profile.equipped.jersey);
  const shortsCol = hexInt(jersey.shorts || "#0b0f0c");
  for (const p of players) {
    if (p.team === 0 && p.role !== "GK") {
      p.mesh.shirtMat.map = jerseyTexture(jersey);
      p.mesh.shirtMat.color.setHex(0xffffff);
      p.mesh.shirtMat.needsUpdate = true;
      p.mesh.shortsMat.color.setHex(shortsCol);
    }
  }
  if (youP) {
    applyLookToMesh(youP.mesh, equippedLookIds());
    if (youP.mesh.skinMat) fpSkinMat.color.copy(youP.mesh.skinMat.color);
  }
  const look = lookItems(equippedLookIds());
  fpSockMat.color.setHex(hexInt(look.socks.color));
  fpSleeveMat.map = jerseyTexture(jersey);
  fpSleeveMat.color.setHex(0xffffff);
  fpSleeveMat.needsUpdate = true;
  fpShortsMat.color.setHex(shortsCol);
  fpBootMat.color.setHex(hexInt(look.boots.color));
  fpGoldMat.color.setHex(hexInt(jersey.accent || "#f5c518"));
  if (ball.mesh) {
    ball.mesh.material.map = ballTexture(profile.equipped.ball);
    ball.mesh.material.needsUpdate = true;
  }
  saveProfile();
  updateProfileUI();
  if (G.lockerOpen) renderLocker();
}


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
  horn() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [392, 523, 659].forEach((freq, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = "sawtooth"; o.frequency.value = freq;
      const start = t + i * 0.02;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.055, start + 0.04);
      g.gain.setValueAtTime(0.055, start + 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.75);
      o.connect(g); g.connect(this.master);
      o.start(start); o.stop(start + 0.8);
    });
  },
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
    $("muteBtn").textContent = m ? "🔇" : "🔊";
  },
};

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.75 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
$("gameMount").appendChild(renderer.domElement);
renderer.xr.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87cdea);
scene.fog = new THREE.Fog(0xbfe6f7, 85, 215);

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 400);
camera.rotation.order = "YXZ";
camera.position.set(0, 22, 38);
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);
const camLook = V3(0, 0, 0);
const camPosSmooth = V3(0, 22, 38);
const camLookSmooth = V3(0, 0, 0);

const hemi = new THREE.HemisphereLight(0xd6ecff, 0x2e6b3e, 1.15);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.15);
sun.position.set(30, 44, 22);
sun.castShadow = true;
const shadowRes = isTouch ? 1024 : 2048;
sun.shadow.mapSize.set(shadowRes, shadowRes);
sun.shadow.camera.left = -45; sun.shadow.camera.right = 45;
sun.shadow.camera.top = 35; sun.shadow.camera.bottom = -35;
sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0004;
scene.add(sun);
[[-32, 22], [32, -22]].forEach(([x, z]) => {
  const spot = new THREE.SpotLight(0xfff4d6, 0.16, 160, 0.75, 1);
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
  g.beginPath(); g.arc(PX(0), PZ(0), 6.5 * SX, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#fff";
  g.beginPath(); g.arc(PX(0), PZ(0), 5, 0, Math.PI * 2); g.fill();
  // boxes both ends
  [-1, 1].forEach((s) => {
    const gx = s * FIELD_X;
    g.strokeRect(Math.min(PX(gx), PX(gx - s * 8)), PZ(-10), 8 * SX, 20 * SZ);
    g.strokeRect(Math.min(PX(gx), PX(gx - s * 3.5)), PZ(-6), 3.5 * SX, 12 * SZ);
    g.beginPath(); g.arc(PX(gx - s * 6), PZ(0), 4, 0, Math.PI * 2); g.fill();
  });
  // corner arcs
  [[-FIELD_X, -FIELD_Z], [FIELD_X, -FIELD_Z], [-FIELD_X, FIELD_Z], [FIELD_X, FIELD_Z]].forEach(([x, z]) => {
    g.beginPath(); g.arc(PX(x), PZ(z), 1 * SX, 0, Math.PI * 2); g.stroke();
  });
});
pitchTex.colorSpace = THREE.SRGBColorSpace;

const crowdTex = canvasTex(512, 256, (g, W, H) => {
  g.fillStyle = "#0a1410"; g.fillRect(0, 0, W, H);
  const cols = ["#ffffff", "#ffd9a0", "#9fd8ff", "#ffb3ba", "#b5e48c", "#ffe066", "#e5e8e2", "#8ecae6", "#f4f1de"];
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
  boardTexture("#0b3d1e", "#ffffff", "WAS PARK", "WE ARE SOCCER · LIVE IN THE PARK", "#f5c518"),
  boardTexture("#f5c518", "#141414", "GOAL!", "THAT'S A WAS MOMENT", "#14532d"),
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

// ---------- Giant score screen (dynamic) ----------
const clouds = [];
const scoreCanvas = document.createElement("canvas");
scoreCanvas.width = 1024; scoreCanvas.height = 512;
const scoreCtx = scoreCanvas.getContext("2d");
const scoreTex = new THREE.CanvasTexture(scoreCanvas);
scoreTex.colorSpace = THREE.SRGBColorSpace;
function drawScoreScreen() {
  if (!scoreCtx) return;
  const g = scoreCtx, W = 1024, H = 512;
  g.fillStyle = "#062515"; g.fillRect(0, 0, W, H);
  g.strokeStyle = "#f5c518"; g.lineWidth = 18;
  g.strokeRect(20, 20, W - 40, H - 40);
  g.textAlign = "center";
  g.fillStyle = "#f5c518";
  g.font = "700 88px Oswald, Arial, sans-serif";
  g.fillText("WAS PARK", W / 2, 118);
  g.fillStyle = "#ffffff";
  g.font = "700 205px Oswald, Arial, sans-serif";
  g.fillText(`${G.scores[0]} — ${G.scores[1]}`, W / 2, 322);
  g.fillStyle = "#22c55e";
  g.font = "600 58px Oswald, Arial, sans-serif";
  g.fillText(`WAS vs ${OPPONENTS[G.opponent].name.toUpperCase()}`, W / 2, 408);
  g.fillStyle = "#bfe6cf";
  g.font = "600 34px Oswald, Arial, sans-serif";
  g.fillText("WE ARE SOCCER · LIVE IN THE PARK", W / 2, 464);
  scoreTex.needsUpdate = true;
}

// ---------- Stadium / park ----------
{
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(110, 80), new THREE.MeshStandardMaterial({ color: 0x35a653, roughness: 1 }));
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
    const cx = -18 + i * 12;
    board(11.7, cx, -15.45, 0, i);
    board(11.7, cx, 15.45, 0, i + 1);
  }
  // end boards hug the goal lines, leaving the goal mouth open
  [-1, 1].forEach((side) => {
    [-9.3, 9.3].forEach((cz, j) => {
      board(11.8, side * 24.5, cz, Math.PI / 2, j + (side > 0 ? 1 : 2));
    });
    // low board behind the net
    board(9.5, side * 26.7, 0, Math.PI / 2, side > 0 ? 0 : 3);
  });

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
      grd.addColorStop(0, "#e8eef2"); grd.addColorStop(0.5, "#cfd8de"); grd.addColorStop(1, "rgba(220,228,232,0)");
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

  // clouds drifting over the park
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
  [[-45, 34, -35, 1.4], [20, 40, -55, 1.9], [55, 33, 20, 1.2], [-20, 38, 45, 1.6], [70, 42, -20, 2.1]].forEach(([x, y, z, s]) => {
    const grp = new THREE.Group();
    [[0, 0, 0, 3.2], [2.6, -0.3, 0.4, 2.2], [-2.6, -0.2, -0.3, 2.0], [0.7, 0.9, -0.4, 2.0]].forEach(([sx, sy, sz, r]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), cloudMat);
      m.position.set(sx, sy, sz); m.scale.y = 0.55;
      grp.add(m);
    });
    grp.position.set(x, y, z); grp.scale.setScalar(s);
    scene.add(grp);
    clouds.push({ grp, speed: rand(0.5, 1.1) });
  });

  // giant screen above the far stand
  const screenBox = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.9, 0.35), darkMat);
  screenBox.position.set(0, 9.4, -27.4); screenBox.rotation.x = 0.12;
  scene.add(screenBox);
  const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(11, 4.3), new THREE.MeshBasicMaterial({ map: scoreTex }));
  screenFace.position.set(0, 9.4, -27.18); screenFace.rotation.x = 0.12;
  scene.add(screenFace);
  [-4.6, 4.6].forEach((x) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 7.5, 8), poleMat);
    leg.position.set(x, 3.8, -27.9);
    scene.add(leg);
  });

  // WAS PARK arch sign behind the attacking goal
  const signMats = [faceMats[0], faceMats[0], edgeMat, edgeMat, edgeMat, edgeMat];
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.1, 11.5), signMats);
  sign.position.set(28.3, 3.7, 0);
  scene.add(sign);
  [-5.2, 5.2].forEach((z) => {
    const postSign = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.6, 8), poleMat);
    postSign.position.set(28.3, 1.8, z);
    scene.add(postSign);
  });

  // trees around the park
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a4a21, roughness: 1 });
  const leafMats = [0x2e8b47, 0x3aa655, 0x57b26a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
  function tree(x, z, s) {
    const grp = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.3 * s, 1.9 * s, 8), trunkMat);
    trunk.position.y = 0.95 * s; trunk.castShadow = true;
    decorShadowMeshes.push(trunk);
    grp.add(trunk);
    [[0, 2.6, 0, 1.35], [0.8, 2.1, 0.3, 0.95], [-0.8, 2.2, -0.3, 1.0]].forEach(([lx, ly, lz, r], i) => {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(r * s, 12, 10), leafMats[i % leafMats.length]);
      leaf.position.set(lx * s, ly * s, lz * s);
      leaf.castShadow = true;
      decorShadowMeshes.push(leaf);
      grp.add(leaf);
    });
    grp.position.set(x, 0, z);
    scene.add(grp);
  }
  [[-30, -20, 1.2], [30, -20, 1.05], [-30, 20, 1.15], [30, 20, 1.3], [-34, 0, 1.4], [34, -6, 1.2], [-18, -24, 1.0], [18, 24, 1.25], [-29, -8, 0.9], [29, 9, 1.0], [35, 14, 1.35], [-35, -14, 1.1]].forEach(([x, z, s]) => tree(x, z, s));

  // bunting flags along both sidelines
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-0.55, 0, 0, 0.55, 0, 0, 0, -0.78, 0]), 3));
  flagGeo.computeVertexNormals();
  const flagCols = [0x16a34a, 0xf5c518, 0xffffff, 0xd92038, 0x2563eb];
  const flagMats = flagCols.map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
  [-17.4, 17.4].forEach((sideZ) => {
    [-26, 0, 26].forEach((x) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.2, 8), poleMat);
      pole.position.set(x, 2.6, sideZ); pole.castShadow = true;
      scene.add(pole);
    });
    let fi = 0;
    [[-26, 0], [0, 26]].forEach(([x0, x1]) => {
      for (let x = x0 + 0.9; x < x1; x += 1.7) {
        const lt = (x - x0) / (x1 - x0);
        const flag = new THREE.Mesh(flagGeo, flagMats[fi++ % flagMats.length]);
        flag.position.set(x, 5.05 - Math.sin(lt * Math.PI) * 0.75, sideZ);
        scene.add(flag);
      }
    });
  });

  // training cones + spare balls in the corner (VR park training vibes)
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6b1a, roughness: 0.8 });
  for (let i = 0; i < 5; i++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.75, 12), coneMat);
    cone.position.set(-19.5 + i * 1.4, 0.38, 18.1);
    cone.castShadow = true;
    decorShadowMeshes.push(cone);
    scene.add(cone);
  }
  const spareMat = new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.55 });
  [[28.4, 18.6], [29.15, 19.25], [28.8, 18.95]].forEach(([x, z], i) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 18, 14), spareMat);
    b.position.set(x, i === 2 ? 1.0 : BALL_R, z);
    b.castShadow = true;
    decorShadowMeshes.push(b);
    scene.add(b);
  });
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

function createPlayerMesh(kit, idx, lookIds) {
  const grp = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: SKINS[idx % SKINS.length], roughness: 0.75 });
  const look = lookItems(lookIds || lookIdsForSeed(idx));
  const hairMat = new THREE.MeshStandardMaterial({ color: hexInt(look.hair.color), roughness: 0.9 });
  const skinObj = kit.skin ? catalogItem("jersey", kit.skin) : null;
  const shirtMat = new THREE.MeshStandardMaterial(skinObj
    ? { map: jerseyTexture(skinObj), color: 0xffffff, roughness: 0.85 }
    : { color: kit.shirt, roughness: 0.85 });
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
  const shoeMat = new THREE.MeshStandardMaterial({ color: hexInt(look.boots.color), roughness: 0.45 });
  const sockMat = new THREE.MeshStandardMaterial({ color: hexInt(look.socks.color), roughness: 0.9 });
  const mkLeg = (z) => {
    const leg = new THREE.Mesh(legGeo, skinMat);
    leg.position.set(0, 0.95, z);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.118, 0.42, 8), sockMat);
    sock.position.y = -0.68;
    leg.add(sock);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.15), shoeMat);
    shoe.position.set(0.07, -0.92, 0);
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

  const gearGroup = new THREE.Group();
  grp.add(gearGroup);
  buildAccessories(gearGroup, look);

  grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(grp);
  return { grp, legL, legR, armL, armR, shirtMat, shortsMat, skinMat, hairMat, shoeMat, sockMat, gearGroup };
}

function disposePlayers() {
  for (const ply of players) {
    scene.remove(ply.mesh.grp);
    ply.mesh.grp.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
      }
    });
  }
  players.length = 0;
  youP = null;
}

function createPlayers(format = G.format) {
  disposePlayers();
  const def = FORMATS[format] || FORMATS[2];
  const equippedJersey = catalogItem("jersey", profile.equipped.jersey);
  const wasKit = (role) => role === "GK"
    ? { shirt: 0xf5c518, shorts: 0x111111, accent: 0x111111 }
    : { shirt: 0xffffff, shorts: hexInt(equippedJersey.shorts || "#0b0f0c"), accent: hexInt(equippedJersey.accent || "#ffffff"), skin: equippedJersey.id };
  const oppKit = (role) => role === "GK"
    ? { shirt: 0x7c3aed, shorts: 0x111111, accent: 0xffffff }
    : { shirt: OPPONENTS[G.opponent].shirt, shorts: OPPONENTS[G.opponent].shorts, accent: 0xffffff };

  const add = (team, i, defn) => {
    const [role, lx, lz, isYou] = defn;
    const dir = team === 0 ? 1 : -1;
    const kit = team === 0 ? wasKit(role) : oppKit(role);
    const mesh = createPlayerMesh(kit, players.length + 1, isYou ? equippedLookIds() : lookIdsForSeed(players.length + 1));
    const ply = {
      team, role, dir, idx: i, isYou: !!isYou,
      home: V3(dir * lx, 0, lz),
      pos: V3(dir * lx, 0, lz), vel: V3(),
      facing: dir > 0 ? 0 : Math.PI,
      phase: Math.random() * 6, aiT: rand(0, 0.3),
      tackleCd: 0, kickCd: 0, lungeT: 0, lungeDir: V3(), protectT: 0, contest: 0,
      mesh,
    };
    players.push(ply);
    if (isYou) youP = ply;
  };
  def.was.forEach((d, i) => add(0, i, d));
  def.opp.forEach((d, i) => add(1, i, d));
  if (!youP) youP = players.find((ply) => ply.team === 0 && ply.role !== "GK") || players[0];
}
createPlayers(G.format);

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

// ---------- WAS Park open world (hub zones, buildings, NPCs) ----------
const ZONES = [
  { id: "main", name: "Main Field", sub: "MATCH · 1v1 / 2v2 / 3v3", x: 0, z: 20.5, color: 0x22c55e, bg: "#0b3d1e", fg: "#ffffff" },
  { id: "training", name: "Training Center", sub: "TARGET PRACTICE", x: -32, z: -20, color: 0x3b82f6, bg: "#1e3a5f", fg: "#ffffff" },
  { id: "kick", name: "Kick Central", sub: "URBAN 1v1 DUEL", x: 34, z: 0, color: 0xff6b1a, bg: "#26262b", fg: "#ffb37a" },
  { id: "beach", name: "Beachside", sub: "KEEPY-UPPY CHALLENGE", x: -34, z: 0, color: 0xf5c518, bg: "#8a6d1f", fg: "#fff3c4" },
  { id: "planet", name: "Soccer Planet", sub: "TARGET GALLERY", x: 32, z: -20, color: 0xa855f7, bg: "#3b1454", fg: "#e9d5ff" },
];
const zonePads = [];
const planetOrnaments = [];
const stationPads = [];
const ninjaRings = [];
const NINJA_POINTS = [[-39, -16.5], [-35, -23.5], [-29, -17], [-26, -22.5], [-31, -19], [-36, -17.5]];
const STATIONS = [
  { id: "tc-target", name: "Target Practice", sub: "🎯 TARGETS", x: -27, z: -20, color: 0x3b82f6, bg: "#1e3a5f", fg: "#ffffff", kind: "training", variant: "target", label: "TRAINING CENTER · TARGET PRACTICE" },
  { id: "tc-keeper", name: "Robokeeper", sub: "🧤 GOALKEEPER", x: -32, z: -15.3, color: 0x22d3ee, bg: "#083344", fg: "#cffafe", kind: "training", variant: "keeper", label: "TRAINING CENTER · ROBOKEEPER" },
  { id: "tc-darts", name: "Soccer Dart", sub: "🎯 DARTBOARD", x: -37, z: -20, color: 0xf43f5e, bg: "#4c0519", fg: "#ffe4e6", kind: "training", variant: "darts", label: "TRAINING CENTER · SOCCER DART" },
  { id: "ninja", name: "Ninja Course", sub: "🥷 OBSTACLES", x: -32, z: -24.6, color: 0x2dd4bf, bg: "#042f2e", fg: "#ccfbf1", kind: "ninja" },
  { id: "locker", name: "WAS Locker", sub: "👕 SKINS · PACKS", x: -34.6, z: -21.4, color: 0xf5c518, bg: "#3f3205", fg: "#fef3c7", kind: "locker" },
  { id: "planet-darts", name: "Planet Darts", sub: "🪐 ARCADE", x: 32, z: -15.0, color: 0xa855f7, bg: "#3b1454", fg: "#e9d5ff", kind: "training", variant: "darts", label: "SOCCER PLANET · DART GALLERY" },
  { id: "wetball", name: "Wet Ball", sub: "💧 SLIPPERY TOUCH", x: -34, z: 7.6, color: 0x38bdf8, bg: "#075985", fg: "#e0f2fe", kind: "wet" },
];
const npcs = [];

(function buildHubWorld() {
  const hubDarkMat = new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.7, metalness: 0.3 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.9 });
  const pathMat = new THREE.MeshStandardMaterial({ color: 0xd9c48f, roughness: 1 });

  function hubBox(w, h, d, mat, x, y, z, rotY = 0, shadow = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (shadow) decorShadowMeshes.push(m);
    scene.add(m);
    return m;
  }

  // paths from the court out to each zone
  hubBox(4.4, 0.04, 16, pathMat, 0, 0.02, 23, 0, false);
  hubBox(4.4, 0.04, 12, pathMat, 0, 0.02, -21, 0, false);
  hubBox(15, 0.04, 4.4, pathMat, 31.5, 0.02, 0, 0, false);
  hubBox(15, 0.04, 4.4, pathMat, -31.5, 0.02, 0, 0, false);
  hubBox(13, 0.04, 4.4, pathMat, -30, 0.02, -20, 0, false);
  hubBox(13, 0.04, 4.4, pathMat, 30, 0.02, -20, 0, false);

  // zone carpets
  hubBox(17, 0.05, 12, new THREE.MeshStandardMaterial({ color: 0x2b5ea7, roughness: 1 }), -32, 0.03, -20, 0, false);
  hubBox(17, 0.05, 12, new THREE.MeshStandardMaterial({ color: 0x33373d, roughness: 1 }), 34, 0.03, 0, 0, false);
  hubBox(0.18, 0.02, 10, new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 1 }), 34, 0.07, 0, 0, false);
  hubBox(17, 0.05, 12, new THREE.MeshStandardMaterial({ color: 0x5b3a8e, roughness: 1 }), 32, 0.03, -20, 0, false);
  const sand = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 0.09, 28), new THREE.MeshStandardMaterial({ color: 0xecd28f, roughness: 1 }));
  sand.position.set(-34, 0.045, 0);
  sand.receiveShadow = true;
  scene.add(sand);

  // zone pads + hanging signs facing the park center
  for (const z of ZONES) {
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(2.4, 28),
      new THREE.MeshBasicMaterial({ color: z.color, transparent: true, opacity: 0.85 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(z.x, 0.07, z.z);
    scene.add(pad);
    zonePads.push(pad);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.08, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(z.x, 0.08, z.z);
    scene.add(ring);

    const toCenter = V3(-z.x, 0, -z.z).normalize();
    const signPos = V3(z.x + toCenter.x * 3.4, 2.7, z.z + toCenter.z * 3.4);
    const signTex = boardTexture(z.bg, z.fg, z.name.toUpperCase(), z.sub, "#f5c518");
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 1.5), new THREE.MeshBasicMaterial({ map: signTex }));
    sign.position.copy(signPos);
    sign.lookAt(0, 2.4, 0);
    scene.add(sign);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 2.7, 8), hubDarkMat);
    pole.position.set(signPos.x + toCenter.x * 0.3, 1.35, signPos.z + toCenter.z * 0.3);
    pole.castShadow = true;
    scene.add(pole);
  }

  // WAS clubhouse (north-west)
  const club = new THREE.Group();
  const clubMat = new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.9 });
  const clubBody = new THREE.Mesh(new THREE.BoxGeometry(11, 4.2, 5), clubMat);
  clubBody.position.y = 2.1; clubBody.castShadow = true;
  club.add(clubBody);
  decorShadowMeshes.push(clubBody);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7.4, 2.4, 4), new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.9 }));
  roof.position.y = 5.4; roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.6); roof.castShadow = true;
  club.add(roof);
  decorShadowMeshes.push(roof);
  const clubSign = new THREE.Mesh(
    new THREE.PlaneGeometry(7.4, 1.15),
    new THREE.MeshBasicMaterial({ map: boardTexture("#0b3d1e", "#ffffff", "WAS CLUBHOUSE", "HOME OF WE ARE SOCCER", "#f5c518") })
  );
  clubSign.position.set(0, 3.15, 2.53);
  club.add(clubSign);
  const winMat = new THREE.MeshBasicMaterial({ color: 0xbfe6ff });
  [-3.4, 0, 3.4].forEach((wx) => {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.1), winMat);
    win.position.set(wx, 1.6, 2.53);
    club.add(win);
  });
  club.position.set(-38, 0, -24);
  club.lookAt(0, 0, 0);
  scene.add(club);

  // WAS café kiosk (south-east)
  const kiosk = new THREE.Group();
  const kioskBody = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.6, 3), new THREE.MeshStandardMaterial({ color: 0xfff6e0, roughness: 0.9 }));
  kioskBody.position.y = 1.3; kioskBody.castShadow = true;
  kiosk.add(kioskBody);
  decorShadowMeshes.push(kioskBody);
  const awning = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.12, 1.8), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.8 }));
  awning.position.set(0, 2.9, 2.1); awning.rotation.x = -0.35; awning.castShadow = true;
  kiosk.add(awning);
  decorShadowMeshes.push(awning);
  const kioskSign = new THREE.Mesh(
    new THREE.PlaneGeometry(3.8, 0.95),
    new THREE.MeshBasicMaterial({ map: boardTexture("#f5c518", "#141414", "WAS CAFÉ", "SNACKS · COFFEE · SOCCER", "#14532d") })
  );
  kioskSign.position.set(0, 2.15, 1.53);
  kiosk.add(kioskSign);
  kiosk.position.set(37, 0, 23);
  kiosk.lookAt(0, 0, 0);
  scene.add(kiosk);

  // benches + lamps along the paths
  function bench(x, z, rotY) {
    const grp = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.5), woodMat);
    seat.position.y = 0.48; seat.castShadow = true;
    grp.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.08), woodMat);
    back.position.set(0, 0.82, -0.24); back.rotation.x = 0.15; back.castShadow = true;
    grp.add(back);
    [-0.8, 0.8].forEach((lx) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.48, 0.44), hubDarkMat);
      leg.position.set(lx, 0.24, 0);
      grp.add(leg);
    });
    grp.position.set(x, 0, z);
    grp.rotation.y = rotY;
    scene.add(grp);
  }
  bench(-3.4, 21, Math.PI / 2); bench(3.4, 25, -Math.PI / 2);
  bench(-3.4, -20, Math.PI / 2); bench(29, 3.2, Math.PI);
  bench(-29, -3.2, 0); bench(3.4, -24, -Math.PI / 2);

  function lamp(x, z) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.1, 8), hubDarkMat);
    pole.position.set(x, 1.55, z);
    pole.castShadow = true;
    scene.add(pole);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff6c9 }));
    bulb.position.set(x, 3.2, z);
    scene.add(bulb);
  }
  [[-2.8, 26], [2.8, 18], [-2.8, -17], [27, -2.8], [-27, 2.8], [27, -17.5]].forEach(([x, z]) => lamp(x, z));

  // extra park trees
  const hubTrunkMat = new THREE.MeshStandardMaterial({ color: 0x7a4a21, roughness: 1 });
  const hubLeafMats = [0x2e8b47, 0x3aa655].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
  function hubTree(x, z, s) {
    const grp = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.26 * s, 1.8 * s, 8), hubTrunkMat);
    trunk.position.y = 0.9 * s; trunk.castShadow = true;
    grp.add(trunk);
    decorShadowMeshes.push(trunk);
    [[0, 2.5, 0, 1.25], [0.7, 2.0, 0.2, 0.9]].forEach(([lx, ly, lz, r], i) => {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(r * s, 12, 10), hubLeafMats[i % 2]);
      leaf.position.set(lx * s, ly * s, lz * s);
      leaf.castShadow = true;
      grp.add(leaf);
      decorShadowMeshes.push(leaf);
    });
    grp.position.set(x, 0, z);
    scene.add(grp);
  }
  [[-14, 26, 1.1], [16, 25, 1.3], [-8, -26, 1.2], [12, -25, 1.0], [43, 10, 1.2], [43, -12, 1.05], [-44, 12, 1.25], [-44, -14, 1.1], [24, 27, 0.95], [-24, -27, 1.15]].forEach(([x, z, s]) => hubTree(x, z, s));

  // beach umbrella + loungers
  const umbPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 8), hubDarkMat);
  umbPole.position.set(-37.5, 1.2, 3);
  umbPole.rotation.z = 0.14;
  scene.add(umbPole);
  const umbTop = new THREE.Mesh(new THREE.ConeGeometry(1.9, 0.75, 14), new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.8 }));
  umbTop.position.set(-37.3, 2.55, 3);
  umbTop.castShadow = true;
  scene.add(umbTop);
  decorShadowMeshes.push(umbTop);
  [[-36.2, 4.4, 0.5], [-35.2, 2.2, -0.4]].forEach(([x, z, r]) => {
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 1.5), new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.8 }));
    chair.position.set(x, 0.25, z);
    chair.rotation.y = r;
    chair.castShadow = true;
    scene.add(chair);
    decorShadowMeshes.push(chair);
  });

  // Kick Central street hoop
  const hoopPole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 3.6, 8), hubDarkMat);
  hoopPole.position.set(39.5, 1.8, 3.5);
  hoopPole.castShadow = true;
  scene.add(hoopPole);
  const boardHoop = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.05, 0.08), new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.6 }));
  boardHoop.position.set(38.9, 3.3, 3.3);
  boardHoop.lookAt(0, 3.3, 0);
  scene.add(boardHoop);
  const hoopRing = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.035, 8, 20), new THREE.MeshBasicMaterial({ color: 0xff6b1a }));
  hoopRing.rotation.x = Math.PI / 2;
  hoopRing.position.set(38.5, 3.0, 3.2);
  scene.add(hoopRing);

  // Training Center cone grid
  const coneMat2 = new THREE.MeshStandardMaterial({ color: 0xff6b1a, roughness: 0.8 });
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.7, 12), coneMat2);
      cone.position.set(-38 + c * 4, 0.42, -24 + r * 4);
      cone.castShadow = true;
      scene.add(cone);
      decorShadowMeshes.push(cone);
    }
  }

  // Soccer Planet ornaments: giant ball + spinning gold stars
  const planetStand = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 0.9, 10), hubDarkMat);
  planetStand.position.set(32, 0.45, -25);
  scene.add(planetStand);
  const bigBall = new THREE.Mesh(new THREE.SphereGeometry(1.25, 20, 14), new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.55 }));
  bigBall.position.set(32, 2.1, -25);
  bigBall.castShadow = true;
  scene.add(bigBall);
  decorShadowMeshes.push(bigBall);
  const starMat = new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: 0.35, emissive: 0x6b5200 });
  [[26, -15], [38, -15], [32, -26]].forEach(([x, z]) => {
    const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.55), starMat);
    st.position.set(x, 2.0, z);
    scene.add(st);
    planetOrnaments.push(st);
  });
  // station pads (sub-activities inside each zone, like the real game's parks)
  for (const st of STATIONS) {
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 26),
      new THREE.MeshBasicMaterial({ color: st.color, transparent: true, opacity: 0.88 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(st.x, 0.08, st.z);
    scene.add(pad);
    stationPads.push(pad);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.07, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(st.x, 0.09, st.z);
    scene.add(ring);
    const toC = V3(-st.x, 0, -st.z).normalize();
    const signPos = V3(st.x + toC.x * 2.4, 2.0, st.z + toC.z * 2.4);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.7, 0.98),
      new THREE.MeshBasicMaterial({ map: boardTexture(st.bg, st.fg, st.name.toUpperCase(), st.sub, "#f5c518") })
    );
    sign.position.copy(signPos);
    sign.lookAt(0, 1.8, 0);
    scene.add(sign);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 2.0, 8), hubDarkMat);
    pole.position.set(signPos.x + toC.x * 0.25, 1.0, signPos.z + toC.z * 0.25);
    scene.add(pole);
  }

  // Ninja Course checkpoint rings (Training Center agility run)
  for (const pt of NINJA_POINTS) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.07, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(pt[0], 0.16, pt[1]);
    ring.visible = false;
    scene.add(ring);
    ninjaRings.push(ring);
  }
  // training hurdles + mannequins
  function hurdle(x, z, rotY) {
    const grp = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 0.09), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 }));
    bar.position.y = 0.62; bar.castShadow = true;
    grp.add(bar);
    [-0.5, 0, 0.5].forEach((lx) => {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.1), new THREE.MeshStandardMaterial({ color: 0xff6b1a, roughness: 0.7 }));
      stripe.position.set(lx, 0.62, 0);
      grp.add(stripe);
    });
    [-0.65, 0.65].forEach((lx) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.62, 0.3), hubDarkMat);
      leg.position.set(lx, 0.31, 0);
      grp.add(leg);
    });
    grp.position.set(x, 0, z);
    grp.rotation.y = rotY;
    scene.add(grp);
  }
  hurdle(-36, -17.5, 0.4);
  hurdle(-28, -22.8, -0.3);
  function mannequin(x, z) {
    const grp = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.1, 12), hubDarkMat);
    base.position.y = 0.05;
    grp.add(base);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 1.05, 12), new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.8 }));
    body.position.y = 0.62; body.castShadow = true;
    grp.add(body);
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), new THREE.MeshStandardMaterial({ color: 0xf2c89b, roughness: 0.8 }));
    headM.position.y = 1.32;
    grp.add(headM);
    grp.position.set(x, 0, z);
    scene.add(grp);
  }
  mannequin(-30, -16.8);
  mannequin(-34, -22.5);

  // Main Field floodlights
  function floodlight(x, z) {
    const grp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 7, 8), hubDarkMat);
    pole.position.y = 3.5;
    grp.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.22), hubDarkMat);
    head.position.y = 7.1;
    grp.add(head);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6c9 });
    [-0.55, 0, 0.55].forEach((lx) => {
      const lampBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.06), lampMat);
      lampBox.position.set(lx, 7.1, 0.14);
      grp.add(lampBox);
    });
    grp.position.set(x, 0, z);
    grp.lookAt(0, 0, 0);
    scene.add(grp);
  }
  floodlight(-27, -18); floodlight(27, -18); floodlight(-27, 18); floodlight(27, 18);

  // Kick Central street cage + graffiti wall
  const cageMat = hubDarkMat;
  [[26, -6], [26, 6], [42, -6], [42, 6]].forEach(([x, z]) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3, 8), cageMat);
    post.position.set(x, 1.5, z);
    post.castShadow = true;
    scene.add(post);
  });
  [[34, -6, 16, 0], [34, 6, 16, 0]].forEach(([x, z, len]) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.09), cageMat);
    rail.position.set(x, 3, z);
    scene.add(rail);
  });
  [[26, 0], [42, 0]].forEach(([x, z]) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 12), cageMat);
    rail.position.set(x, 3, z);
    scene.add(rail);
  });
  const graffiti = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 1.9),
    new THREE.MeshBasicMaterial({ map: boardTexture("#26262b", "#ffb37a", "KICK CENTRAL", "STREET 1V1 · GRAB A SKIN · GO!", "#ff6b1a") })
  );
  graffiti.position.set(42.3, 2.1, 0);
  graffiti.rotation.y = -Math.PI / 2;
  scene.add(graffiti);

  // Beachside palms, surfboard, cooler and the Wet Ball splash pad
  const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x2f9e4f, roughness: 0.9, side: THREE.DoubleSide });
  function palm(x, z, lean) {
    const grp = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 4.4, 8), woodMat);
    trunk.position.y = 2.2;
    trunk.rotation.z = lean;
    trunk.castShadow = true;
    grp.add(trunk);
    const topX = -Math.sin(lean) * 4.4, topY = Math.cos(lean) * 4.4;
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.3, 2.1, 5), palmLeafMat);
      const a = i / 7 * Math.PI * 2;
      leaf.position.set(topX + Math.cos(a) * 0.85, topY - 0.15, Math.sin(a) * 0.85);
      leaf.rotation.set(Math.sin(a) * 1.05, 0, -Math.cos(a) * 1.05 + lean);
      leaf.scale.set(1, 1, 0.35);
      grp.add(leaf);
    }
    grp.position.set(x, 0, z);
    scene.add(grp);
  }
  palm(-40, 6, 0.18); palm(-31, -6, -0.14); palm(-40, -5, 0.1);
  const surf = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.1, 0.12), new THREE.MeshStandardMaterial({ color: 0xff6b1a, roughness: 0.5 }));
  surf.position.set(-38.6, 1.0, 5.4);
  surf.rotation.set(0, 0.5, 0.18);
  surf.castShadow = true;
  scene.add(surf);
  const cooler = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.5, 0.55), new THREE.MeshStandardMaterial({ color: 0xd92b2b, roughness: 0.6 }));
  cooler.position.set(-35.4, 0.25, 4.7);
  cooler.castShadow = true;
  scene.add(cooler);
  const coolerLid = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
  coolerLid.position.set(-35.4, 0.55, 4.7);
  scene.add(coolerLid);
  const splash = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 0.08, 26), new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.25, transparent: true, opacity: 0.75 }));
  splash.position.set(-34, 0.1, 7.6);
  splash.receiveShadow = true;
  scene.add(splash);
  const splashRing = new THREE.Mesh(new THREE.TorusGeometry(3, 0.05, 8, 36), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  splashRing.rotation.x = Math.PI / 2;
  splashRing.position.set(-34, 0.15, 7.6);
  scene.add(splashRing);

  // Soccer Planet arcade cabinets + neon arch
  function cabinet(x, z, color) {
    const grp = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.9, 0.8), new THREE.MeshStandardMaterial({ color: 0x1e1033, roughness: 0.6 }));
    body.position.y = 0.95; body.castShadow = true;
    grp.add(body);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.72), new THREE.MeshBasicMaterial({ color }));
    screen.position.set(0, 1.32, 0.41);
    grp.add(screen);
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.26, 0.82), new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: 0.5, emissive: 0x4a3500 }));
    marquee.position.y = 2.02;
    grp.add(marquee);
    grp.position.set(x, 0, z);
    grp.lookAt(32, 0, -20);
    scene.add(grp);
  }
  cabinet(25.5, -24, 0x22d3ee); cabinet(38.5, -24, 0xf472b6); cabinet(25.5, -16, 0xa3e635); cabinet(38.5, -16, 0xfb923c);
  const arch = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.12, 10, 32, Math.PI), new THREE.MeshStandardMaterial({ color: 0xa855f7, roughness: 0.4, emissive: 0x3b1454 }));
  arch.rotation.y = Math.PI / 2;
  arch.position.set(24.8, 0, -20);
  scene.add(arch);

})();

// wandering park visitors (social hangout vibe)
const npcKits = [
  { shirt: 0xff6b1a, shorts: 0x222222, accent: 0xffffff, skin: "inferno" },
  { shirt: 0x3b82f6, shorts: 0xffffff, accent: 0xffffff, skin: "sky" },
  { shirt: 0xf5c518, shorts: 0x14532d, accent: 0x14532d, skin: "champion" },
  { shirt: 0xa855f7, shorts: 0x111111, accent: 0xffffff, skin: "plasma" },
  { shirt: 0xffffff, shorts: 0xd92038, accent: 0xd92038, skin: "lightning" },
  { shirt: 0x14b8a6, shorts: 0x111111, accent: 0xffffff, skin: "aurora" },
  { shirt: 0xec4899, shorts: 0xffffff, accent: 0x111111, skin: "sakura" },
  { shirt: 0x84cc16, shorts: 0x3f3f46, accent: 0xffffff, skin: "venom" },
];
function createNPC(x, z, kit, idx) {
  const mesh = createPlayerMesh(kit, idx, lookIdsForSeed(idx));
  const npc = {
    mesh, pos: V3(x, 0, z), vel: V3(),
    facing: rand(0, Math.PI * 2), phase: rand(0, 6),
    speed: rand(1.2, 2.0), target: V3(x, 0, z), waitT: 0,
  };
  mesh.grp.position.copy(npc.pos);
  npcs.push(npc);
  return npc;
}
[[-10, 24], [14, 22], [-24, 10], [26, -10], [-18, -22], [20, 14], [36, 8], [-36, -8]]
  .forEach((pt, i) => createNPC(pt[0], pt[1], npcKits[i % npcKits.length], 50 + i));

function pickNpcTarget(npc) {
  let x = 0, z = 0, tries = 0;
  do {
    x = rand(-44, 44);
    z = rand(-28, 28);
    tries++;
  } while (tries < 12 && Math.abs(x) < 27 && Math.abs(z) < 18);
  npc.target.set(x, 0, z);
}
function updateNPCs(dt) {
  for (const n of npcs) {
    if (n.waitT > 0) {
      n.waitT -= dt;
      n.vel.multiplyScalar(Math.max(0, 1 - dt * 6));
    } else {
      tmpV.set(n.target.x - n.pos.x, 0, n.target.z - n.pos.z);
      const d = tmpV.length();
      if (d < 0.8) {
        n.waitT = rand(1, 4);
        pickNpcTarget(n);
        n.vel.set(0, 0, 0);
      } else {
        tmpV.normalize();
        n.vel.copy(tmpV).multiplyScalar(n.speed * (d < 3 ? d / 3 : 1));
        n.pos.addScaledVector(n.vel, dt);
        n.facing = lerpAngle(n.facing, Math.atan2(n.vel.z, n.vel.x), Math.min(1, dt * 6));
      }
    }
    const spd = Math.hypot(n.vel.x, n.vel.z);
    n.phase += dt * (2 + spd * 2);
    const amp = clamp(spd / 2.5, 0, 1) * 0.7;
    const sn = Math.sin(n.phase);
    n.mesh.legL.rotation.z = sn * amp;
    n.mesh.legR.rotation.z = -sn * amp;
    n.mesh.armL.rotation.z = -sn * amp * 0.7;
    n.mesh.armR.rotation.z = sn * amp * 0.7;
    if (n.waitT > 0) n.mesh.armL.rotation.x = -0.4 + Math.sin(n.phase * 0.7) * 0.15;
    else n.mesh.armL.rotation.x = 0;
    n.mesh.armR.rotation.x = 0;
    n.mesh.grp.position.set(n.pos.x, Math.abs(Math.sin(n.phase)) * 0.05 * (spd > 0.3 ? 1 : 0.3), n.pos.z);
    n.mesh.grp.rotation.y = -n.facing;
  }
}

// ---------- First-person legs (VR-style boots you see when looking down) ----------
const fpLegs = new THREE.Group();
camera.add(fpLegs);
const fpSockMat = new THREE.MeshStandardMaterial({ color: 0x16c24d, roughness: 0.85 });
const fpSleeveMat = new THREE.MeshStandardMaterial({ color: 0x16c24d, roughness: 0.85 });
const fpShortsMat = new THREE.MeshStandardMaterial({ color: 0x0b0f0c, roughness: 0.9 });
const fpBootMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.35 });
const fpGoldMat = new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: 0.4 });
const fpSkinMat = new THREE.MeshStandardMaterial({ color: 0xe0ac84, roughness: 0.75 });
function makeFPLeg(x) {
  const pivot = new THREE.Group();
  const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.155, 0.24, 10), fpShortsMat);
  shorts.position.y = -0.06;
  pivot.add(shorts);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.78, 10), fpSockMat);
  leg.position.y = -0.48;
  pivot.add(leg);
  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.42), fpBootMat);
  boot.position.set(0, -0.90, -0.28);
  pivot.add(boot);
  const toe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.15), fpGoldMat);
  toe.position.set(0, -0.90, -0.46);
  pivot.add(toe);
  pivot.position.set(x, -0.52, -0.55);
  fpLegs.add(pivot);
  return pivot;
}
function makeFPArm(x) {
  const pivot = new THREE.Group();
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.115, 0.30, 10), fpSleeveMat);
  sleeve.position.y = -0.13;
  pivot.add(sleeve);
  const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.42, 10), fpSkinMat);
  fore.position.y = -0.45;
  pivot.add(fore);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), fpSkinMat);
  hand.position.y = -0.70;
  pivot.add(hand);
  pivot.position.set(x, -0.28, -0.28);
  pivot.rotation.z = x < 0 ? 0.18 : -0.18;
  fpLegs.add(pivot);
  return pivot;
}
const fpArmL = makeFPArm(-0.62);
const fpArmR = makeFPArm(0.62);
const fpLegL = makeFPLeg(-0.30);
const fpLegR = makeFPLeg(0.30);
fpLegs.visible = false;
function triggerKick(power = 1) {
  kickAnimT = 0.28;
  kickPower = power;
  if (power >= 0.8 && navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* noop */ } }
}
function updateFPLegs(dt) {
  const active = G.camMode === "fp" && (G.mode === "playing" || G.mode === "goal" || G.mode === "hub");
  fpLegs.visible = active;
  if (!youP) return;
  if (!active) { kickAnimT = 0; return; }
  const spd = Math.hypot(youP.vel.x, youP.vel.z);
  if (spd > 0.4) bobPhase += dt * (3.5 + spd * 1.35);
  const amp = clamp(spd / 8, 0, 1);
  let kickSwing = 0;
  if (kickAnimT > 0) {
    kickAnimT -= dt;
    const pr = clamp(1 - Math.max(0, kickAnimT) / 0.28, 0, 1);
    kickSwing = Math.sin(pr * Math.PI) * 1.3 * kickPower;
  }
  const sn = Math.sin(bobPhase);
  fpLegL.rotation.x = sn * 0.62 * amp - 0.03;
  fpLegR.rotation.x = -sn * 0.62 * amp + 0.03 + kickSwing;
  fpArmL.rotation.x = -sn * 0.5 * amp + 0.12;
  fpArmR.rotation.x = sn * 0.5 * amp + 0.12 - kickSwing * 0.35;
  fpLegs.position.y = (G.mode === "goal" && G.celebrateTeam === 0)
    ? Math.abs(Math.sin(bobPhase * 2)) * 0.12 : 0;
}

// ---------- Ball ----------
ball.mesh = new THREE.Mesh(
  new THREE.SphereGeometry(BALL_R, 24, 18),
  new THREE.MeshStandardMaterial({ map: ballTexture(profile.equipped.ball), roughness: 0.45 })
);
ball.mesh.castShadow = true;
ball.mesh.position.copy(ball.pos);
scene.add(ball.mesh);

// ---------- Training targets (ring the far goal) ----------
const targetGroup = new THREE.Group();
const targetCenters = [
  V3(FIELD_X - 0.1, 1.5, -2.05),
  V3(FIELD_X - 0.1, 1.5, 2.05),
  V3(FIELD_X - 0.1, 1.85, 0),
];
const targetCols = [0xf5c518, 0x22c55e, 0xd92038];
targetCenters.forEach((c, i) => {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.78, 0.07, 10, 28),
    new THREE.MeshBasicMaterial({ color: targetCols[i] })
  );
  ring.position.copy(c);
  ring.rotation.y = Math.PI / 2;
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.72, 24),
    new THREE.MeshBasicMaterial({ color: targetCols[i], transparent: true, opacity: 0.16, side: THREE.DoubleSide })
  );
  disc.position.copy(c);
  disc.rotation.y = -Math.PI / 2;
  targetGroup.add(ring);
  targetGroup.add(disc);
});
targetGroup.visible = false;
scene.add(targetGroup);

// Soccer Dart board (Training Center / Soccer Planet)
function dartTexture(planet) {
  return canvasTex(512, 512, (g) => {
    const cx = 256, cy = 256;
    g.fillStyle = planet ? "#2e1065" : "#111827";
    g.fillRect(0, 0, 512, 512);
    const rings = [[248, "#0f172a"], [208, planet ? "#7c3aed" : "#16a34a"], [168, "#f8fafc"], [126, "#dc2626"], [86, planet ? "#f5c518" : "#111827"], [46, "#16a34a"], [20, "#dc2626"]];
    for (const [r, col] of rings) {
      g.fillStyle = col;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = planet ? "#f5c518" : "#e5e7eb";
    g.lineWidth = 6;
    g.beginPath(); g.arc(cx, cy, 248, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx, 8); g.lineTo(cx, 504); g.moveTo(8, cy); g.lineTo(504, cy); g.stroke();
    g.fillStyle = "#ffffff";
    g.font = "700 34px Oswald, Arial";
    g.textAlign = "center";
    g.fillText("20", cx, 42);
    g.fillText("3", cx, 492);
    g.fillText("6", 36, cy + 12);
    g.fillText("10", 482, cy + 12);
  });
}
const dartTexClassic = dartTexture(false);
const dartTexPlanet = dartTexture(true);
const dartboard = new THREE.Mesh(
  new THREE.PlaneGeometry(3.6, 3.6),
  new THREE.MeshBasicMaterial({ map: dartTexClassic })
);
dartboard.position.set(FIELD_X + 0.55, 1.55, 0);
dartboard.rotation.y = -Math.PI / 2;
dartboard.visible = false;
scene.add(dartboard);

// Robokeeper shooting machine (Training Center)
const keeperMachine = new THREE.Group();
{
  const kmBody = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.5, 1.9), new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.5, metalness: 0.3 }));
  kmBody.position.y = 0.75;
  kmBody.castShadow = true;
  keeperMachine.add(kmBody);
  const kmBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 1.5, 12), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.5 }));
  kmBarrel.rotation.z = -Math.PI / 2;
  kmBarrel.position.set(0.95, 1.25, 0);
  kmBarrel.castShadow = true;
  keeperMachine.add(kmBarrel);
  const kmEye = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  kmEye.position.set(0.67, 1.25, 0);
  keeperMachine.add(kmEye);
  const kmSign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.5), new THREE.MeshBasicMaterial({ map: boardTexture("#083344", "#cffafe", "ROBOKEEPER", "SAVE THE SHOTS!", "#22d3ee") }));
  kmSign.rotation.y = Math.PI / 2;
  kmSign.position.set(0.68, 1.95, 0);
  keeperMachine.add(kmSign);
  [-0.7, 0.7].forEach((lz) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    post.position.set(0.68, 1.68, lz);
    keeperMachine.add(post);
  });
}
keeperMachine.position.set(10, 0, 0);
keeperMachine.visible = false;
scene.add(keeperMachine);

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
  if (p === youP) { // the human never "owns" the ball: real touches instead
    ball.owner = null;
    userControl = true;
    ball.lastTouch = 0;
    p.protectT = Math.max(p.protectT, 0.65);
    p.contest = 0;
    return;
  }
  ball.owner = p;
  ball.lastTouch = p.team;
  ball.vel.copy(p.vel);
  p.protectT = 0.6;
  p.contest = 0;
}
function doPass(p) {
  if (ball.owner !== p) return;
  let pdir;
  if (p === youP && inputVec.lengthSq() > 0.01) pdir = tmpV.copy(inputVec).normalize();
  else pdir = tmpV.set(Math.cos(p.facing), 0, Math.sin(p.facing));
  let mates = teamPlayers(p.team).filter((m) => m !== p && m.role !== "GK");
  if (!mates.length) mates = teamPlayers(p.team).filter((m) => m !== p);
  let best = null, bestScore = -1e9;
  for (const m of mates) {
    const to = tmpV2.set(m.pos.x - ball.pos.x, 0, m.pos.z - ball.pos.z);
    const dist = to.length(); to.normalize();
    const cosA = to.dot(pdir);
    const forward = (m.pos.x - p.pos.x) * p.dir > 0 ? 0.6 : 0;
    const youBonus = m === youP ? (((m.pos.x - p.pos.x) * p.dir > 0) ? 1.6 : 0.4) : 0;
    const score = cosA * 3 - dist * 0.03 + forward + youBonus;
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
  if (p === youP && inputVec.lengthSq() > 0.1) {
    aimZ = Math.sign(inputVec.z || (Math.random() - 0.5)) * rand(GOAL_HALF - 1.4, GOAL_HALF - 0.55);
  } else {
    const corner = gk.pos.z > 0 ? -(GOAL_HALF - 1.05) : (GOAL_HALF - 1.05);
    const err = p.team === 1 ? d.shootErr : 1.5;
    aimZ = corner + rand(-err, err);
  }
  aimZ = clamp(aimZ, -(GOAL_HALF - 0.35), GOAL_HALF - 0.35);
  const dir = V3(goalX - ball.pos.x, 0, aimZ - ball.pos.z).normalize();
  const pw = clamp(power, 0.3, 1);
  const speed = 17 + 15 * pw;
  ball.owner = null;
  ball.ignore = p; ball.ignoreT = 0.3;
  ball.vel.set(dir.x * speed, 2.2 + 6.5 * pw, dir.z * speed);
  ball.lastTouch = p.team;
  p.kickCd = 0.5;
  if (p.team === 0) G.shots[0]++;
  Snd.kick(0.7 + pw * 0.5);
}
function doTackle(p) {
  if (p === youP) { userTackle(); return; }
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
function camDirVec() { return V3(Math.cos(camYaw), 0, Math.sin(camYaw)); }
function facingVec(ply) { return V3(Math.cos(ply.facing), 0, Math.sin(ply.facing)); }
function ballNearYou(range = 2.3) {
  return !!youP && !ball.owner && distXZ(youP.pos, ball.pos) < range && ball.pos.y < 2.1;
}

function updateCamButtons() {
  document.querySelectorAll(".cam-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.cam === G.camMode);
  });
}
function setCamMode(mode) {
  G.camMode = mode;
  updateCamButtons();
  snapCamera();
}
function cycleCamera() {
  const modes = ["fp", "chase", "broadcast"];
  const next = modes[(modes.indexOf(G.camMode) + 1) % modes.length];
  setCamMode(next);
  const labels = { fp: "VR first-person", chase: "Chase cam", broadcast: "TV broadcast" };
  say(`Camera: ${labels[next]}`);
}

function userPass() {
  if (G.mode !== "playing" || !youP || !ballNearYou(2.6)) return;
  const mates = teamPlayers(0).filter((m) => m !== youP);
  if (!mates.length) return;
  const aimDir = G.camMode === "broadcast"
    ? (inputVec.lengthSq() > 0.02 ? V3(inputVec.x, 0, inputVec.z).normalize() : facingVec(youP))
    : camDirVec();
  let best = null, bestScore = -1e9;
  for (const m of mates) {
    const to = tmpV2.set(m.pos.x - ball.pos.x, 0, m.pos.z - ball.pos.z);
    const dist = to.length(); to.normalize();
    const cosA = to.dot(aimDir);
    let score = cosA * 3 - dist * 0.03 + ((m.pos.x - youP.pos.x) > 0 ? 0.5 : 0);
    if (m.role === "GK" && youP.pos.x > -6) score -= 1.3; // prefer an outfield mate
    if (m.role !== "GK") score += 0.7;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  if (!best) return;
  const lead = V3(best.pos.x + best.vel.x * 0.28, 0, best.pos.z + best.vel.z * 0.28);
  const dir = V3(lead.x - ball.pos.x, 0, lead.z - ball.pos.z);
  const dist = dir.length(); dir.normalize();
  const speed = clamp(10 + dist * 0.5, 12, 21);
  ball.ignore = youP; ball.ignoreT = 0.4;
  ball.vel.set(dir.x * speed, 1.0, dir.z * speed);
  ball.lastTouch = 0;
  userControl = false;
  youP.kickCd = 0.4;
  triggerKick(0.8);
  Snd.kick(clamp(dist / 24, 0.35, 1));
  say("WAS move it around! ⚽");
}

function userShoot(power) {
  if (G.mode !== "playing" || !youP || !ballNearYou(2.8)) return;
  const pw = clamp(power, 0.3, 1);
  let dir;
  if (G.camMode === "broadcast") {
    dir = inputVec.lengthSq() > 0.03 ? V3(inputVec.x, 0, inputVec.z).normalize() : facingVec(youP);
  } else {
    dir = camDirVec();
  }
  // aim assist: if you are roughly looking at goal, bend it to the far corner
  const toGoal = V3(FIELD_X - ball.pos.x, 0, -ball.pos.z);
  const distGoal = toGoal.length(); toGoal.normalize();
  const cross = dir.x * toGoal.z - dir.z * toGoal.x;
  const dot = clamp(dir.dot(toGoal), -1, 1);
  if (Math.acos(dot) < 0.72) {
    const gk = gkOf(1);
    let cornerZ;
    if (Math.abs(cross) < 0.13) cornerZ = gk && gk.pos.z > 0 ? -(GOAL_HALF - 0.85) : (GOAL_HALF - 0.85);
    else cornerZ = cross > 0 ? -(GOAL_HALF - 0.85) : (GOAL_HALF - 0.85);
    const aim = V3(FIELD_X + 2 - ball.pos.x, 0, cornerZ - ball.pos.z).normalize();
    dir.lerp(aim, 0.68).normalize();
  }
  const speed = 16.5 + 16 * pw;
  const vy = distGoal < 16 ? 1.6 + 5.2 * pw : 1 + 3.2 * pw;
  ball.ignore = youP; ball.ignoreT = 0.45;
  ball.vel.set(dir.x * speed, vy, dir.z * speed);
  ball.lastTouch = 0;
  userControl = false;
  youP.kickCd = 0.5;
  G.shots[0]++;
  triggerKick(1);
  Snd.kick(0.8 + pw * 0.4);
  if (pw > 0.45) say("You let it fly! 🚀");
}

function userTackle() {
  if (!youP || G.mode !== "playing" || youP.tackleCd > 0) return;
  youP.tackleCd = 0.7;
  const target = ball.owner ? ball.owner.pos : ball.pos;
  const to = V3(target.x - youP.pos.x, 0, target.z - youP.pos.z);
  const dist = to.length();
  if (dist > 0.01) to.normalize();
  youP.lungeDir.copy(to);
  youP.lungeT = 0.17;
  triggerKick(0.55);
  if (ball.owner && ball.owner.team === 1 && dist < 2.5) {
    const face = G.camMode === "broadcast" ? facingVec(youP) : camDirVec();
    const front = face.dot(to);
    const chance = dist < 1.35 ? (front > 0.3 ? 0.85 : 0.65) : (front > 0.3 ? 0.55 : 0.38);
    if (Math.random() < chance) {
      const owner = ball.owner;
      ball.owner = null;
      ball.ignore = owner; ball.ignoreT = 0.35;
      if (dist < 1.3) {
        ball.pos.set(youP.pos.x + to.x * 1.05, BALL_R, youP.pos.z + to.z * 1.05);
        ball.vel.set(youP.vel.x * 0.7 + to.x * 3, 1.1, youP.vel.z * 0.7 + to.z * 3);
        userControl = true;
        youP.protectT = Math.max(youP.protectT, 0.7);
      } else {
        ball.vel.set(to.x * 5.5, 1.6, to.z * 5.5);
      }
      ball.lastTouch = 0;
      Snd.kick(0.6);
      say("Won it back! 🛡️");
    } else {
      Snd.kick(0.3);
    }
  }
}

function userAction() { // pass button / K key
  if (G.mode !== "playing" || !youP) return;
  // keepy-uppy: pop an airborne ball back up with your foot
  if (ballNearYou(2.4) && !ball.owner && (G.beach ? (ball.pos.y > 0.55 || userControl) : (ball.pos.y > 0.85 && !userControl))) {
    const dir = G.camMode === "broadcast" ? facingVec(youP) : camDirVec();
    ball.vel.set(youP.vel.x * 0.6 + dir.x * 2.2, 5.2, youP.vel.z * 0.6 + dir.z * 2.2);
    userControl = false;
    ball.lastTouch = 0;
    G.juggles = (G.juggles || 0) + 1;
    if (G.beach) { G.scores[0] = G.juggles; updateScoreboard(); awardReward(2, 1); }
    triggerKick(0.7);
    Snd.kick(0.5);
    say(`Keepy-uppy x${G.juggles}! ⚽`);
    return;
  }
  G.juggles = 0;
  if (ballNearYou(2.6)) userPass();
  else userTackle();
}

// ---------- AI ----------
function aiDesired(p) {
  const d = DIFFS[G.difficulty];
  const isOpp = p.team === 1;
  const runSpeed = isOpp ? d.oppSpeed : 7.0;
  const sprintSpeed = isOpp ? d.oppSprint : 9.4;
  const ownGoalX = -p.dir * FIELD_X;
  const atkGoalX = p.dir * FIELD_X;
  const owner = ball.owner;
  const haveBall = owner ? owner.team === p.team : (p.team === 0 && userControl);
  const carrierPos = owner ? owner.pos : ball.pos;
  const carrierVel = owner ? owner.vel : ball.vel;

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
    const gz = clamp(ball.pos.z * 0.62, -(GOAL_HALF - 0.3), GOAL_HALF - 0.3);
    if (!owner && !userControl && distXZ(p.pos, ball.pos) < 6.5) return moveToward(p, ball.pos, 9.5, 0.3);
    if (owner && owner.team !== p.team && distXZ(p.pos, owner.pos) < 9) {
      return moveToward(p, V3((gx + owner.pos.x) / 2, 0, owner.pos.z), 9, 0.4);
    }
    return moveToward(p, V3(gx, 0, gz), 8.6, 0.3);
  }

  // --- Outfield shape ---
  const sorted = sortedByBall(p.team, true);
  const rank = sorted.indexOf(p);
  const anchor = V3(
    clamp(p.home.x + ball.pos.x * 0.28, -(FIELD_X - 3), FIELD_X - 3),
    0,
    clamp(p.home.z * 0.45 + ball.pos.z * 0.38, -(FIELD_Z - 1.5), FIELD_Z - 1.5)
  );

  if (!owner && !userControl) {
    // loose ball: nearest two chase the interception point
    if (rank < 2) {
      const pred = V3(ball.pos.x + ball.vel.x * 0.25, 0, ball.pos.z + ball.vel.z * 0.25);
      return moveToward(p, pred, sprintSpeed, 0.3);
    }
    return moveToward(p, anchor, runSpeed * 0.85, 0.8);
  }

  if (haveBall) {
    // attacking support
    const push = p.role === "FW" ? 7 : p.role === "MF" ? 4.5 : 2;
    anchor.x = clamp(anchor.x + p.dir * push, -(FIELD_X - 3), FIELD_X - 3);
    if (p.role === "FW") {
      tmpV.set(atkGoalX * 0.55, 0, clamp(p.home.z * 1.3, -(FIELD_Z - 2.5), FIELD_Z - 2.5));
      anchor.lerp(tmpV, 0.45);
    }
    return moveToward(p, anchor, runSpeed * 0.92, 0.7);
  }

  // defending
  if (rank === 0) {
    const tp = V3(carrierPos.x + carrierVel.x * 0.15, 0, carrierPos.z + carrierVel.z * 0.15);
    return moveToward(p, tp, sprintSpeed, 0.4);
  }
  // goalside shape
  anchor.x = clamp((p.home.x + ball.pos.x) / 2 - p.dir * 3, -(FIELD_X - 3), FIELD_X - 3);
  if (rank === 1) anchor.lerp(V3(ball.pos.x, 0, ball.pos.z), 0.35);
  return moveToward(p, anchor, runSpeed * 0.95, 0.7);
}

function aiCarrierDecisions(p, dt) {
  if (ball.owner !== p || p === youP) return;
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
  if (p.team === 0 && youP && (youP.pos.x - p.pos.x) * p.dir > 2 && distXZ(p.pos, youP.pos) < 17 && Math.random() < 0.32) {
    doPass(p);
    return;
  }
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
let xrSprint = false;
let shootHeld = false;

window.addEventListener("keydown", (e) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (e.code === "KeyP" || e.code === "Escape") togglePause();
  if (G.mode !== "playing") return;
  if (e.code === "Space" || e.code === "KeyJ") startShootHold();
  if (e.code === "KeyK" || e.code === "KeyX") userAction();
  if (e.code === "KeyC") cycleCamera();
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if (e.code === "Space" || e.code === "KeyJ") releaseShootHold();
});
window.addEventListener("blur", () => {
  if (G.mode === "playing") togglePause(); // pauses first so a held charge can't fire
  keys.clear(); releaseShootHold();
});

function refreshInput() {
  let fwd = 0, str = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) fwd += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) fwd -= 1;
  if (keys.has("KeyA")) str -= 1;
  if (keys.has("KeyD")) str += 1;
  if (G.camMode === "broadcast") {
    if (keys.has("ArrowLeft")) str -= 1;
    if (keys.has("ArrowRight")) str += 1;
    fwd -= joy.z; str += joy.x;
    inputVec.set(str, 0, -fwd);
  } else {
    fwd -= joy.z; str += joy.x;
    const fx = Math.cos(camYaw), fz = Math.sin(camYaw);
    const rx = -fz, rz = fx;
    inputVec.set(fx * fwd + rx * str, 0, fz * fwd + rz * str);
  }
  // WebXR thumbstick locomotion (relative to headset view)
  xrSprint = false;
  if (renderer.xr.isPresenting) {
    const session = renderer.xr.getSession();
    if (session) {
      for (const src of session.inputSources) {
        const gp = src.gamepad;
        if (!gp || gp.axes.length < 4) continue;
        const ax = gp.axes[2] || 0, ay = gp.axes[3] || 0;
        if (Math.abs(ax) > 0.12 || Math.abs(ay) > 0.12) {
          camera.getWorldDirection(tmpV);
          tmpV.y = 0;
          if (tmpV.lengthSq() > 0.001) tmpV.normalize();
          const rx = -tmpV.z, rz = tmpV.x;
          inputVec.set(tmpV.x * -ay + rx * ax, 0, tmpV.z * -ay + rz * ax);
          if (Math.hypot(ax, ay) > 0.92) xrSprint = true;
        }
      }
    }
  }
  const len = inputVec.length();
  if (len > 1) inputVec.multiplyScalar(1 / len);
}
function sprintWanted() {
  return keys.has("ShiftLeft") || keys.has("ShiftRight") || touchSprint || xrSprint;
}

function startShootHold() {
  if (shootHeld || G.mode !== "playing") return;
  shootHeld = true;
  if (ballNearYou(2.5)) {
    G.charging = true; G.charge = 0;
    $("shotMeter").style.visibility = "visible";
  } else {
    userTackle();
  }
}
function releaseShootHold() {
  if (!shootHeld) return;
  shootHeld = false;
  if (G.charging && G.mode === "playing") {
    userShoot(0.3 + G.charge * 0.7);
  }
  G.charging = false; G.charge = 0;
  $("shotBar").style.width = "0%";
  $("shotMeter").style.visibility = "hidden";
}
// touch controls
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
bindTouchBtn("btnCamera", () => cycleCamera());
const sprintBtn = $("btnSprint");
sprintBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  touchSprint = !touchSprint;
  sprintBtn.classList.toggle("active", touchSprint);
});
sprintBtn.addEventListener("contextmenu", (e) => e.preventDefault());

// mouse-drag / touch-drag looking (first-person & chase cameras)
let lookPointerId = null;
const lastLook = { x: 0, y: 0 };
renderer.domElement.addEventListener("pointerdown", (e) => {
  if (lookPointerId !== null || G.camMode === "broadcast") return;
  lookPointerId = e.pointerId;
  lastLook.x = e.clientX; lastLook.y = e.clientY;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
});
window.addEventListener("pointermove", (e) => {
  if (e.pointerId !== lookPointerId) return;
  const dx = e.clientX - lastLook.x, dy = e.clientY - lastLook.y;
  lastLook.x = e.clientX; lastLook.y = e.clientY;
  camYaw += dx * (isTouch ? 0.0052 : 0.0038);
  camPitch = clamp(camPitch - dy * 0.0032, -1.05, 0.5);
  manualLookT = isTouch ? 0.35 : 1.1;
});
function lookEnd(e) { if (e.pointerId === lookPointerId) lookPointerId = null; }
window.addEventListener("pointerup", lookEnd);
window.addEventListener("pointercancel", lookEnd);

function updateLook(dt) {
  if (G.mode !== "playing" && G.mode !== "goal" && G.mode !== "hub") return;
  if (G.camMode === "broadcast") { manualLookT = 0; return; }
  let manual = false;
  if (keys.has("ArrowLeft") || keys.has("KeyQ")) { camYaw -= 2.35 * dt; manual = true; }
  if (keys.has("ArrowRight") || keys.has("KeyE")) { camYaw += 2.35 * dt; manual = true; }
  if (manual) manualLookT = isTouch ? 0.35 : 1.1;
  else manualLookT -= dt;
  // gentle auto-align while running forward so the view stays readable
  if (manualLookT <= 0 && youP && inputVec.lengthSq() > 0.04) {
    const fwdIn = inputVec.x * Math.cos(camYaw) + inputVec.z * Math.sin(camYaw);
    if (fwdIn > 0.3) {
      const target = Math.atan2(inputVec.z, inputVec.x);
      camYaw = lerpAngle(camYaw, target, Math.min(1, dt * (isTouch ? 3.0 : 1.7)));
    }
  }
}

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
let tickerTimer = null;
function say(msg) {
  const el = $("ticker");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(tickerTimer);
  tickerTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
function updateScoreboard() {
  $("scoreWAS").textContent = G.scores[0];
  $("scoreOPP").textContent = G.scores[1];
  drawScoreScreen();
}
function setPossessionLabel() {
  let txt;
  if (G.beach) txt = G.wet ? `💧 Wet Ball · ${G.juggles || 0} toques` : `🏖️ ${G.juggles || 0} keepy-uppies`;
  else if (G.training) txt = G.trainingVariant === "keeper" ? `🧤 ${G.keeperSaves || 0} paradas · ${G.trainScore || 0} pts` : `🎯 ${G.trainScore || 0} pts · ${G.trainHits || 0} hits`;
  else if (userControl) txt = "⭐ You have the ball";
  else if (ball.owner) txt = ball.owner.team === 0 ? "WAS have the ball" : `${OPPONENTS[G.opponent].short} have the ball`;
  else txt = "Loose ball";
  if (txt !== G.lastPossLabel) {
    G.lastPossLabel = txt;
    $("possessionLabel").textContent = txt;
  }
}
function kickoff(teamWithBall) {
  if (shootHeld) releaseShootHold();
  userControl = false;
  userTouchCd = 0; pokeCd = 0;
  camYaw = 0; camPitch = -0.52; manualLookT = 0; bobPhase = 0;
  for (const ply of players) {
    ply.pos.copy(ply.home);
    ply.vel.set(0, 0, 0);
    ply.facing = ply.dir > 0 ? 0 : Math.PI;
    ply.tackleCd = 0; ply.kickCd = 0; ply.lungeT = 0; ply.contest = 0; ply.protectT = 0;
    ply.aiT = rand(0.1, 0.4);
  }
  ball.owner = null; ball.ignore = null; ball.ignoreT = 0;
  ball.pos.set(0, BALL_R, 0); ball.vel.set(0, 0, 0);
  ball.lastTouch = teamWithBall;
  if (teamWithBall === 0 && youP) {
    youP.pos.set(-1.1, 0, 0);
    youP.facing = 0;
    ball.pos.set(0.15, BALL_R, 0);
    userControl = true;
    youP.protectT = 1.2;
    youP.contest = 0;
  } else {
    const carrier = players.find((ply) => ply.team === 1 && ply.role !== "GK");
    if (carrier) {
      carrier.pos.set(1.1, 0, 0);
      carrier.facing = Math.PI;
      gainPossession(carrier);
    }
  }
  snapCamera();
}
function nearZone() {
  if (!youP) return null;
  let best = null, bd = 2.35;
  for (const st of STATIONS) {
    const d = distXZ(youP.pos, st);
    if (d < bd) { bd = d; best = st; }
  }
  if (best) return best;
  bd = 2.6;
  for (const z of ZONES) {
    const d = distXZ(youP.pos, z);
    if (d < bd) { bd = d; best = z; }
  }
  return best;
}
function menuSelectedFormat() {
  const b = document.querySelector("#formatRow .opt.selected");
  const v = b ? parseInt(b.dataset.value, 10) : 2;
  return [1, 2, 3].includes(v) ? v : 2;
}
function refreshNinjaHighlight() {
  ninjaRings.forEach((r, i) => {
    if (!G.ninja) { r.material.color.setHex(0x22d3ee); r.scale.setScalar(1); return; }
    if (i < G.ninja.i) { r.material.color.setHex(0x22c55e); r.scale.setScalar(1); }
    else if (i === G.ninja.i) { r.material.color.setHex(0x22d3ee); r.scale.setScalar(1.3); }
    else { r.material.color.setHex(0x64748b); r.scale.setScalar(1); }
  });
}
function stopNinja() {
  G.ninja = null;
  for (const r of ninjaRings) r.visible = false;
}
function startNinja() {
  if (G.mode !== "hub" || !youP) return;
  G.ninja = { i: 0, t: 45 };
  for (const r of ninjaRings) r.visible = true;
  refreshNinjaHighlight();
  Snd.init();
  Snd.whistle(1);
  say("🥷 Ninja Course: pasa por los 6 anillos antes de que acabe el tiempo");
}
function updateNinja(dt) {
  if (!G.ninja || !youP) return;
  G.ninja.t -= dt;
  if (G.ninja.t <= 0) {
    say("⏰ ¡Tiempo agotado! Vuelve al pad Ninja para reintentar");
    stopNinja();
    return;
  }
  const pt = NINJA_POINTS[G.ninja.i];
  if (Math.hypot(youP.pos.x - pt[0], youP.pos.z - pt[1]) < 1.5) {
    spawnConfetti(V3(pt[0], 1.2, pt[1]));
    Snd.horn();
    G.ninja.i++;
    if (G.ninja.i >= NINJA_POINTS.length) {
      const coins = 150 + Math.round(Math.max(0, G.ninja.t)) * 3;
      awardReward(coins, 40);
      say(`🥷 ¡Ninja completado! +${coins} 🪙`);
      stopNinja();
    } else {
      refreshNinjaHighlight();
      say(`🥷 ${G.ninja.i + 1}/${NINJA_POINTS.length} — sigue el anillo brillante`);
    }
  }
}
function enterZone(z) {
  if (!z) return;
  Snd.init();
  if (z.kind === "locker") { openLocker(); return; }
  if (z.kind === "ninja") { startNinja(); return; }
  if (z.kind === "wet") { startBeach(true); return; }
  if (z.kind === "training") { startTraining(z.variant || "target", z.label || z.name.toUpperCase()); return; }
  Snd.whistle(1);
  if (z.id === "main") {
    const mf = menuSelectedFormat();
    if (mf !== G.format) { G.format = mf; createPlayers(mf); applyOpponent(G.opponent); }
    G.playMode = "match";
    startMatch();
  } else if (z.id === "training") {
    startTraining("target", "TRAINING CENTER · TARGET PRACTICE");
  } else if (z.id === "kick") {
    G.format = 1;
    createPlayers(1);
    applyOpponent(G.opponent);
    G.playMode = "match";
    startMatch();
    announce("KICK CENTRAL", "Cage 1v1 — street rules! 🏀", 2000);
  } else if (z.id === "beach") {
    startBeach(false);
  } else if (z.id === "planet") {
    startTraining("darts", "SOCCER PLANET · DART GALLERY");
  }
}
function enterHub() {
  Snd.init();
  G.training = false;
  G.beach = false;
  G.wet = false;
  stopNinja();
  G.zoneT = 0;
  G.stationCooldown = 1.0;
  G.juggles = 0;
  targetGroup.visible = false;
  dartboard.visible = false;
  keeperMachine.visible = false;
  for (const ply of players) ply.mesh.grp.visible = true;
  kickoff(0);
  ball.owner = null;
  userControl = false;
  ball.pos.set(0, BALL_R, 0);
  ball.vel.set(0, 0, 0);
  if (youP) {
    youP.pos.set(0, 0, 26);
    youP.vel.set(0, 0, 0);
    youP.facing = -Math.PI / 2;
  }
  camYaw = -Math.PI / 2;
  camPitch = -0.38;
  manualLookT = 0;
  G.stamina = 100;
  G.mode = "hub";
  $("menu").classList.add("hidden");
  $("pauseMenu").classList.add("hidden");
  $("endMenu").classList.add("hidden");
  $("hud").classList.remove("hidden");
  if (isTouch) { $("touchControls").classList.remove("hidden"); tryFullscreen(); }
  snapCamera();
  updateCamButtons();
  say("Welcome to WAS Park! 🌍 Pick a zone");
}
function stepHub(dt) {
  if (G.lockerOpen) return;
  refreshInput();
  updateLook(dt);
  if (youP) updatePlayer(youP, dt);
  if (!ball.owner) stepBallFree(dt);
  updateUserTouch(dt);
  if (ball.ignoreT > 0) ball.ignoreT -= dt;
  updateNPCs(dt);
  updateNinja(dt);
  if (G.ninja) { G.zoneT = 0; return; }
  if (G.stationCooldown > 0) {
    G.stationCooldown -= dt;
    G.zoneT = 0;
    return;
  }
  const z = nearZone();
  if (z) {
    if (keys.has("KeyF")) { G.zoneT = 0; enterZone(z); return; }
    G.zoneT = (G.zoneT || 0) + dt;
    if (G.zoneT >= 0.7) { G.zoneT = 0; enterZone(z); }
  } else {
    G.zoneT = 0;
  }
}
function respawnBeachBall() {
  if (!youP) return;
  const dir = camDirVec();
  ball.owner = null; ball.ignore = null; ball.ignoreT = 0;
  userControl = false;
  ball.pos.set(youP.pos.x + dir.x * 1.2, 1.0, youP.pos.z + dir.z * 1.2);
  ball.vel.set(dir.x * 1.5, 4.2, dir.z * 1.5);
  ball.lastTouch = 0;
}
function startBeach(wet = false) {
  G.restartFn = () => startBeach(wet);
  Snd.init();
  G.beach = true;
  G.wet = wet;
  G.training = false;
  G.scores = [0, 0]; G.shots = [0, 0]; G.possTime = [0, 0];
  G.elapsed = 0; G.stamina = 100; G.lastMinute = -1; G.lastTrainSec = -1;
  G.celebrateTeam = -1; G.juggles = 0;
  G.beachT = 60;
  G.beachRespawnT = 0.6;
  targetGroup.visible = false;
  for (const ply of players) {
    ply.mesh.grp.visible = ply === youP;
    ply.pos.copy(ply.home);
    ply.vel.set(0, 0, 0);
    ply.facing = ply.dir > 0 ? 0 : Math.PI;
    ply.tackleCd = 0; ply.kickCd = 0; ply.lungeT = 0; ply.contest = 0; ply.protectT = 0;
  }
  ball.owner = null; ball.ignore = null; ball.ignoreT = 0;
  ball.pos.set(0, BALL_R, 0); ball.vel.set(0, 0, 0);
  G.mode = "playing";
  $("menu").classList.add("hidden");
  $("pauseMenu").classList.add("hidden");
  $("endMenu").classList.add("hidden");
  $("hud").classList.remove("hidden");
  if (isTouch) { $("touchControls").classList.remove("hidden"); tryFullscreen(); }
  if (youP) {
    youP.pos.set(-33, 0, 5);
    youP.vel.set(0, 0, 0);
  }
  camYaw = Math.PI;
  camPitch = -0.5;
  manualLookT = 0;
  if (youP) youP.facing = camYaw;
  respawnBeachBall();
  updateScoreboard();
  updateCamButtons();
  announce(wet ? "WET BALL 💧" : "BEACH KEEPY-UPPY", wet ? "Slippery ball — keep it up! 💧" : "How many touches in 60 seconds? 🏖️", 2200);
  Snd.whistle(1);
  setPossessionLabel();
}
function updateBeach(dt) {
  G.beachT -= dt;
  const secs = Math.max(0, Math.ceil(G.beachT));
  if (secs !== G.lastTrainSec) {
    G.lastTrainSec = secs;
    $("matchClock").textContent = secs + "s";
  }
  if (G.beachT <= 0) { endBeach(); return; }
  if (ball.pos.y <= BALL_R + 0.02 && ball.vel.length() < 1.2 && !ballNearYou(2.2)) {
    G.beachRespawnT -= dt;
    if (G.beachRespawnT <= 0) {
      respawnBeachBall();
      G.beachRespawnT = 0.6;
    }
  } else {
    G.beachRespawnT = 0.6;
  }
}
function endBeach() {
  const wasWet = G.wet;
  G.wet = false;
  G.mode = "ended";
  G.beach = false;
  targetGroup.visible = false;
  for (const ply of players) ply.mesh.grp.visible = true;
  Snd.whistle(3, true);
  Snd.cheer();
  const opp = OPPONENTS[G.opponent];
  $("endEyebrow").textContent = wasWet ? "Wet Ball 💧" : "Beachside keepy-uppy";
  $("endTitle").textContent = G.juggles >= 30 ? "Beach legend! 🏖️" : G.juggles >= 15 ? "Silky touch! ✨" : "Beach session complete";
  $("finalWAS").textContent = G.juggles;
  $("finalOPP").textContent = 0;
  const fb = $("finalOppBadge");
  fb.textContent = opp.short;
  fb.className = "final-badge opp " + opp.badge;
  $("statShots").textContent = G.juggles;
  $("statShotsLabel").textContent = "Juggles";
  $("statPossession").textContent = G.juggles + "";
  $("statPossessionLabel").textContent = "Score";
  $("statGoals").textContent = G.juggles;
  $("statGoalsLabel").textContent = "Total touches";
  awardReward(G.juggles * 4 + (wasWet ? 100 : 0), 20, true);
  $("endMenu").classList.remove("hidden");
  $("touchControls").classList.add("hidden");
  if (youP) spawnConfetti(V3(youP.pos.x, 3, youP.pos.z));
}

function respawnTrainingBall() {
  if (!youP) return;
  youP.pos.set(rand(6, 12), 0, rand(-4, 4));
  youP.vel.set(0, 0, 0);
  camYaw = Math.atan2(0 - youP.pos.z, FIELD_X - youP.pos.x);
  camPitch = -0.5;
  manualLookT = 0; bobPhase = 0;
  youP.facing = camYaw;
  ball.owner = null; ball.ignore = null; ball.ignoreT = 0;
  userControl = false;
  youP.contest = 0;
  youP.protectT = 1;
  ball.pos.set(youP.pos.x + Math.cos(camYaw) * 1.15, BALL_R, youP.pos.z + Math.sin(camYaw) * 1.15);
  ball.vel.set(Math.cos(camYaw) * 1.2, 0, Math.sin(camYaw) * 1.2);
  ball.lastTouch = 0;
  snapCamera();
  setPossessionLabel();
}

function startTraining(variant = "target", label = "") {
  Snd.init();
  G.training = true;
  G.trainingVariant = variant;
  G.beach = false;
  G.wet = false;
  G.scores = [0, 0]; G.shots = [0, 0]; G.possTime = [0, 0];
  G.elapsed = 0; G.stamina = 100; G.lastMinute = -1;
  G.celebrateTeam = -1; G.juggles = 0;
  G.trainT = G.duration;
  G.trainScore = 0; G.trainHits = 0; G.trainBullseyes = 0;
  G.trainRespawnT = 0; G.trainIdleT = 0; G.lastTrainSec = -1;
  G.keeperT = 1.1; G.keeperAlive = false; G.keeperShots = 0; G.keeperSaves = 0; G.dartScored = false;
  targetGroup.visible = variant === "target";
  dartboard.visible = variant === "darts";
  dartboard.material.map = (label && label.includes("PLANET")) ? dartTexPlanet : dartTexClassic;
  dartboard.material.needsUpdate = true;
  keeperMachine.visible = variant === "keeper";
  for (const ply of players) {
    ply.mesh.grp.visible = ply === youP;
    ply.pos.copy(ply.home);
    ply.vel.set(0, 0, 0);
    ply.facing = ply.dir > 0 ? 0 : Math.PI;
    ply.tackleCd = 0; ply.kickCd = 0; ply.lungeT = 0; ply.contest = 0; ply.protectT = 0;
  }
  ball.owner = null; ball.ignore = null; ball.ignoreT = 0;
  ball.pos.set(0, BALL_R, 0); ball.vel.set(0, 0, 0);
  G.mode = "playing";
  $("menu").classList.add("hidden");
  $("pauseMenu").classList.add("hidden");
  $("endMenu").classList.add("hidden");
  $("hud").classList.remove("hidden");
  if (isTouch) { $("touchControls").classList.remove("hidden"); tryFullscreen(); }
  if (variant === "keeper") {
    if (youP) { youP.pos.set(19, 0, 0); youP.vel.set(0, 0, 0); youP.facing = Math.PI; }
    camYaw = Math.PI;
    camPitch = -0.35;
    manualLookT = 0; bobPhase = 0;
    ball.pos.set(11.5, 1.25, 0);
    ball.vel.set(0, 0, 0);
    snapCamera();
  } else {
    respawnTrainingBall();
  }
  updateScoreboard();
  updateCamButtons();
  G.restartFn = () => startTraining(variant, label);
  const titles = { target: "TARGET PRACTICE", keeper: "ROBOKEEPER", darts: "SOCCER DART" };
  const subs = {
    target: "Hit the rings in the far goal! 🎯",
    keeper: "🧤 Stand in the goal and save the robot's shots!",
    darts: "🎯 Smash the bullseye — 50 pts!",
  };
  announce(label || titles[variant] || "TARGET PRACTICE", subs[variant] || subs.target, 2300);
  Snd.whistle(1);
  setPossessionLabel();
}
function updateTraining(dt) {
  G.trainT -= dt;
  const secs = Math.max(0, Math.ceil(G.trainT));
  if (secs !== G.lastTrainSec) {
    G.lastTrainSec = secs;
    $("matchClock").textContent = secs + "s";
  }
  if (G.trainT <= 0) { endTraining(); return; }
  const variant = G.trainingVariant || "target";
  if (variant === "keeper") { updateKeeper(dt); return; }
  if (G.trainRespawnT > 0) {
    G.trainRespawnT -= dt;
    if (G.trainRespawnT <= 0) { respawnTrainingBall(); G.dartScored = false; }
    return;
  }
  if (variant === "darts") { updateDarts(); return; }
  if (ball.pos.x > FIELD_X - 0.4 && Math.abs(ball.pos.z) < GOAL_HALF && ball.pos.y < GOAL_H) {
    let best = 1e9;
    for (const c of targetCenters) best = Math.min(best, ball.pos.distanceTo(c));
    if (best < 1.05) {
      const bullseye = best < 0.55;
      const pts = bullseye ? 3 : 1;
      G.trainScore += pts;
      G.trainHits++;
      if (bullseye) G.trainBullseyes++;
      G.scores[0] = G.trainScore;
      updateScoreboard();
      awardReward(pts * 10, bullseye ? 15 : 5);
      spawnConfetti(ball.pos.clone());
      Snd.horn();
      Snd.cheer();
      if (navigator.vibrate) { try { navigator.vibrate(50); } catch (e) { /* noop */ } }
      say(bullseye ? "BULLSEYE! 🎯🎯🎯" : "Target hit! 🎯 +1");
    }
    ball.vel.multiplyScalar(0.15);
    G.trainRespawnT = 1.1;
    setPossessionLabel();
    return;
  }
  if (Math.abs(ball.pos.x) > FIELD_X + 1 || Math.abs(ball.pos.z) > FIELD_Z + 1) {
    G.trainRespawnT = 0.9;
    return;
  }
  if (!ballNearYou(2.6) && ball.vel.length() < 0.6) {
    G.trainIdleT += dt;
    if (G.trainIdleT > 1.6) { G.trainRespawnT = 0.4; G.trainIdleT = 0; }
  } else {
    G.trainIdleT = 0;
  }
}
function updateDarts() {
  if (!G.dartScored && ball.pos.x > FIELD_X + 0.2 && Math.abs(ball.pos.z) < 3.4 && ball.pos.y < 3.4) {
    G.dartScored = true;
    const r = Math.hypot(ball.pos.y - 1.55, ball.pos.z);
    const pts = r < 0.34 ? 50 : r < 0.8 ? 25 : r < 1.3 ? 10 : r < 1.8 ? 5 : 2;
    G.trainScore += pts;
    G.trainHits++;
    if (pts === 50) G.trainBullseyes++;
    G.scores[0] = G.trainScore;
    updateScoreboard();
    awardReward(pts * 2, pts >= 25 ? 12 : 4);
    spawnConfetti(ball.pos.clone());
    Snd.horn();
    Snd.cheer();
    say(pts === 50 ? "🎯 BULLSEYE! 50 pts!" : `🎯 ${pts} pts!`);
    ball.vel.multiplyScalar(0.12);
    G.trainRespawnT = 1.1;
    setPossessionLabel();
    return;
  }
  if (Math.abs(ball.pos.x) > FIELD_X + 1.6 || Math.abs(ball.pos.z) > FIELD_Z + 1) {
    G.trainRespawnT = 0.7;
  }
}
function launchKeeperBall() {
  const from = V3(11.5, 1.25, 0);
  const target = V3(FIELD_X + 0.6, rand(0.45, 1.85), rand(-2.85, 2.85));
  const T = rand(0.95, 1.15);
  ball.owner = null; ball.ignore = null; ball.ignoreT = 0;
  userControl = false;
  ball.pos.copy(from);
  ball.vel.set((target.x - from.x) / T, ((target.y - from.y) + 12 * T * T) / T, (target.z - from.z) / T);
  G.keeperAlive = true;
  G.keeperShots++;
  Snd.kick(0.9);
}
function updateKeeper(dt) {
  if (G.trainRespawnT > 0) {
    G.trainRespawnT -= dt;
    if (G.trainRespawnT <= 0) {
      ball.pos.set(11.5, 1.25, 0);
      ball.vel.set(0, 0, 0);
      ball.owner = null;
      userControl = false;
      G.keeperAlive = false;
      G.keeperT = rand(0.7, 1.15);
    }
    return;
  }
  if (!G.keeperAlive) {
    G.keeperT -= dt;
    if (G.keeperT <= 0) launchKeeperBall();
    return;
  }
  if (ballNearYou(1.9) && ball.pos.x > 9) {
    G.trainScore += 3;
    G.trainHits++;
    G.keeperSaves = (G.keeperSaves || 0) + 1;
    G.scores[0] = G.trainScore;
    updateScoreboard();
    awardReward(30, 10);
    ball.vel.set(-Math.abs(ball.vel.x) * 0.35 - 2, rand(2.5, 4.5), ball.vel.z * 0.15 + rand(-2, 2));
    G.keeperAlive = false;
    G.trainRespawnT = 1.0;
    spawnConfetti(ball.pos.clone());
    Snd.horn();
    say("🧤 ¡PARADA! +3 pts");
    setPossessionLabel();
    return;
  }
  if (ball.pos.x > FIELD_X + 0.25 && Math.abs(ball.pos.z) < GOAL_HALF && ball.pos.y < GOAL_H) {
    G.keeperAlive = false;
    G.trainRespawnT = 1.1;
    Snd.horn();
    say("🤖 ¡El Robokeeper marca! Muévete antes…");
    setPossessionLabel();
    return;
  }
  if (ball.pos.x > FIELD_X + 1.2 || Math.abs(ball.pos.z) > FIELD_Z + 1 || (ball.pos.y <= BALL_R + 0.02 && ball.vel.length() < 0.9)) {
    G.keeperAlive = false;
    G.trainRespawnT = 0.8;
  }
}
function endTraining() {
  G.mode = "ended";
  G.training = false;
  G.beach = false;
  G.wet = false;
  targetGroup.visible = false;
  dartboard.visible = false;
  keeperMachine.visible = false;
  for (const ply of players) ply.mesh.grp.visible = true;
  Snd.whistle(3, true);
  Snd.cheer();
  const opp = OPPONENTS[G.opponent];
  const variant = G.trainingVariant || "target";
  $("endEyebrow").textContent = variant === "keeper" ? "Robokeeper" : variant === "darts" ? "Soccer Dart" : "Target practice";
  $("endTitle").textContent = variant === "keeper"
    ? ((G.keeperSaves || 0) >= 10 ? "Guardian legend! 🧤" : (G.keeperSaves || 0) >= 6 ? "Safe hands! 🧤" : "Robokeeper session complete")
    : G.trainScore >= 15 ? "Sniper! 🎯" : G.trainScore >= 8 ? "Sharp shooting! 🎯" : "Training complete";
  $("finalWAS").textContent = G.trainScore;
  $("finalOPP").textContent = 0;
  const fb = $("finalOppBadge");
  fb.textContent = opp.short;
  fb.className = "final-badge opp " + opp.badge;
  $("statShots").textContent = G.trainHits;
  $("statShotsLabel").textContent = variant === "keeper" ? "Saves" : variant === "darts" ? "Dart hits" : "Target hits";
  $("statPossession").textContent = G.trainScore + " pts";
  $("statPossessionLabel").textContent = "Points";
  $("statGoals").textContent = variant === "keeper" ? (G.keeperSaves || 0) : G.trainBullseyes;
  $("statGoalsLabel").textContent = variant === "keeper" ? "Shots saved" : "Bullseyes";
  awardReward(G.trainScore * 5 + G.trainHits * 5 + 30, 25, true);
  $("endMenu").classList.remove("hidden");
  $("touchControls").classList.add("hidden");
  if (youP) spawnConfetti(V3(youP.pos.x, 3, youP.pos.z));
}
function startMatch() {
  G.restartFn = () => startMatch();
  if (G.playMode && G.playMode !== "match") { startTraining(G.playMode); return; }
  G.training = false;
  G.beach = false;
  G.wet = false;
  targetGroup.visible = false;
  dartboard.visible = false;
  keeperMachine.visible = false;
  for (const ply of players) ply.mesh.grp.visible = true;
  G.juggles = 0;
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
  if (isTouch) { $("touchControls").classList.remove("hidden"); tryFullscreen(); }
  camLookSmooth.set(0, 0, 0);
  snapCamera();
  updateCamButtons();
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
  if (scoringTeam === 0) awardReward(50, 20);
  Snd.whistle(1);
  Snd.cheer();
  Snd.horn();
  if (navigator.vibrate) { try { navigator.vibrate([60, 40, 140]); } catch (e) { /* noop */ } }
  say(scoringTeam === 0 ? "WAS Park erupts! 🔥" : "They nick one… hit back! 💪");
  spawnConfetti(ball.pos.clone());
  setPossessionLabel();
}

function endMatch() {
  G.mode = "ended";
  G.training = false;
  G.beach = false;
  G.wet = false;
  targetGroup.visible = false;
  dartboard.visible = false;
  keeperMachine.visible = false;
  for (const ply of players) ply.mesh.grp.visible = true;
  $("statShotsLabel").textContent = "WAS shots";
  $("statPossessionLabel").textContent = "Possession";
  $("statGoalsLabel").textContent = "Your goals";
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
  awardReward((G.scores[0] > G.scores[1] ? 180 : G.scores[0] === G.scores[1] ? 80 : 30) + G.scores[0] * 25, G.scores[0] > G.scores[1] ? 60 : 25, true);
  $("endMenu").classList.remove("hidden");
  $("touchControls").classList.add("hidden");
  if (G.scores[0] > G.scores[1]) spawnConfetti(V3(0, 4, 0));
}

function togglePause() {
  if (G.lockerOpen) return;
  if (G.mode === "hub") { quitToMenu(); return; }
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
  G.training = false;
  G.beach = false;
  targetGroup.visible = false;
  for (const ply of players) ply.mesh.grp.visible = true;
  $("pauseMenu").classList.add("hidden");
  $("endMenu").classList.add("hidden");
  $("hud").classList.add("hidden");
  $("touchControls").classList.add("hidden");
  stopNinja();
  G.wet = false;
  dartboard.visible = false;
  keeperMachine.visible = false;
  $("menu").classList.remove("hidden");
  const mfQuit = menuSelectedFormat();
  if (mfQuit !== G.format) { G.format = mfQuit; createPlayers(mfQuit); applyOpponent(G.opponent); }
  kickoff(0);
  ball.owner = null;
  userControl = false;
  ball.pos.set(0, BALL_R, 0);
}

// ---------- Physics ----------
function stepBallFree(dt) {
  const p = ball.pos, v = ball.vel;
  p.addScaledVector(v, dt);
  v.y -= 24 * dt;
  if (p.y < BALL_R) {
    p.y = BALL_R;
    if (Math.abs(v.y) > 1.2) v.y = -v.y * ((G.wet && G.mode === "playing") ? 0.72 : 0.45);
    else v.y = 0;
  }
  const airDrag = Math.exp(-0.12 * dt);
  v.x *= airDrag; v.z *= airDrag;
  if (p.y <= BALL_R + 0.001) {
    const fr = Math.exp(-((G.wet && G.mode === "playing") ? 0.35 : 0.85) * dt);
    v.x *= fr; v.z *= fr;
    if (Math.hypot(v.x, v.z) < 0.06) { v.x = 0; v.z = 0; }
  }
  // side walls
  if (p.z > FIELD_Z - BALL_R) { p.z = FIELD_Z - BALL_R; if (v.z > 0) { v.z *= -0.6; wallSound(); } }
  if (p.z < -FIELD_Z + BALL_R) { p.z = -FIELD_Z + BALL_R; if (v.z < 0) { v.z *= -0.6; wallSound(); } }
  // end walls (outside goal mouth / in goal mode net)
  const inMouth = (G.training && G.trainingVariant === "darts") ? (Math.abs(p.z) < 3.4 && p.y < 3.4) : (Math.abs(p.z) < GOAL_HALF && p.y < GOAL_H);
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
  if (ball.owner || userControl || G.training || G.beach || G.mode !== "playing") return;
  let best = null, bd = 1e9;
  for (const ply of players) {
    if (ply === youP) continue; // the human traps the ball with real touches
    if (ply === ball.ignore && ball.ignoreT > 0) continue;
    const reach = ply.role === "GK" ? 1.3 : 1.0;
    const d = distXZ(ply.pos, ball.pos);
    if (d < reach && d < bd) { bd = d; best = ply; }
  }
  if (!best) return;
  if (ball.pos.y > 1.8) return;
  // don't let a CPU mate steal a pass that is rolling to the human
  if (best.team === 0 && youP) {
    const yourD = distXZ(youP.pos, ball.pos);
    if (yourD < bd - 0.8) {
      const toYou = tmpV.set(youP.pos.x - ball.pos.x, 0, youP.pos.z - ball.pos.z).normalize();
      if (ball.vel.x * toYou.x + ball.vel.z * toYou.z > 0) return;
    }
  }
  const speed = ball.vel.length();
  if (speed > 16) {
    // block / parry a hot ball instead of catching it
    const nx = (ball.pos.x - best.pos.x) / (bd || 1);
    const nz = (ball.pos.z - best.pos.z) / (bd || 1);
    const vn = ball.vel.x * nx + ball.vel.z * nz;
    if (vn < 0) {
      const restitution = best.role === "GK" ? 1.15 : 1.6;
      ball.vel.x -= restitution * vn * nx;
      ball.vel.z -= restitution * vn * nz;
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
  if (G.mode !== "playing" || G.training || G.beach) return;
  // CPU pressure can poke the ball away from the human after sustained contact
  if (userControl && youP) {
    if (youP.protectT > 0) { youP.contest = 0; return; }
    let thief = null, td = 1e9;
    for (const ply of players) {
      if (ply.team !== 1 || ply.role === "GK") continue;
      const d = distXZ(ply.pos, youP.pos);
      if (d < td) { td = d; thief = ply; }
    }
    if (thief && td < 1.35) {
      youP.contest += dt * DIFFS[G.difficulty].stealRate;
      if (youP.contest >= 1) {
        const dx = ball.pos.x - thief.pos.x, dz = ball.pos.z - thief.pos.z;
        const dl = Math.hypot(dx, dz) || 1;
        userControl = false;
        ball.vel.set((dx / dl) * 5, 1.6, (dz / dl) * 5);
        ball.lastTouch = 1;
        ball.ignore = youP; ball.ignoreT = 0.4;
        youP.contest = 0;
        youP.protectT = 0.7;
        triggerKick(0.5);
        Snd.kick(0.5);
        say("Dispossessed! Careful… 😬");
      }
    } else {
      youP.contest = Math.max(0, youP.contest - dt * 1.6);
    }
    return;
  }
  if (!ball.owner) return;
  const carrier = ball.owner;
  if (carrier.protectT > 0) { carrier.contest = 0; return; }
  let thief = null, td = 1e9;
  for (const ply of players) {
    if (ply.team === carrier.team || ply === youP) continue;
    const d = distXZ(ply.pos, carrier.pos);
    if (d < td) { td = d; thief = ply; }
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
        const pushOther = (a === youP || b === youP) ? push * 2 : push;
        if (a !== youP) { a.pos.x -= nx * pushOther; a.pos.z -= nz * pushOther; }
        if (b !== youP) { b.pos.x += nx * pushOther; b.pos.z += nz * pushOther; }
      }
    }
  }
}

function userDesiredVelocity(dt) {
  let speed = 6.4;
  const moving = inputVec.lengthSq() > 0.01;
  if (sprintWanted() && moving && G.stamina > 1) {
    speed = 9.6;
    G.stamina = Math.max(0, G.stamina - 24 * dt);
  } else {
    G.stamina = Math.min(100, G.stamina + 16 * dt);
  }
  if (G.charging) speed *= 0.45;
  else if (userControl) speed *= 0.96;
  const len = inputVec.length();
  if (len < 0.01) return V3();
  const scale = speed * clamp(len, 0, 1);
  return V3((inputVec.x / len) * scale, 0, (inputVec.z / len) * scale);
}
function updatePlayer(p, dt) {
  let desired;
  if (p === youP && (G.mode === "playing" || G.mode === "hub")) desired = userDesiredVelocity(dt);
  else desired = (G.training || G.beach) ? V3() : aiDesired(p);

  if (p.lungeT > 0) {
    const lungeSpeed = p === youP ? 13 : 15.5;
    desired = V3(p.lungeDir.x * lungeSpeed, 0, p.lungeDir.z * lungeSpeed);
    p.lungeT -= dt;
  }
  const k = Math.min(1, dt * 9);
  p.vel.lerp(desired, k);
  if (G.mode === "goal") p.vel.multiplyScalar(Math.max(0, 1 - dt * 4));
  p.pos.addScaledVector(p.vel, dt);
  const boundX = (G.mode === "hub" && p === youP) ? 46 : FIELD_X - 0.8;
  const boundZ = (G.mode === "hub" && p === youP) ? 30 : FIELD_Z - 0.8;
  p.pos.x = clamp(p.pos.x, -boundX, boundX);
  p.pos.z = clamp(p.pos.z, -boundZ, boundZ);

  const spd = Math.hypot(p.vel.x, p.vel.z);
  let targetFacing = p.facing;
  if (spd > 0.8) targetFacing = Math.atan2(p.vel.z, p.vel.x);
  else if (p === youP) targetFacing = G.camMode === "broadcast" ? p.facing : camYaw;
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

function updateUserTouch(dt) {
  if (!youP || (G.mode !== "playing" && G.mode !== "hub")) return;
  if (userTouchCd > 0) userTouchCd -= dt;
  if (pokeCd > 0) pokeCd -= dt;
  const sprinting = sprintWanted() && inputVec.lengthSq() > 0.05 && G.stamina > 1;
  const speedYou = Math.hypot(youP.vel.x, youP.vel.z);

  if (ball.owner) {
    if (ball.owner.team === 1) {
      userControl = false;
      // shoulder-to-shoulder poke: run into the carrier / ball to knock it loose
      if (pokeCd <= 0 && distXZ(youP.pos, ball.pos) < 1.5) {
        pokeCd = 0.55;
        const toBall = V3(ball.pos.x - youP.pos.x, 0, ball.pos.z - youP.pos.z).normalize();
        const face = G.camMode === "broadcast" ? facingVec(youP) : camDirVec();
        const front = face.dot(toBall);
        const chance = 0.36 + (front > 0.45 ? 0.3 : 0) + (sprinting ? 0.12 : 0);
        if (Math.random() < chance) {
          const owner = ball.owner;
          ball.owner = null;
          ball.ignore = owner; ball.ignoreT = 0.35;
          ball.vel.set(toBall.x * 6.5 + youP.vel.x * 0.3, 1.5, toBall.z * 6.5 + youP.vel.z * 0.3);
          ball.lastTouch = 0;
          triggerKick(0.7);
          Snd.kick(0.6);
          say("Poked it away! ⚽");
        }
      }
    } else {
      userControl = false;
    }
    return;
  }

  const d = distXZ(youP.pos, ball.pos);
  const toBall = V3(ball.pos.x - youP.pos.x, 0, ball.pos.z - youP.pos.z);
  const toLen = toBall.length() || 1;
  toBall.multiplyScalar(1 / toLen);
  const moveDir = speedYou > 0.7
    ? V3(youP.vel.x / speedYou, 0, youP.vel.z / speedYou)
    : (G.camMode === "broadcast" ? facingVec(youP) : camDirVec());
  const frontDot = moveDir.dot(toBall);
  const inFront = frontDot > -0.25 || d < 1.0;

  if (!userControl) {
    const trapSpeed = sprinting ? 8.5 : 6.4;
    if (d < 1.55 && ball.pos.y < 1.45 && inFront && ball.vel.length() < trapSpeed
      && !(ball.ignore === youP && ball.ignoreT > 0)) {
      userControl = true;
      youP.protectT = Math.max(youP.protectT, 0.65);
      youP.contest = 0;
    }
  } else if (d > 2.4 || ball.pos.y > 2.2) {
    userControl = false;
  }

  // physical body touch: knock the ball ahead when you run into it
  if (d < PLAYER_R + BALL_R + 0.05 && ball.pos.y < 1.55) {
    ball.pos.x = youP.pos.x + toBall.x * (PLAYER_R + BALL_R);
    ball.pos.z = youP.pos.z + toBall.z * (PLAYER_R + BALL_R);
    if (userTouchCd <= 0) {
      const rel = (youP.vel.x - ball.vel.x) * toBall.x + (youP.vel.z - ball.vel.z) * toBall.z;
      if (rel > 0.6) {
        ball.vel.set(
          youP.vel.x * 1.12 + toBall.x * (1.8 + speedYou * 0.4),
          Math.max(ball.vel.y, sprinting ? 1.4 : 0.5),
          youP.vel.z * 1.12 + toBall.z * (1.8 + speedYou * 0.4)
        );
        ball.lastTouch = 0;
        userTouchCd = 0.18;
        triggerKick(0.45);
        Snd.kick(0.22 + speedYou * 0.03);
      }
    }
  }

  // soft dribble control: keep the ball glued-ish just in front of your run
  if (userControl) {
    const dirVec = speedYou > 0.7
      ? V3(youP.vel.x / speedYou, 0, youP.vel.z / speedYou)
      : (G.camMode === "broadcast" ? facingVec(youP) : camDirVec());
    const ahead = sprinting ? 1.3 : 0.92;
    const tx = youP.pos.x + dirVec.x * ahead;
    const tz = youP.pos.z + dirVec.z * ahead;
    ball.vel.x += (tx - ball.pos.x) * dt * 7;
    ball.vel.z += (tz - ball.pos.z) * dt * 7;
    const hs = Math.hypot(ball.vel.x, ball.vel.z);
    const cap = sprinting ? 10 : 7.2;
    if (hs > cap) { ball.vel.x *= cap / hs; ball.vel.z *= cap / hs; }
    if (ball.pos.y > BALL_R) {
      ball.vel.y -= dt * 10;
      if (ball.vel.y < 0) ball.vel.y *= Math.max(0, 1 - dt * 8);
    }
  }
}

function updateMatchNow() {
  const cross = $("crosshair");
  const playing = G.mode === "playing" || G.mode === "goal" || G.mode === "hub";
  if (cross) cross.classList.toggle("hidden", !(playing && G.camMode === "fp"));

  const arrow = $("ballArrow");
  if (arrow) {
    if (!playing || !youP || G.camMode === "broadcast") {
      arrow.classList.add("hidden");
    } else {
      const d = distXZ(youP.pos, ball.pos);
      let rel = Math.atan2(ball.pos.z - youP.pos.z, ball.pos.x - youP.pos.x) - camYaw;
      rel = ((rel + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      if (d > 3 && Math.abs(rel) > 0.45) {
        arrow.classList.remove("hidden");
        const icon = $("ballArrowIcon");
        if (icon) icon.style.transform = `rotate(${(rel * 180 / Math.PI - 90).toFixed(0)}deg)`;
        const distEl = $("ballDist");
        const txt = `${Math.round(d)}m`;
        if (distEl && distEl.textContent !== txt) distEl.textContent = txt;
      } else {
        arrow.classList.add("hidden");
      }
    }
  }

  let prompt = "";
  if (G.mode === "hub") {
    if (G.ninja) {
      prompt = `🥷 Ninja ${G.ninja.i + 1}/${NINJA_POINTS.length} · ${Math.max(0, Math.ceil(G.ninja.t))}s — sigue el anillo`;
    } else {
      const z = nearZone();
      const icon = !z ? "🌍" : z.kind === "locker" ? "👕" : z.kind === "ninja" ? "🥷" : z.kind === "wet" ? "💧" : z.kind === "training" ? "🎯" : "🏟️";
      prompt = z ? `${icon} ${z.name} — ${isTouch ? "quédate en el círculo…" : "pulsa F o entra en el círculo"}` : "🌍 WAS Park — elige una zona";
    }
  } else if (G.mode === "playing" && youP) {
    if (G.charging) prompt = "Release SPACE to shoot! 🎯";
    else if (userControl) prompt = "⚽ SPACE shoot · K pass";
    else if (ball.owner && ball.owner.team === 1 && distXZ(youP.pos, ball.owner.pos) < 5) prompt = "🛡️ K tackle — win it back!";
    else if (!ball.owner && ball.pos.y > 0.85 && youP && distXZ(youP.pos, ball.pos) < 3.2) prompt = "🎪 K — juggle it!";
    else if (!ball.owner) prompt = "🏃 Chase the ball";
    else if (ball.owner.team === 0) prompt = "📣 Your mate has it — get open!";
    else prompt = "🎥 WAS Park is watching…";
  }
  if (prompt !== G.lastPrompt) {
    G.lastPrompt = prompt;
    const el = $("prompt");
    if (el) {
      el.textContent = prompt;
      el.classList.toggle("hidden", !prompt);
    }
  }
}

function stepGame(dt) {
  refreshInput();
  updateLook(dt);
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
    if (userControl) G.possTime[0] += dt;
    stepBallFree(dt);
    checkPickups();
  }
  if (ball.ignoreT > 0) ball.ignoreT -= dt;
  updateUserTouch(dt);
  contestSteals(dt);

  // shot charging
  if (G.charging) {
    G.charge = clamp(G.charge + dt / 0.85, 0, 1);
    $("shotBar").style.width = (G.charge * 100).toFixed(0) + "%";
  }

  // goal / training?
  if (G.mode === "playing") {
    if (G.beach) updateBeach(dt);
    else if (G.training) updateTraining(dt);
    else if (ball.pos.x > FIELD_X + 0.1 && Math.abs(ball.pos.z) < GOAL_HALF && ball.pos.y < GOAL_H) onGoal(0);
    else if (ball.pos.x < -FIELD_X - 0.1 && Math.abs(ball.pos.z) < GOAL_HALF && ball.pos.y < GOAL_H) onGoal(1);
    else if (G.elapsed >= G.duration) endMatch();
  }

  setPossessionLabel();
  updateMatchNow();
  $("staminaBar").style.width = G.stamina.toFixed(0) + "%";
}

// ---------- Radar ----------
const radarCtx = $("radar").getContext("2d");
function drawRadar() {
  const c = radarCtx, W = 180, H = 118;
  c.clearRect(0, 0, W, H);
  const mx = (x) => clamp(8 + ((x + FIELD_X) / (FIELD_X * 2)) * (W - 16), 8, W - 8);
  const mz = (z) => clamp(8 + ((z + FIELD_Z) / (FIELD_Z * 2)) * (H - 16), 8, H - 8);
  c.strokeStyle = "rgba(255,255,255,0.35)"; c.lineWidth = 1.5;
  c.strokeRect(8, 8, W - 16, H - 16);
  c.beginPath(); c.moveTo(W / 2, 8); c.lineTo(W / 2, H - 8); c.stroke();
  c.beginPath(); c.arc(W / 2, H / 2, 14, 0, Math.PI * 2); c.stroke();
  for (const p of players) {
    c.fillStyle = p.team === 0 ? "#22c55e" : "#f43f5e";
    c.beginPath(); c.arc(mx(p.pos.x), mz(p.pos.z), p === youP ? 4.5 : 3.2, 0, Math.PI * 2); c.fill();
    if (p === youP) {
      c.strokeStyle = "#f5c518"; c.lineWidth = 1.6;
      c.beginPath(); c.arc(mx(p.pos.x), mz(p.pos.z), 6.5, 0, Math.PI * 2); c.stroke();
    }
  }
  c.fillStyle = "#ffffff";
  c.beginPath(); c.arc(mx(ball.pos.x), mz(ball.pos.z), 3, 0, Math.PI * 2); c.fill();
}

// ---------- Camera (VR first-person / chase / TV broadcast) ----------
let shake = 0;
function setFov(target, dt) {
  const nf = camera.fov + (target - camera.fov) * Math.min(1, dt * 5);
  if (Math.abs(nf - camera.fov) > 0.01) {
    camera.fov = nf;
    camera.updateProjectionMatrix();
  }
}
function snapCamera() {
  if (renderer.xr.isPresenting) return;
  if (!youP) { camPosSmooth.copy(camera.position); return; }
  if (G.camMode === "fp") {
    const dir = camDirVec();
    camera.position.set(youP.pos.x + dir.x * 0.25, 1.62, youP.pos.z + dir.z * 0.25);
    camera.rotation.set(camPitch, -camYaw - Math.PI / 2, 0);
    camera.fov = camera.aspect < 1 ? 80 : 68;
  } else if (G.camMode === "chase") {
    const dir = camDirVec();
    camera.position.set(youP.pos.x - dir.x * 7.4, 3.25, youP.pos.z - dir.z * 7.4);
    const look = V3(youP.pos.x + dir.x * 4.6, 1.25, youP.pos.z + dir.z * 4.6);
    camera.lookAt(look);
    camLookSmooth.copy(look);
    camera.fov = camera.aspect < 1 ? 68 : 60;
  } else {
    camera.position.set(clamp(ball.pos.x * 0.55, -15, 15), 25, 35);
    const look = V3(ball.pos.x * 0.7, 0, ball.pos.z * 0.3);
    camera.lookAt(look);
    camLookSmooth.copy(look);
    camera.fov = camera.aspect < 1 ? 60 : 52;
  }
  camera.updateProjectionMatrix();
  camPosSmooth.copy(camera.position);
}
function updateCamera(dt, t) {
  if (G.mode === "menu") {
    if (youP) youP.mesh.grp.visible = true;
    setFov(55, dt);
    const a = t * 0.07;
    camera.position.set(Math.sin(a) * 38, 20, Math.cos(a) * 38);
    camera.lookAt(0, 0, 0);
    camPosSmooth.copy(camera.position);
    camLookSmooth.set(0, 0, 0);
    return;
  }
  if (!youP) return;
  if (renderer.xr.isPresenting) {
    youP.mesh.grp.visible = false;
    rig.position.set(youP.pos.x, 0, youP.pos.z);
    rig.rotation.set(0, -camYaw - Math.PI / 2, 0);
    return;
  }
  youP.mesh.grp.visible = G.camMode !== "fp";

  if (G.camMode === "fp") {
    setFov(camera.aspect < 1 ? 80 : 68, dt);
    const spd = Math.hypot(youP.vel.x, youP.vel.z);
    const bob = spd > 0.5 ? Math.abs(Math.sin(bobPhase)) * 0.07 : Math.sin(t * 2) * 0.015;
    const celebrate = (G.mode === "goal" && G.celebrateTeam === 0) ? Math.abs(Math.sin(t * 8)) * 0.3 : 0;
    const dir = camDirVec();
    tmpV.set(youP.pos.x + dir.x * 0.25, 1.62 + bob + celebrate, youP.pos.z + dir.z * 0.25);
    if (camera.position.distanceTo(tmpV) > 14) camera.position.copy(tmpV);
    else camera.position.lerp(tmpV, 1 - Math.exp(-30 * dt));
    camera.rotation.set(camPitch + (celebrate > 0 ? 0.06 : 0), -camYaw - Math.PI / 2, 0);
    camPosSmooth.copy(camera.position);
    camLookSmooth.copy(youP.pos);
    return;
  }

  if (G.camMode === "chase") {
    setFov(camera.aspect < 1 ? 68 : 60, dt);
    const dir = camDirVec();
    tmpV.set(youP.pos.x - dir.x * 7.4, 3.25, youP.pos.z - dir.z * 7.4);
    if (camPosSmooth.distanceTo(tmpV) > 18) camPosSmooth.copy(tmpV);
    camPosSmooth.lerp(tmpV, 1 - Math.exp(-6 * dt));
    camera.position.copy(camPosSmooth);
    tmpV2.set(youP.pos.x + dir.x * 4.6, 1.25, youP.pos.z + dir.z * 4.6);
    if (distXZ(youP.pos, ball.pos) < 20) tmpV2.lerp(ball.pos, 0.22);
    camLookSmooth.lerp(tmpV2, 1 - Math.exp(-8 * dt));
    camera.lookAt(camLookSmooth);
    return;
  }

  // TV broadcast
  setFov(camera.aspect < 1 ? 60 : 52, dt);
  const tx = clamp(ball.pos.x * 0.55, -15, 15);
  const tz = clamp(ball.pos.z * 0.3, -8, 8);
  tmpV.set(tx * 0.8, 25, 35);
  if (camPosSmooth.distanceTo(tmpV) > 20) camPosSmooth.copy(tmpV);
  camPosSmooth.lerp(tmpV, 1 - Math.exp(-2.6 * dt));
  camera.position.copy(camPosSmooth);
  tmpV2.set(tx, 0, tz);
  camLookSmooth.lerp(tmpV2, 1 - Math.exp(-3.5 * dt));
  if (G.mode === "goal") {
    shake = Math.max(0, shake - dt * 1.4);
    camera.position.x += rand(-1, 1) * shake * 0.25;
    camera.position.y += rand(-1, 1) * shake * 0.2;
  } else shake = 0.6;
  camera.lookAt(camLookSmooth);
}

// ---------- Adaptive performance (slow-PC friendly) ----------
function markMaterialsDirty() {
  scene.traverse((o) => {
    if (o.isMesh && o.material) {
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((mm) => { mm.needsUpdate = true; });
    }
  });
}
function setShadowRes(size) {
  if (size === 0) {
    if (sun.castShadow) { sun.castShadow = false; markMaterialsDirty(); }
    return;
  }
  const wasOff = !sun.castShadow;
  sun.castShadow = true;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    markMaterialsDirty();
  } else if (wasOff) {
    markMaterialsDirty();
  }
}
const PERF_NAMES = ["Smooth", "Balanced", "High"];
function applyPerfLevel(level) {
  G.perfLevel = clamp(level, 0, 2);
  const dpr = window.devicePixelRatio || 1;
  if (G.perfLevel === 2) {
    renderer.setPixelRatio(Math.min(dpr, 2));
    setShadowRes(isTouch ? 1024 : 2048);
  } else if (G.perfLevel === 1) {
    renderer.setPixelRatio(Math.min(dpr, 1.5));
    setShadowRes(1024);
  } else {
    renderer.setPixelRatio(1);
    setShadowRes(0);
  }
  for (const m of decorShadowMeshes) m.castShadow = G.perfLevel > 0;
  confGeo.setDrawRange(0, G.perfLevel === 0 ? 120 : CONF_N);
  const el = $("fpsMeter");
  if (el) el.textContent = `${Math.round(fpsShown)} FPS · ${PERF_NAMES[G.perfLevel]}`;
}
function perfFrame(dt) {
  G._fpsT = (G._fpsT || 0) + dt;
  G._fpsN = (G._fpsN || 0) + 1;
  if (G._fpsT < 1) return;
  const fps = G._fpsN / G._fpsT;
  fpsShown = fps;
  G._fpsT = 0; G._fpsN = 0;
  const el = $("fpsMeter");
  if (el) el.textContent = `${Math.round(fps)} FPS · ${PERF_NAMES[G.perfLevel]}`;
  if (G.perf !== "auto") return;
  if (fps < 38 && G.perfLevel > 0) {
    applyPerfLevel(G.perfLevel - 1);
    perfGoodStreak = 0;
  } else if (fps > 57) {
    perfGoodStreak++;
    if (perfGoodStreak >= 2 && G.perfLevel < initialPerfLevel) {
      applyPerfLevel(G.perfLevel + 1);
      perfGoodStreak = 0;
    }
  } else {
    perfGoodStreak = 0;
  }
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  perfFrame(dt);

  if (G.mode === "hub") {
    stepHub(dt);
    drawRadar();
  } else if (G.mode === "playing") {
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
  updateFPLegs(dt);
  for (const n of npcs) n.mesh.grp.visible = (G.mode === "hub" || G.mode === "menu");
  if (G.mode === "menu") updateNPCs(dt);
  for (const o of planetOrnaments) o.rotation.y += dt * 1.5;
  if (G.mode === "hub" || G.mode === "menu") {
    for (const sp of stationPads) { const sc = 1 + Math.sin(t * 3) * 0.07; sp.scale.set(sc, sc, sc); }
    if (G.ninja && ninjaRings[G.ninja.i]) ninjaRings[G.ninja.i].scale.setScalar(1.3 + Math.sin(t * 8) * 0.12);
  }
  for (const cl of clouds) {
    cl.grp.position.x += cl.speed * dt;
    if (cl.grp.position.x > 115) cl.grp.position.x = -115;
  }
  if (G.perfLevel > 0) crowdTex.offset.x = (t * 0.008) % 1;
  updateMatchNow();
  updateCamera(dt, t);

  // markers
  if (youP && G.camMode !== "fp" && (G.mode === "playing" || G.mode === "goal")) {
    marker.visible = true;
    marker.position.set(youP.pos.x, 0, youP.pos.z);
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
      const rawVal = btn.dataset.value;
      const numVal = parseInt(rawVal, 10);
      cb(Number.isNaN(numVal) ? rawVal : numVal);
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
// ---------- Locker UI (skins shop + packs, WASPackOpener style) ----------
const LOCKER_TYPES = [
  { key: "jersey", title: "👕 Jerseys" },
  { key: "ball", title: "⚽ Ball skins" },
  { key: "boots", title: "👟 Boots" },
  { key: "socks", title: "🧦 Socks" },
  { key: "hair", title: "💇 Hair" },
  { key: "hat", title: "🧢 Hats" },
  { key: "glasses", title: "🕶️ Glasses" },
];
const PACK_DEFS = [
  { id: "ruby", name: "RUBY PACK", cost: 300, maxTier: 1, color: "#e11d48", desc: "Common + Rare" },
  { id: "gold", name: "GOLD PACK", cost: 600, maxTier: 2, color: "#f5b301", desc: "Hasta Epic" },
  { id: "aurora", name: "AURORA PACK", cost: 1200, maxTier: 4, color: "#47ffdf", desc: "Hasta Icon" },
];
let packOpening = false;
function setPackResult(txt) {
  const el = $("packResult");
  if (el) el.textContent = txt;
}
function renderPacks() {
  const row = $("packRow");
  if (!row) return;
  row.innerHTML = PACK_DEFS.map((pk) => `<button class="pack-btn" style="--pack-color:${pk.color}" data-pack="${pk.id}"><b>${pk.name}</b><span>${pk.desc} · ${pk.cost} 🪙</span></button>`).join("");
  row.querySelectorAll("[data-pack]").forEach((b) => b.addEventListener("click", () => openPack(b.dataset.pack)));
}
function renderLocker() {
  updateProfileUI();
  renderPacks();
  const wrap = $("lockerSections");
  if (!wrap) return;
  wrap.innerHTML = LOCKER_TYPES.map((sec) => {
    const cards = SKIN_CATALOG[sec.key].map((item) => {
      const owned = hasItem(sec.key, item.id);
      const equipped = profile.equipped[sec.key] === item.id;
      const lockedLevel = item.level && playerLevel() < item.level;
      const meta = equipped ? "Equipped ✓" : owned ? "Equip" : lockedLevel ? `LV ${item.level}` : item.packOnly ? "Pack only" : typeof item.cost === "number" && item.cost > 0 ? `${item.cost} 🪙` : "Free";
      const preview = sec.key === "jersey"
        ? `<img src="${jerseyCanvas(item).toDataURL()}" alt="">`
        : sec.key === "ball"
          ? `<img src="${ballCanvas(item).toDataURL()}" alt="">`
          : `<span class="swatch" style="background:${item.color}"></span>`;
      return `<button class="gear-item ${equipped ? "equipped" : ""} ${owned ? "" : "locked"}" data-type="${sec.key}" data-id="${item.id}">${preview}<span class="gear-name">${item.name}</span><span class="gear-meta tier-${item.tier || 0}">${SKIN_TIER_NAMES[item.tier || 0]} · ${meta}</span></button>`;
    }).join("");
    return `<h3 class="locker-section-title">${sec.title}</h3><div class="locker-grid">${cards}</div>`;
  }).join("");
  wrap.querySelectorAll(".gear-item").forEach((btn) => btn.addEventListener("click", () => clickGear(btn.dataset.type, btn.dataset.id)));
}
function clickGear(type, id) {
  Snd.init();
  const item = catalogItem(type, id);
  if (hasItem(type, id)) {
    profile.equipped[type] = id;
    applyCosmetics();
    setPackResult(`👕 ${item.name} equipado`);
    Snd.horn();
    return;
  }
  if (item.level && playerLevel() < item.level) {
    setPackResult(`🔒 ${item.name} se desbloquea en el nivel ${item.level} (ahora LV ${playerLevel()})`);
    return;
  }
  if (item.packOnly || typeof item.cost !== "number") {
    setPackResult(`🎁 ${item.name} solo sale en packs — prueba el AURORA PACK`);
    return;
  }
  if ((profile.coins || 0) < item.cost) {
    setPackResult(`🪙 Te faltan monedas para ${item.name} (${item.cost} 🪙). Marca goles, entrena y completa el Ninja Course.`);
    return;
  }
  profile.coins -= item.cost;
  grantItem(type, id);
  profile.equipped[type] = id;
  applyCosmetics();
  setPackResult(`✅ ${item.name} comprado y equipado`);
  Snd.horn();
}
function openPack(packId) {
  if (packOpening) return;
  const pack = PACK_DEFS.find((pk) => pk.id === packId);
  if (!pack) return;
  Snd.init();
  if ((profile.coins || 0) < pack.cost) {
    setPackResult(`🪙 Necesitas ${pack.cost} 🪙 para el ${pack.name}. Gana monedas jugando.`);
    return;
  }
  profile.coins -= pack.cost;
  saveProfile();
  updateProfileUI();
  packOpening = true;
  setPackResult(`🎁 Abriendo ${pack.name}…`);
  Snd.horn();
  setTimeout(() => {
    packOpening = false;
    const pool = [];
    for (const type of Object.keys(SKIN_CATALOG)) {
      for (const item of SKIN_CATALOG[type]) {
        if ((item.tier || 0) <= pack.maxTier) pool.push({ type, item });
      }
    }
    const fresh = pool.filter((e) => !hasItem(e.type, e.item.id));
    const bag = fresh.length ? fresh : pool;
    const weight = (e) => (e.item.packOnly ? 0.02 : [1, 0.55, 0.28, 0.12, 0.05][e.item.tier || 0]);
    let roll = Math.random() * bag.reduce((a, e) => a + weight(e), 0);
    let pick = bag[bag.length - 1];
    for (const e of bag) { roll -= weight(e); if (roll <= 0) { pick = e; break; } }
    const isNew = grantItem(pick.type, pick.item.id);
    let extra = "";
    if (!isNew) {
      const refund = pack.id === "ruby" ? 100 : pack.id === "gold" ? 200 : 400;
      profile.coins += refund;
      saveProfile();
      extra = ` Duplicada: +${refund} 🪙`;
    }
    applyCosmetics();
    const typeName = { jersey: "Jersey", ball: "Balón", boots: "Botas", socks: "Calcetines", hair: "Pelo", hat: "Gorra", glasses: "Gafas" }[pick.type] || pick.type;
    setPackResult(`${isNew ? "🎉 ¡Nuevo!" : "🎁"} ${typeName} · ${pick.item.name} (${SKIN_TIER_NAMES[pick.item.tier || 0]})${extra}. Pulsa el objeto en el Locker para equiparlo.`);
    Snd.cheer();
    updateProfileUI();
  }, 650);
}
function openLocker() {
  Snd.init();
  G.lockerOpen = true;
  renderLocker();
  $("lockerMenu").classList.remove("hidden");
  const c = $("lockerClose");
  if (c) c.blur();
}
function closeLocker() {
  const m = $("lockerMenu");
  if (m) m.classList.add("hidden");
  G.lockerOpen = false;
  G.stationCooldown = Math.max(G.stationCooldown || 0, 1.5);
  updateProfileUI();
}
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && G.lockerOpen) { e.stopPropagation(); e.preventDefault(); closeLocker(); }
}, true);

setupRow("modeRow", (v) => { G.playMode = v; });
setupRow("durationRow", (v) => { G.duration = v; });
setupRow("perfRow", (v) => {
  G.perf = v;
  if (v === "high") applyPerfLevel(2);
  else if (v === "low") applyPerfLevel(0);
  else applyPerfLevel(initialPerfLevel);
});
setupRow("difficultyRow", (v) => { G.difficulty = v; });
setupRow("formatRow", (v) => {
  G.format = v;
  createPlayers(v);
  applyOpponent(G.opponent);
  kickoff(0);
  ball.owner = null;
  userControl = false;
  ball.pos.set(0, BALL_R, 0);
  ball.vel.set(0, 0, 0);
});
setupRow("opponentRow", (v) => { applyOpponent(v); });

$("startBtn").addEventListener("click", (e) => { startMatch(); e.currentTarget.blur(); });
$("exploreBtn").addEventListener("click", (e) => { enterHub(); e.currentTarget.blur(); });
$("hubBtn").addEventListener("click", () => enterHub());
$("lockerBtn").addEventListener("click", (e) => { openLocker(); e.currentTarget.blur(); });
$("lockerPauseBtn").addEventListener("click", () => openLocker());
$("lockerEndBtn").addEventListener("click", () => openLocker());
$("lockerClose").addEventListener("click", () => closeLocker());
$("againBtn").addEventListener("click", (e) => { if (G.restartFn) G.restartFn(); else startMatch(); e.currentTarget.blur(); });
$("menuBtn").addEventListener("click", () => quitToMenu());
$("resumeBtn").addEventListener("click", () => togglePause());
$("restartBtn").addEventListener("click", () => { if (G.restartFn) G.restartFn(); else startMatch(); });
$("quitBtn").addEventListener("click", () => quitToMenu());
$("pauseBtn").addEventListener("click", () => togglePause());
function tryFullscreen() {
  if (!isTouch || document.fullscreenElement || renderer.xr.isPresenting) return;
  const el = document.documentElement;
  if (el.requestFullscreen) {
    const pr = el.requestFullscreen();
    if (pr && pr.catch) pr.catch(() => { /* fullscreen blocked in this embed */ });
  }
}
$("muteBtn").addEventListener("click", () => Snd.setMuted(!Snd.muted));
$("fsBtn").addEventListener("click", () => {
  if (document.fullscreenElement) { if (document.exitFullscreen) document.exitFullscreen(); }
  else tryFullscreen();
});
const vrBtn = $("vrBtn");
if (navigator.xr && navigator.xr.isSessionSupported) {
  navigator.xr.isSessionSupported("immersive-vr")
    .then((ok) => { if (ok && vrBtn) vrBtn.classList.remove("hidden"); })
    .catch(() => { /* no XR */ });
}
if (vrBtn) {
  vrBtn.addEventListener("click", async () => {
    Snd.init();
    try {
      const session = await navigator.xr.requestSession("immersive-vr", {
        optionalFeatures: ["local-floor", "bounded-floor"],
      });
      session.addEventListener("selectstart", () => {
        if (G.mode !== "playing") return;
        if (ballNearYou(2.8)) userShoot(0.75);
        else userTackle();
      });
      session.addEventListener("squeezestart", () => {
        if (G.mode === "playing") userAction();
      });
      await renderer.xr.setSession(session);
      if (G.mode === "menu" || G.mode === "ended") startMatch();
    } catch (err) {
      vrBtn.textContent = "🥽 VR no disponible en este navegador";
    }
  });
}
document.querySelectorAll(".cam-btn").forEach((btn) => {
  btn.addEventListener("click", () => { setCamMode(btn.dataset.cam); btn.blur(); });
});

function fitScreen() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener("resize", fitScreen);
window.addEventListener("orientationchange", () => setTimeout(fitScreen, 80));
if (window.visualViewport) window.visualViewport.addEventListener("resize", fitScreen);

// init demo scene behind menu
kickoff(0);
ball.owner = null;
userControl = false;
ball.pos.set(0, BALL_R, 0);
ball.vel.set(0, 0, 0);
updateCamButtons();
applyOpponent(0);
applyCosmetics();
drawScoreScreen();
applyPerfLevel(G.perfLevel);
renderer.setAnimationLoop(loop);
