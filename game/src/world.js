// The rules of EMBERBANNER: movement and pathfinding, combat forecasts and resolution,
// terrain and banner effects, objectives, and the AI that moves both armies. This file
// knows nothing about canvas or input, so a headless autoplayer can play whole missions
// through the same functions the browser game uses.

import { COLS, ROWS, TERRAIN, CLASSES, HEROES, MISSIONS } from "./config.js";

export const key = (x, y) => x + "," + y;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

const WEAPON_MIGHT = { sword: 6, lance: 7, axe: 8, bow: 6, dagger: 5, fire: 7, tide: 5, staff: 3 };
const WEAPON_HIT = { sword: 90, lance: 85, axe: 80, bow: 85, dagger: 90, fire: 85, tide: 90, staff: 80 };
const BEATS = { sword: "axe", axe: "lance", lance: "sword" };

export function createCampaign() {
  return {
    unlocked: 1,
    cleared: {},
    roster: HEROES.map((h) => ({
      heroId: h.id, name: h.name, cls: h.cls, lord: !!h.lord,
      level: 1, xp: 0, alive: true,
      bonus: { hp: 0, atk: 0, def: 0, spd: 0, skl: 0 },
    })),
  };
}

function makeUnit(id, name, cls, side, x, y, extra = {}) {
  const c = CLASSES[cls];
  return {
    id, name, cls, side, x, y,
    hp: c.hp, maxHp: c.hp, level: 1, xp: 0,
    atk: c.atk, def: c.def, spd: c.spd, skl: c.skl,
    move: c.move, weapon: c.weapon, range: c.range.slice(),
    fly: !!c.fly, healPower: c.heal || 0, critBonus: c.crit || 0, aura: !!c.aura,
    acted: false, moved: false, alive: true, tonics: 2,
    lord: false, boss: false, heroId: null, ax: 0, ay: 0, flash: 0,
    ...extra,
  };
}

export function startMission(campaign, missionIdx) {
  const mission = MISSIONS[missionIdx];
  const units = [];
  const heroesAlive = campaign.roster.filter((r) => r.alive);
  const deployed = heroesAlive.slice(0, mission.deploy.length);
  deployed.forEach((r, i) => {
    const [x, y] = mission.deploy[i];
    const u = makeUnit("h-" + r.heroId, r.name, r.cls, "player", x, y, { heroId: r.heroId, lord: r.lord });
    u.level = r.level; u.xp = r.xp;
    u.maxHp += r.bonus.hp; u.hp = u.maxHp;
    u.atk += r.bonus.atk; u.def += r.bonus.def; u.spd += r.bonus.spd; u.skl += r.bonus.skl;
    units.push(u);
  });
  if (mission.pilgrim) {
    units.push(makeUnit("pilgrim", "Pilgrim Ansa", "pilgrim", "player", mission.pilgrim[0], mission.pilgrim[1]));
  }
  mission.enemies.forEach((e, i) => {
    const [cls, x, y, name, boss] = e;
    const u = makeUnit("e" + i, name || CLASSES[cls].name, cls, "enemy", x, y, { boss: !!boss });
    const scale = missionIdx;
    u.level = 1 + scale;
    if (!boss) {
      u.maxHp += scale; u.hp = u.maxHp;
      u.atk += Math.floor(scale / 3); u.def += Math.floor(scale / 3);
    }
    units.push(u);
  });
  const state = {
    missionIdx, mission, turn: 1, phase: "player", units,
    ember: new Set((mission.ember || []).map(([x, y]) => key(x, y))),
    log: [{ text: mission.intro, kind: "story" }],
    stats: { kills: 0, losses: 0, damageDealt: 0, heals: 0, levelUps: [] },
    over: null, overReason: "",
    rosterSnapshot: JSON.stringify(campaign.roster),
    spawnedWaves: new Set(),
  };
  return state;
}

// On defeat the roster is restored, so a retry is a fresh attempt; permadeath and
// level-ups only stick when the mission is actually won.
export function finishMission(campaign, state) {
  if (state.over === "defeat") {
    campaign.roster = JSON.parse(state.rosterSnapshot);
    return;
  }
  if (state.over !== "victory") return;
  for (const u of state.units) {
    if (!u.heroId) continue;
    const r = campaign.roster.find((x) => x.heroId === u.heroId);
    if (!r) continue;
    r.alive = u.alive;
    r.level = u.level; r.xp = u.xp;
    const c = CLASSES[u.cls];
    r.bonus = {
      hp: u.maxHp - c.hp, atk: u.atk - c.atk, def: u.def - c.def,
      spd: u.spd - c.spd, skl: u.skl - c.skl,
    };
  }
  const stars = state.stats.losses === 0 ? 3 : state.stats.losses === 1 ? 2 : 1;
  campaign.cleared[state.missionIdx] = Math.max(campaign.cleared[state.missionIdx] || 0, stars);
  campaign.unlocked = Math.max(campaign.unlocked, Math.min(MISSIONS.length, state.missionIdx + 2));
}

export function terrainAt(state, x, y) {
  return TERRAIN[state.mission.map[y][x]];
}
export function terrainChar(state, x, y) {
  return state.mission.map[y][x];
}
export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}
export function livingUnits(state, side) {
  return state.units.filter((u) => u.alive && (!side || u.side === side));
}
export function addLog(state, text, kind = "info") {
  state.log.push({ text, kind });
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

function moveCost(state, unit, x, y) {
  const t = terrainAt(state, x, y);
  if (!t.pass && !(unit.fly && terrainChar(state, x, y) === "~")) return Infinity;
  if (terrainChar(state, x, y) === "#") return Infinity;
  return unit.fly ? 1 : t.cost;
}

// Dijkstra over the grid. Enemies block the path, allies can be passed but not stopped on.
export function reachableTiles(state, unit) {
  const dist = new Map([[key(unit.x, unit.y), { x: unit.x, y: unit.y, cost: 0, path: [[unit.x, unit.y]] }]]);
  const queue = [dist.get(key(unit.x, unit.y))];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.side !== unit.side) continue;
      const step = moveCost(state, unit, nx, ny);
      if (!isFinite(step)) continue;
      const cost = cur.cost + step;
      if (cost > unit.move) continue;
      const k = key(nx, ny);
      if (dist.has(k) && dist.get(k).cost <= cost) continue;
      const entry = { x: nx, y: ny, cost, path: [...cur.path, [nx, ny]] };
      dist.set(k, entry);
      queue.push(entry);
    }
  }
  for (const [k, entry] of [...dist]) {
    const occupant = unitAt(state, entry.x, entry.y);
    if (occupant && occupant.id !== unit.id) dist.delete(k);
  }
  return dist;
}

export function rangeTilesFrom(state, unit, x, y) {
  const [min, maxBase] = unit.range;
  const max = maxBase + (unit.cls === "archer" && terrainChar(state, x, y) === "^" ? 1 : 0);
  const tiles = [];
  for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) {
    const d = manhattan(x, y, tx, ty);
    if (d >= min && d <= max) tiles.push([tx, ty]);
  }
  return tiles;
}

// Every tile this unit could attack after moving: the red overlay.
export function attackOverlayTiles(state, unit, reachable) {
  const set = new Set();
  for (const entry of reachable.values()) {
    for (const [tx, ty] of rangeTilesFrom(state, unit, entry.x, entry.y)) {
      if (!reachable.has(key(tx, ty))) set.add(key(tx, ty));
    }
  }
  return set;
}

// Union of every enemy's reach, for the danger-zone toggle.
export function dangerTiles(state) {
  const set = new Set();
  for (const e of livingUnits(state, "enemy")) {
    const reach = reachableTiles(state, e);
    for (const entry of reach.values()) {
      set.add(key(entry.x, entry.y));
      for (const [tx, ty] of rangeTilesFrom(state, e, entry.x, entry.y)) set.add(key(tx, ty));
    }
  }
  return set;
}

function bannerBonus(state, unit, x, y) {
  const near = state.units.some((u) =>
    u.alive && u.side === unit.side && (u.aura || u.cls === "banneret") &&
    manhattan(u.x, u.y, x, y) <= 2);
  return near ? 15 : 0;
}
export function bannerSource(state, side) {
  return state.units.find((u) => u.alive && u.side === side && (u.aura || u.cls === "banneret")) || null;
}

function strikeForecast(state, attacker, defender, ax, ay, movedDist) {
  const notes = [];
  const defTerrain = terrainAt(state, defender.x, defender.y);
  const atkTerrain = terrainAt(state, ax, ay);
  let dmg = attacker.atk + WEAPON_MIGHT[attacker.weapon] - defender.def - defTerrain.def;
  if (BEATS[attacker.weapon] === defender.weapon) { dmg += 1; notes.push("weapon edge +1"); }
  if (attacker.cls === "lancer" && movedDist >= 3) { dmg += 4; notes.push("charge +4"); }
  const guarded = state.units.some((u) =>
    u.alive && u.side === defender.side && u.cls === "warden" && u.id !== defender.id &&
    manhattan(u.x, u.y, defender.x, defender.y) === 1);
  if (guarded) { dmg -= 3; notes.push("warden guard -3"); }
  dmg = Math.max(0, dmg);

  let hit = WEAPON_HIT[attacker.weapon] + attacker.skl * 2 - (defender.spd * 2 + defTerrain.avoid);
  if (BEATS[attacker.weapon] === defender.weapon) hit += 10;
  const banner = bannerBonus(state, attacker, ax, ay);
  if (banner) { hit += banner; notes.push(attacker.side === "player" ? "banner +15 hit" : "standard +15 hit"); }
  if (atkTerrain.hit) { hit += atkTerrain.hit; notes.push(atkTerrain.name.toLowerCase() + " +" + atkTerrain.hit + " hit"); }
  if (defTerrain.avoid) notes.push(defTerrain.name.toLowerCase() + " +" + defTerrain.avoid + " avoid");
  hit = Math.max(5, Math.min(100, hit));

  let crit = attacker.critBonus + Math.floor(attacker.skl / 2) - Math.floor(defender.spd / 2);
  if (attacker.cls === "shade" && terrainChar(state, ax, ay) === "T") { crit += 20; notes.push("forest knife +20 crit"); }
  crit = Math.max(0, Math.min(60, crit));
  return { dmg, hit, crit, notes, terrainAvoid: defTerrain.avoid, terrainName: defTerrain.name };
}

// Full forecast: attacker strikes, defender counters if in range, the faster side strikes twice.
export function forecastCombat(state, attacker, defender, ax = attacker.x, ay = attacker.y, movedDist = 0) {
  const dist = manhattan(ax, ay, defender.x, defender.y);
  const main = strikeForecast(state, attacker, defender, ax, ay, movedDist);
  const [dMin, dMaxBase] = defender.range;
  const dMax = dMaxBase + (defender.cls === "archer" && terrainChar(state, defender.x, defender.y) === "^" ? 1 : 0);
  const canCounter = dist >= dMin && dist <= dMax;
  const counter = canCounter
    ? strikeForecast(state, defender, attacker, defender.x, defender.y, 0)
    : null;
  const attackerDoubles = attacker.spd - defender.spd >= 4;
  const defenderDoubles = defender.spd - attacker.spd >= 4;
  return {
    attacker, defender, dist, ...main,
    strikes: attackerDoubles ? 2 : 1,
    counter: counter ? { ...counter, strikes: defenderDoubles ? 2 : 1 } : null,
    lethal: main.dmg * (attackerDoubles ? 2 : 1) >= defender.hp,
  };
}

function gainXp(state, unit, amount, events, rng) {
  if (!unit.heroId || !unit.alive) return;
  unit.xp += amount;
  while (unit.xp >= 100) {
    unit.xp -= 100;
    unit.level += 1;
    const gains = { hp: 2 };
    unit.maxHp += 2; unit.hp += 2;
    if (rng.next() < 0.65) { unit.atk += 1; gains.atk = 1; }
    if (rng.next() < 0.5) { unit.spd += 1; gains.spd = 1; }
    if (rng.next() < 0.45) { unit.skl += 1; gains.skl = 1; }
    if (rng.next() < 0.4) { unit.def += 1; gains.def = 1; }
    state.stats.levelUps.push(unit.name + " reached level " + unit.level);
    events.push({ type: "levelup", unitId: unit.id, level: unit.level, gains });
    addLog(state, unit.name + " reached level " + unit.level + "!", "level");
  }
}

function applyStrike(state, attacker, defender, fc, rng, events) {
  const roll = rng.roll100();
  if (roll > fc.hit) {
    const why = fc.terrainAvoid > 0
      ? "the " + fc.terrainName.toLowerCase() + " cover (+ " + fc.terrainAvoid + " avoid) turned it"
      : defender.name + " slipped aside";
    events.push({ type: "miss", attackerId: attacker.id, defenderId: defender.id, roll, hit: fc.hit, why });
    addLog(state, attacker.name + " missed " + defender.name + " — " + why + " (rolled " + roll + " vs " + fc.hit + "%).", "miss");
    return;
  }
  const critRoll = rng.roll100();
  const crit = critRoll <= fc.crit;
  const dmg = crit ? fc.dmg * 3 : fc.dmg;
  defender.hp = Math.max(0, defender.hp - dmg);
  if (attacker.side === "player") state.stats.damageDealt += dmg;
  events.push({
    type: "hit", attackerId: attacker.id, defenderId: defender.id,
    dmg, crit, weapon: attacker.weapon, hpAfter: defender.hp,
  });
  addLog(state, attacker.name + (crit ? " CRITS " : " hits ") + defender.name + " for " + dmg + ".", crit ? "crit" : "hit");
  if (attacker.weapon === "fire" && defender.alive) {
    state.ember.add(key(defender.x, defender.y));
    events.push({ type: "ignite", x: defender.x, y: defender.y });
  }
  if (defender.hp <= 0 && defender.alive) {
    defender.alive = false;
    events.push({ type: "death", unitId: defender.id, x: defender.x, y: defender.y });
    addLog(state, defender.name + " has fallen.", "death");
    if (defender.side === "enemy") state.stats.kills += 1;
    if (defender.heroId) state.stats.losses += 1;
  }
}

// Resolves a whole exchange and returns the event list the animator plays back.
export function resolveCombat(state, attacker, defender, rng, movedDist = 0) {
  const events = [];
  const fc = forecastCombat(state, attacker, defender, attacker.x, attacker.y, movedDist);
  applyStrike(state, attacker, defender, fc, rng, events);
  if (defender.alive && fc.counter) {
    applyStrike(state, defender, attacker, fc.counter, rng, events);
  }
  if (attacker.alive && defender.alive && fc.strikes === 2) {
    applyStrike(state, attacker, defender, fc, rng, events);
  } else if (attacker.alive && defender.alive && fc.counter && fc.counter.strikes === 2) {
    applyStrike(state, defender, attacker, fc.counter, rng, events);
  }
  if (attacker.alive) gainXp(state, attacker, defender.alive ? 25 : 60, events, rng);
  if (defender.alive && fc.counter) gainXp(state, defender, 15, events, rng);
  attacker.acted = true;
  checkObjective(state);
  return events;
}

export function resolveHeal(state, healer, target, rng) {
  const amount = Math.min(healer.healPower, target.maxHp - target.hp);
  target.hp += amount;
  healer.acted = true;
  state.stats.heals += 1;
  const events = [{ type: "heal", healerId: healer.id, targetId: target.id, amount, hpAfter: target.hp }];
  addLog(state, healer.name + " mends " + target.name + " for " + amount + " HP.", "heal");
  gainXp(state, healer, 30, events, rng);
  return events;
}

export function resolveRally(state, banneret, rng) {
  const events = [];
  let healed = 0;
  for (const u of livingUnits(state, "player")) {
    if (u.id !== banneret.id && manhattan(u.x, u.y, banneret.x, banneret.y) === 1 && u.hp < u.maxHp) {
      const amount = Math.min(6, u.maxHp - u.hp);
      u.hp += amount; healed += amount;
      events.push({ type: "heal", healerId: banneret.id, targetId: u.id, amount, hpAfter: u.hp });
    }
  }
  banneret.acted = true;
  addLog(state, banneret.name + " rallies the line" + (healed ? " (+" + healed + " HP shared)." : "."), "heal");
  gainXp(state, banneret, 20, events, rng);
  return events;
}

export function resolveTonic(state, unit) {
  if (unit.tonics <= 0) return [];
  unit.tonics -= 1;
  const amount = Math.min(12, unit.maxHp - unit.hp);
  unit.hp += amount;
  unit.acted = true;
  addLog(state, unit.name + " drinks a tonic (+" + amount + " HP, " + unit.tonics + " left).", "heal");
  return [{ type: "heal", healerId: unit.id, targetId: unit.id, amount, hpAfter: unit.hp }];
}

export function objectiveTile(state) {
  const want = state.mission.kind === "seize" ? "G"
    : state.mission.kind === "defend" ? "V"
    : state.mission.kind === "escort" ? "X" : null;
  if (!want) return null;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (state.mission.map[y][x] === want) return { x, y };
  }
  return null;
}

export function checkObjective(state) {
  if (state.over) return state.over;
  const lord = state.units.find((u) => u.lord);
  if (lord && !lord.alive) {
    state.over = "defeat";
    state.overReason = "Mira Vale has fallen, and the banner with her.";
    return state.over;
  }
  const kind = state.mission.kind;
  if (kind === "rout" && livingUnits(state, "enemy").length === 0) {
    state.over = "victory"; state.overReason = "The far bank is yours. The ford runs clear again.";
  } else if (kind === "boss") {
    const boss = state.units.find((u) => u.boss);
    if (boss && !boss.alive) {
      state.over = "victory";
      state.overReason = boss.name + " is defeated. The Ashen line breaks.";
    }
  } else if (kind === "seize") {
    const gate = objectiveTile(state);
    const holder = gate && unitAt(state, gate.x, gate.y);
    if (holder && holder.side === "player" && holder.acted) {
      state.over = "victory"; state.overReason = holder.name + " holds the gate. The road is open.";
    }
  } else if (kind === "defend") {
    const village = objectiveTile(state);
    const intruder = village && unitAt(state, village.x, village.y);
    if (intruder && intruder.side === "enemy") {
      state.over = "defeat"; state.overReason = "The lanterns go out. The village has burned.";
    } else if (state.turn > state.mission.defendTurns) {
      state.over = "victory"; state.overReason = "Dawn. The village still stands, lanterns lit.";
    }
  } else if (kind === "escort") {
    const pilgrim = state.units.find((u) => u.id === "pilgrim");
    const exit = objectiveTile(state);
    if (pilgrim && !pilgrim.alive) {
      state.over = "defeat"; state.overReason = "Ansa did not reach the safe road.";
    } else if (pilgrim && exit && pilgrim.x === exit.x && pilgrim.y === exit.y) {
      state.over = "victory"; state.overReason = "Ansa is safe, seed-grain and all.";
    }
  }
  if (state.over) addLog(state, state.overReason, state.over);
  return state.over;
}

function spawnReinforcements(state, events) {
  for (const wave of state.mission.reinforcements || []) {
    if (wave.turn !== state.turn || state.spawnedWaves.has(wave.turn)) continue;
    state.spawnedWaves.add(wave.turn);
    for (const [cls, x, y] of wave.units) {
      let spot = null;
      for (const [dx, dy] of [[0, 0], [0, 1], [0, -1], [-1, 0], [1, 0], [-1, 1], [-1, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (inBounds(nx, ny) && !unitAt(state, nx, ny) && moveCost(state, { fly: false }, nx, ny) < Infinity) {
          spot = [nx, ny]; break;
        }
      }
      if (!spot) continue;
      const u = makeUnit("r" + state.turn + "-" + cls + "-" + spot[0] + "-" + spot[1] + "-" + state.units.length, CLASSES[cls].name, cls, "enemy", spot[0], spot[1]);
      u.level = 1 + state.missionIdx;
      state.units.push(u);
      events.push({ type: "reinforce", unitId: u.id, x: u.x, y: u.y });
    }
    addLog(state, "Enemy reinforcements arrive!", "warn");
  }
}

// Starts a side's phase: fresh actions, fort healing, burning tiles, reinforcements.
export function startPhase(state, side) {
  const events = [];
  state.phase = side;
  for (const u of livingUnits(state, side)) {
    u.acted = false; u.moved = false;
    if (terrainChar(state, u.x, u.y) === "F" && u.hp < u.maxHp) {
      const amount = Math.min(4, u.maxHp - u.hp);
      u.hp += amount;
      events.push({ type: "heal", healerId: u.id, targetId: u.id, amount, hpAfter: u.hp, fort: true });
      addLog(state, u.name + " rests in the fort (+" + amount + " HP).", "heal");
    }
    if (state.ember.has(key(u.x, u.y))) {
      u.hp = Math.max(0, u.hp - 3);
      events.push({ type: "burn", unitId: u.id, dmg: 3, hpAfter: u.hp });
      addLog(state, u.name + " is burned by the ember tile (-3 HP).", "warn");
      if (u.hp <= 0) {
        u.alive = false;
        events.push({ type: "death", unitId: u.id, x: u.x, y: u.y });
        if (u.side === "enemy") state.stats.kills += 1;
        if (u.heroId) state.stats.losses += 1;
      }
    }
  }
  if (side === "player") spawnReinforcements(state, events);
  checkObjective(state);
  return events;
}

export function advancePhase(state) {
  if (state.phase === "player") return startPhase(state, "enemy");
  state.turn += 1;
  return startPhase(state, "player");
}

// --- AI: one scoring function drives the enemy army and the headless autoplayer. ---

function dangerAt(state, unit, x, y) {
  let danger = 0;
  for (const foe of livingUnits(state, unit.side === "player" ? "enemy" : "player")) {
    const reach = foe.move + foe.range[1];
    if (manhattan(foe.x, foe.y, x, y) <= reach) danger += 1;
  }
  return danger;
}

export function chooseUnitAction(state, unit) {
  const reachable = reachableTiles(state, unit);
  const foes = livingUnits(state, unit.side === "player" ? "enemy" : "player");
  const allies = livingUnits(state, unit.side);
  const goal = objectiveTile(state);
  let best = null;

  const consider = (score, action) => {
    if (!best || score > best.score) best = { score, ...action };
  };

  for (const entry of reachable.values()) {
    const { x, y, path } = entry;
    const movedDist = path.length - 1;
    const terrain = terrainAt(state, x, y);
    const groundBonus = terrain.avoid / 10 + terrain.def * 1.5 - (state.ember.has(key(x, y)) ? 8 : 0);
    const danger = dangerAt(state, unit, x, y);

    // Healing first: a tidecaller who can mend a wounded ally usually should.
    if (unit.healPower > 0) {
      for (const ally of allies) {
        if (ally.id === unit.id || ally.hp >= ally.maxHp) continue;
        const d = manhattan(x, y, ally.x, ally.y);
        if (d >= 1 && d <= 2) {
          const healed = Math.min(unit.healPower, ally.maxHp - ally.hp);
          consider(30 + healed * 2 - danger + (ally.lord || ally.id === "pilgrim" ? 18 : 0), { x, y, path, action: "heal", targetId: ally.id });
        }
      }
    }

    // Attacks: expected damage, kill bonus, target priority, minus the counter and exposure.
    for (const foe of foes) {
      const d = manhattan(x, y, foe.x, foe.y);
      const maxRange = unit.range[1] + (unit.cls === "archer" && terrainChar(state, x, y) === "^" ? 1 : 0);
      if (d < unit.range[0] || d > maxRange) continue;
      const fc = forecastCombat(state, unit, foe, x, y, movedDist);
      let score = fc.dmg * fc.strikes * (fc.hit / 100) * 3;
      if (fc.lethal && fc.hit >= 60) score += 45;
      if (foe.healPower > 0) score += 14;
      if (foe.lord) score += 8;
      if (foe.id === "pilgrim") score += 10;
      if (foe.boss) score += 8;
      const ward = allies.find((a) => a.id === "pilgrim" || a.lord);
      if (ward && unit.side === "player" && manhattan(foe.x, foe.y, ward.x, ward.y) <= 4) score += 10;
      score += (1 - foe.hp / foe.maxHp) * 22;
      if (fc.counter) score -= fc.counter.dmg * fc.counter.strikes * (fc.counter.hit / 100) * 2.2;
      score += groundBonus - danger * 1.6;
      if (unit.hp <= 8) score -= danger * 3;
      if (unit.lord) score -= danger * 2.5;
      consider(score, { x, y, path, action: "attack", targetId: foe.id });
    }

    // Otherwise advance: toward the nearest foe, or the mission goal when that is the job.
    let advanceScore = groundBonus - danger * 1.2 - (unit.lord ? danger * 2 : 0);
    if (unit.id === "pilgrim" && goal) {
      const heroFront = Math.max(...allies.filter((a) => a.id !== unit.id).map((a) => a.x), 0);
      advanceScore += 60 - manhattan(x, y, goal.x, goal.y) * 6 - danger * 25;
      if (foes.length && danger > 0 && x > heroFront - 1) advanceScore -= (x - heroFront + 1) * 14;
    } else if (state.mission.kind === "escort" && unit.side === "player") {
      const pilgrim = allies.find((a) => a.id === "pilgrim");
      const nearestFoe = foes.length ? Math.min(...foes.map((f) => manhattan(x, y, f.x, f.y))) : 9;
      advanceScore += 24 - nearestFoe * 3;
      if (pilgrim) advanceScore -= Math.max(0, manhattan(x, y, pilgrim.x, pilgrim.y) - 3) * 2;
      if (!foes.length && goal) advanceScore += 30 - manhattan(x, y, goal.x, goal.y) * 3;
      if (goal && x === goal.x && y === goal.y) advanceScore -= 60; // never block Ansa's exit
    } else if (state.mission.kind === "defend" && unit.side === "player" && goal) {
      const nearestFoe = foes.length ? Math.min(...foes.map((f) => manhattan(x, y, f.x, f.y))) : 9;
      advanceScore += 24 - nearestFoe * 2 - Math.max(0, manhattan(x, y, goal.x, goal.y) - 4) * 3;
    } else if (state.mission.kind === "seize" && unit.side === "player" && goal) {
      advanceScore += 40 - manhattan(x, y, goal.x, goal.y) * (foes.length <= 2 ? 8 : 4);
      if (x === goal.x && y === goal.y) advanceScore += 120;
    } else if (state.mission.kind === "defend" && unit.side === "enemy" && goal) {
      advanceScore += 40 - manhattan(x, y, goal.x, goal.y) * 4;
      if (x === goal.x && y === goal.y) advanceScore += 120;
    } else if (foes.length) {
      const nearest = Math.min(...foes.map((f) => manhattan(x, y, f.x, f.y)));
      advanceScore += 24 - nearest * 3;
      // Ranged units keep their distance once in range of somebody.
      if (unit.range[0] >= 2 && nearest <= 3) advanceScore += nearest * 1.5;
    }
    if (unit.hp <= 7 && unit.tonics > 0 && unit.hp < unit.maxHp - 6) {
      consider(advanceScore + 18, { x, y, path, action: "tonic" });
    }
    consider(advanceScore, { x, y, path, action: "wait" });
  }
  return best || { x: unit.x, y: unit.y, path: [[unit.x, unit.y]], action: "wait", score: 0 };
}

// Applies one AI-chosen action instantly (no animation). Returns combat events.
export function applyUnitAction(state, unit, choice, rng) {
  const events = [];
  const movedDist = choice.path.length - 1;
  unit.x = choice.x; unit.y = choice.y; unit.moved = true;
  if (choice.action === "attack") {
    const target = state.units.find((u) => u.id === choice.targetId);
    if (target && target.alive) events.push(...resolveCombat(state, unit, target, rng, movedDist));
    else unit.acted = true;
  } else if (choice.action === "heal") {
    const target = state.units.find((u) => u.id === choice.targetId);
    if (target && target.alive) events.push(...resolveHeal(state, unit, target, rng));
    else unit.acted = true;
  } else if (choice.action === "tonic") {
    events.push(...resolveTonic(state, unit));
  } else {
    unit.acted = true;
  }
  checkObjective(state);
  return events;
}
