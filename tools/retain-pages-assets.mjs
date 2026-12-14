import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, lstatSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = process.env.GITHUB_REPOSITORY;
const dist = 'dist';
if (!repo || !existsSync(join(dist, 'sw.js'))) throw new Error('Build the Pages site before retaining old assets.');

const command = (program, args) => execFileSync(program, args, { encoding: 'utf8' });
let releases = [];
try {
  releases = JSON.parse(command('gh', ['run', 'list', '--repo', repo, '--workflow', 'pages.yml',
    '--branch', 'main', '--status', 'success', '--limit', '8', '--json', 'databaseId']));
} catch {
  console.warn('::warning::Could not list previous Pages deployments.');
}

for (const { databaseId } of releases) {
  const dir = mkdtempSync(join(tmpdir(), 'hummingbird-pages-'));
  try {
    command('gh', ['run', 'download', String(databaseId), '--repo', repo, '--name', 'github-pages', '--dir', dir]);
    const archive = join(dir, 'artifact.tar');
    const sw = command('tar', ['-xOf', archive, './sw.js']);
    // The precache list was generated before earlier releases were copied into the archive.
    // Use it so retained files age out and old HTML and service workers are never copied.
    const manifest = sw.match(/^const FILES = \((\[.*\])\)\.map\(/m)?.[1];
    if (!manifest) throw new Error('Offline asset list was not found.');
    const missing = JSON.parse(manifest).filter((file) => /^assets\/[\w.-]+$/.test(file) && !existsSync(join(dist, file)));
    if (!missing.length) continue;

    command('tar', ['-xf', archive, '-C', dir, ...missing.map((file) => `./${file}`)]);
    for (const file of missing) {
      const source = join(dir, file);
      if (lstatSync(source).isFile()) copyFileSync(source, join(dist, file), constants.COPYFILE_EXCL);
    }
    console.log(`Retained ${missing.length} assets from Pages deployment ${databaseId}.`);
  } catch {
    console.warn(`::warning::Could not retain assets from Pages deployment ${databaseId}.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
