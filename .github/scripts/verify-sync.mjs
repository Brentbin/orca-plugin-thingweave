// Lightweight CI verifier for standalone ThingWeave plugin repositories.
// Verifies synced files match .thingweave-sync.json and canonical checksums
// from Brentbin/thingweave, and ensures the client root layout stays intact.
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYNC_META_PATH = path.join(REPO_ROOT, '.thingweave-sync.json');
const DEFAULT_CANONICAL_URL =
  process.env.THINGWEAVE_CANONICAL_MANIFEST_URL ||
  'https://raw.githubusercontent.com/Brentbin/thingweave/main/plugins/sync-manifest.json';

function toPosixPath(value) {
  return value.split(path.sep).join('/');
}

function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function pathExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listFilesRecursive(dirPath, baseDir = dirPath) {
  if (!(await pathExists(dirPath))) {
    return [];
  }
  const entries = await readdir(dirPath, { withFileTypes: true });
  const results = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listFilesRecursive(fullPath, baseDir)));
    } else if (entry.isFile()) {
      results.push(toPosixPath(path.relative(baseDir, fullPath)));
    }
  }
  return results.sort();
}

function parseArgs(argv) {
  let canonicalManifestPath = null;
  let skipRemote = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--canonical-manifest') {
      canonicalManifestPath = path.resolve(argv[++i]);
    } else if (argv[i] === '--local-only') {
      skipRemote = true;
    } else {
      throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  return { canonicalManifestPath, skipRemote };
}

async function loadCanonicalManifest({ canonicalManifestPath, skipRemote }) {
  if (canonicalManifestPath) {
    const raw = await readFile(canonicalManifestPath, 'utf8');
    return { status: 'ok', manifest: JSON.parse(raw), source: canonicalManifestPath };
  }
  if (skipRemote) {
    return { status: 'skipped', manifest: null, source: 'local-only' };
  }

  const headers = { 'user-agent': 'thingweave-plugin-sync-verify' };
  if (process.env.THINGWEAVE_CANONICAL_TOKEN) {
    headers.authorization = `Bearer ${process.env.THINGWEAVE_CANONICAL_TOKEN}`;
  }

  const response = await fetch(DEFAULT_CANONICAL_URL, { headers });
  if (response.status === 404) {
    return { status: 'not_published', manifest: null, source: DEFAULT_CANONICAL_URL };
  }
  if (!response.ok) {
    throw new Error(
      `Failed to fetch canonical manifest from ${DEFAULT_CANONICAL_URL}: HTTP ${response.status}`
    );
  }
  return { status: 'ok', manifest: await response.json(), source: DEFAULT_CANONICAL_URL };
}

async function verifyClientLayout(syncMeta, errors) {
  for (const requiredFile of syncMeta.requiredClientFiles ?? []) {
    const absPath = path.join(REPO_ROOT, requiredFile);
    if (!(await pathExists(absPath))) {
      errors.push(`Missing required client layout file: ${requiredFile}`);
      continue;
    }
    if (requiredFile.endsWith('.json')) {
      let parsed;
      try {
        parsed = JSON.parse(await readFile(absPath, 'utf8'));
      } catch (error) {
        errors.push(`Invalid JSON in ${requiredFile}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }

      if (requiredFile === '.cursor-plugin/plugin.json') {
        if (parsed.logo && !(await pathExists(path.join(REPO_ROOT, parsed.logo)))) {
          errors.push(`.cursor-plugin/plugin.json references missing logo path: ${parsed.logo}`);
        }
        if (typeof parsed.mcpServers === 'string' && !(await pathExists(path.join(REPO_ROOT, parsed.mcpServers)))) {
          errors.push(`.cursor-plugin/plugin.json references missing mcpServers path: ${parsed.mcpServers}`);
        }
      } else if (requiredFile === 'gemini-extension.json') {
        if (!parsed.mcpServers?.thingweave?.httpUrl) {
          errors.push('gemini-extension.json is missing mcpServers.thingweave.httpUrl');
        }
      } else if (requiredFile === 'orca-plugin.json') {
        if (!Array.isArray(parsed.contributes?.mcpServers) || parsed.contributes.mcpServers.length === 0) {
          errors.push('orca-plugin.json is missing contributes.mcpServers entries');
        }
      }
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const errors = [];

  if (!(await pathExists(SYNC_META_PATH))) {
    throw new Error('Missing .thingweave-sync.json. Sync this repository from Brentbin/thingweave.');
  }
  const syncMeta = JSON.parse(await readFile(SYNC_META_PATH, 'utf8'));
  const targetName = syncMeta.target;

  // 1. Validate client-specific root layout.
  await verifyClientLayout(syncMeta, errors);

  // 2. Validate local synced files against .thingweave-sync.json.
  const localHashes = {};
  for (const [relPath, expectedSha] of Object.entries(syncMeta.files ?? {})) {
    const absPath = path.join(REPO_ROOT, relPath);
    if (!(await pathExists(absPath))) {
      errors.push(`Missing synced file: ${relPath}`);
      continue;
    }
    const actualSha = sha256Buffer(await readFile(absPath));
    localHashes[relPath] = actualSha;
    if (actualSha !== expectedSha) {
      errors.push(
        `Synced file ${relPath} was modified locally (actual=${actualSha.slice(0, 12)}, expected=${expectedSha.slice(0, 12)}). Edit the canonical source in ${syncMeta.sourceRepo}/plugins/ instead.`
      );
    }
  }

  // 3. Reject unmanaged extra files inside managed directories (e.g. skills/).
  for (const managedDir of syncMeta.managedDirectories ?? []) {
    const existing = await listFilesRecursive(path.join(REPO_ROOT, managedDir), REPO_ROOT);
    for (const relPath of existing) {
      if (!Object.prototype.hasOwnProperty.call(syncMeta.files ?? {}, relPath)) {
        errors.push(
          `Unmanaged file ${relPath} in ${managedDir}/. Add or edit shared skills in ${syncMeta.sourceRepo}/plugins/ instead.`
        );
      }
    }
  }

  // 4. Compare against canonical manifest in Brentbin/thingweave@main.
  const canonical = await loadCanonicalManifest(args);
  if (canonical.status === 'not_published') {
    console.warn(
      `::warning::Canonical manifest not yet published at ${canonical.source}; verified local .thingweave-sync.json checksums and root layout.`
    );
  } else if (canonical.status === 'ok') {
    const canonicalTarget = canonical.manifest.targets?.[targetName];
    if (!canonicalTarget) {
      errors.push(`Canonical manifest (${canonical.source}) has no entry for target "${targetName}".`);
    } else {
      const canonicalFiles = canonicalTarget.files ?? {};
      const allPaths = new Set([
        ...Object.keys(canonicalFiles),
        ...Object.keys(syncMeta.files ?? {}),
      ]);
      for (const relPath of [...allPaths].sort()) {
        const canonicalMeta = canonicalFiles[relPath];
        const recordedSha = syncMeta.files?.[relPath];
        const actualSha = localHashes[relPath];
        if (!canonicalMeta) {
          errors.push(
            `${relPath} is no longer in canonical ${syncMeta.sourceRepo}/plugins/sync-manifest.json.`
          );
        } else if (recordedSha !== canonicalMeta.sha256 || actualSha !== canonicalMeta.sha256) {
          errors.push(
            `${relPath} drifts from canonical ${syncMeta.sourceRepo} (repo=${(actualSha ?? 'missing').slice(0, 12)}, canonical=${canonicalMeta.sha256.slice(0, 12)}). Update ${syncMeta.sourceRepo}/plugins/ and sync via PR.`
          );
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error(`FAIL: ThingWeave plugin sync verification failed for ${targetName}:`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    console.error(
      `Shared plugin files are managed canonically in https://github.com/${syncMeta.sourceRepo}/tree/main/plugins`
    );
    process.exit(1);
  }

  console.log(
    `PASS: ${targetName} matches canonical checksums (${Object.keys(syncMeta.files ?? {}).length} synced files verified, canonical=${canonical.status})`
  );
}

await main();
