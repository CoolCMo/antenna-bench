// all.mjs - run the browser tests in every browser, one after another.
// This file is kept IDENTICAL in all three QDF tools, like harness.mjs.
//
// HOW TO RUN (PowerShell, from the tests\browser folder)
//   npm run test:all                                  every browser, on the local build
//   node all.mjs https://azimuth.qdflabs.com/         every browser, on a live site
//
// PROGRAM FLOW
//   1. Go down the BROWSERS list in harness.mjs.
//   2. For each one, start run.mjs as a separate program and wait for it to end. One at a time,
//      because several browsers at once would slow each other down and trip the time limits.
//   3. Print one line per browser. The exit code is 0 only if every browser passed.
//
// JARGON
//   spawn       start another program from this one.
//   exit code   the number a program leaves behind when it ends. 0 means all went well.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addressFromCommandLine, BROWSERS } from './harness.mjs';

const runner = fileURLToPath(new URL('run.mjs', import.meta.url));
const address = addressFromCommandLine();
const results = [];

for (const [key, { name }] of Object.entries(BROWSERS)) {
  console.log(`\n==================== ${name} ====================`);
  const code = await new Promise(done => {
    // process.execPath is the node program that's running this file, so both use the same one.
    // stdio "inherit" lets run.mjs print straight to this window.
    const child = spawn(process.execPath, [runner, key, ...(address ? [address] : [])], { stdio: 'inherit' });
    child.on('close', done);
  });
  results.push({ name, code });
}

console.log('\n==================== All browsers ====================');
for (const { name, code } of results) {
  console.log(`  ${code === 0 ? 'PASS' : code === 1 ? 'FAIL' : 'DID NOT RUN'}  ${name}`);
}
process.exitCode = results.every(r => r.code === 0) ? 0 : 1;
