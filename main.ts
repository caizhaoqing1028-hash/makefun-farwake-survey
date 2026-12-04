// Farwake Survey's entry program (Node 22, standard library plus the kit's vendored library).
// It hands the game in: copies game/ (the static files a browser plays offline) and screenshots/
// (four real renders taken by tools/take-shots.mjs) into the output directory, then writes
// dossier.json with buildDossier, the summary the make.fun judge reads. It reads nothing else and
// writes the same bytes on every run.
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts      (the grader uses /output)
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repo = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: four screenshots of at most 256 KiB, a game tree of at most 993 entries
// and 48 MiB, paths of at most 1,000 bytes, and 160 KiB of source text in the dossier.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Copy `name` (a directory beside this file) into the output, replacing any old copy. */
function handIn(name: string): void {
  const from = join(repo, name);
  const to = join(outDir, name);
  if (!existsSync(from) || !statSync(from).isDirectory()) throw new Error(`main.ts: ${name}/ is missing beside main.ts`);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

mkdirSync(outDir, { recursive: true });
handIn('game');
handIn('screenshots');

const shots = readdirSync(join(outDir, 'screenshots')).filter((f) => !f.startsWith('.')).sort();
console.log(`Farwake Survey: game/ and ${shots.length} screenshots (${shots.join(', ')}) copied to ${outDir}`);

try {
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
  console.log('dossier.json written');
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
