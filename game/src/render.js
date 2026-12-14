// Everything the player sees: the board and its terrain, unit figures with a distinct
// silhouette per class, range overlays that never hide the tiles, the turn-order strip,
// forecast panel, battle log, campaign map and summary screens. Pure drawing — input.js
// and main.js decide what happens, this file only paints the current view and registers
// the clickable button rectangles it drew.

import { COLS, ROWS, TILE, BOARD_X, BOARD_Y, TERRAIN, CLASSES, MISSIONS } from "./config.js";
import { key, terrainChar, unitAt, livingUnits, objectiveTile, bannerSource } from "./world.js";
import { tileHash } from "./random.js";

export const PANEL_X = 738;
export const PANEL_W = 522;

const INK = "#f3e9d2";
const DIM = "#b8ab8d";
const GOLD = "#e8b64c";
const PANEL_BG = "#1d2433";
const PANEL_EDGE = "#3a4358";

export function tileCenter(x, y) {
  return [BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + TILE / 2];
}
export function tileAtPixel(px, py) {
  const x = Math.floor((px - BOARD_X) / TILE);
  const y = Math.floor((py - BOARD_Y) / TILE);
  return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, title) {
  ctx.fillStyle = PANEL_BG;
  rr(ctx, x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1.5;
  rr(ctx, x, y, w, h, 10); ctx.stroke();
  if (title) {
    ctx.fillStyle = GOLD;
    ctx.font = "700 12px system-ui, sans-serif";
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText(title, x + 14, y + 20);
  }
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = String(text).split(" ");
  let line = "", lines = 0;
  for (const word of words) {
    const test = line ? line + " " + word : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y); y += lineHeight; lines += 1;
      if (lines >= maxLines) return y;
      line = word;
    } else line = test;
  }
  if (line && lines < maxLines) { ctx.fillText(line, x, y); y += lineHeight; }
  return y;
}

function drawButton(ctx, view, id, x, y, w, h, label, opts = {}) {
  const enabled = opts.enabled !== false;
  const hover = view.mouse && view.mouse.x >= x && view.mouse.x <= x + w &&
    view.mouse.y >= y && view.mouse.y <= y + h;
  ctx.fillStyle = !enabled ? "#2a3040" : opts.primary ? "#8a5a1d" : hover ? "#3d4a66" : "#2e3850";
  rr(ctx, x, y, w, h, 8); ctx.fill();
  ctx.strokeStyle = opts.primary ? GOLD : PANEL_EDGE; ctx.lineWidth = 1.5;
  rr(ctx, x, y, w, h, 8); ctx.stroke();
  ctx.fillStyle = enabled ? INK : "#6b7280";
  ctx.font = "700 14px system-ui, sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = "alphabetic";
  if (enabled) view.buttons.push({ id, x, y, w, h });
}

// --- Terrain ---

const TILE_FILL = {
  ".": ["#7fae56", "#76a34f"], "=": ["#c2a878", "#b89f6e"], "T": ["#5d8f4a", "#548445"],
  "^": ["#b09a5e", "#a38c52"], "F": ["#8d99ae", "#7f8ca3"], "B": ["#a67c52", "#9a7149"],
  "~": ["#3d7ea6", "#357294"], "M": ["#7d7a8c", "#6f6c80"], "#": ["#4a4a58", "#42424f"],
  "G": ["#c9a227", "#b8941f"], "V": ["#a8b56b", "#9da863"], "X": ["#d9c08a", "#cdb27c"],
};

function drawTerrainTile(ctx, state, x, y, time) {
  const ch = terrainChar(state, x, y);
  const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE;
  ctx.fillStyle = TILE_FILL[ch][(x + y) % 2];
  ctx.fillRect(px, py, TILE, TILE);
  // speckles, fixed per tile
  ctx.fillStyle = "rgba(0,0,0,0.10)";
  for (let i = 0; i < 4; i++) {
    const sx = px + 6 + tileHash(x, y, i) * (TILE - 12);
    const sy = py + 6 + tileHash(y, x, i + 9) * (TILE - 12);
    ctx.fillRect(sx, sy, 3, 2);
  }
  const cx = px + TILE / 2, cy = py + TILE / 2;
  if (ch === "T") {
    for (const [ox, oy, s] of [[-11, 4, 15], [10, 6, 17], [0, -8, 19]]) {
      ctx.fillStyle = "#5a4030";
      ctx.fillRect(cx + ox - 2, cy + oy + s * 0.35, 4, 8);
      ctx.fillStyle = "#2e5d33";
      ctx.beginPath();
      ctx.moveTo(cx + ox, cy + oy - s);
      ctx.lineTo(cx + ox - s * 0.62, cy + oy + s * 0.55);
      ctx.lineTo(cx + ox + s * 0.62, cy + oy + s * 0.55);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#3a7340";
      ctx.beginPath();
      ctx.moveTo(cx + ox, cy + oy - s);
      ctx.lineTo(cx + ox - s * 0.4, cy + oy + s * 0.2);
      ctx.lineTo(cx + ox + s * 0.4, cy + oy + s * 0.2);
      ctx.closePath(); ctx.fill();
    }
  } else if (ch === "^") {
    ctx.fillStyle = "#8a7648";
    ctx.beginPath();
    ctx.moveTo(cx - 20, cy + 14); ctx.lineTo(cx - 4, cy - 12); ctx.lineTo(cx + 8, cy + 14);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#9c8654";
    ctx.beginPath();
    ctx.moveTo(cx - 2, cy + 14); ctx.lineTo(cx + 12, cy - 8); ctx.lineTo(cx + 22, cy + 14);
    ctx.closePath(); ctx.fill();
  } else if (ch === "M") {
    ctx.fillStyle = "#5d5a6e";
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy + 16); ctx.lineTo(cx, cy - 20); ctx.lineTo(cx + 22, cy + 16);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#e8e6f0";
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 9); ctx.lineTo(cx, cy - 20); ctx.lineTo(cx + 7, cy - 9);
    ctx.lineTo(cx + 2, cy - 6); ctx.lineTo(cx - 2, cy - 8);
    ctx.closePath(); ctx.fill();
  } else if (ch === "~") {
    ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const wy = py + 16 + i * 20 + Math.sin(time * 2 + x + i * 2) * 2;
      ctx.beginPath();
      ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + 18, wy - 5, px + 28, wy);
      ctx.quadraticCurveTo(px + 38, wy + 5, px + 47, wy);
      ctx.stroke();
    }
  } else if (ch === "B") {
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 4, py + 6 + i * 13, TILE - 8, 3);
    ctx.fillStyle = "#7c5a38";
    ctx.fillRect(px + 2, py + 2, 5, TILE - 4);
    ctx.fillRect(px + TILE - 7, py + 2, 5, TILE - 4);
  } else if (ch === "F") {
    ctx.fillStyle = "#6b7a94";
    ctx.fillRect(px + 8, py + 12, TILE - 16, TILE - 18);
    ctx.fillStyle = "#93a5c0";
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 9 + i * 10, py + 6, 7, 9);
    ctx.fillStyle = "#2e3850";
    ctx.fillRect(cx - 5, py + TILE - 22, 10, 16);
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.moveTo(cx, py + 2); ctx.lineTo(cx + 11, py + 6); ctx.lineTo(cx, py + 10);
    ctx.closePath(); ctx.fill();
  } else if (ch === "#") {
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(px + 3, py + 8, TILE - 6, 4);
    ctx.fillRect(px + 3, py + 24, TILE - 6, 4);
    ctx.fillRect(px + 3, py + 40, TILE - 6, 4);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(px + 16, py + 12, 3, 12);
    ctx.fillRect(px + 34, py + 28, 3, 12);
  } else if (ch === "V") {
    ctx.fillStyle = "#e8dcc0";
    ctx.fillRect(cx - 14, cy - 2, 28, 18);
    ctx.fillStyle = "#b5542d";
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy - 2); ctx.lineTo(cx, cy - 18); ctx.lineTo(cx + 18, cy - 2);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#ffd97a";
    ctx.fillRect(cx - 3, cy + 4, 7, 9);
    const glow = 0.5 + Math.sin(time * 3 + x) * 0.2;
    ctx.fillStyle = "rgba(255,190,80," + glow.toFixed(2) + ")";
    ctx.beginPath(); ctx.arc(cx + 16, cy - 8, 4, 0, Math.PI * 2); ctx.fill();
  } else if (ch === "G") {
    ctx.fillStyle = "#6b5a1d";
    ctx.fillRect(px + 6, py + 8, 8, TILE - 12);
    ctx.fillRect(px + TILE - 14, py + 8, 8, TILE - 12);
    ctx.fillRect(px + 6, py + 6, TILE - 12, 8);
    ctx.fillStyle = "#fff3c4";
    ctx.font = "800 20px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("G", cx, cy + 14);
  } else if (ch === "X") {
    ctx.strokeStyle = "#7c5a1d"; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy + 10); ctx.lineTo(cx + 12, cy - 10);
    ctx.moveTo(cx + 2, cy - 12); ctx.lineTo(cx + 13, cy - 11); ctx.lineTo(cx + 12, cy);
    ctx.stroke();
    ctx.fillStyle = "#5a4310";
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SAFE", cx, py + TILE - 6);
  } else if (ch === "=") {
    ctx.fillStyle = "rgba(90,70,40,0.35)";
    ctx.fillRect(px + 4, cy - 9, TILE - 8, 3);
    ctx.fillRect(px + 4, cy + 7, TILE - 8, 3);
  }
  ctx.strokeStyle = "rgba(20,26,18,0.35)"; ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}

function drawEmberTile(ctx, x, y, time) {
  const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE;
  ctx.fillStyle = "rgba(230,90,20,0.35)";
  ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
  for (let i = 0; i < 3; i++) {
    const fx = px + 12 + i * 15 + Math.sin(time * 6 + i * 2 + x) * 2;
    const fh = 12 + Math.sin(time * 9 + i * 3 + y) * 5;
    ctx.fillStyle = i === 1 ? "#ffb347" : "#e4572e";
    ctx.beginPath();
    ctx.moveTo(fx - 5, py + TILE - 8);
    ctx.quadraticCurveTo(fx, py + TILE - 8 - fh, fx + 5, py + TILE - 8);
    ctx.closePath(); ctx.fill();
  }
}

// --- Unit figures: one silhouette per class ---

export function drawUnitFigure(ctx, cls, side, cx, cy, scale, time, opts = {}) {
  const c = CLASSES[cls];
  const s = scale * (cls === "brute" || cls === "cinderlord" ? 1.18 : 1);
  const bob = opts.still ? 0 : Math.sin(time * 3 + cx * 0.05) * 1.2;
  const flyLift = c.fly ? -7 + Math.sin(time * 4 + cx) * 2 : 0;
  const y = cy + bob + flyLift;
  const body = side === "enemy" ? c.dark : c.color;
  const trim = side === "enemy" ? "#e4572e" : GOLD;
  ctx.save();
  ctx.translate(cx, y);
  ctx.scale(s, s);
  if (opts.dim) ctx.globalAlpha = 0.55;

  // wings behind the skyrider
  if (cls === "skyrider") {
    const flap = Math.sin(time * 7) * 6;
    ctx.fillStyle = "#e6dcf5";
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 3, -6);
      ctx.quadraticCurveTo(dir * 24, -20 - flap, dir * 27, -4 - flap);
      ctx.quadraticCurveTo(dir * 15, -2, dir * 4, 4);
      ctx.closePath(); ctx.fill();
    }
  }
  // banner / standard behind the bearer
  if (cls === "banneret" || cls === "ashknight") {
    ctx.strokeStyle = "#4a3520"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-11, 16); ctx.lineTo(-11, -30); ctx.stroke();
    const wave = Math.sin(time * 5 + cx) * 3;
    ctx.fillStyle = cls === "banneret" ? "#c0392b" : "#2e2e3a";
    ctx.beginPath();
    ctx.moveTo(-11, -30);
    ctx.quadraticCurveTo(2, -33 + wave, 13, -28 + wave);
    ctx.quadraticCurveTo(2, -23 + wave, -11, -19);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(-2, -26 + wave * 0.5, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  // cloak / body
  const wide = cls === "warden" || cls === "brute" ? 13 : 10;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-wide, 17);
  ctx.quadraticCurveTo(-wide - 1, -4, -6, -10);
  ctx.lineTo(6, -10);
  ctx.quadraticCurveTo(wide + 1, -4, wide, 17);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(-wide, 12, wide * 2, 5);
  // belt / trim
  ctx.fillStyle = trim;
  ctx.fillRect(-7, 3, 14, 3);
  // head
  ctx.fillStyle = "#f0c8a0";
  ctx.beginPath(); ctx.arc(0, -16, 7, 0, Math.PI * 2); ctx.fill();
  // headgear per class
  ctx.fillStyle = c.dark;
  if (cls === "pyromancer" || cls === "hexer") {
    ctx.beginPath();
    ctx.moveTo(-10, -19); ctx.lineTo(2, -36); ctx.lineTo(9, -19);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(-11, -20, 22, 3.5);
  } else if (cls === "archer" || cls === "shade" || cls === "cutthroat" || cls === "bowman") {
    ctx.beginPath();
    ctx.arc(0, -17, 8.5, Math.PI * 0.95, Math.PI * 2.05);
    ctx.lineTo(8, -8); ctx.lineTo(-8, -8);
    ctx.closePath(); ctx.fill();
  } else if (cls === "warden" || cls === "ashknight" || cls === "lancer" || cls === "raider" || cls === "brute") {
    ctx.beginPath(); ctx.arc(0, -17, 8, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillRect(-8, -18, 16, 3);
    if (cls === "lancer") { ctx.fillStyle = "#5b8dd9"; ctx.fillRect(-2, -30, 4, 8); }
    if (cls === "raider" || cls === "brute") {
      ctx.strokeStyle = "#e8dcc0"; ctx.lineWidth = 3;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(dir * 7, -20);
        ctx.quadraticCurveTo(dir * 14, -24, dir * 13, -30);
        ctx.stroke();
      }
    }
  } else if (cls === "cinderlord") {
    ctx.fillStyle = "#f39c12";
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 6 - 3, -21);
      ctx.quadraticCurveTo(i * 6, -34 - Math.abs(i) * -3, i * 6 + 3, -21);
      ctx.closePath(); ctx.fill();
    }
  } else {
    // hair
    ctx.beginPath(); ctx.arc(0, -18, 7.5, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
    if (cls === "tidecaller" || cls === "banneret") ctx.fillRect(-8, -18, 4, 14);
  }
  // eyes
  ctx.fillStyle = "#26221c";
  ctx.fillRect(-3.4, -17, 2, 2.4);
  ctx.fillRect(1.6, -17, 2, 2.4);

  // weapons
  ctx.lineCap = "round";
  if (cls === "banneret" || cls === "cinderlord") {
    ctx.strokeStyle = "#d7dee8"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(9, 6); ctx.lineTo(19, -10); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(6, 2); ctx.lineTo(12, 8); ctx.stroke();
  } else if (cls === "lancer" || cls === "skyrider" || cls === "ashknight") {
    ctx.strokeStyle = "#8a6a42"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(7, 14); ctx.lineTo(17, -22); ctx.stroke();
    ctx.fillStyle = "#d7dee8";
    ctx.beginPath();
    ctx.moveTo(17, -29); ctx.lineTo(13.5, -19); ctx.lineTo(20.5, -19);
    ctx.closePath(); ctx.fill();
    if (cls === "lancer") {
      ctx.fillStyle = "#2c4a7c";
      ctx.beginPath();
      ctx.moveTo(-14, -4); ctx.lineTo(-5, -4); ctx.lineTo(-5, 8);
      ctx.quadraticCurveTo(-9.5, 14, -14, 8);
      ctx.closePath(); ctx.fill();
    }
  } else if (cls === "archer" || cls === "bowman") {
    ctx.strokeStyle = "#7c5a38"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(13, -4, 13, -Math.PI * 0.42, Math.PI * 0.42); ctx.stroke();
    ctx.strokeStyle = "rgba(240,240,240,0.8)"; ctx.lineWidth = 1.2;
    const bx = 13 + Math.cos(Math.PI * 0.42) * 13, by = Math.sin(Math.PI * 0.42) * 13;
    ctx.beginPath(); ctx.moveTo(bx, -4 - by); ctx.lineTo(bx, -4 + by); ctx.stroke();
  } else if (cls === "pyromancer" || cls === "hexer" || cls === "tidecaller" || cls === "pilgrim") {
    ctx.strokeStyle = "#6a4a2c"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(11, 16); ctx.lineTo(13, -20); ctx.stroke();
    const orb = cls === "pyromancer" ? "#ff8c42" : cls === "hexer" ? "#bb8fce" : cls === "tidecaller" ? "#4ecdc4" : "#ffd97a";
    ctx.fillStyle = orb;
    ctx.beginPath(); ctx.arc(13, -24, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.beginPath(); ctx.arc(11.4, -25.6, 1.7, 0, Math.PI * 2); ctx.fill();
    if (cls === "pilgrim") {
      ctx.fillStyle = "#a67c52";
      rr(ctx, -17, -6, 10, 13, 3); ctx.fill();
    }
  } else if (cls === "warden" || cls === "raider" || cls === "brute") {
    ctx.strokeStyle = "#8a6a42"; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(10, 12); ctx.lineTo(17, -12); ctx.stroke();
    ctx.fillStyle = "#c8d2de";
    ctx.beginPath();
    ctx.moveTo(17, -16);
    ctx.quadraticCurveTo(27, -10, 24, 0);
    ctx.quadraticCurveTo(19, -4, 16, -4);
    ctx.closePath(); ctx.fill();
    if (cls === "warden") {
      ctx.fillStyle = "#5d6d7e";
      rr(ctx, -17, -8, 13, 24, 4); ctx.fill();
      ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
      rr(ctx, -17, -8, 13, 24, 4); ctx.stroke();
    }
  } else if (cls === "shade" || cls === "cutthroat") {
    ctx.strokeStyle = "#d7dee8"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(9, 4); ctx.lineTo(18, -4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-9, 6); ctx.lineTo(-17, 0); ctx.stroke();
  }
  ctx.restore();
}

function drawHpBar(ctx, cx, cy, w, hp, maxHp, side) {
  ctx.fillStyle = "rgba(10,12,16,0.75)";
  rr(ctx, cx - w / 2 - 1, cy - 1, w + 2, 7, 3); ctx.fill();
  const frac = Math.max(0, hp / maxHp);
  ctx.fillStyle = frac > 0.5 ? (side === "player" ? "#58d68d" : "#ec7063")
    : frac > 0.25 ? "#f5b041" : "#e74c3c";
  if (frac > 0) { rr(ctx, cx - w / 2, cy, w * frac, 5, 2.5); ctx.fill(); }
}

// --- Battle board ---

function drawBoard(ctx, view) {
  const { state, ui, time } = view;
  // frame
  ctx.fillStyle = "#10151f";
  rr(ctx, BOARD_X - 6, BOARD_Y - 6, COLS * TILE + 12, ROWS * TILE + 12, 10); ctx.fill();
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 2;
  rr(ctx, BOARD_X - 6, BOARD_Y - 6, COLS * TILE + 12, ROWS * TILE + 12, 10); ctx.stroke();

  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTerrainTile(ctx, state, x, y, time);
  for (const k of state.ember) {
    const [x, y] = k.split(",").map(Number);
    drawEmberTile(ctx, x, y, time);
  }

  // danger zone: hatched violet, board still readable underneath
  if (ui.dangerOn && ui.dangerSet) {
    ctx.fillStyle = "rgba(155,89,182,0.34)";
    for (const k of ui.dangerSet) {
      const [x, y] = k.split(",").map(Number);
      ctx.fillRect(BOARD_X + x * TILE + 1, BOARD_Y + y * TILE + 1, TILE - 2, TILE - 2);
    }
  }
  // move range: translucent blue with a bright rim
  if (ui.reachable) {
    for (const entry of ui.reachable.values()) {
      const px = BOARD_X + entry.x * TILE, py = BOARD_Y + entry.y * TILE;
      ctx.fillStyle = "rgba(52,152,219,0.38)";
      ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      ctx.strokeStyle = "rgba(133,193,233,0.85)"; ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);
    }
  }
  // attack range: red corner brackets + dot, never a solid wash
  if (ui.attackOverlay) {
    ctx.strokeStyle = "rgba(231,76,60,0.95)"; ctx.lineWidth = 3;
    ctx.fillStyle = "rgba(231,76,60,0.9)";
    for (const k of ui.attackOverlay) {
      const [x, y] = k.split(",").map(Number);
      const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE;
      const L = 13;
      ctx.beginPath();
      ctx.moveTo(px + 3, py + 3 + L); ctx.lineTo(px + 3, py + 3); ctx.lineTo(px + 3 + L, py + 3);
      ctx.moveTo(px + TILE - 3 - L, py + 3); ctx.lineTo(px + TILE - 3, py + 3); ctx.lineTo(px + TILE - 3, py + 3 + L);
      ctx.moveTo(px + TILE - 3, py + TILE - 3 - L); ctx.lineTo(px + TILE - 3, py + TILE - 3); ctx.lineTo(px + TILE - 3 - L, py + TILE - 3);
      ctx.moveTo(px + 3 + L, py + TILE - 3); ctx.lineTo(px + 3, py + TILE - 3); ctx.lineTo(px + 3, py + TILE - 3 - L);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  // banner aura ring
  const banner = bannerSource(state, "player");
  if (banner && banner.alive) {
    const [bx, by] = tileCenter(banner.x, banner.y);
    ctx.strokeStyle = "rgba(232,182,76," + (0.55 + Math.sin(time * 3) * 0.2).toFixed(2) + ")";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(bx, by, TILE * 2.05, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(20,16,6,0.78)";
    const label = "BANNER +15 HIT";
    ctx.font = "800 11px system-ui, sans-serif";
    const w = ctx.measureText(label).width + 14;
    rr(ctx, bx - w / 2, by - TILE * 2.05 - 11, w, 17, 8); ctx.fill();
    ctx.fillStyle = GOLD; ctx.textAlign = "center";
    ctx.fillText(label, bx, by - TILE * 2.05 + 2);
  }
  // objective marker
  const goal = objectiveTile(state);
  if (goal && !unitAt(state, goal.x, goal.y)) {
    const [gx, gy] = tileCenter(goal.x, goal.y);
    const pulse = 1 + Math.sin(time * 4) * 0.12;
    ctx.strokeStyle = "#fff3c4"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(gx, gy, 19 * pulse, 0, Math.PI * 2); ctx.stroke();
  }
  // path preview to hovered reachable tile
  if (ui.hoverPath && ui.hoverPath.length > 1) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    for (const [x, y] of ui.hoverPath.slice(1)) {
      const [cx, cy] = tileCenter(x, y);
      ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  // cursor / hover
  const focus = ui.cursor || ui.hover;
  if (focus) {
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.5;
    ctx.strokeRect(BOARD_X + focus.x * TILE + 2, BOARD_Y + focus.y * TILE + 2, TILE - 4, TILE - 4);
  }

  // units, back row first
  const sorted = [...state.units].filter((u) => u.alive).sort((a, b) => a.y - b.y);
  for (const u of sorted) {
    const [cx0, cy0] = tileCenter(u.x, u.y);
    const cx = cx0 + (u.ax || 0), cy = cy0 + (u.ay || 0);
    // shadow + side ring
    ctx.fillStyle = "rgba(0,0,0,0.30)";
    ctx.beginPath(); ctx.ellipse(cx, cy + 19, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = u.side === "player" ? "rgba(88,214,141,0.9)" : "rgba(231,76,60,0.95)";
    ctx.lineWidth = u.boss ? 3.5 : 2.5;
    ctx.beginPath(); ctx.ellipse(cx, cy + 19, 18, 7, 0, 0, Math.PI * 2); ctx.stroke();
    if (ui.selectedId === u.id) {
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath(); ctx.arc(cx, cy - 2, 27 + Math.sin(time * 5) * 2, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (ui.forecastTargetId === u.id) {
      ctx.strokeStyle = "#ff4757"; ctx.lineWidth = 3;
      const r = 24 + Math.sin(time * 6) * 2;
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * r, cy - 2 + dy * (r - 9));
        ctx.lineTo(cx + dx * r, cy - 2 + dy * r);
        ctx.lineTo(cx + dx * (r - 9), cy - 2 + dy * r);
        ctx.stroke();
      }
    }
    drawUnitFigure(ctx, u.cls, u.side, cx, cy - 2, 0.92, time, { dim: u.acted && state.phase === u.side });
    if (u.flash > 0) {
      ctx.fillStyle = "rgba(255,255,255," + Math.min(0.75, u.flash).toFixed(2) + ")";
      ctx.beginPath(); ctx.arc(cx, cy - 4, 22, 0, Math.PI * 2); ctx.fill();
    }
    drawHpBar(ctx, cx, cy + 24, 38, u.shownHp ?? u.hp, u.maxHp, u.side);
    // level pip
    ctx.fillStyle = "rgba(10,12,16,0.8)";
    ctx.beginPath(); ctx.arc(cx - 20, cy + 27, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = INK; ctx.font = "800 10px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(String(u.level), cx - 20, cy + 30.5);
    if (u.acted && state.phase === u.side) {
      ctx.fillStyle = "#58d68d"; ctx.font = "800 15px system-ui, sans-serif";
      ctx.fillText("✓", cx + 20, cy - 20);
    }
    if (u.boss || u.lord || u.id === "pilgrim") {
      ctx.font = "800 11px system-ui, sans-serif";
      const label = u.boss ? "★ " + u.name : u.name.split(" ")[0];
      const w = ctx.measureText(label).width + 12;
      const labelY = u.boss ? cy - 66 : cy - 52;
      const labelX = cx + (u.boss ? 16 : u.lord ? -14 : 0);
      ctx.fillStyle = "rgba(10,12,16,0.78)";
      rr(ctx, labelX - w / 2, labelY, w, 16, 8); ctx.fill();
      ctx.fillStyle = u.boss ? "#ffb347" : INK;
      ctx.fillText(label, labelX, labelY + 12);
    }
  }

  // particles + floating numbers
  for (const p of view.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of view.floaters) {
    ctx.globalAlpha = Math.max(0, 1 - f.age / f.life);
    ctx.font = "800 " + f.size + "px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 4; ctx.strokeStyle = "rgba(10,12,16,0.85)";
    ctx.strokeText(f.text, f.x, f.y - f.age * 42);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y - f.age * 42);
  }
  ctx.globalAlpha = 1;

  // phase banner sweep
  if (ui.bannerT > 0) {
    const t = ui.bannerT;
    const alpha = Math.min(1, t * 3, (1.6 - t) * 2);
    ctx.fillStyle = "rgba(13,17,26," + (0.55 * alpha).toFixed(2) + ")";
    ctx.fillRect(BOARD_X, BOARD_Y + ROWS * TILE / 2 - 44, COLS * TILE, 88);
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = ui.bannerKind === "enemy" ? "#ff8a75" : GOLD;
    ctx.font = "800 40px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText(ui.bannerText, BOARD_X + COLS * TILE / 2, BOARD_Y + ROWS * TILE / 2 + 14);
    ctx.globalAlpha = 1;
  }
}

function drawTopBar(ctx, view) {
  const { state, ui } = view;
  ctx.fillStyle = "#141a26";
  ctx.fillRect(0, 0, 1280, 58);
  ctx.fillStyle = GOLD;
  ctx.font = "800 25px Georgia, serif";
  ctx.textAlign = "left";
  ctx.fillText("EMBERBANNER", 20, 38);
  ctx.fillStyle = DIM;
  ctx.font = "600 14px system-ui, sans-serif";
  ctx.fillText(state.mission.place + " — " + state.mission.name, 232, 37);
  // turn + phase pill
  const phaseLabel = state.phase === "player" ? "PLAYER PHASE" : "ENEMY PHASE";
  ctx.fillStyle = state.phase === "player" ? "#1e5631" : "#6e2118";
  rr(ctx, 800, 11, 300, 36, 18); ctx.fill();
  ctx.strokeStyle = state.phase === "player" ? "#58d68d" : "#ff8a75"; ctx.lineWidth = 1.5;
  rr(ctx, 800, 11, 300, 36, 18); ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = "800 17px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("TURN " + state.turn + "  ·  " + phaseLabel, 950, 35);
  drawButton(ctx, view, "help", 1116, 11, 66, 36, "? Help");
  drawButton(ctx, view, "mute", 1192, 11, 66, 36, ui.muted ? "Muted" : "Sound");
}

function drawBottomStrip(ctx, view) {
  const { state, ui } = view;
  const y = 624;
  panel(ctx, 14, y, 714, 82, null);
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = "700 14.5px system-ui, sans-serif";
  const msg = ui.message || "Click a hero to move. Blue = move range, red brackets = attack range.";
  wrapText(ctx, msg, 30, y + 27, 545, 19, 2);
  ctx.fillStyle = DIM;
  ctx.font = "600 12.5px system-ui, sans-serif";
  ctx.fillText("Mouse select/move/strike · Tab next hero · E end turn · R danger · Esc cancel · H help", 30, y + 68);
  // terrain readout for hovered tile
  if (ui.hover) {
    const ch = terrainChar(state, ui.hover.x, ui.hover.y);
    const t = TERRAIN[ch];
    const ember = state.ember.has(key(ui.hover.x, ui.hover.y));
    ctx.fillStyle = GOLD;
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText((ember ? "Burning " : "") + t.name + (ember ? " · 3 dmg/turn" : ""), 712, y + 68);
    ctx.textAlign = "left";
  }
}

// --- Right-hand panels ---

function drawTurnOrder(ctx, view) {
  const { state, ui, time } = view;
  const x = PANEL_X, y = BOARD_Y;
  panel(ctx, x, y, PANEL_W, 84, "TURN ORDER");
  const heroes = livingUnits(state, "player");
  const foes = livingUnits(state, "enemy");
  const chip = (u, cx, cy) => {
    const done = u.acted && state.phase === u.side;
    const active = ui.activeEnemyId === u.id || ui.selectedId === u.id;
    ctx.fillStyle = done ? "#252c3d" : CLASSES[u.cls].dark;
    rr(ctx, cx, cy, 30, 40, 7); ctx.fill();
    ctx.strokeStyle = active ? "#ffffff" : u.side === "player" ? "#58d68d" : "#e74c3c";
    ctx.lineWidth = active ? 2.5 : 1.5;
    rr(ctx, cx, cy, 30, 40, 7); ctx.stroke();
    drawUnitFigure(ctx, u.cls, u.side, cx + 15, cy + 19, 0.46, time, { dim: done, still: true });
    if (done) {
      ctx.fillStyle = "#58d68d"; ctx.font = "800 13px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("✓", cx + 24, cy + 13);
    }
    drawHpBar(ctx, cx + 15, cy + 33, 22, u.hp, u.maxHp, u.side);
  };
  let cx = x + 14;
  for (const u of heroes) { chip(u, cx, y + 30); cx += 34; }
  ctx.fillStyle = GOLD;
  ctx.font = "800 17px system-ui, sans-serif"; ctx.textAlign = "center";
  ctx.fillText("▶", cx + 8, y + 56);
  cx += 24;
  const maxFoeChips = Math.floor((x + PANEL_W - 12 - cx) / 34);
  foes.slice(0, maxFoeChips).forEach((u) => { chip(u, cx, y + 30); cx += 34; });
  if (foes.length > maxFoeChips) {
    ctx.fillStyle = "#ff8a75"; ctx.font = "800 14px system-ui, sans-serif";
    ctx.fillText("+" + (foes.length - maxFoeChips), cx + 12, y + 56);
  }
  ctx.fillStyle = DIM; ctx.font = "700 11.5px system-ui, sans-serif"; ctx.textAlign = "right";
  ctx.fillText(state.phase === "player" ? "your heroes act, then the Ashen" : "the Ashen are moving…", x + PANEL_W - 14, y + 20);
}

function objectiveProgress(state) {
  const m = state.mission;
  if (m.kind === "rout") return livingUnits(state, "enemy").length + " enemies remain";
  if (m.kind === "boss") {
    const boss = state.units.find((u) => u.boss);
    return boss ? boss.name + ": " + Math.max(0, boss.hp) + " / " + boss.maxHp + " HP" : "";
  }
  if (m.kind === "defend") return "Survive " + Math.max(0, m.defendTurns - state.turn + 1) + " more turn(s) · village must not fall";
  if (m.kind === "seize") return "Stand on the gate (G) and end that hero's action";
  if (m.kind === "escort") {
    const p = state.units.find((u) => u.id === "pilgrim");
    return p ? "Ansa: " + Math.max(0, p.hp) + " / " + p.maxHp + " HP · reach the SAFE road" : "";
  }
  return "";
}

function drawObjective(ctx, view) {
  const { state } = view;
  const x = PANEL_X, y = BOARD_Y + 90;
  panel(ctx, x, y, PANEL_W, 56, "OBJECTIVE");
  ctx.fillStyle = INK; ctx.font = "700 15px system-ui, sans-serif"; ctx.textAlign = "left";
  ctx.fillText(state.mission.objective, x + 14, y + 40);
  ctx.fillStyle = GOLD; ctx.font = "700 12.5px system-ui, sans-serif"; ctx.textAlign = "right";
  ctx.fillText(objectiveProgress(state), x + PANEL_W - 14, y + 20);
}

function statLine(ctx, x, y, label, value) {
  ctx.fillStyle = DIM; ctx.font = "700 12px system-ui, sans-serif"; ctx.textAlign = "left";
  ctx.fillText(label, x, y);
  ctx.fillStyle = INK; ctx.font = "800 14px system-ui, sans-serif";
  ctx.fillText(String(value), x + 44, y);
}

function drawUnitPanel(ctx, view) {
  const { state, ui, time } = view;
  const x = PANEL_X, y = BOARD_Y + 152, h = 216;
  if (ui.forecast) { drawForecastPanel(ctx, view, x, y, h); return; }
  const u = ui.focusUnit;
  panel(ctx, x, y, PANEL_W, h, u ? (u.side === "player" ? "HERO" : "ENEMY") : "INSPECT");
  if (!u) {
    ctx.fillStyle = DIM; ctx.font = "600 14.5px system-ui, sans-serif"; ctx.textAlign = "left";
    wrapText(ctx, "Hover or click any unit to inspect it. Select a hero to see blue move range and red attack range; hover an enemy in range for a full damage forecast.", x + 16, y + 52, PANEL_W - 32, 21, 5);
    ctx.fillStyle = GOLD; ctx.font = "800 13px system-ui, sans-serif";
    ctx.fillText("8 hero classes · 6 missions · banner morale · burning tiles", x + 16, y + h - 18);
    return;
  }
  const c = CLASSES[u.cls];
  ctx.fillStyle = u.side === "player" ? "#26314a" : "#3d2630";
  rr(ctx, x + 14, y + 30, 92, 104, 10); ctx.fill();
  ctx.strokeStyle = u.side === "player" ? "#58d68d" : "#e74c3c"; ctx.lineWidth = 1.5;
  rr(ctx, x + 14, y + 30, 92, 104, 10); ctx.stroke();
  drawUnitFigure(ctx, u.cls, u.side, x + 60, y + 86, 1.55, time, {});
  ctx.fillStyle = INK; ctx.font = "800 21px Georgia, serif"; ctx.textAlign = "left";
  ctx.fillText(u.name, x + 122, y + 52);
  ctx.fillStyle = GOLD; ctx.font = "700 14px system-ui, sans-serif";
  ctx.fillText(c.name + " · Lv " + u.level + (u.lord ? " · ★ banner lord" : "") + (u.boss ? " · ★ boss" : ""), x + 122, y + 74);
  // HP + XP bars
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  rr(ctx, x + 122, y + 86, 240, 15, 7); ctx.fill();
  ctx.fillStyle = u.hp / u.maxHp > 0.35 ? "#58d68d" : "#e74c3c";
  if (u.hp > 0) { rr(ctx, x + 122, y + 86, 240 * u.hp / u.maxHp, 15, 7); ctx.fill(); }
  ctx.fillStyle = "#10151f"; ctx.font = "800 12px system-ui, sans-serif"; ctx.textAlign = "center";
  ctx.fillText("HP " + Math.max(0, u.hp) + " / " + u.maxHp, x + 242, y + 97.5);
  if (u.heroId) {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    rr(ctx, x + 122, y + 108, 240, 9, 4.5); ctx.fill();
    ctx.fillStyle = "#5dade2";
    if (u.xp > 0) { rr(ctx, x + 122, y + 108, 240 * u.xp / 100, 9, 4.5); ctx.fill(); }
    ctx.fillStyle = DIM; ctx.font = "700 11px system-ui, sans-serif"; ctx.textAlign = "left";
    ctx.fillText("XP " + u.xp + " / 100", x + 370, y + 116);
  }
  const range = u.range[0] === u.range[1] ? String(u.range[0]) : u.range[0] + "-" + u.range[1];
  statLine(ctx, x + 122, y + 140, "ATK", u.atk);
  statLine(ctx, x + 205, y + 140, "DEF", u.def);
  statLine(ctx, x + 288, y + 140, "SPD", u.spd);
  statLine(ctx, x + 371, y + 140, "SKL", u.skl);
  statLine(ctx, x + 122, y + 164, "MOV", u.move + (u.fly ? " fly" : ""));
  statLine(ctx, x + 205, y + 164, "RNG", range);
  ctx.fillStyle = DIM; ctx.font = "700 12px system-ui, sans-serif";
  ctx.fillText("WEAPON", x + 288, y + 164);
  ctx.fillStyle = INK; ctx.font = "800 14px system-ui, sans-serif";
  ctx.fillText(u.weapon, x + 352, y + 164);
  if (u.side === "player") {
    ctx.fillStyle = DIM; ctx.font = "700 12px system-ui, sans-serif";
    ctx.fillText("TONICS", x + 430, y + 164);
    ctx.fillStyle = INK; ctx.font = "800 14px system-ui, sans-serif";
    ctx.fillText(String(u.tonics), x + 488, y + 164);
  }
  ctx.fillStyle = GOLD; ctx.font = "800 13.5px system-ui, sans-serif"; ctx.textAlign = "left";
  ctx.fillText("✦ " + c.ability, x + 16, y + 188);
  ctx.fillStyle = DIM; ctx.font = "600 13px system-ui, sans-serif";
  wrapText(ctx, c.desc, x + 16, y + 206, PANEL_W - 32, 17, 1);
  void state;
}

function forecastSide(ctx, x, y, unit, fc, isCounter, time) {
  const c = CLASSES[unit.cls];
  ctx.fillStyle = unit.side === "player" ? "#26314a" : "#3d2630";
  rr(ctx, x, y, 66, 76, 9); ctx.fill();
  drawUnitFigure(ctx, unit.cls, unit.side, x + 33, y + 44, 1.05, time, { still: true });
  ctx.fillStyle = INK; ctx.font = "800 14.5px system-ui, sans-serif"; ctx.textAlign = "left";
  ctx.fillText(unit.name, x + 76, y + 20);
  ctx.fillStyle = DIM; ctx.font = "700 12px system-ui, sans-serif";
  ctx.fillText(c.name + " · HP " + Math.max(0, unit.hp) + "/" + unit.maxHp, x + 76, y + 38);
  if (!fc) {
    ctx.fillStyle = "#ff8a75"; ctx.font = "800 15px system-ui, sans-serif";
    ctx.fillText("No counterattack — out of range", x + 76, y + 62);
    return;
  }
  ctx.fillStyle = GOLD; ctx.font = "800 19px system-ui, sans-serif";
  const strikes = fc.strikes === 2 ? " ×2" : "";
  ctx.fillText(fc.dmg + " dmg" + strikes, x + 76, y + 64);
  ctx.fillStyle = INK; ctx.font = "800 15px system-ui, sans-serif";
  ctx.fillText(fc.hit + "% hit", x + 196, y + 64);
  ctx.fillStyle = fc.crit >= 20 ? "#ffb347" : DIM;
  ctx.fillText(fc.crit + "% crit", x + 282, y + 64);
  if (isCounter) {
    ctx.fillStyle = DIM; ctx.font = "700 11.5px system-ui, sans-serif";
    ctx.fillText("counterattack", x + 360, y + 20);
  }
}

function drawForecastPanel(ctx, view, x, y, h) {
  const { ui, time } = view;
  const fc = ui.forecast;
  panel(ctx, x, y, PANEL_W, h, "COMBAT FORECAST");
  ctx.fillStyle = fc.lethal ? "#ff8a75" : DIM;
  ctx.font = "800 12.5px system-ui, sans-serif"; ctx.textAlign = "right";
  ctx.fillText(fc.lethal ? "⚠ LETHAL if it lands" : "distance " + fc.dist, x + PANEL_W - 14, y + 20);
  forecastSide(ctx, x + 14, y + 28, fc.attacker, fc, false, time);
  ctx.fillStyle = GOLD; ctx.font = "800 16px Georgia, serif"; ctx.textAlign = "center";
  ctx.fillText("— vs —", x + PANEL_W / 2, y + 116);
  forecastSide(ctx, x + 14, y + 120, fc.defender, fc.counter, true, time);
  const notes = [...(fc.notes || []), ...((fc.counter && fc.counter.notes) || [])];
  const unique = [...new Set(notes)].slice(0, 3);
  if (unique.length) {
    ctx.fillStyle = DIM; ctx.font = "700 12px system-ui, sans-serif"; ctx.textAlign = "left";
    ctx.fillText(unique.join(" · "), x + 14, y + h - 8);
  }
}

function drawActions(ctx, view) {
  const { ui } = view;
  const x = PANEL_X, y = BOARD_Y + 374;
  const actions = ui.actions || [];
  if (!actions.length) {
    panel(ctx, x, y, PANEL_W, 64, "ACTIONS");
    ctx.fillStyle = DIM; ctx.font = "600 13.5px system-ui, sans-serif"; ctx.textAlign = "left";
    ctx.fillText(ui.mode === "enemy" ? "Enemy phase — watch the turn order…" : "Select a hero to act.", x + 14, y + 42);
    return;
  }
  const n = actions.length;
  const gap = 8;
  const w = (PANEL_W - gap * (n - 1)) / n;
  actions.forEach((a, i) => {
    drawButton(ctx, view, a.id, x + i * (w + gap), y, w, 64, a.label, a);
  });
}

function drawLog(ctx, view) {
  const { state } = view;
  const x = PANEL_X, y = BOARD_Y + 444, h = 96;
  panel(ctx, x, y, PANEL_W, h, "BATTLE LOG");
  const colors = {
    story: "#d9c9a3", info: DIM, hit: INK, crit: "#ffb347", miss: "#a9cce3",
    death: "#ff8a75", heal: "#82e0aa", level: "#5dade2", warn: "#f5b041",
    victory: GOLD, defeat: "#ff8a75",
  };
  ctx.font = "600 12.5px system-ui, sans-serif"; ctx.textAlign = "left";
  let ly = y + 38;
  for (const entry of state.log.slice(-4)) {
    ctx.fillStyle = colors[entry.kind] || DIM;
    ly = wrapText(ctx, "• " + entry.text, x + 14, ly, PANEL_W - 28, 15, 1);
  }
}

export function drawBattle(ctx, view) {
  ctx.fillStyle = "#141a26";
  ctx.fillRect(0, 0, 1280, 720);
  const shake = view.ui.shake || 0;
  ctx.save();
  if (shake > 0.01) {
    const t = view.time * 55;
    ctx.translate(Math.sin(t * 1.7) * shake * 9, Math.cos(t * 2.3) * shake * 7);
  }
  drawBoard(ctx, view);
  ctx.restore();
  drawTopBar(ctx, view);
  drawBottomStrip(ctx, view);
  drawTurnOrder(ctx, view);
  drawObjective(ctx, view);
  drawUnitPanel(ctx, view);
  drawActions(ctx, view);
  drawLog(ctx, view);
  if (view.ui.helpOn) drawHelp(ctx, view);
  if (view.screen === "summary") drawSummary(ctx, view);
}

// --- Campaign, summary, help ---

export function drawCampaign(ctx, view) {
  const { campaign, ui, time } = view;
  // dusk sky backdrop with a banner silhouette
  const grad = ctx.createLinearGradient(0, 0, 0, 720);
  grad.addColorStop(0, "#1b2340");
  grad.addColorStop(0.55, "#4a2c3d");
  grad.addColorStop(1, "#8a4a2b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 720);
  ctx.fillStyle = "rgba(255,214,140,0.9)";
  ctx.beginPath(); ctx.arc(1130, 120, 46, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(20,16,28,0.85)";
  ctx.beginPath();
  ctx.moveTo(0, 720); ctx.lineTo(0, 620); ctx.lineTo(240, 560); ctx.lineTo(520, 630);
  ctx.lineTo(820, 565); ctx.lineTo(1080, 635); ctx.lineTo(1280, 590); ctx.lineTo(1280, 720);
  ctx.closePath(); ctx.fill();

  ctx.textAlign = "left";
  ctx.fillStyle = GOLD;
  ctx.font = "800 52px Georgia, serif";
  ctx.fillText("EMBERBANNER", 36, 72);
  ctx.fillStyle = INK;
  ctx.font = "italic 600 19px Georgia, serif";
  ctx.fillText("Hold the banner. Mind the ground. Bring everyone home.", 38, 102);
  ctx.font = "700 14px system-ui, sans-serif";
  ctx.fillStyle = DIM;
  ctx.fillText("6 missions · 8 hero classes · banner morale · terrain that fights back · permadeath", 38, 126);

  // mission cards, 2 x 3
  MISSIONS.forEach((m, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 36 + col * 330, y = 148 + row * 132, w = 316, h = 118;
    const locked = i + 1 > campaign.unlocked;
    const cleared = campaign.cleared[i];
    const hover = ui.hoverMission === i && !locked;
    ctx.fillStyle = locked ? "rgba(24,28,40,0.88)" : hover ? "rgba(52,64,92,0.95)" : "rgba(29,36,51,0.94)";
    rr(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = cleared ? GOLD : hover ? "#ffffff" : PANEL_EDGE;
    ctx.lineWidth = hover ? 2.5 : 1.5;
    rr(ctx, x, y, w, h, 12); ctx.stroke();
    ctx.fillStyle = locked ? "#6b7280" : GOLD;
    ctx.font = "800 12px system-ui, sans-serif";
    ctx.fillText(m.place.toUpperCase(), x + 16, y + 24);
    ctx.fillStyle = locked ? "#8a8f9c" : INK;
    ctx.font = "800 23px Georgia, serif";
    ctx.fillText(locked ? "🔒 " + m.name : m.name, x + 16, y + 52);
    ctx.fillStyle = locked ? "#6b7280" : DIM;
    ctx.font = "600 13px system-ui, sans-serif";
    wrapText(ctx, locked ? "Clear the previous chapter to unlock." : m.objective, x + 16, y + 76, w - 32, 17, 2);
    if (cleared) {
      ctx.fillStyle = GOLD; ctx.font = "800 16px system-ui, sans-serif"; ctx.textAlign = "right";
      ctx.fillText("★".repeat(cleared) + "☆".repeat(3 - cleared), x + w - 14, y + 26);
      ctx.textAlign = "left";
    }
    if (!locked) view.buttons.push({ id: "mission-" + i, x, y, w, h });
  });

  // roster panel
  const rx = 712, ry = 148, rw = 532, rh = 396;
  panel(ctx, rx, ry, rw, rh, "YOUR COMPANY — fallen heroes stay fallen");
  campaign.roster.forEach((r, i) => {
    const y = ry + 34 + i * 45;
    const c = CLASSES[r.cls];
    if (i % 2 === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.045)";
      rr(ctx, rx + 10, y - 4, rw - 20, 43, 8); ctx.fill();
    }
    drawUnitFigure(ctx, r.cls, "player", rx + 38, y + 20, 0.72, time, { dim: !r.alive, still: true });
    ctx.textAlign = "left";
    ctx.fillStyle = r.alive ? INK : "#ff8a75";
    ctx.font = "800 15.5px system-ui, sans-serif";
    ctx.fillText(r.name + (r.lord ? " ★" : ""), rx + 72, y + 15);
    ctx.fillStyle = DIM; ctx.font = "700 12.5px system-ui, sans-serif";
    ctx.fillText(c.name + " · Lv " + r.level + " · " + c.ability, rx + 72, y + 33);
    ctx.textAlign = "right";
    ctx.fillStyle = r.alive ? GOLD : "#ff8a75";
    ctx.font = "800 13px system-ui, sans-serif";
    const hp = c.hp + r.bonus.hp, atk = c.atk + r.bonus.atk;
    ctx.fillText(r.alive ? "HP " + hp + " · ATK " + atk + " · MOV " + c.move : "FALLEN", rx + rw - 18, y + 24);
    ctx.textAlign = "left";
  });

  ctx.fillStyle = INK;
  ctx.font = "700 15px system-ui, sans-serif";
  ctx.fillText("Click a chapter to march. Mira's banner gives +15 hit to allies within 2 tiles — position is everything.", 36, 580);
  ctx.fillStyle = DIM;
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.fillText("Keyboard + mouse · H for help · M for sound · Progress, levels and the fallen are kept between chapters.", 36, 604);
  drawButton(ctx, view, "reset", 976, 566, 130, 36, ui.resetArmed ? "Click again!" : "New campaign");
  drawButton(ctx, view, "help", 1116, 566, 66, 36, "? Help");
  drawButton(ctx, view, "mute", 1192, 566, 66, 36, ui.muted ? "Muted" : "Sound");
  if (ui.helpOn) drawHelp(ctx, view);
}

function drawSummary(ctx, view) {
  const { state } = view;
  const won = state.over === "victory";
  ctx.fillStyle = "rgba(10,13,20,0.72)";
  ctx.fillRect(0, 0, 1280, 720);
  const x = 340, y = 118, w = 600, h = 470;
  ctx.fillStyle = PANEL_BG;
  rr(ctx, x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = won ? GOLD : "#e74c3c"; ctx.lineWidth = 3;
  rr(ctx, x, y, w, h, 16); ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = won ? GOLD : "#ff8a75";
  ctx.font = "800 52px Georgia, serif";
  ctx.fillText(won ? "VICTORY" : "DEFEAT", x + w / 2, y + 74);
  ctx.fillStyle = INK;
  ctx.font = "italic 600 17px Georgia, serif";
  wrapText(ctx, state.overReason, x + w / 2, y + 108, w - 120, 22, 2);
  ctx.textAlign = "left";
  const rows = [
    ["Chapter", state.mission.name],
    ["Turns taken", String(state.turn)],
    ["Enemies defeated", String(state.stats.kills)],
    ["Heroes fallen", String(state.stats.losses)],
    ["Damage dealt", String(state.stats.damageDealt)],
    ["Heals & rallies", String(state.stats.heals)],
    ["Heroes standing", livingUnits(state, "player").length + " of " + state.units.filter((u) => u.side === "player").length],
  ];
  rows.forEach(([label, value], i) => {
    const ry = y + 158 + i * 30;
    if (i % 2 === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      rr(ctx, x + 60, ry - 19, w - 120, 27, 6); ctx.fill();
    }
    ctx.fillStyle = DIM; ctx.font = "700 14.5px system-ui, sans-serif";
    ctx.fillText(label, x + 76, ry);
    ctx.fillStyle = INK; ctx.font = "800 15.5px system-ui, sans-serif"; ctx.textAlign = "right";
    ctx.fillText(value, x + w - 76, ry);
    ctx.textAlign = "left";
  });
  let ly = y + 158 + rows.length * 30 + 8;
  ctx.fillStyle = "#5dade2"; ctx.font = "700 13.5px system-ui, sans-serif";
  for (const line of state.stats.levelUps.slice(-3)) {
    ctx.fillText("✦ " + line, x + 76, ly);
    ly += 19;
  }
  if (won && state.missionIdx + 1 < MISSIONS.length) {
    drawButton(ctx, view, "next-mission", x + 60, y + h - 72, 220, 48, "Next chapter ▶", { primary: true });
    drawButton(ctx, view, "replay", x + 296, y + h - 72, 140, 48, "Replay");
    drawButton(ctx, view, "campaign", x + 452, y + h - 72, 128, 48, "Campaign");
  } else if (won) {
    ctx.fillStyle = GOLD; ctx.font = "800 17px Georgia, serif"; ctx.textAlign = "center";
    ctx.fillText("The vale is free. The banner still flies.", x + w / 2, y + h - 92);
    ctx.textAlign = "left";
    drawButton(ctx, view, "replay", x + 150, y + h - 72, 160, 48, "Replay finale");
    drawButton(ctx, view, "campaign", x + 330, y + h - 72, 160, 48, "Campaign", { primary: true });
  } else {
    drawButton(ctx, view, "replay", x + 130, y + h - 72, 180, 48, "Retry chapter", { primary: true });
    drawButton(ctx, view, "campaign", x + 330, y + h - 72, 160, 48, "Campaign");
  }
}

function drawHelp(ctx, view) {
  ctx.fillStyle = "rgba(10,13,20,0.78)";
  ctx.fillRect(0, 0, 1280, 720);
  const x = 240, y = 70, w = 800, h = 580;
  panel(ctx, x, y, w, h, null);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, 12); ctx.stroke();
  ctx.fillStyle = GOLD; ctx.font = "800 30px Georgia, serif"; ctx.textAlign = "left";
  ctx.fillText("How to command the Emberbanner", x + 32, y + 48);
  const lines = [
    ["Goal", "Win each chapter's objective. If Mira Vale falls, the chapter is lost. Fallen heroes stay fallen."],
    ["Your turn", "Click a hero: blue tiles are where they can move, red brackets where they can strike. Click a tile to move, then choose Attack / Heal / Rally / Tonic / Wait. Undo takes the move back."],
    ["Forecast", "Hover or click an enemy in range to see damage, hit %, crit % and the counterattack before you commit. Click again (or press Enter) to strike. The log explains every miss."],
    ["Banner", "Allies within 2 tiles of Mira gain +15 hit (gold ring). Keep the company near the banner — but not bunched up for hexers."],
    ["Terrain", "Forest +20 avoid · Hill +15 hit (archers +1 range) · Fort +2 def and heals 4 · Road is exposed · River blocks all but the Skyrider · Burning tiles deal 3 damage at turn start."],
    ["Combos", "Warden guards neighbours (-3 dmg) · Lancer charges (+4 after moving 3+) · Shade crits from forest · Pyromancer ignites tiles · Tidecaller mends · Skyrider crosses anything."],
    ["Keys", "Arrows/WASD cursor · Enter confirm · Tab next hero · E end turn · R danger zone · Esc cancel · M sound · H this help."],
  ];
  let ly = y + 86;
  for (const [head, body] of lines) {
    ctx.fillStyle = GOLD; ctx.font = "800 15px system-ui, sans-serif";
    ctx.fillText(head, x + 32, ly);
    ctx.fillStyle = INK; ctx.font = "600 14.5px system-ui, sans-serif";
    ly = wrapText(ctx, body, x + 150, ly, w - 182, 20, 3) + 14;
  }
  drawButton(ctx, view, "help", x + w / 2 - 70, y + h - 62, 140, 42, "Close", { primary: true });
}
