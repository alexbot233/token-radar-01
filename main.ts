/**
 * token-radar-01 entry point.
 *
 * Reads a sealed DeFiLlama snapshot, scores pre-token protocols with the
 * snapshot-derived model in lib/model.ts, and emits a deterministic board plus
 * the static dashboard and a byte-identical dossier for the scorer.
 *
 * Usage:
 *   node main.ts --input <snapshot.json|dir> [--output <dir>]
 *
 * Defaults: --input /input, --output $MAKEFUN_OUTPUT_DIR or /output.
 * Node 22, standard library only.
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

// ---------------------------------------------------------------------------
// CLI arguments
// ---------------------------------------------------------------------------

interface CliOptions {
  input: string;
  output: string;
}

/** Minimal flag parser: supports --input/--output and --flag=value forms. */
function parseArgs(argv: string[]): CliOptions {
  let input = '/input';
  let output = process.env.MAKEFUN_OUTPUT_DIR || '/output';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--input') {
      input = argv[++i] ?? input;
    } else if (arg.startsWith('--input=')) {
      input = arg.slice('--input='.length);
    } else if (arg === '--output') {
      output = argv[++i] ?? output;
    } else if (arg.startsWith('--output=')) {
      output = arg.slice('--output='.length);
    }
  }

  return { input, output };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Resolve the snapshot file path. Accepts a file path or a directory containing snapshot.json. */
function resolveSnapshotPath(input: string): string {
  const full = resolve(input);
  if (!existsSync(full)) {
    throw new Error(`input path does not exist: ${full}`);
  }
  const st = statSync(full);
  if (st.isDirectory()) {
    const candidate = join(full, 'snapshot.json');
    if (!existsSync(candidate)) {
      throw new Error(`input directory has no snapshot.json: ${full}`);
    }
    return candidate;
  }
  if (st.isFile()) {
    return full;
  }
  throw new Error(`input is neither a file nor a directory: ${full}`);
}

/** List plain files in a directory (non-recursive), sorted by name for determinism. */
function listPlainFiles(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error(`required directory is missing: ${dir}`);
  }
  return readdirSync(dir)
    .filter((name) => {
      const p = join(dir, name);
      return statSync(p).isFile();
    })
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Copy a directory's plain files into a destination, validating names. */
function copyPlainDir(srcDir: string, destDir: string, opts: { minFiles?: number; label: string }): string[] {
  mkdirSync(destDir, { recursive: true });
  const names = listPlainFiles(srcDir);
  if (opts.minFiles !== undefined && names.length < opts.minFiles) {
    throw new Error(`${opts.label} must contain at least ${opts.minFiles} files, found ${names.length} in ${srcDir}`);
  }
  for (const name of names) {
    if (!PLAIN_NAME.test(name)) {
      throw new Error(`${opts.label} file has an invalid name: ${name}`);
    }
    copyFileSync(join(srcDir, name), join(destDir, name));
  }
  return names;
}

/** Median of a numeric array (returns 0 for empty input). */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/** Format USD as a compact human-readable string for the run summary. */
function fmtUsd(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(2)}K`;
  return `$${value.toFixed(0)}`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const snapshotPath = resolveSnapshotPath(options.input);
  const outDir = resolve(options.output);

  // Source assets live next to this script (the repo's dashboard/ and screenshots/).
  const here = dirname(fileURLToPath(import.meta.url));
  const dashboardSrc = join(here, 'dashboard');
  const screenshotsSrc = join(here, 'screenshots');

  // 1) Load and parse the sealed snapshot.
  const snapshotText = readFileSync(snapshotPath, 'utf8');
  const snapshot = parseSnapshot(snapshotText);

  // 2) Build the radar (model + ranked board + evidence).
  const { board, radar } = buildRadar(snapshot);

  // 3) Gate check: refuse to emit an invalid board.
  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    console.error(`REFUSED: ${issue}`);
    process.exit(1);
  }

  // 4) Prepare output directory structure.
  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(outDir, 'dashboard'), { recursive: true });
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });

  // 5) Write board.json (the ranked rows only, as required by the contract).
  const boardPayload = { rows: board };
  writeFileSync(join(outDir, 'board.json'), JSON.stringify(boardPayload));

  // 6) Write data.js (window.RADAR payload consumed by the dashboard).
  writeFileSync(join(outDir, 'data.js'), dataScript(radar));

  // 7) Copy dashboard and screenshot assets into the output.
  const dashFiles = copyPlainDir(dashboardSrc, join(outDir, 'dashboard'), { label: 'dashboard' });
  const shotFiles = copyPlainDir(screenshotsSrc, join(outDir, 'screenshots'), { minFiles: 3, label: 'screenshots' });

  // Confirm we have the required dashboard file types (index.html + at least one .css + one .js).
  const hasIndex = dashFiles.includes('index.html');
  const hasCss = dashFiles.some((n) => n.endsWith('.css'));
  const hasJs = dashFiles.some((n) => n.endsWith('.js'));
  if (!hasIndex || !hasCss || !hasJs) {
    throw new Error('dashboard must include index.html, at least one .css, and at least one .js file');
  }

  // 8) Write dossier.json LAST. The scorer rebuilds this byte-for-byte from the output dir.
  const dossierBytes = buildDossier(outDir, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  writeFileSync(join(outDir, 'dossier.json'), dossierBytes);

  // 9) Run summary for the operator log.
  const watchlistSet = new Set(snapshot.watchlist);
  const covered = board.filter((row) => watchlistSet.has(row.slug)).length;
  const medValue = median(board.map((row) => row.implied_value_usd));
  const beyond = board.filter((row) => !watchlistSet.has(row.slug)).length;

  console.log('token-radar-01 build complete');
  console.log(`  snapshot:   ${snapshotPath}`);
  console.log(`  protocols:  ${snapshot.protocols.length} total in snapshot`);
  console.log(`  watchlist:  ${covered}/${snapshot.watchlist.length} covered`);
  console.log(`  ranked:     ${board.length} rows (${beyond} beyond watchlist)`);
  console.log(`  median $:   ${fmtUsd(medValue)} implied value`);
  console.log(`  dashboard:  ${dashFiles.length} files copied`);
  console.log(`  screenshots:${shotFiles.length} images copied`);
  console.log(`  output:     ${outDir}`);
}

try {
  main();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`ERROR: ${message}`);
  process.exit(1);
}
