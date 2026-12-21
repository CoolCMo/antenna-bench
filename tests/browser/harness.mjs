// harness.mjs - the shared helpers for the browser tests. This file is kept IDENTICAL in
// antenna-bench, antenna-fits and great-circle-visualizer: change one copy, change all three.
//
// WHAT A BROWSER TEST IS
//   The math tests (npm test) check the antenna formulas on their own. These tests open the
//   real page in Google Chrome, click and type the way a person would, and check what shows
//   up on the screen. They catch the problems the math tests can't: a button that does
//   nothing, a page that's too wide for a phone, text you can't read in dark colors.
//
// PROGRAM FLOW
//   1. serve() hands out the built site from a folder on this computer, like a tiny web host.
//   2. openBrowser() starts Chrome with no window ("headless"), driven by Playwright.
//   3. Each test file calls check() over and over. check() prints PASS or FAIL for each one.
//   4. finish() prints the totals and sets the exit code: 0 means all passed, 1 means not.
//
// JARGON
//   Playwright   a library from Microsoft that drives a real browser from a program.
//   headless     the browser runs without drawing a window on your screen.
//   port         a numbered "door" on this computer that a web server listens at.
//   MIME type    the label a server puts on a file ("text/html", "application/wasm") so the
//                browser knows what it is. WebAssembly refuses to start without the right one.
//   viewport     the visible part of the page, in CSS pixels. A phone is about 320 to 430 wide.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

// ---------------------------------------------------------------------------
// 1. A tiny web server for the built site
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
};

/**
 * Serve the files in `folder` at http://127.0.0.1:<some free port><base>.
 * `base` is the subfolder the site expects to live in: Antenna Bench is built for
 * GitHub Pages, which serves it from /antenna-bench/, so its pages ask for files there.
 * Returns { url, close }. Port 0 asks the computer for any free port, so two test runs
 * never fight over the same one.
 */
export async function serve(folder, { base = '/' } = {}) {
  const root = resolve(folder);
  const server = createServer(async (request, response) => {
    // Turn "/assets/x.js?v=2" into a file path, and refuse anything that climbs out of the folder.
    let path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    if (!path.startsWith(base)) { response.writeHead(404).end('Not found'); return; }
    path = `/${path.slice(base.length)}`; // "/antenna-bench/assets/x.js" -> "/assets/x.js"
    let file = normalize(join(root, path));
    if (!file.startsWith(root)) { response.writeHead(403).end(); return; }
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      response.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}${base}`, close: () => new Promise(done => server.close(done)) };
}

// ---------------------------------------------------------------------------
// 2. Starting Chrome
// ---------------------------------------------------------------------------

/**
 * Start Google Chrome without a window. It uses the Chrome already installed on this
 * computer (channel "chrome"), so nothing extra gets downloaded. If Chrome lives somewhere
 * unusual, set CHROME_PATH to the full path of chrome.exe first.
 *
 * Software 3D ("SwiftShader") is switched on so the 3D antenna picture can draw even on a
 * computer with no graphics card, like the cloud computers Claude works on.
 */
export async function openBrowser() {
  const options = {
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  };
  if (process.env.CHROME_PATH) options.executablePath = process.env.CHROME_PATH;
  else options.channel = 'chrome';
  return chromium.launch(options);
}

/**
 * Open a new tab at a given size and color scheme, and start listening for errors.
 * `colors` is 'light' or 'dark': what the computer says it prefers, which "Match my
 * computer" follows. Returns { page, errors }, where errors fills up as things go wrong.
 */
export async function openPage(browser, url, { width = 1280, height = 800, colors = 'light', harmless = [] } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: colors });
  const page = await context.newPage();
  const errors = [];
  const ignore = text => harmless.some(pattern => pattern.test(text));
  page.on('pageerror', error => { if (!ignore(error.message)) errors.push(`page error: ${error.message}`); });
  page.on('console', message => {
    if (message.type() === 'error' && !ignore(message.text())) errors.push(`console: ${message.text()}`);
  });
  await page.goto(url);
  return { page, errors };
}

// ---------------------------------------------------------------------------
// 3. Checks
// ---------------------------------------------------------------------------

let passed = 0;
const failures = [];

/** Record one check. `ok` is true or false; `detail` is shown only when it fails. */
export function check(name, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ''}`);
  }
}

/** Print a heading, so the output is easy to scan. */
export function section(title) {
  console.log(`\n${title}`);
}

/**
 * Run one group of checks and keep going if it crashes, so one broken part doesn't hide
 * the results for the rest. A crash counts as a failure.
 */
export async function group(title, body) {
  section(title);
  try {
    await body();
  } catch (error) {
    check(`${title} finished without crashing`, false, String(error?.message ?? error).split('\n')[0]);
  }
}

/** Print the totals and set the exit code (0 = all passed). */
export function finish() {
  console.log(`\n${passed} passed, ${failures.length} failed.`);
  if (failures.length) console.log(`Failed:\n${failures.map(f => `  - ${f}`).join('\n')}`);
  process.exitCode = failures.length ? 1 : 0;
}

// ---------------------------------------------------------------------------
// 4. Things several tests need
// ---------------------------------------------------------------------------

/** True when the page is no wider than the window: nothing to scroll sideways on a phone. */
export async function fitsWidth(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

/**
 * The computed text and background colors of the page body, as "rgb(...)" strings, and
 * whether the text is dark (as in light mode) or light (as in dark mode).
 */
export async function bodyColors(page) {
  return page.evaluate(() => {
    // Walk up until something actually has a background color.
    let element = document.querySelector('main') ?? document.body;
    let back = 'rgba(0, 0, 0, 0)';
    while (element && /rgba\(.*, 0\)|transparent/.test(back)) {
      back = getComputedStyle(element).backgroundColor;
      element = element.parentElement;
    }
    const text = getComputedStyle(document.body).color;
    const level = rgb => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number); return (r + g + b) / 3; };
    return { text, back, darkText: level(text) < level(back) };
  });
}

/** The folder this test file sits in, two levels down from the project. */
export function projectFolder(importMetaUrl) {
  // fileURLToPath turns "file:///C:/Users/..." into a normal Windows path (or a Linux one).
  return resolve(fileURLToPath(new URL('.', importMetaUrl)), '..', '..');
}

/** The address to test: a web address given on the command line, or the local build. */
export function addressFromCommandLine() {
  const given = process.argv.find(a => /^https?:\/\//.test(a));
  return given ?? null;
}
