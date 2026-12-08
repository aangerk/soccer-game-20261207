// Sunset Strikers — make.fun hand-in program (Node 22, standard library only).
//
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline (game/index.html plus game.js, no libraries, no
// network requests). This program copies game/ and screenshots/ beside it
// into /output and writes /output/dossier.json, the summary the judge reads,
// using the vendored make.fun library. Screenshots are real renders of the
// game's own code, taken while play-testing it (see shots.json).
//
// Run it locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Serve the game locally with `node serve.ts` (http://localhost:8080).

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps (from the kit): screenshots at most 4, each at most
// 256 KiB; game/ at most 993 entries and 48 MiB in all; paths under game/
// at most 1000 bytes. buildDossier enforces them and refuses otherwise.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function listTree(dir: string, rel = ''): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...listTree(join(dir, entry.name), p));
    else found.push(p);
  }
  return found.sort();
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// A quick local report of what is being handed in, so a bad run is obvious
// before the grader ever sees it.
const shots = listTree(join(out, 'screenshots')).filter((f) => !f.startsWith('.'));
console.error(`main.ts: handing in ${listTree(join(out, 'game')).length} game files, ${shots.length} screenshots`);
for (const s of shots) {
  const bytes = statSync(join(out, 'screenshots', s)).size;
  console.error(`main.ts: screenshot ${s}: ${bytes} bytes`);
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.error('main.ts: dossier.json written');
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
