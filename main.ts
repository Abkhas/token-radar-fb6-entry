// Token Radar's entry, Node 22 with the standard library only.
//
//   in : the sealed snapshot, /input/snapshot.json (or --input <file|dir>)
//   out: /output/board.json      the ranked board
//        /output/data.js       the same board for the page
//        /output/dashboard/    this repository's dashboard/
//        /output/screenshots/  this repository's screenshots/
//        /output/dossier.json  what the judge reads, from vendor/makefun-board.ts
//
// The output directory is /output in the grader's container; MAKEFUN_OUTPUT_DIR stands in for it here:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

// The gate's caps, as kit.json states them: the dossier text cap, the screenshot count and bytes,
// and the dashboard's files and bytes. buildDossier enforces every one of them.
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOTS = { max: 4, max_bytes: 524_288 };
const DASHBOARD = { max_files: 400, max_bytes: 4_194_304 };
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** One --name value from the arguments, or the fallback. */
function flag(name: string, fallback: string): string {
  const argv = process.argv;
  const at = argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < argv.length) return argv[at + 1]!;
  const inline = argv.find((a) => a.startsWith(`--${name}=`));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
}

const inputArg = flag('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`token radar: no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const outputDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy one directory's plain files into `to`, skipping dot names. */
function copyPlain(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    names.push(name);
  }
  return names;
}

copyPlain(join(root, 'dashboard'), join(outputDir, 'dashboard'));
const shots = copyPlain(join(root, 'screenshots'), join(outputDir, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!SHOT_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
  const bytes = statSync(join(outputDir, 'screenshots', name)).size;
  if (bytes > SCREENSHOTS.max_bytes) {
    process.stderr.write(`token radar: screenshots/${name} is ${bytes} bytes, over the ${SCREENSHOTS.max_bytes} cap: re-take it smaller\n`);
    process.exit(1);
  }
}

// The dossier goes last: the gate rebuilds it from this /output and compares bytes.
writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOTS, dashboard: DASHBOARD }));

const lead = board[0]!;
const rec = radar.reconciliation;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
  `token radar: reconciled ${rec.reconciled ? 'yes' : 'NO'}: ${rec.ranked} ranked + ${rec.token_recorded} token recorded + ${rec.exchange} exchange + ${rec.product} product + ${rec.below_cap} below the cap = ${rec.ranked + rec.token_recorded + rec.exchange + rec.product + rec.below_cap} of ${rec.protocols}\n` +
  `token radar: ${radar.ghost_count} ghost tokens (a symbol with no CoinGecko id), ${radar.calibration.loo.folds} LOO folds and ${radar.calibration.walk.folds} walk-forward folds over ${radar.calibration.set_size} token-recorded protocols\n` +
  `token radar: rank 1 is ${lead.name} at $${lead.implied_value_usd}, farm cost $${radar.farm_economics.cost_total_usd} over ${radar.farm_economics.hands_on_hours} hands-on hours (floor $${radar.farm_economics.floor_per_hour_usd}/hour)\n` +
  `token radar: live stakes ${radar.live_stakes.protocols} token-recorded (${radar.live_stakes.priced} priced), $${radar.live_stakes.mcap_usd} of market cap on record\n` +
  `token radar: wrote board.json, data.js, dashboard/ (3 files), screenshots/ (${shots.length} images) and dossier.json in ${outputDir}\n`,
);
