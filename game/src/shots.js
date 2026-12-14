// Deterministic screenshot staging: ?shot=cover|campaign|boss|victory&seed=7 builds the
// exact battle each screenshot shows — same positions, HP, log and forecast every time,
// with the clock frozen so the render is identical on every capture.

import { reachableTiles, attackOverlayTiles, forecastCombat, key } from "./world.js";
import { tileCenter } from "./render.js";

function setRoster(campaign, levels, fallenId) {
  campaign.roster.forEach((r, i) => {
    r.level = levels[i] || 1;
    r.xp = 20 + i * 9;
    r.bonus = {
      hp: (r.level - 1) * 2, atk: Math.floor((r.level - 1) * 0.7),
      def: Math.floor((r.level - 1) / 2), spd: Math.floor((r.level - 1) / 2),
      skl: Math.floor((r.level - 1) / 2),
    };
    r.alive = r.heroId !== fallenId;
  });
}

function place(state, id, x, y, hp, acted = false) {
  const u = state.units.find((unit) => unit.id === id);
  if (!u) return null;
  u.x = x; u.y = y;
  if (hp !== undefined) { u.hp = hp; u.shownHp = hp; }
  u.acted = acted;
  return u;
}
function placeEnemy(state, index, x, y, hp) {
  const foes = state.units.filter((u) => u.side === "enemy");
  const u = foes[index];
  if (!u) return null;
  u.x = x; u.y = y;
  if (hp !== undefined) { u.hp = hp; u.shownHp = hp; }
  return u;
}

function selectForForecast(view, unit, foe, message) {
  const { state, ui } = view;
  ui.selectedId = unit.id;
  ui.mode = "target";
  ui.targetKind = "attack";
  ui.targetIds = [foe.id];
  ui.reachable = reachableTiles(state, unit);
  ui.attackOverlay = attackOverlayTiles(state, unit, ui.reachable);
  ui.forecast = forecastCombat(state, unit, foe, unit.x, unit.y, 0);
  ui.forecastTargetId = foe.id;
  ui.focusUnit = foe;
  ui.cursor = { x: foe.x, y: foe.y };
  ui.hover = { x: foe.x, y: foe.y };
  ui.message = typeof message === "function" ? message(ui.forecast) : message;
}

function sparkles(view, x, y, color, count) {
  const [cx, cy] = tileCenter(x, y);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    view.particles.push({
      x: cx + Math.cos(a) * (10 + (i % 3) * 7),
      y: cy - 8 + Math.sin(a) * (8 + (i % 4) * 5),
      vx: 0, vy: 0, r: 2.6, color, age: 0.1, life: 0.9,
    });
  }
}

export function stageShot(view, name, seed, beginMission) {
  view.frozen = true;
  view.time = 1.37;
  view.mouse = null;
  view.particles = [];
  view.floaters = [];
  const campaign = view.campaign;
  campaign.unlocked = 6;
  campaign.cleared = { 0: 3, 1: 2, 2: 3, 3: 1 };
  setRoster(campaign, [4, 4, 5, 4, 4, 3, 4, 3], name === "campaign" ? "wren" : null);
  void seed;

  if (name === "campaign") {
    view.screen = "campaign";
    view.state = null;
    view.ui.hoverMission = 4;
    view.ui.helpOn = false;
    return;
  }

  if (name === "boss") {
    beginMission(4, 99);
    const state = view.state;
    state.turn = 4;
    place(state, "h-mira", 8, 4, 21);
    place(state, "h-tomas", 7, 4, 18, true);
    place(state, "h-sella", 5, 2, 16, true);
    const ignis = place(state, "h-ignis", 9, 5, 20);
    place(state, "h-nami", 5, 4, 22);
    place(state, "h-vesper", 8, 2, 19, true);
    place(state, "h-bram", 6, 4, 27);
    const boss = placeEnemy(state, 0, 9, 4, 18);
    placeEnemy(state, 1, 8, 3, 20);
    placeEnemy(state, 2, 10, 5, 15);
    placeEnemy(state, 3, 7, 1, 20);
    placeEnemy(state, 4, 7, 7, 19);
    placeEnemy(state, 5, 10, 4, 24);
    placeEnemy(state, 6, 10, 6, 14);
    placeEnemy(state, 7, 12, 4, 24);
    placeEnemy(state, 8, 12, 5, 20);
    state.ember.add(key(9, 4));
    state.log = [
      { text: "Enemy reinforcements arrive!", kind: "warn" },
      { text: "Ignis Pyre hits Ser Corvath for 12 — his tile is burning.", kind: "hit" },
      { text: "Sella missed Bowman — fort cover +15 avoid (rolled 81 vs 74%).", kind: "miss" },
      { text: "Mira Vale rallies the line (+11 HP shared).", kind: "heal" },
    ];
    selectForForecast(view, ignis, boss, (fc) =>
      "Forecast: Ignis deals " + fc.dmg + " at " + fc.hit + "% hit inside Mira's banner. Corvath counters for " +
      (fc.counter ? fc.counter.dmg : 0) + " — is the trade worth it?");
    const [bx, by] = tileCenter(9, 4);
    view.floaters.push({ x: bx + 54, y: by - 16, text: "-12", color: "#ffb347", size: 24, age: 0.15, life: 1.05 });
    sparkles(view, 9, 4, "#ff8c42", 14);
    view.ui.bannerT = 0;
    return;
  }

  if (name === "victory") {
    beginMission(0, 55);
    const state = view.state;
    state.turn = 6;
    place(state, "h-mira", 9, 4, 22);
    place(state, "h-tomas", 10, 5, 17);
    place(state, "h-sella", 8, 3, 21);
    place(state, "h-ignis", 8, 6, 14);
    place(state, "h-nami", 7, 4, 20);
    place(state, "h-vesper", 11, 2, 19);
    place(state, "h-bram", 9, 6, 26);
    for (const foe of state.units.filter((u) => u.side === "enemy")) foe.alive = false;
    state.over = "victory";
    state.overReason = "The far bank is yours. The ford runs clear again.";
    state.stats = {
      kills: 7, losses: 0, damageDealt: 96, heals: 3,
      levelUps: ["Sella Quinn reached level 3", "Tomas Reed reached level 2"],
    };
    view.screen = "summary";
    view.ui.mode = "idle";
    view.ui.bannerT = 0;
    view.ui.message = "";
    return;
  }

  // cover: Ember Ford, turn 3, Mira about to strike inside her own banner ring
  beginMission(0, 7);
  const state = view.state;
  state.turn = 3;
  const mira = place(state, "h-mira", 8, 4, 24);
  place(state, "h-tomas", 8, 5, 19);
  place(state, "h-sella", 5, 2, 21, true);
  place(state, "h-ignis", 6, 6, 17);
  place(state, "h-nami", 4, 5, 22);
  place(state, "h-vesper", 7, 2, 20, true);
  place(state, "h-bram", 6, 4, 29);
  const raider = placeEnemy(state, 0, 9, 4, 17);
  placeEnemy(state, 1, 10, 5, 21);
  placeEnemy(state, 2, 11, 1, 20);
  placeEnemy(state, 3, 9, 6, 14);
  placeEnemy(state, 4, 10, 2, 24);
  placeEnemy(state, 5, 11, 7, 19);
  const brute = placeEnemy(state, 6, 10, 4, 27);
  state.ember.add(key(9, 5));
  state.log = [
    { text: "Sella Quinn hits Bowman for 9 from the hill.", kind: "hit" },
    { text: "Cutthroat missed Bram Holt — he slipped aside (rolled 97 vs 88%).", kind: "miss" },
    { text: "Ignis Pyre hits Raider for 11 — his tile is burning.", kind: "hit" },
    { text: "Nami Shore mends Tomas Reed for 8 HP.", kind: "heal" },
  ];
  selectForForecast(view, mira, raider, (fc) =>
    "Forecast: Mira deals " + fc.dmg + " at " + fc.hit + "% hit inside her banner. The raider counters for " +
    (fc.counter ? fc.counter.dmg : 0) + ". Click him again to strike.");
  sparkles(view, 9, 5, "#ff8c42", 8);
  void brute;
  view.ui.bannerT = 0;
}
