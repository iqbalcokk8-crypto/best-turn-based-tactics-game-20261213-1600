// EMBERBANNER TACTICS — entry program (Node 22, standard library only).
//
// The game itself is the static site under game/: a six-mission turn-based tactics
// campaign (grid movement, move/attack ranges, combat forecasts, terrain, a banner
// morale aura, permadeath) that a desktop browser loads offline with no network
// request. This program hands the entry in: it copies game/ and screenshots/ from
// beside this file into the output directory (/output in the grader, or
// MAKEFUN_OUTPUT_DIR locally) and writes dossier.json there with the vendored
// make.fun library, under the scorer's caps. It writes nowhere else, reads only
// its own directory, and the same input always produces the same dossier bytes.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:    node serve.ts   then open the printed address.

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: text_max_bytes shapes the dossier text; the rest refuse an
// entry the scorer would refuse (over 4 screenshots or one over 256 KiB, over
// 993 entries in game/, over 48 MiB of game files, a game path over 1000 bytes).
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Copy a directory tree of plain files; links and special files are skipped, never followed. */
function copyTree(from: string, to: string): number {
  mkdirSync(to, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      copied += copyTree(source, target);
    } else if (entry.isFile()) {
      copyFileSync(source, target);
      copied += 1;
    }
  }
  return copied;
}

/**
 * Plain-language reasons buildDossier would refuse this output, gathered in one
 * walk so a local run shows every problem at once instead of the first one.
 */
function refusalReasons(dir: string): string[] {
  const reasons: string[] = [];
  const gameDir = join(dir, 'game');
  if (!existsSync(gameDir) || !lstatSync(gameDir).isDirectory()) {
    reasons.push('game/ is missing — the entry is the static site in that folder');
  } else {
    let entries = 0;
    let bytes = 0;
    const walk = (rel: string): void => {
      for (const entry of readdirSync(join(gameDir, rel), { withFileTypes: true })) {
        const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
        entries += 1;
        if (Buffer.byteLength(path) > (CAPS.game_path_max_bytes ?? 1000)) {
          reasons.push(`game/${path} has a path over ${CAPS.game_path_max_bytes} bytes`);
        }
        if (entry.isDirectory()) walk(path);
        else if (entry.isFile()) bytes += lstatSync(join(gameDir, path)).size;
        else reasons.push(`game/${path} is a link or special file; game/ holds plain files only`);
      }
    };
    walk('');
    if (entries > (CAPS.game_max_files ?? 993)) {
      reasons.push(`game/ holds ${entries} entries, over the ${CAPS.game_max_files} cap`);
    }
    if (bytes > (CAPS.game_max_bytes ?? 50331648)) {
      reasons.push(`game/ files total ${bytes} bytes, over the ${CAPS.game_max_bytes} cap`);
    }
    if (!existsSync(join(gameDir, 'index.html'))) {
      reasons.push('game/index.html is missing — it is the page the browser opens');
    }
  }
  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir) || !lstatSync(shotsDir).isDirectory()) {
    reasons.push('screenshots/ is missing — it holds 3 or 4 PNG/JPEG renders, first by name the cover');
  } else {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) reasons.push('screenshots/ holds no image');
    if (shots.length > (CAPS.screenshots?.max ?? 4)) {
      reasons.push(`screenshots/ holds ${shots.length} files, over the ${CAPS.screenshots?.max} cap: ${shots.join(', ')}`);
    }
    for (const name of shots) {
      const size = lstatSync(join(shotsDir, name)).size;
      if (size > (CAPS.screenshots?.max_bytes ?? 262144)) {
        reasons.push(`screenshots/${name} is ${size} bytes, over the ${CAPS.screenshots?.max_bytes} cap`);
      }
    }
  }
  return reasons;
}

mkdirSync(outputDir, { recursive: true });
copyTree(join(repoRoot, 'game'), join(outputDir, 'game'));
if (existsSync(join(repoRoot, 'screenshots'))) {
  copyTree(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));
} else {
  mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, CAPS));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  const reasons = refusalReasons(outputDir);
  console.error('main.ts: no dossier.json written — the entry is refused:');
  for (const reason of reasons) console.error(`  - ${reason}`);
  console.error(`  (buildDossier stopped at: ${err.message})`);
  process.exitCode = 1;
}
