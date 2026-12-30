(() => {
  const canvas = document.getElementById("gameCanvas");
  const frame = document.getElementById("gameFrame");
  const status = document.getElementById("gameStatus");
  const ctx = canvas.getContext("2d");

  const view = { w: 0, h: 0 };
  const keys = new Set();
  const touchDirections = new Set();
  let dpr = 1;
  let character = null;
  let ball = null;
  let previousTime = 0;
  let statusTime = 0;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function setStatus(message, seconds = 1.5) {
    status.textContent = message;
    statusTime = seconds;
  }

  function reset() {
    const size = Math.min(view.w, view.h);
    character = {
      x: view.w * 0.32,
      y: view.h * 0.57,
      r: Math.max(19, size * 0.052),
      vx: 0,
      vy: 0,
      facing: { x: 1, y: 0 },
      phase: 0,
    };
    ball = {
      x: view.w * 0.67,
      y: view.h * 0.46,
      r: Math.max(14, size * 0.037),
      vx: 0,
      vy: 0,
      rotation: 0,
    };
    setStatus("A punt per jugar", 0);
  }

  function resize() {
    const rect = frame.getBoundingClientRect();
    const oldW = view.w;
    const oldH = view.h;
    view.w = Math.max(1, rect.width);
    view.h = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(view.w * dpr);
    canvas.height = Math.round(view.h * dpr);

    if (!character || !ball) {
      reset();
      return;
    }

    if (oldW && oldH) {
      character.x *= view.w / oldW;
      character.y *= view.h / oldH;
      ball.x *= view.w / oldW;
      ball.y *= view.h / oldH;
    }
    const size = Math.min(view.w, view.h);
    character.r = Math.max(19, size * 0.052);
    ball.r = Math.max(14, size * 0.037);
  }

  function directionFromInput() {
    let x = 0;
    let y = 0;
    if (keys.has("ArrowLeft") || keys.has("KeyA") || touchDirections.has("left")) x -= 1;
    if (keys.has("ArrowRight") || keys.has("KeyD") || touchDirections.has("right")) x += 1;
    if (keys.has("ArrowUp") || keys.has("KeyW") || touchDirections.has("up")) y -= 1;
    if (keys.has("ArrowDown") || keys.has("KeyS") || touchDirections.has("down")) y += 1;
    const length = Math.hypot(x, y);
    if (!length) return { x: 0, y: 0 };
    return { x: x / length, y: y / length };
  }

  function kick() {
    if (!character || !ball) return;
    const dx = ball.x - character.x;
    const dy = ball.y - character.y;
    const dist = Math.hypot(dx, dy);
    const reach = character.r + ball.r + Math.min(view.w, view.h) * 0.18;
    if (dist > reach) {
      setStatus("Apropa’t a la pilota");
      return;
    }

    const direction = dist > 1 ? { x: dx / dist, y: dy / dist } : character.facing;
    const power = Math.min(view.w, view.h) * 1.25;
    ball.vx = direction.x * power;
    ball.vy = direction.y * power;
    ball.x = character.x + direction.x * (character.r + ball.r + 5);
    ball.y = character.y + direction.y * (character.r + ball.r + 5);
    setStatus("Patada!");
  }

  function update(dt) {
    if (!character || !ball) return;
    const direction = directionFromInput();
    const size = Math.min(view.w, view.h);
    const speed = size * 0.49;
    const smoothing = 1 - Math.exp(-12 * dt);
    character.vx += (direction.x * speed - character.vx) * smoothing;
    character.vy += (direction.y * speed - character.vy) * smoothing;
    character.x += character.vx * dt;
    character.y += character.vy * dt;

    const characterMargin = character.r + 18;
    character.x = clamp(character.x, characterMargin, view.w - characterMargin);
    character.y = clamp(character.y, characterMargin, view.h - characterMargin);

    if (direction.x || direction.y) {
      character.facing = direction;
      character.phase += dt * 10;
    }

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    const drag = Math.exp(-1.65 * dt);
    ball.vx *= drag;
    ball.vy *= drag;
    if (Math.hypot(ball.vx, ball.vy) < 3) {
      ball.vx = 0;
      ball.vy = 0;
    }
    ball.rotation += (ball.vx * dt) / Math.max(1, ball.r);

    const ballMargin = ball.r + 18;
    if (ball.x < ballMargin) {
      ball.x = ballMargin;
      ball.vx = Math.abs(ball.vx) * 0.72;
    } else if (ball.x > view.w - ballMargin) {
      ball.x = view.w - ballMargin;
      ball.vx = -Math.abs(ball.vx) * 0.72;
    }
    if (ball.y < ballMargin) {
      ball.y = ballMargin;
      ball.vy = Math.abs(ball.vy) * 0.72;
    } else if (ball.y > view.h - ballMargin) {
      ball.y = view.h - ballMargin;
      ball.vy = -Math.abs(ball.vy) * 0.72;
    }

    // A gentle body collision also makes the ball respond while running.
    const dx = ball.x - character.x;
    const dy = ball.y - character.y;
    const rawDist = Math.hypot(dx, dy);
    const dist = rawDist || 1;
    const minDist = character.r + ball.r;
    if (rawDist < minDist) {
      const nx = rawDist > 0.001 ? dx / dist : character.facing.x;
      const ny = rawDist > 0.001 ? dy / dist : character.facing.y;
      ball.x = character.x + nx * (minDist + 1);
      ball.y = character.y + ny * (minDist + 1);
      const relativeSpeed = (character.vx - ball.vx) * nx + (character.vy - ball.vy) * ny;
      if (relativeSpeed > 0) {
        ball.vx += nx * relativeSpeed * 0.72;
        ball.vy += ny * relativeSpeed * 0.72;
      }
    }

    if (statusTime > 0) {
      statusTime -= dt;
      if (statusTime <= 0) status.textContent = "A punt per jugar";
    }
  }

  function roundedRect(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function polygon(x, y, radius, sides, rotation = 0) {
    ctx.beginPath();
    for (let i = 0; i < sides; i += 1) {
      const angle = rotation + (i / sides) * Math.PI * 2;
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function drawField() {
    const gradient = ctx.createLinearGradient(0, 0, view.w, view.h);
    gradient.addColorStop(0, "#e1f1df");
    gradient.addColorStop(1, "#cfe6d2");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, view.w, view.h);

    const stripeWidth = Math.max(42, view.w / 11);
    ctx.fillStyle = "rgba(255,255,255,.12)";
    for (let x = 0; x < view.w; x += stripeWidth * 2) {
      ctx.fillRect(x, 0, stripeWidth, view.h);
    }

    ctx.strokeStyle = "rgba(23,63,53,.25)";
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, view.w - 36, view.h - 36);
    ctx.beginPath();
    ctx.moveTo(view.w / 2, 18);
    ctx.lineTo(view.w / 2, view.h - 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.13, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawCharacter() {
    const { x, y, r, facing, phase } = character;
    const angle = Math.atan2(facing.y, facing.x);
    const walk = Math.sin(phase) * r * 0.12;

    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(23,63,53,.16)";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.72, r * 0.95, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(angle);

    // Legs and boots.
    ctx.fillStyle = "#173f35";
    roundedRect(-r * 0.72, -r * 0.55 + walk, r * 0.78, r * 0.3, r * 0.12);
    ctx.fill();
    roundedRect(-r * 0.72, r * 0.25 - walk, r * 0.78, r * 0.3, r * 0.12);
    ctx.fill();

    // Arms.
    ctx.fillStyle = "#f2bd91";
    ctx.beginPath();
    ctx.arc(r * 0.02, -r * 0.73, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.02, r * 0.73, r * 0.2, 0, Math.PI * 2);
    ctx.fill();

    // Jersey.
    ctx.fillStyle = "#ef5b3f";
    ctx.beginPath();
    ctx.arc(-r * 0.1, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fffef9";
    roundedRect(-r * 0.32, -r * 0.13, r * 0.55, r * 0.26, r * 0.08);
    ctx.fill();

    // Hair behind the face, then the face itself.
    ctx.fillStyle = "#3b2d28";
    ctx.beginPath();
    ctx.arc(r * 0.32, 0, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f2bd91";
    ctx.beginPath();
    ctx.arc(r * 0.57, 0, r * 0.39, 0, Math.PI * 2);
    ctx.fill();

    // Eyes and a tiny smile.
    ctx.fillStyle = "#173f35";
    ctx.beginPath();
    ctx.arc(r * 0.76, -r * 0.14, r * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.76, r * 0.14, r * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b56f58";
    ctx.lineWidth = Math.max(1.5, r * 0.045);
    ctx.beginPath();
    ctx.arc(r * 0.78, 0, r * 0.13, -0.65, 0.65);
    ctx.stroke();
    ctx.restore();
  }

  function drawBall() {
    const { x, y, r, rotation } = ball;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(23,63,53,.17)";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.78, r * 0.9, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(rotation);

    ctx.fillStyle = "#fffef9";
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#173f35";
    ctx.lineWidth = Math.max(1.5, r * 0.07);
    ctx.stroke();

    ctx.fillStyle = "#173f35";
    polygon(0, 0, r * 0.36, 5, -Math.PI / 2);
    ctx.fill();
    for (let i = 0; i < 5; i += 1) {
      const angle = -Math.PI / 2 + (i / 5) * Math.PI * 2;
      const px = Math.cos(angle) * r * 0.72;
      const py = Math.sin(angle) * r * 0.72;
      polygon(px, py, r * 0.17, 5, angle);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    drawField();
    drawCharacter();
    drawBall();
  }

  function loop(time) {
    const dt = previousTime ? Math.min((time - previousTime) / 1000, 0.033) : 0;
    previousTime = time;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  const movementKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "Space"]);
  window.addEventListener("keydown", (event) => {
    const isButton = event.target && event.target.tagName === "BUTTON";
    if (movementKeys.has(event.code) && !(event.code === "Space" && isButton)) event.preventDefault();
    keys.add(event.code);
    if (event.code === "Space" && !event.repeat && !isButton) kick();
    if (event.code === "KeyR" && !event.repeat) reset();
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

  document.getElementById("kickButton").addEventListener("click", kick);
  document.getElementById("touchKickButton").addEventListener("click", kick);
  document.getElementById("resetButton").addEventListener("click", reset);
  canvas.addEventListener("click", () => {
    canvas.focus();
    kick();
  });

  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(frame);
  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(loop);
})();
