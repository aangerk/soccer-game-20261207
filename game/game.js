// Sunset Strikers — a top-down 2D soccer game for the Make.fun Cup.
// Original game: 5v5, you control Crimson FC (red, attacking right) against
// the AI's Azure FC (blue). 2-minute match, keyboard controls, no network,
// no libraries: plain canvas 2D. Screenshots can be staged with
// ?shot=start|play|goal|end&seed=N (the game renders real state, not mockups).

'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;

// ---- pitch geometry (canvas coords) ----
const PITCH = { x: 90, y: 110, w: 1100, h: 500 };
const GOAL = { w: 14, h: 120 };              // goal mouth depth/height
const MATCH_SECONDS = 120;                   // 2:00 on the clock
const PLAYER_R = 15;
const BALL_R = 9;

// ---- deterministic RNG (mulberry32) for staged scenes ----
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const SEED = parseInt(params.get('seed') || '7', 10) || 7;
const rng = mulberry32(SEED);

// ---- tiny synth sounds (WebAudio, generated, no files) ----
// AudioContext is only created after a user gesture: browsers block it
// before that and log a warning, so sounds stay silent until you play.
let audioCtx = null, muted = false, userGestured = false;
addEventListener('keydown', () => { userGestured = true; }, { once: false });
addEventListener('mousedown', () => { userGestured = true; }, { once: false });
function beep(freq, dur, type, vol) {
  if (muted || !userGestured) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* audio unavailable: play silent */ }
}
const sfx = {
  kick() { beep(160, 0.08, 'triangle', 0.12); },
  goal() { beep(523, 0.25, 'square', 0.07); setTimeout(() => beep(784, 0.4, 'square', 0.07), 120); },
  whistle() { beep(2200, 0.35, 'square', 0.05); setTimeout(() => beep(2200, 0.5, 'square', 0.05), 250); },
  bounce() { beep(90, 0.05, 'sine', 0.06); },
};

// ---- teams ----
function makeTeam(side, color, dark, name, short) {
  // side: -1 defends left goal, attacks right; +1 the opposite.
  const cx = PITCH.x + PITCH.w / 2, cy = PITCH.y + PITCH.h / 2;
  const spots = [
    { x: -0.46, y: 0, role: 'GK' },          // goalkeeper
    { x: -0.28, y: -0.32, role: 'DF' },
    { x: -0.28, y: 0.32, role: 'DF' },
    { x: -0.08, y: -0.18, role: 'MF' },
    { x: -0.08, y: 0.18, role: 'MF' },
    { x: 0.12, y: 0, role: 'FW' },
  ];
  const players = spots.map((s, i) => ({
    num: i + 1, role: s.role,
    x: 0, y: 0, // set from hx/hy below
    hx: cx + s.x * PITCH.w * -side, hy: cy + s.y * PITCH.h, // negative spot x = own half
    vx: 0, vy: 0, speed: s.role === 'GK' ? 2.6 : 3.1,
    kickCd: 0, hasBall: false, flash: 0,
  }));
  // positions: hx is home x relative to centre, mirrored by side
  players.forEach(p => { p.x = p.hx; p.y = p.hy; });
  return { side, color, dark, name, short, players, score: 0 };
}

const crimson = makeTeam(-1, '#e63946', '#8f1d27', 'CRIMSON FC', 'CRIMSON');
const azure = makeTeam(1, '#2f6fed', '#173a7d', 'AZURE FC', 'AZURE');

// ---- match state ----
const state = {
  phase: 'title',        // title | play | goal | end
  timeLeft: MATCH_SECONDS,
  clock: 0,              // frames elapsed in play
  ball: { x: PITCH.x + PITCH.w / 2, y: PITCH.y + PITCH.h / 2, vx: 0, vy: 0, owner: null, lastTouch: null },
  controlled: null,      // crimson player under user control
  charge: 0,             // shot charge 0..1
  charging: false,
  banner: '', bannerT: 0,
  particles: [],
  crowd: [],             // crowd dots in the stands
  goalScorer: '',
  winner: '',
  shot: params.get('shot') || '',
  keys: {},
  lastGoalAt: -999,
};

// crowd: deterministic dots around the stands
(function seedCrowd() {
  const cols = ['#ffd166', '#f4f1de', '#ef476f', '#06d6a0', '#118ab2', '#ff9f1c', '#ffffff'];
  for (let i = 0; i < 520; i++) {
    const zone = rng();
    let x, y;
    if (zone < 0.42) { x = 30 + rng() * 1220; y = 18 + rng() * 62; }          // top stand
    else if (zone < 0.84) { x = 30 + rng() * 1220; y = 640 + rng() * 62; }    // bottom stand
    else if (zone < 0.92) { x = 14 + rng() * 52; y = 110 + rng() * 500; }     // left stand
    else { x = 1214 + rng() * 52; y = 110 + rng() * 500; }                    // right stand
    state.crowd.push({ x, y, c: cols[Math.floor(rng() * cols.length)], r: 2 + rng() * 2.4, ph: rng() * 6.28 });
  }
})();

function resetPositions(kickoffTeam) {
  for (const t of [crimson, azure]) for (const p of t.players) {
    p.x = p.hx; p.y = p.hy; p.vx = 0; p.vy = 0; p.hasBall = false; p.kickCd = 0;
  }
  state.ball.x = PITCH.x + PITCH.w / 2;
  state.ball.y = PITCH.y + PITCH.h / 2;
  state.ball.vx = 0; state.ball.vy = 0; state.ball.owner = null;
  state.ball.lastTouch = null;
  state.controlled = crimson.players[5]; // striker starts on the ball
  if (kickoffTeam === azure) state.controlled = crimson.players[3];
}

function startMatch() {
  crimson.score = 0; azure.score = 0;
  state.timeLeft = MATCH_SECONDS; state.clock = 0;
  state.particles = []; state.banner = ''; state.bannerT = 0;
  resetPositions(crimson);
  state.phase = 'play';
  sfx.whistle();
}

function showBanner(text, frames) {
  state.banner = text; state.bannerT = frames;
}

// ---- input ----
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); state.charging = true; }
  if (KEYMAP[e.code]) { state.keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'KeyX') tryPass();
  if (e.code === 'KeyP' && state.phase === 'play') { state.phase = 'pause'; }
  else if (e.code === 'KeyP' && state.phase === 'pause') { state.phase = 'play'; }
  if (e.code === 'KeyR' && (state.phase === 'end' || state.phase === 'play' || state.phase === 'pause')) startMatch();
  if (e.code === 'Enter' && (state.phase === 'title' || state.phase === 'end')) startMatch();
  if (e.code === 'KeyM') muted = !muted;
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space') { state.charging = false; shoot(); }
  if (KEYMAP[e.code]) state.keys[KEYMAP[e.code]] = false;
});
canvas.addEventListener('mousedown', (e) => {
  if (state.phase !== 'play') return;
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * (W / r.width), my = (e.clientY - r.top) * (H / r.height);
  shootToward(mx, my);
});

// ---- helpers ----
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function dist(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
function nearestTo(team, x, y) {
  let best = null, bd = 1e9;
  for (const p of team.players) { const d = dist(p.x, p.y, x, y); if (d < bd) { bd = d; best = p; } }
  return best;
}
function inGoalMouth(y) {
  const gy = PITCH.y + PITCH.h / 2;
  return y > gy - GOAL.h / 2 && y < gy + GOAL.h / 2;
}

// ---- shooting / passing ----
function kickBall(p, tx, ty, power) {
  const dx = tx - state.ball.x, dy = ty - state.ball.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const sp = 6 + power * 10;
  state.ball.vx = (dx / d) * sp; state.ball.vy = (dy / d) * sp;
  state.ball.owner = null; state.ball.lastTouch = p;
  p.kickCd = 18; p.hasBall = false;
  sfx.kick();
}
function shoot() {
  if (state.phase !== 'play' || !state.controlled) return;
  const p = state.controlled;
  if (p.kickCd > 0) return;
  const targetX = PITCH.x + PITCH.w + 30; // azure goal, right
  const gy = PITCH.y + PITCH.h / 2;
  const aimY = gy + (rng() - 0.5) * 40;   // slight natural spread
  kickBall(p, targetX, aimY, 0.35 + state.charge * 0.65);
  state.charge = 0;
}
function shootToward(mx, my) {
  if (state.phase !== 'play' || !state.controlled) return;
  const p = state.controlled;
  if (p.kickCd > 0) return;
  kickBall(p, mx, my, 0.8);
}
function tryPass() {
  if (state.phase !== 'play' || !state.controlled) return;
  const p = state.controlled;
  if (p.kickCd > 0) return;
  // pass to the teammate most ahead in the direction the player faces (right)
  let best = null, bs = -1e9;
  for (const t of crimson.players) {
    if (t === p) continue;
    const score = (t.x - p.x) * 1.0 - Math.abs(t.y - p.y) * 0.4;
    if (score > bs) { bs = score; best = t; }
  }
  if (best) {
    kickBall(p, best.x, best.y, 0.45);
    state.controlled = best;
  }
}

// ---- goals ----
function burst(x, y, colors, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, s = (0.5 + rng()) * speed;
    state.particles.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5,
      life: 40 + Math.floor(rng() * 40), c: colors[Math.floor(rng() * colors.length)],
      r: 2 + rng() * 3,
    });
  }
}
function onGoal(team) {
  team.score++;
  state.bannerT = 0;
  state.phase = 'goal';
  state.goalScorer = team.short;
  showBanner('GOAL!  ' + team.name, 110);
  burst(state.ball.x, state.ball.y, ['#ffd166', '#ffffff', team.color, '#06d6a0'], 90, 5);
  sfx.goal();
  state.goalTimer = 110;
}
function endMatch() {
  state.phase = 'end';
  if (crimson.score > azure.score) state.winner = 'CRIMSON FC WIN!';
  else if (azure.score > crimson.score) state.winner = 'AZURE FC WIN!';
  else state.winner = "IT'S A DRAW!";
  showBanner('FULL TIME', 99999);
  if (crimson.score >= azure.score) burst(W / 2, H / 2, ['#ffd166', '#e63946', '#ffffff', '#06d6a0'], 120, 6);
  sfx.whistle();
}

// ---- AI ----
function aiMove(p, team, opp) {
  const b = state.ball;
  const attackX = team.side === 1 ? PITCH.x : PITCH.x + PITCH.w; // goal it attacks
  const defendX = team.side === 1 ? PITCH.x + PITCH.w : PITCH.x;
  let tx = p.hx, ty = p.hy, want = 0.55;
  if (p.role === 'GK') {
    // keeper shadows the ball along its goal line
    tx = defendX + (team.side === 1 ? -26 : 26);
    ty = clamp(b.y, PITCH.y + PITCH.h / 2 - 70, PITCH.y + PITCH.h / 2 + 70);
    want = 0.9;
    // dive out for a close loose ball
    if (!b.owner && dist(b.x, b.y, p.x, p.y) < 150) { tx = b.x; ty = b.y; want = 1; }
  } else if (!b.owner || b.lastTouch === p || b.owner === p) {
    tx = b.x; ty = b.y; want = 1; // chase the loose ball
  } else if (b.lastTouch && b.lastTouch !== p && crimson.players.includes(b.lastTouch)) {
    // crimson has it: closest two press, others hold shape
    const d = dist(p.x, p.y, b.x, b.y);
    const mates = team.players.filter(q => q.role !== 'GK');
    const rank = mates.slice().sort((a, c) => dist(a.x, a.y, b.x, b.y) - dist(c.x, c.y, b.x, b.y)).indexOf(p);
    if (rank < 2) { tx = b.x; ty = b.y; want = 1; }
    else { tx = p.hx + (attackX - p.hx) * 0.25; ty = p.hy; want = 0.7; }
  } else {
    // azure has it: support the carrier, push up
    tx = p.hx + (attackX - p.hx) * 0.35; ty = p.hy; want = 0.7;
  }
  const dx = tx - p.x, dy = ty - p.y, d = Math.sqrt(dx * dx + dy * dy);
  if (d > 4) { p.vx += (dx / d) * 0.35 * want; p.vy += (dy / d) * 0.35 * want; }
  // AI kick: shoot when close to the crimson goal, pass when pressured
  if (p.kickCd <= 0 && b.owner === p) {
    const gx = PITCH.x - 30, gy = PITCH.y + PITCH.h / 2;
    const dg = dist(p.x, p.y, gx, gy);
    if (dg < 260) kickBall(p, gx, gy + (rng() - 0.5) * 50, 0.9);
    else if (rng() < 0.02) {
      const mate = team.players[Math.floor(rng() * team.players.length)];
      if (mate !== p) kickBall(p, mate.x, mate.y, 0.45);
    }
  }
}

// ---- per-frame update ----
function update() {
  if (state.phase === 'goal') {
    state.goalTimer--;
    state.ball.x += state.ball.vx; state.ball.y += state.ball.vy;
    state.ball.vx *= 0.94; state.ball.vy *= 0.94;
    updateParticles();
    if (state.goalTimer <= 0) {
      resetPositions(state.goalScorer === 'AZURE' ? azure : crimson);
      state.phase = 'play';
    }
    return;
  }
  if (state.phase !== 'play') return;

  if (state.clock % 60 === 0) state.timeLeft--;
  if (state.timeLeft <= 0) { state.timeLeft = 0; endMatch(); return; }
  if (state.bannerT > 0) state.bannerT--;
  if (state.charging) state.charge = Math.min(1, state.charge + 0.02);

  const b = state.ball;

  // --- user-controlled crimson player ---
  const c = state.controlled;
  if (c) {
    let mx = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
    let my = (state.keys.down ? 1 : 0) - (state.keys.up ? 1 : 0);
    if (mx || my) {
      const m = Math.sqrt(mx * mx + my * my);
      c.vx += (mx / m) * 0.5; c.vy += (my / m) * 0.5;
    }
    // auto-switch control to the crimson player nearest the ball when loose
    if (!b.owner) {
      const near = nearestTo(crimson, b.x, b.y);
      if (near !== c && dist(near.x, near.y, b.x, b.y) < dist(c.x, c.y, b.x, b.y) - 60) state.controlled = near;
    }
  }

  // --- AI: azure outfield + keeper; crimson keeper + off-ball mates drift home ---
  for (const p of azure.players) aiMove(p, azure, crimson);
  for (const p of crimson.players) {
    if (p === state.controlled) continue;
    if (p.role === 'GK') {
      const gy = PITCH.y + PITCH.h / 2;
      const tx = PITCH.x + 26, ty = clamp(b.y, gy - 70, gy + 70);
      const dx = tx - p.x, dy = ty - p.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > 4) { p.vx += (dx / d) * 0.3; p.vy += (dy / d) * 0.3; }
      if (!b.owner && dist(b.x, b.y, p.x, p.y) < 140) { p.vx += (b.x - p.x) * 0.02; p.vy += (b.y - p.y) * 0.02; }
    } else {
      // drift back toward home shape
      const dx = p.hx - p.x, dy = p.hy - p.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > 60) { p.vx += (dx / d) * 0.12; p.vy += (dy / d) * 0.12; }
    }
    if (p.kickCd > 0) p.kickCd--;
  }
  for (const p of azure.players) if (p.kickCd > 0) p.kickCd--;
  if (c && c.kickCd > 0) c.kickCd--;

  // --- move players, keep them on the pitch ---
  for (const t of [crimson, azure]) for (const p of t.players) {
    p.vx *= 0.86; p.vy *= 0.86;
    const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy), max = p.speed;
    if (sp > max) { p.vx = (p.vx / sp) * max; p.vy = (p.vy / sp) * max; }
    p.x = clamp(p.x + p.vx, PITCH.x + 12, PITCH.x + PITCH.w - 12);
    p.y = clamp(p.y + p.vy, PITCH.y + 12, PITCH.y + PITCH.h - 12);
    if (p.flash > 0) p.flash--;
  }

  // --- ball: dribble, pickup, friction ---
  if (b.owner) {
    const o = b.owner;
    const atk = crimson.players.includes(o) ? 1 : -1; // direction its team attacks
    b.x = o.x; b.y = o.y;
    // ball rides slightly ahead of its owner, in their movement direction
    const mv = Math.sqrt(o.vx * o.vx + o.vy * o.vy);
    if (mv > 0.5) { b.x += (o.vx / mv) * (PLAYER_R + BALL_R - 2); b.y += (o.vy / mv) * (PLAYER_R + BALL_R - 2); }
    else { b.x += atk * (PLAYER_R + BALL_R - 2); }
    b.vx = 0; b.vy = 0;
  } else {
    b.x += b.vx; b.y += b.vy;
    b.vx *= 0.985; b.vy *= 0.985;
    if (Math.abs(b.vx) < 0.05) b.vx = 0;
    if (Math.abs(b.vy) < 0.05) b.vy = 0;
    // pickup: a slow ball near a player is trapped
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    if (speed < 5.5) {
      for (const t of [crimson, azure]) for (const p of t.players) {
        if (p.kickCd > 0) continue;
        if (dist(p.x, p.y, b.x, b.y) < PLAYER_R + BALL_R + 1) {
          b.owner = p; p.hasBall = true; p.flash = 12;
          if (crimson.players.includes(p)) state.controlled = p;
          break;
        }
      }
    }
  }

  // --- ball vs walls, posts, goals ---
  const gy = PITCH.y + PITCH.h / 2;
  const inMouth = inGoalMouth(b.y);
  if (b.x - BALL_R < PITCH.x) {
    if (inMouth) { if (state.phase === 'play') onGoal(azure); return; }
    b.x = PITCH.x + BALL_R; b.vx = Math.abs(b.vx) * 0.7; sfx.bounce();
  }
  if (b.x + BALL_R > PITCH.x + PITCH.w) {
    if (inMouth) { if (state.phase === 'play') onGoal(crimson); return; }
    b.x = PITCH.x + PITCH.w - BALL_R; b.vx = -Math.abs(b.vx) * 0.7; sfx.bounce();
  }
  if (b.y - BALL_R < PITCH.y) { b.y = PITCH.y + BALL_R; b.vy = Math.abs(b.vy) * 0.7; }
  if (b.y + BALL_R > PITCH.y + PITCH.h) { b.y = PITCH.y + PITCH.h - BALL_R; b.vy = -Math.abs(b.vy) * 0.7; }

  // goal posts: small solid circles at the mouth corners
  for (const px of [PITCH.x, PITCH.x + PITCH.w]) {
    for (const py of [gy - GOAL.h / 2, gy + GOAL.h / 2]) {
      const d = dist(b.x, b.y, px, py);
      if (d < BALL_R + 4 && d > 0) {
        const nx = (b.x - px) / d, ny = (b.y - py) / d;
        b.x = px + nx * (BALL_R + 4); b.y = py + ny * (BALL_R + 4);
        const dot = b.vx * nx + b.vy * ny;
        if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; sfx.bounce(); }
      }
    }
  }

  updateParticles();
}

function updateParticles() {
  for (const pt of state.particles) {
    pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.12; pt.life--;
  }
  state.particles = state.particles.filter(p => p.life > 0);
}

// ---- rendering ----
function fmtClock(s) {
  const m = Math.floor(s / 60), ss = s % 60;
  return String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
}

function drawStadium() {
  // stands
  ctx.fillStyle = '#122b1a'; ctx.fillRect(0, 0, W, H);
  // crowd dots (bounce slightly on goals)
  const excite = state.phase === 'goal' ? 2.2 : 0.7;
  for (const d of state.crowd) {
    const bob = Math.sin(state.clock * 0.08 + d.ph) * excite;
    ctx.fillStyle = d.c;
    ctx.beginPath(); ctx.arc(d.x, d.y + bob, d.r, 0, 6.29); ctx.fill();
  }
  // ad boards around the pitch
  const ads = ['MAKE.FUN CUP', 'SUNSET STRIKERS', 'PIXEL COLA', 'CRIMSON FC', 'AZURE FC', 'NOODLE UNITED'];
  ctx.font = 'bold 15px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < 6; i++) {
    const x = 130 + i * 205;
    ctx.fillStyle = i % 2 ? '#f4f1de' : '#ffd166';
    ctx.fillRect(x - 92, 82, 184, 22);
    ctx.fillStyle = '#122b1a'; ctx.fillText(ads[i], x, 94);
    ctx.fillStyle = i % 2 ? '#ffd166' : '#f4f1de';
    ctx.fillRect(x - 92, 616, 184, 22);
    ctx.fillStyle = '#122b1a'; ctx.fillText(ads[(i + 3) % 6], x, 628);
  }
  // floodlight glow corners
  const glow = ctx.createRadialGradient(60, 40, 10, 60, 40, 260);
  glow.addColorStop(0, 'rgba(255,255,210,0.20)'); glow.addColorStop(1, 'rgba(255,255,210,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 320, 300);
  const glow2 = ctx.createRadialGradient(1220, 40, 10, 1220, 40, 260);
  glow2.addColorStop(0, 'rgba(255,255,210,0.20)'); glow2.addColorStop(1, 'rgba(255,255,210,0)');
  ctx.fillStyle = glow2; ctx.fillRect(960, 0, 320, 300);
}

function drawPitch() {
  const { x, y, w, h } = PITCH;
  // mowing stripes
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 ? '#2a9d4a' : '#238a3f';
    ctx.fillRect(x + (i * w) / 10, y, w / 10, h);
  }
  // border + markings
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 70, 0, 6.29); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 4, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill();
  // penalty boxes
  ctx.strokeRect(x, y + h / 2 - 110, 130, 220);
  ctx.strokeRect(x + w - 130, y + h / 2 - 110, 130, 220);
  ctx.strokeRect(x, y + h / 2 - 60, 55, 120);
  ctx.strokeRect(x + w - 55, y + h / 2 - 60, 55, 120);
  // penalty spots + corner arcs
  ctx.beginPath(); ctx.arc(x + 88, y + h / 2, 4, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x + w - 88, y + h / 2, 4, 0, 6.29); ctx.fill();
  for (const [cx, cy, a0] of [[x, y, 0], [x + w, y, Math.PI / 2], [x, y + h, -Math.PI / 2], [x + w, y + h, Math.PI]]) {
    ctx.beginPath(); ctx.arc(cx, cy, 18, a0, a0 + Math.PI / 2); ctx.stroke();
  }
  // goals (nets behind the lines)
  const gy = y + h / 2;
  for (const [gx, dir] of [[x, -1], [x + w, 1]]) {
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(gx + (dir === 1 ? 0 : -GOAL.w), gy - GOAL.h / 2, GOAL.w, GOAL.h);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
    ctx.strokeRect(gx + (dir === 1 ? 0 : -GOAL.w), gy - GOAL.h / 2, GOAL.w, GOAL.h);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(gx + (dir === 1 ? 0 : -GOAL.w), gy - GOAL.h / 2 + (i * GOAL.h) / 4);
      ctx.lineTo(gx + (dir === 1 ? GOAL.w : 0), gy - GOAL.h / 2 + (i * GOAL.h) / 4); ctx.stroke();
    }
  }
}

function drawPlayer(p, team) {
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 10, 14, 5, 0, 0, 6.29); ctx.fill();
  // ring for the user-controlled player
  if (p === state.controlled && state.phase === 'play') {
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R + 6 + Math.sin(state.clock * 0.15) * 2, 0, 6.29); ctx.stroke();
  }
  // body
  ctx.fillStyle = p.flash > 0 ? '#ffffff' : team.color;
  ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R, 0, 6.29); ctx.fill();
  ctx.strokeStyle = team.dark; ctx.lineWidth = 2.5; ctx.stroke();
  // number
  ctx.fillStyle = '#fff'; ctx.font = 'bold 13px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(p.num), p.x, p.y + 0.5);
  // role tag for keepers
  if (p.role === 'GK') {
    ctx.fillStyle = '#ffd166'; ctx.font = 'bold 9px "Trebuchet MS", sans-serif';
    ctx.fillText('GK', p.x, p.y - PLAYER_R - 8);
  }
}

function drawBall() {
  const b = state.ball;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + 6, 8, 3.5, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#222'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(b.x, b.y, 3.2, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(b.x - 5, b.y - 4, 1.6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(b.x + 5, b.y - 4, 1.6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(b.x - 5, b.y + 5, 1.6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(b.x + 5, b.y + 5, 1.6, 0, 6.29); ctx.fill();
}

function drawScoreboard() {
  const cx = W / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#101820';
  roundRect(cx - 260, 14, 520, 62, 10); ctx.fill();
  ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // team chips
  ctx.fillStyle = crimson.color; roundRect(cx - 248, 26, 118, 38, 6); ctx.fill();
  ctx.fillStyle = azure.color; roundRect(cx + 130, 26, 118, 38, 6); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 16px "Trebuchet MS", sans-serif';
  ctx.fillText('CRIMSON', cx - 189, 45);
  ctx.fillText('AZURE', cx + 189, 45);
  // score + clock
  ctx.fillStyle = '#ffd166'; ctx.font = 'bold 30px "Trebuchet MS", sans-serif';
  ctx.fillText(crimson.score + '  :  ' + azure.score, cx, 40);
  ctx.fillStyle = '#9fd6a8'; ctx.font = 'bold 15px "Trebuchet MS", sans-serif';
  ctx.fillText('⏱ ' + fmtClock(state.timeLeft) + '   ·   MAKE.FUN CUP', cx, 66);
  // charge bar while shooting
  if (state.charging && state.phase === 'play') {
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(cx - 90, 84, 180, 12, 6); ctx.fill();
    ctx.fillStyle = state.charge > 0.7 ? '#ef476f' : '#ffd166';
    roundRect(cx - 88, 86, 176 * state.charge, 8, 4); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px "Trebuchet MS", sans-serif';
    ctx.fillText('SHOT POWER', cx, 106);
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBanner() {
  if (!state.banner || state.bannerT <= 0) return;
  if (state.phase === 'end') return; // the end overlay draws FULL TIME itself
  const big = state.phase === 'goal' || state.phase === 'end';
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 64px "Trebuchet MS", sans-serif';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
  ctx.fillStyle = '#ffd166';
  ctx.fillText(state.banner, W / 2, big ? 300 : 340);
  ctx.restore();
  if (state.phase === 'goal') {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(crimson.score + '  —  ' + azure.score, W / 2, 352);
  }
}

function drawParticles() {
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / 50);
    ctx.fillStyle = p.c;
    ctx.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r);
  }
  ctx.globalAlpha = 1;
}

function drawOverlay(kind) {
  ctx.fillStyle = 'rgba(6, 20, 12, 0.72)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (kind === 'title') {
    ctx.fillStyle = '#ffd166'; ctx.font = 'bold 74px "Trebuchet MS", sans-serif';
    ctx.fillText('SUNSET STRIKERS', W / 2, 240);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 30px "Trebuchet MS", sans-serif';
    ctx.fillText('⚽  MAKE.FUN CUP  ·  CRIMSON FC vs AZURE FC  ⚽', W / 2, 310);
    ctx.fillStyle = '#9fd6a8'; ctx.font = '20px "Trebuchet MS", sans-serif';
    ctx.fillText('You are CRIMSON (red), attacking right. 2-minute match — most goals wins.', W / 2, 360);
    ctx.fillText('Move with WASD or arrow keys · hold SPACE to charge a shot · X to pass', W / 2, 392);
    ctx.fillStyle = '#ffd166'; ctx.font = 'bold 26px "Trebuchet MS", sans-serif';
    if (Math.floor(state.clock / 30) % 2 === 0) ctx.fillText('— PRESS ENTER TO KICK OFF —', W / 2, 460);
  } else if (kind === 'end') {
    ctx.fillStyle = '#ffd166'; ctx.font = 'bold 60px "Trebuchet MS", sans-serif';
    ctx.fillText('FULL TIME', W / 2, 230);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 44px "Trebuchet MS", sans-serif';
    ctx.fillText('CRIMSON ' + crimson.score + '  —  ' + azure.score + ' AZURE', W / 2, 310);
    ctx.fillStyle = '#9fd6a8'; ctx.font = 'bold 30px "Trebuchet MS", sans-serif';
    ctx.fillText(state.winner, W / 2, 372);
    ctx.fillStyle = '#fff'; ctx.font = '20px "Trebuchet MS", sans-serif';
    ctx.fillText('Press R or ENTER to play again', W / 2, 440);
  } else if (kind === 'pause') {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 54px "Trebuchet MS", sans-serif';
    ctx.fillText('PAUSED', W / 2, 330);
    ctx.fillStyle = '#9fd6a8'; ctx.font = '20px "Trebuchet MS", sans-serif';
    ctx.fillText('Press P to resume', W / 2, 384);
  }
}

function render() {
  drawStadium();
  drawPitch();
  for (const t of [crimson, azure]) for (const p of t.players) drawPlayer(p, t);
  drawBall();
  drawParticles();
  drawScoreboard();
  drawBanner();
  if (state.phase === 'title') drawOverlay('title');
  else if (state.phase === 'end') drawOverlay('end');
  else if (state.phase === 'pause') drawOverlay('pause');
}

// ---- staged scenes for screenshots (real game state, frozen) ----
// A staged scene renders exactly once and then holds still: the main loop
// renders but never updates, so the screenshot is deterministic.
function stageScene() {
  const shot = state.shot;
  if (!shot) return;
  startMatch();
  if (shot === 'start') {
    // kickoff: teams in formation, ball on the spot
    state.phase = 'play';
    state.banner = 'KICK OFF!'; state.bannerT = 90;
  } else if (shot === 'play') {
    // mid-match scramble in front of the azure goal: striker about to
    // shoot, a defender closing in, the keeper set — all within a stride
    // of the loose ball
    state.timeLeft = 87;
    state.ball.x = PITCH.x + PITCH.w - 260; state.ball.y = PITCH.y + PITCH.h / 2 + 40;
    state.ball.vx = 3.2; state.ball.vy = -1.4;
    const put = (team, num, x, y) => { const p = team.players[num - 1]; p.x = x; p.y = y; };
    put(crimson, 6, 880, 375);   // striker on the ball
    put(crimson, 5, 845, 470);   // supporting run
    put(azure, 4, 965, 330);     // defender closing in
    put(azure, 3, 995, 485);     // defender covering
    put(azure, 1, PITCH.x + PITCH.w - 40, PITCH.y + PITCH.h / 2 + 20); // keeper set
    state.controlled = crimson.players[5];
  } else if (shot === 'goal') {
    // the moment after a crimson goal: GOAL banner, 1-0, confetti
    crimson.score = 1;
    state.timeLeft = 84;
    state.phase = 'goal'; state.goalScorer = 'CRIMSON';
    state.ball.x = PITCH.x + PITCH.w - 6; state.ball.y = PITCH.y + PITCH.h / 2 - 10;
    state.ball.vx = 2; state.ball.vy = 1;
    showBanner('GOAL!  CRIMSON FC', 99999);
    burst(state.ball.x, state.ball.y, ['#ffd166', '#ffffff', '#e63946', '#06d6a0'], 110, 5);
    // outfield players pile in to celebrate; keepers stay at their goals
    for (const p of crimson.players) {
      if (p.role === 'GK') continue;
      p.x = PITCH.x + PITCH.w - 220 + rng() * 160; p.y = PITCH.y + 140 + rng() * 320;
    }
    for (const p of azure.players) {
      if (p.role === 'GK') continue;
      p.x = PITCH.x + PITCH.w - 420 + rng() * 200; p.y = PITCH.y + 140 + rng() * 320;
    }
    state.goalTimer = 99999; // hold the celebration for the screenshot
  } else if (shot === 'end') {
    // full time: 2-1 to crimson, result screen (the overlay draws FULL TIME)
    crimson.score = 2; azure.score = 1;
    state.timeLeft = 0;
    state.winner = 'CRIMSON FC WIN!';
    state.phase = 'end';
    burst(W / 2, H / 2 - 60, ['#ffd166', '#e63946', '#ffffff', '#06d6a0'], 130, 6);
  }
  // let the confetti spread a little so the frame feels alive
  for (let i = 0; i < 24; i++) updateParticles();
  render();
}

// ---- main loop ----
let last = 0;
function frame(t) {
  requestAnimationFrame(frame);
  if (t - last < 16) return; // ~60fps cap
  last = t;
  if (state.shot) { render(); return; } // staged scene: hold the frame still
  state.clock++;
  if (state.phase === 'title' || state.phase === 'pause') { render(); return; }
  update();
  render();
}

// boot: staged scene for screenshots, or the title screen for players.
// The loop always runs, so a staged scene stays live and playable.
resetPositions(crimson);
if (state.shot) stageScene();
else state.phase = 'title';
requestAnimationFrame(frame);

// debug/testing handle: lets a play-test read the match state
window.__game = { state, crimson, azure };
