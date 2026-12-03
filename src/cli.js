#!/usr/bin/env node
// Usage: npm run cli -- <url> [--format pdf|html] [--layout screen|single|a4]
//        [--width 1440] [--height 900] [--scheme light|dark] [--keep-scripts] [--out file]
import fs from 'node:fs/promises';
import { capture } from './capture/index.js';
import { closeContext } from './browser/index.js';

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith('--') && !isValueOfFlag(a));
const flag = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
function isValueOfFlag(a) {
  const i = args.indexOf(a);
  return i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--keep-scripts';
}

if (!url) {
  console.log('Usage: npm run cli -- <url> [--format pdf|html] [--layout screen|single|a4] [--width 1440] [--height 900] [--scheme light|dark] [--keep-scripts] [--out file]');
  process.exit(1);
}

try {
  const result = await capture({
    url: /^https?:\/\//i.test(url) ? url : 'https://' + url,
    format: flag('format', 'pdf'),
    layout: flag('layout', 'single'),
    width: Number(flag('width', 1440)),
    height: Number(flag('height', 900)),
    colorScheme: flag('scheme', 'no-preference'),
    keepScripts: args.includes('--keep-scripts'),
  });
  const out = flag('out', result.filename);
  await fs.writeFile(out, result.buffer);
  console.log(`Saved ${out} (${(result.buffer.length / 1024).toFixed(0)} KB)`);
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await closeContext();
}
