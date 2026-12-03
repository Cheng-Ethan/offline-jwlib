import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) {
    console.log('PASS', name);
  } else {
    failed++;
    console.error('FAIL', name, detail);
  }
}

const manifest = JSON.parse(read('project.json'));
const modules = [...manifest.modules].sort((a, b) => Number(a.order) - Number(b.order));
const files = modules.map(m => m.file);

check('module files are unique', new Set(files).size === files.length, files.join(', '));
check('module orders are sequential', modules.every((m, i) => Number(m.order) === i), modules.map(m => m.order).join(','));
check('core module is first', files[0] === '00-core-db.js', files[0]);
check('startup module is last', files[files.length - 1] === '05-backup-startup.js', files[files.length - 1]);

const owners = new Map();
const duplicates = [];
for (const file of files) {
  const source = read(`src/modules/${file}`);
  check(`module is not empty: ${file}`, source.trim().length > 0);
  check(`module has no build placeholders: ${file}`, !source.includes('@@'));
  for (const pattern of [
    /^(?:async\s+)?function\s+([A-Za-z0-9_$]+)/gm,
    /^(?:const|let|var|class)\s+([A-Za-z0-9_$]+)/gm,
  ]) {
    for (const match of source.matchAll(pattern)) {
      const name = match[1];
      const previous = owners.get(name);
      if (previous && previous !== file) duplicates.push(`${name} (${previous} / ${file})`);
      owners.set(name, file);
    }
  }
}
check('no duplicate top-level names across modules', duplicates.length === 0, duplicates.join(', '));

const firstSource = read(`src/modules/${files[0]}`).split('\n');
check('shared IIFE opens in the core module', firstSource.some(line => line.trim() === '(() => {'));
const lastSource = read(`src/modules/${files[files.length - 1]}`)
  .split('\n')
  .map(line => line.trim())
  .filter(Boolean);
check('shared IIFE closes in the startup module', lastSource[lastSource.length - 1] === '})();', lastSource[lastSource.length - 1]);

if (failed) {
  console.error(`\n${failed} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll module checks passed.');
