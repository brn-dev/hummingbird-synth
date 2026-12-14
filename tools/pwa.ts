import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

export function pwa(root: string): Plugin {
  return {
    name: 'hummingbird-offline',
    apply: 'build',
    async closeBundle() {
      const dist = path.join(root, 'dist');
      const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => path.relative(dist, path.join(entry.parentPath, entry.name)).replaceAll(path.sep, '/'))
        .sort();
      const worker = await readFile(path.join(root, 'tools/service-worker.js'), 'utf8');
      const hash = createHash('sha256').update(worker);
      for (const file of files) hash.update(file).update(await readFile(path.join(dist, file)));
      await writeFile(path.join(dist, 'sw.js'), worker
        .replace('__RELEASE__', hash.digest('hex').slice(0, 20))
        .replace('/* __FILES__ */ []', JSON.stringify(files)));
    },
  };
}
