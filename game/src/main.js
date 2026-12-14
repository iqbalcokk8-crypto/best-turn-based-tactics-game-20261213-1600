// EMBERBANNER TACTICS — the conductor. Owns the campaign and battle state, turns input
// into orders (select, move, strike, heal, rally, wait, end turn), plays back combat
// events as animation with particles, floating numbers, screen shake and sound, and
// runs the enemy phase through the same AI the headless autoplayer uses.

import { COLS, ROWS, TILE, MISSIONS } from "./config.js";
import {
  createCampaign, startMission, finishMission, reachableTiles, attackOverlayTiles,
  rangeTilesFrom, forecastCombat, resolveCombat, resolveHeal, resolveRally, resolveTonic,
  chooseUnitAction, applyUnitAction, advancePhase, checkObjective, livingUnits, unitAt,
  dangerTiles, key, manhattan,
} from "./world.js";
import { makeRng } from "./random.js";
import { ensureAudio, toggleMute, isMuted, sfx } from "./audio.js";
import { drawBattle, drawCampaign, tileAtPixel, tileCenter } from "./render.js";
import { attachInput } from "./input.js";
import { stageShot } from "./shots.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const SAVE_KEY = "emberbanner-campaign-v1";

function loadCampaign() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return createCampaign();
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.roster) || saved.roster.length !== 8) return createCampaign();
    return saved;
  } catch {
    return createCampaign();
  }
}
function saveCampaign() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(view.campaign)); } catch { /* private mode */ }
}

export const view = {
  screen: "campaign",
  campaign: loadCampaign(),
  state: null,
  time: 0,
  frozen: false,
  mouse: null,
  buttons: [],
  particles: [],
  floaters: [],
  ui: {
    mode: "idle", selectedId: null, reachable: null, attackOverlay: null,
    hover: null, cursor: null, hoverPath: null, forecast: null, forecastTargetId: null,
    focusUnit: null, actions: [], message: "", dangerOn: false, dangerSet: null,
    helpOn: false, muted: false, bannerText: "", bannerT: 0, bannerKind: "player",
    shake: 0, activeEnemyId: null, hoverMission: -1, resetArmed: false,
    targetKind: null, targetIds: [], preMove: null, movedDist: 0, busy: false,
  },
};
const ui = view.ui;
let rng = makeRng(20261214);
let missionFinished = false;
let dangerCacheKey = "";

function unitById(id) {
  return view.state ? view.state.units.find((u) => u.id === id) : null;
}
function selectedUnit() { return unitById(ui.selectedId); }

function syncShownHp() {
  if (!view.state) return;
  for (const u of view.state.units) if (u.shownHp === undefined) u.shownHp = u.hp;
}

export function beginMission(missionIdx, seed) {
  rng = makeRng(seed || (20261214 + missionIdx * 101));
  view.state = startMission(view.campaign, missionIdx);
  view.screen = "battle";
  missionFinished = false;
  syncShownHp();
  Object.assign(ui, {
    mode: "idle", selectedId: null, reachable: null, attackOverlay: null,
    forecast: null, forecastTargetId: null, focusUnit: null, targetKind: null,
    targetIds: [], preMove: null, movedDist: 0, busy: false, activeEnemyId: null,
    message: view.state.mission.objective + " Click a hero to begin.",
  });
  const mira = view.state.units.find((u) => u.lord);
  ui.cursor = mira ? { x: mira.x, y: mira.y } : { x: 1, y: 4 };
  showBanner("PLAYER PHASE", "player");
  sfx.phasePlayer();
}

function showBanner(text, kind) {
  ui.bannerText = text;
  ui.bannerKind = kind;
  ui.bannerT = 1.6;
}

// --- Juice: particles, floating numbers, shake ---

function burst(x, y, color, count, speed = 90) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.9);
    view.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
      r: 2 + Math.random() * 3.4, color, age: 0, life: 0.45 + Math.random() * 0.4,
    });
  }
}
function floater(x, y, text, color, size = 21) {
  view.floaters.push({ x, y, text, color, size, age: 0, life: 1.05 });
}
function addShake(amount) {
  ui.shake = Math.min(1, ui.shake + amount);
}

// --- Animation playback ---

let animState = null;
let animResolve = null;
function playAnimation(anim) {
  return new Promise((resolve) => {
    animState = { ...anim, t: 0, index: 0, eventStarted: false };
    animResolve = resolve;
  });
}
function finishAnimation() {
  const resolve = animResolve;
  animState = null;
  animResolve = null;
  if (resolve) resolve();
}
const sleep = (seconds) => playAnimation({ type: "wait", dur: seconds });

function animateMove(unit, path) {
  if (!path || path.length < 2) return Promise.resolve();
  return playAnimation({ type: "move", unit, path, dur: (path.length - 1) * 0.11 });
}

const EVENT_DUR = { hit: 0.52, miss: 0.46, death: 0.55, heal: 0.5, levelup: 0.7, ignite: 0.3, burn: 0.45, reinforce: 0.45 };

function startEventVisual(ev) {
  const state = view.state;
  if (ev.type === "hit" || ev.type === "miss") {
    const attacker = unitById(ev.attackerId);
    const defender = unitById(ev.defenderId);
    if (!attacker || !defender) return;
    const [ax, ay] = tileCenter(attacker.x, attacker.y);
    const [dx, dy] = tileCenter(defender.x, defender.y);
    const dist = Math.hypot(dx - ax, dy - ay) || 1;
    attacker.ax = (dx - ax) / dist * 16;
    attacker.ay = (dy - ay) / dist * 16;
    if (attacker.range[1] >= 2) {
      for (let i = 0; i < 7; i++) {
        const f = i / 7;
        view.particles.push({
          x: ax + (dx - ax) * f, y: ay - 14 + (dy - ay) * f - Math.sin(f * Math.PI) * 16,
          vx: 0, vy: 0, r: 3.2 - f * 1.4,
          color: ev.weapon === "fire" ? "#ff8c42" : ev.weapon === "tide" ? "#4ecdc4" : "#f3e9d2",
          age: -f * 0.16, life: 0.34,
        });
      }
    }
    if (ev.type === "hit") {
      defender.flash = 0.8;
      defender.shownHp = ev.hpAfter;
      burst(dx, dy - 8, ev.crit ? "#ffb347" : "#e74c3c", ev.crit ? 26 : 14, ev.crit ? 150 : 105);
      floater(dx, dy - 34, (ev.crit ? "CRIT " : "") + "-" + ev.dmg, ev.crit ? "#ffb347" : "#ffffff", ev.crit ? 27 : 22);
      addShake(ev.crit ? 0.55 : 0.28);
      if (ev.crit) sfx.crit();
      else if (ev.weapon === "bow") sfx.bow();
      else if (ev.weapon === "fire") sfx.fire();
      else if (ev.weapon === "tide") sfx.tide();
      else sfx.sword();
      sfx.hurt();
    } else {
      floater(dx, dy - 34, "MISS", "#a9cce3", 19);
      sfx.miss();
    }
  } else if (ev.type === "death") {
    const [dx, dy] = tileCenter(ev.x, ev.y);
    burst(dx, dy - 6, "#f3e9d2", 24, 120);
    floater(dx, dy - 40, "FALLEN", "#ff8a75", 20);
    addShake(0.4);
    sfx.death();
  } else if (ev.type === "heal") {
    const target = unitById(ev.targetId);
    if (target) {
      target.shownHp = ev.hpAfter;
      const [tx, ty] = tileCenter(target.x, target.y);
      burst(tx, ty - 14, "#82e0aa", 12, 55);
      floater(tx, ty - 38, "+" + ev.amount + " HP", "#82e0aa", 19);
    }
    sfx.heal();
  } else if (ev.type === "levelup") {
    const unit = unitById(ev.unitId);
    if (unit) {
      const [tx, ty] = tileCenter(unit.x, unit.y);
      burst(tx, ty - 18, "#5dade2", 22, 95);
      floater(tx, ty - 48, "LEVEL " + ev.level + "!", "#5dade2", 23);
    }
    sfx.levelUp();
  } else if (ev.type === "ignite") {
    const [tx, ty] = tileCenter(ev.x, ev.y);
    burst(tx, ty + 8, "#ff8c42", 12, 70);
  } else if (ev.type === "burn") {
    const unit = unitById(ev.unitId);
    if (unit) {
      unit.shownHp = ev.hpAfter;
      const [tx, ty] = tileCenter(unit.x, unit.y);
      burst(tx, ty, "#ff8c42", 10, 65);
      floater(tx, ty - 36, "-" + ev.dmg + " burn", "#ffb347", 17);
    }
    sfx.fire();
  } else if (ev.type === "reinforce") {
    syncShownHp();
    const [tx, ty] = tileCenter(ev.x, ev.y);
    burst(tx, ty, "#ff8a75", 14, 80);
    floater(tx, ty - 38, "REINFORCEMENTS", "#ff8a75", 16);
    sfx.phaseEnemy();
  }
  void state;
}

function playEvents(events) {
  if (!events.length) return Promise.resolve();
  return playAnimation({ type: "events", events });
}

function updateAnimations(dt) {
  if (!animState) return;
  animState.t += dt;
  if (animState.type === "wait") {
    if (animState.t >= animState.dur) finishAnimation();
  } else if (animState.type === "move") {
    const { unit, path, dur } = animState;
    const progress = Math.min(1, animState.t / dur);
    const segments = path.length - 1;
    const at = progress * segments;
    const seg = Math.min(segments - 1, Math.floor(at));
    const frac = at - seg;
    const [sx, sy] = path[seg];
    const [ex, ey] = path[seg + 1];
    const gx = sx + (ex - sx) * frac;
    const gy = sy + (ey - sy) * frac;
    unit.ax = (gx - unit.x) * TILE;
    unit.ay = (gy - unit.y) * TILE - Math.abs(Math.sin(progress * segments * Math.PI)) * 5;
    if (Math.random() < dt * 14) sfx.moveStep();
    if (progress >= 1) {
      unit.x = path[segments][0];
      unit.y = path[segments][1];
      unit.ax = 0; unit.ay = 0;
      finishAnimation();
    }
  } else if (animState.type === "events") {
    const ev = animState.events[animState.index];
    if (!ev) { finishAnimation(); return; }
    if (!animState.eventStarted) {
      animState.eventStarted = true;
      animState.t = 0;
      startEventVisual(ev);
    }
    const dur = EVENT_DUR[ev.type] || 0.4;
    if (animState.t >= dur) {
      for (const u of view.state.units) { u.ax = 0; u.ay = 0; }
      animState.index += 1;
      animState.eventStarted = false;
      animState.t = 0;
      if (animState.index >= animState.events.length) finishAnimation();
    }
  }
}

// --- Orders: select, move, act ---

function foesInRange(unit) {
  const tiles = new Set(rangeTilesFrom(view.state, unit, unit.x, unit.y).map(([x, y]) => key(x, y)));
  return livingUnits(view.state, unit.side === "player" ? "enemy" : "player")
    .filter((foe) => tiles.has(key(foe.x, foe.y)));
}
function alliesToHeal(unit) {
  if (!unit.healPower) return [];
  return livingUnits(view.state, unit.side).filter((ally) =>
    ally.id !== unit.id && ally.hp < ally.maxHp &&
    manhattan(unit.x, unit.y, ally.x, ally.y) >= 1 &&
    manhattan(unit.x, unit.y, ally.x, ally.y) <= 2);
}
function rallyTargets(unit) {
  if (unit.cls !== "banneret") return [];
  return livingUnits(view.state, "player").filter((ally) =>
    ally.id !== unit.id && manhattan(unit.x, unit.y, ally.x, ally.y) === 1);
}

function clearSelection() {
  ui.selectedId = null;
  ui.reachable = null;
  ui.attackOverlay = null;
  ui.forecast = null;
  ui.forecastTargetId = null;
  ui.targetKind = null;
  ui.targetIds = [];
  ui.hoverPath = null;
  if (ui.mode !== "enemy") ui.mode = "idle";
}

function selectUnit(unit) {
  ui.selectedId = unit.id;
  ui.mode = "move";
  ui.reachable = reachableTiles(view.state, unit);
  ui.attackOverlay = attackOverlayTiles(view.state, unit, ui.reachable);
  ui.forecast = null;
  ui.forecastTargetId = null;
  ui.targetKind = null;
  ui.preMove = { x: unit.x, y: unit.y };
  ui.movedDist = 0;
  ui.focusUnit = unit;
  ui.cursor = { x: unit.x, y: unit.y };
  ui.message = unit.name + " — blue: move " + unit.move + " · red: strike range. Click a tile, or an enemy already in range.";
  sfx.select();
}

function enterActionMode(unit) {
  ui.mode = "action";
  ui.reachable = new Map([[key(unit.x, unit.y), { x: unit.x, y: unit.y, cost: 0, path: [[unit.x, unit.y]] }]]);
  ui.attackOverlay = new Set(
    rangeTilesFrom(view.state, unit, unit.x, unit.y)
      .filter(([x, y]) => !(x === unit.x && y === unit.y))
      .map(([x, y]) => key(x, y)),
  );
  ui.hoverPath = null;
  const foes = foesInRange(unit);
  ui.message = foes.length
    ? unit.name + " can strike " + foes.map((f) => f.name).join(", ") + ". Click a target for the forecast."
    : unit.name + " — no enemy in range. Heal, tonic, rally, undo, or wait.";
}

function setForecast(unit, foe) {
  ui.forecast = forecastCombat(view.state, unit, foe, unit.x, unit.y, ui.movedDist);
  ui.forecastTargetId = foe.id;
  ui.focusUnit = foe;
  ui.message = "Forecast: " + unit.name + " deals " + ui.forecast.dmg +
    (ui.forecast.strikes === 2 ? "×2" : "") + " at " + ui.forecast.hit + "% hit. Click " +
    foe.name + " again (or Strike!) to commit.";
}

async function afterAction(unit) {
  syncShownHp();
  clearSelection();
  if (view.state.over) { await concludeMission(); return; }
  const ready = livingUnits(view.state, "player").filter((u) => !u.acted);
  if (!ready.length) {
    ui.message = "All heroes have acted — enemy phase.";
    await sleep(0.55);
    await endPlayerTurn();
  } else {
    ui.message = ready.length + " hero(es) still ready. Tab selects the next.";
    void unit;
  }
}

async function concludeMission() {
  if (missionFinished) return;
  missionFinished = true;
  ui.mode = "idle";
  ui.activeEnemyId = null;
  const won = view.state.over === "victory";
  finishMission(view.campaign, view.state);
  saveCampaign();
  if (won) sfx.victory(); else sfx.defeat();
  await sleep(0.9);
  view.screen = "summary";
}

async function executeAttack(unit, foe) {
  ui.busy = true;
  ui.mode = "anim";
  ui.forecast = null;
  ui.forecastTargetId = null;
  ui.attackOverlay = null;
  ui.reachable = null;
  const events = resolveCombat(view.state, unit, foe, rng, ui.movedDist);
  await playEvents(events);
  ui.busy = false;
  await afterAction(unit);
}

async function executeSupport(unit, events, sound) {
  ui.busy = true;
  ui.mode = "anim";
  ui.attackOverlay = null;
  ui.reachable = null;
  if (sound) sound();
  await playEvents(events);
  ui.busy = false;
  await afterAction(unit);
}

async function moveSelectedTo(entry) {
  const unit = selectedUnit();
  if (!unit) return;
  ui.busy = true;
  ui.mode = "anim";
  ui.hoverPath = null;
  const path = entry.path;
  ui.movedDist = path.length - 1;
  await animateMove(unit, path);
  unit.moved = true;
  ui.busy = false;
  enterActionMode(unit);
  // Landing next to a foe previews the best forecast immediately.
  const foes = foesInRange(unit);
  if (foes.length === 1) setForecast(unit, foes[0]);
}

async function endPlayerTurn() {
  if (ui.busy || view.state.phase !== "player" || view.state.over) return;
  ui.busy = true;
  clearSelection();
  ui.mode = "enemy";
  showBanner("ENEMY PHASE", "enemy");
  sfx.phaseEnemy();
  await sleep(0.75);
  await playEvents(advancePhase(view.state));
  syncShownHp();
  if (view.state.over) { ui.busy = false; await concludeMission(); return; }

  for (const enemy of livingUnits(view.state, "enemy")) {
    if (view.state.over) break;
    if (!enemy.alive || enemy.acted) continue;
    ui.activeEnemyId = enemy.id;
    ui.focusUnit = enemy;
    ui.cursor = { x: enemy.x, y: enemy.y };
    const choice = chooseUnitAction(view.state, enemy);
    await animateMove(enemy, choice.path);
    const events = applyUnitAction(view.state, enemy, choice, rng);
    await playEvents(events);
    syncShownHp();
    await sleep(0.16);
  }
  ui.activeEnemyId = null;
  if (view.state.over) { ui.busy = false; await concludeMission(); return; }

  const events = advancePhase(view.state);
  showBanner("TURN " + view.state.turn + " — PLAYER PHASE", "player");
  sfx.phasePlayer();
  await playEvents(events);
  syncShownHp();
  ui.busy = false;
  ui.mode = "idle";
  if (view.state.over) { await concludeMission(); return; }
  ui.message = "Turn " + view.state.turn + ". " + view.state.mission.objective;
}

// --- Action buttons, recomputed from the current mode ---

function refreshActions() {
  const state = view.state;
  if (!state || view.screen !== "battle") { ui.actions = []; return; }
  const unit = selectedUnit();
  const danger = { id: "danger", label: ui.dangerOn ? "Danger: ON" : "Danger zone" };
  const end = { id: "end-turn", label: "End turn ▶", primary: true };
  if (ui.mode === "idle") {
    ui.actions = [danger, end];
  } else if (ui.mode === "move" && unit) {
    ui.actions = [
      { id: "act-here", label: "Act here" },
      { id: "wait", label: "Wait" },
      danger,
      { id: "cancel", label: "Cancel" },
      end,
    ];
  } else if (ui.mode === "action" && unit) {
    const actions = [];
    if (foesInRange(unit).length) actions.push({ id: "attack", label: "⚔ Attack", primary: true });
    if (alliesToHeal(unit).length) actions.push({ id: "heal", label: "✚ Mend" });
    if (rallyTargets(unit).length) actions.push({ id: "rally", label: "⚑ Rally" });
    if (unit.tonics > 0 && unit.hp < unit.maxHp) actions.push({ id: "tonic", label: "Tonic ×" + unit.tonics });
    actions.push({ id: "wait", label: "Wait" });
    if (ui.movedDist > 0) actions.push({ id: "undo", label: "↩ Undo move" });
    ui.actions = actions;
  } else if (ui.mode === "target" && unit) {
    ui.actions = ui.targetKind === "attack" && ui.forecast
      ? [{ id: "strike", label: "⚔ Strike!", primary: true }, { id: "cancel", label: "Back" }]
      : [{ id: "cancel", label: "Back" }];
  } else {
    ui.actions = [];
  }
  // danger overlay cache
  if (ui.dangerOn) {
    const cacheKey = state.turn + state.phase +
      state.units.filter((u) => u.alive).map((u) => u.id + u.x + "," + u.y).join("|");
    if (cacheKey !== dangerCacheKey) {
      dangerCacheKey = cacheKey;
      ui.dangerSet = dangerTiles(state);
    }
  } else {
    ui.dangerSet = null;
    dangerCacheKey = "";
  }
}

async function handleActionButton(id) {
  const unit = selectedUnit();
  if (id === "danger") {
    ui.dangerOn = !ui.dangerOn;
    ui.message = ui.dangerOn
      ? "Danger zone on: violet tiles are where the Ashen can reach and strike next turn."
      : "Danger zone off.";
    sfx.select();
  } else if (id === "end-turn") {
    await endPlayerTurn();
  } else if (id === "cancel") {
    handleCancel();
  } else if (id === "act-here" && unit) {
    enterActionMode(unit);
    const foes = foesInRange(unit);
    if (foes.length === 1) setForecast(unit, foes[0]);
  } else if (id === "attack" && unit) {
    ui.mode = "target";
    ui.targetKind = "attack";
    ui.targetIds = foesInRange(unit).map((f) => f.id);
    ui.message = "Choose a target — hover for the forecast, click to lock it, click again to strike.";
    if (ui.targetIds.length === 1) setForecast(unit, unitById(ui.targetIds[0]));
  } else if (id === "heal" && unit) {
    ui.mode = "target";
    ui.targetKind = "heal";
    ui.targetIds = alliesToHeal(unit).map((a) => a.id);
    ui.message = "Choose an ally to mend for " + unit.healPower + " HP.";
  } else if (id === "rally" && unit) {
    await executeSupport(unit, resolveRally(view.state, unit, rng), sfx.rally);
  } else if (id === "tonic" && unit) {
    await executeSupport(unit, resolveTonic(view.state, unit), sfx.heal);
  } else if (id === "wait" && unit) {
    unit.acted = true;
    checkObjective(view.state);
    sfx.confirm();
    await afterAction(unit);
  } else if (id === "undo" && unit && ui.preMove) {
    unit.x = ui.preMove.x;
    unit.y = ui.preMove.y;
    unit.moved = false;
    selectUnit(unit);
    ui.message = "Move taken back. " + unit.name + " can choose again.";
  } else if (id === "strike" && unit && ui.forecastTargetId) {
    const foe = unitById(ui.forecastTargetId);
    if (foe && foe.alive) await executeAttack(unit, foe);
  }
}

function handleCancel() {
  if (ui.busy) return;
  sfx.cancel();
  if (ui.mode === "target") {
    const unit = selectedUnit();
    ui.forecast = null;
    ui.forecastTargetId = null;
    if (unit) enterActionMode(unit);
  } else if (ui.mode === "action") {
    const unit = selectedUnit();
    if (unit && ui.movedDist > 0 && ui.preMove) {
      unit.x = ui.preMove.x;
      unit.y = ui.preMove.y;
      unit.moved = false;
      selectUnit(unit);
    } else if (unit) {
      selectUnit(unit);
    }
  } else if (ui.mode === "move") {
    clearSelection();
    ui.message = "Select a hero.";
  }
}

// --- Input handling ---

function buttonAt(pos) {
  for (let i = view.buttons.length - 1; i >= 0; i--) {
    const b = view.buttons[i];
    if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) return b;
  }
  return null;
}

async function handleButton(id) {
  ensureAudio();
  if (id === "help") { ui.helpOn = !ui.helpOn; sfx.select(); return; }
  if (id === "mute") { ui.muted = toggleMute(); return; }
  if (ui.helpOn) return;
  if (id.startsWith("mission-")) {
    const idx = Number(id.slice("mission-".length));
    if (idx < MISSIONS.length && idx + 1 <= view.campaign.unlocked) {
      sfx.confirm();
      beginMission(idx);
    }
    return;
  }
  if (id === "reset") {
    if (!ui.resetArmed) {
      ui.resetArmed = true;
      setTimeout(() => { ui.resetArmed = false; }, 3000);
    } else {
      view.campaign = createCampaign();
      ui.resetArmed = false;
      saveCampaign();
      sfx.cancel();
    }
    return;
  }
  if (id === "next-mission") { beginMission(view.state.missionIdx + 1); return; }
  if (id === "replay") { beginMission(view.state.missionIdx); return; }
  if (id === "campaign") { view.screen = "campaign"; view.state = null; return; }
  await handleActionButton(id);
}

async function handleBoardClick(tile) {
  const state = view.state;
  if (!state || ui.busy || state.phase !== "player" || state.over) return;
  ui.cursor = tile;
  const clicked = unitAt(state, tile.x, tile.y);
  const unit = selectedUnit();

  if (ui.mode === "target" && unit) {
    if (clicked && ui.targetIds.includes(clicked.id)) {
      if (ui.targetKind === "attack") {
        if (ui.forecastTargetId === clicked.id) await executeAttack(unit, clicked);
        else setForecast(unit, clicked);
      } else if (ui.targetKind === "heal") {
        await executeSupport(unit, resolveHeal(state, unit, clicked, rng), null);
      }
    } else {
      handleCancel();
    }
    return;
  }

  if (ui.mode === "action" && unit) {
    if (clicked && clicked.side === "enemy" && foesInRange(unit).some((f) => f.id === clicked.id)) {
      ui.mode = "target";
      ui.targetKind = "attack";
      ui.targetIds = foesInRange(unit).map((f) => f.id);
      if (ui.forecastTargetId === clicked.id && ui.forecast) await executeAttack(unit, clicked);
      else setForecast(unit, clicked);
      return;
    }
    if (clicked && clicked.side === "player" && alliesToHeal(unit).some((a) => a.id === clicked.id)) {
      await executeSupport(unit, resolveHeal(state, unit, clicked, rng), null);
      return;
    }
    ui.focusUnit = clicked || unit;
    return;
  }

  if (ui.mode === "move" && unit) {
    if (clicked && clicked.id === unit.id) {
      enterActionMode(unit);
      const foes = foesInRange(unit);
      if (foes.length === 1) setForecast(unit, foes[0]);
      return;
    }
    if (clicked && clicked.side === "player" && !clicked.acted) { selectUnit(clicked); return; }
    if (clicked && clicked.side === "enemy") {
      if (foesInRange(unit).some((f) => f.id === clicked.id)) {
        enterActionMode(unit);
        ui.mode = "target";
        ui.targetKind = "attack";
        ui.targetIds = foesInRange(unit).map((f) => f.id);
        setForecast(unit, clicked);
      } else {
        ui.focusUnit = clicked;
        ui.message = clicked.name + " is out of " + unit.name + "'s range from here — move into the red brackets first.";
        sfx.cancel();
      }
      return;
    }
    const entry = ui.reachable && ui.reachable.get(key(tile.x, tile.y));
    if (entry && (tile.x !== unit.x || tile.y !== unit.y)) {
      await moveSelectedTo(entry);
      return;
    }
    if (!clicked) { clearSelection(); ui.message = "Select a hero."; }
    return;
  }

  // idle
  if (clicked && clicked.side === "player" && !clicked.acted) {
    selectUnit(clicked);
  } else if (clicked) {
    ui.focusUnit = clicked;
    if (clicked.side === "player" && clicked.acted) {
      ui.message = clicked.name + " has already acted this turn.";
    }
    sfx.select();
  }
}

const handlers = {
  onMove(pos) {
    view.mouse = pos;
    if (view.screen === "campaign") {
      const b = buttonAt(pos);
      ui.hoverMission = b && b.id.startsWith("mission-") ? Number(b.id.slice(8)) : -1;
      return;
    }
    if (!view.state) return;
    const tile = tileAtPixel(pos.x, pos.y);
    ui.hover = tile;
    if (tile) {
      ui.cursor = tile;
      const hovered = unitAt(view.state, tile.x, tile.y);
      const unit = selectedUnit();
      if (hovered) ui.focusUnit = hovered;
      else if (unit) ui.focusUnit = unit;
      ui.hoverPath = null;
      if (ui.mode === "move" && ui.reachable) {
        const entry = ui.reachable.get(key(tile.x, tile.y));
        if (entry) ui.hoverPath = entry.path;
      }
      // live forecast preview while choosing a target
      if (unit && hovered && hovered.side === "enemy" &&
          (ui.mode === "target" || ui.mode === "action") &&
          foesInRange(unit).some((f) => f.id === hovered.id) &&
          ui.forecastTargetId !== hovered.id) {
        ui.forecast = forecastCombat(view.state, unit, hovered, unit.x, unit.y, ui.movedDist);
        ui.forecastTargetId = hovered.id;
      }
    }
  },
  onLeave() {
    view.mouse = null;
    ui.hover = null;
    ui.hoverMission = -1;
  },
  async onClick(pos) {
    ensureAudio();
    const button = buttonAt(pos);
    if (button) { await handleButton(button.id); return; }
    if (ui.helpOn) { ui.helpOn = false; return; }
    if (view.screen !== "battle") return;
    const tile = tileAtPixel(pos.x, pos.y);
    if (tile) await handleBoardClick(tile);
  },
  onCancel() {
    if (ui.helpOn) { ui.helpOn = false; return; }
    handleCancel();
  },
  async onCommand(command) {
    ensureAudio();
    if (command === "help") { ui.helpOn = !ui.helpOn; return; }
    if (command === "mute") { ui.muted = toggleMute(); return; }
    if (ui.helpOn) { if (command === "cancel") ui.helpOn = false; return; }
    if (view.screen !== "battle" || !view.state) return;
    if (command === "cancel") { handleCancel(); return; }
    if (ui.busy) return;
    const cursor = ui.cursor || { x: 1, y: 4 };
    if (command === "up") cursor.y = Math.max(0, cursor.y - 1);
    else if (command === "down") cursor.y = Math.min(ROWS - 1, cursor.y + 1);
    else if (command === "left") cursor.x = Math.max(0, cursor.x - 1);
    else if (command === "right") cursor.x = Math.min(COLS - 1, cursor.x + 1);
    else if (command === "confirm") { await handleBoardClick({ ...cursor }); return; }
    else if (command === "nextUnit") {
      const ready = livingUnits(view.state, "player").filter((u) => !u.acted);
      if (ready.length) {
        const current = ready.findIndex((u) => u.id === ui.selectedId);
        selectUnit(ready[(current + 1) % ready.length]);
      }
      return;
    } else if (command === "endTurn") { await endPlayerTurn(); return; }
    else if (command === "danger") { await handleActionButton("danger"); return; }
    ui.cursor = cursor;
    ui.hover = cursor;
    const hovered = unitAt(view.state, cursor.x, cursor.y);
    if (hovered) ui.focusUnit = hovered;
    ui.hoverPath = null;
    if (ui.mode === "move" && ui.reachable) {
      const entry = ui.reachable.get(key(cursor.x, cursor.y));
      if (entry) ui.hoverPath = entry.path;
    }
    sfx.cursor();
  },
};
attachInput(canvas, handlers);

// --- Main loop ---

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (!view.frozen) {
    view.time += dt;
    updateAnimations(dt);
    ui.shake = Math.max(0, ui.shake - dt * 2.6);
    if (ui.bannerT > 0) ui.bannerT = Math.max(0, ui.bannerT - dt);
    for (const p of view.particles) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 160 * dt;
    }
    view.particles = view.particles.filter((p) => p.age < p.life);
    for (const f of view.floaters) f.age += dt;
    view.floaters = view.floaters.filter((f) => f.age < f.life);
    if (view.state) {
      for (const u of view.state.units) u.flash = Math.max(0, (u.flash || 0) - dt * 2.2);
    }
  }
  refreshActions();
  view.buttons = [];
  if (view.screen === "campaign") drawCampaign(ctx, view);
  else drawBattle(ctx, view);
  requestAnimationFrame(frame);
}

// --- Boot: normal play, or a deterministic screenshot staging with ?shot= ---

const params = new URLSearchParams(location.search);
const shot = params.get("shot");
if (shot) {
  stageShot(view, shot, Number(params.get("seed") || 7), beginMission);
} else if (params.get("mission")) {
  beginMission(Math.min(MISSIONS.length - 1, Math.max(0, Number(params.get("mission")) || 0)));
}
requestAnimationFrame(frame);
