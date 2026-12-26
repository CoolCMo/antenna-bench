// harness.mjs - the shared helpers for the browser tests. This file is kept IDENTICAL in
// antenna-bench, antenna-fits and great-circle-visualizer: change one copy, change all three.
//
// WHAT A BROWSER TEST IS
//   The math tests (npm test) check the antenna formulas on their own. These tests open the
//   real page in a real browser, click and type the way a person would, and check what shows
//   up on the screen. They catch the problems the math tests can't: a button that does
//   nothing, a page that's too wide for a phone, text you can't read in dark colors.
//
// PROGRAM FLOW
//   1. serve() hands out the built site from a folder on this computer, like a tiny web host.
//   2. openBrowser() starts the browser you named (Chrome if you named none) with no window
//      ("headless"), driven by Playwright.
//   3. Each test file calls check() over and over. check() prints PASS or FAIL for each one.
//   4. finish() prints the totals and sets the exit code: 0 means all passed, 1 means not.
//
// JARGON
//   Playwright   a library from Microsoft that drives a real browser from a program.
//   engine       the part of a browser that turns code into a page. Chrome and Edge share one
//                (Blink), Firefox has its own (Gecko), and Safari has its own (WebKit).
//   headless     the browser runs without drawing a window on your screen.
//   port         a numbered "door" on this computer that a web server listens at.
//   MIME type    the label a server puts on a file ("text/html", "application/wasm") so the
//                browser knows what it is. WebAssembly refuses to start without the right one.
//   viewport     the visible part of the page, in CSS pixels. A phone is about 320 to 430 wide.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright-core';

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
// 2. Starting a browser
// ---------------------------------------------------------------------------

/**
 * The browsers these tests know, by the word you type on the command line.
 *   engine    which of Playwright's three drivers runs it
 *   channel   "use the copy already installed on this computer". Chrome and Edge have one.
 *             Firefox and WebKit don't: Playwright needs its own copies, which
 *             "npm run browsers" downloads once.
 *
 * WebKit is the engine inside Safari. It isn't Safari itself, which only runs on Apple's own
 * machines, but it's the closest thing Windows can run, and it catches most Safari problems.
 */
export const BROWSERS = {
  chrome: { name: 'Google Chrome', engine: chromium, channel: 'chrome' },
  edge: { name: 'Microsoft Edge', engine: chromium, channel: 'msedge' },
  firefox: { name: 'Firefox', engine: firefox },
  webkit: { name: 'WebKit (the engine in Safari)', engine: webkit },
};

/** The word for the browser being tested: the one on the command line, or "chrome". */
export const browserKey = (() => {
  // process.argv is the command line as a list: node, run.mjs, then whatever you typed.
  const words = process.argv.slice(2).filter(word => !/^https?:/.test(word)).map(word => word.toLowerCase());
  const unknown = words.find(word => !(word in BROWSERS));
  // A misspelled name stops here. Quietly testing Chrome instead would be a false PASS.
  if (unknown) {
    console.error(`"${unknown}" isn't a browser these tests know. Pick one of: ${Object.keys(BROWSERS).join(', ')}.`);
    process.exit(2);
  }
  return words[0] ?? 'chrome';
})();

/**
 * Start the chosen browser without a window. If Chrome lives somewhere unusual, set
 * CHROME_PATH to the full path of chrome.exe first.
 *
 * Software 3D is switched on so the 3D antenna picture can draw even on a computer with no
 * graphics card, like the cloud computers Claude works on. Chrome and Edge take that as a
 * startup switch ("SwiftShader"), Firefox as a preference, and WebKit needs nothing.
 * On a Linux computer with no screen, Firefox needs a pretend one too: xvfb-run -a npm test.
 */
export async function openBrowser() {
  const { name, engine, channel } = BROWSERS[browserKey];
  const options = { headless: true };
  if (engine === chromium) options.args = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'];
  if (engine === firefox) options.firefoxUserPrefs = { 'webgl.force-enabled': true };
  if (browserKey === 'chrome' && process.env.CHROME_PATH) options.executablePath = process.env.CHROME_PATH;
  else if (channel) options.channel = channel;
  try {
    const browser = await engine.launch(options);
    console.log(`Browser: ${name} ${browser.version()}`);
    return browser;
  } catch (error) {
    console.error(`${name} didn't start. ${channel ? 'Is it installed on this computer?' : 'Get it with: npm run browsers'}\n${error.message}`);
    process.exit(2); // 2 means "never got to test", so it can't be mistaken for a pass or a failed check
  }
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
  // Normally this takes a second or two. The first page in a newly downloaded browser can take far
  // longer, so allow two minutes, and say so when it's slow instead of hiding it.
  const started = Date.now();
  await page.goto(url, { timeout: 120_000 });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (seconds >= 10) console.log(`  note  this page took ${seconds} seconds to open`);
  return { page, errors };
}

/**
 * Wait `ms` milliseconds by the PAGE's clock, not this program's. Use it after typing.
 *
 * The page often sets a timer of its own ("350 ms after the last key, work out the answer"). If
 * this program counted the time, a busy computer could hold the page up, and we'd look too early.
 * A browser runs one page's timers in the order they fall due, so if ours is set later and is
 * longer, it can't go off until the page's own timer has. Being slow no longer matters.
 */
export const pause = (page, ms) => page.evaluate(wait => new Promise(done => { setTimeout(done, wait); }), ms);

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

/**
 * True once `locator` can be seen, waiting up to `timeout` milliseconds for it. Use it for
 * something that appears in answer to a click: isVisible() looks once, right away, and some
 * browsers need a tenth of a second longer than Chrome to redraw.
 */
export const appears = (locator, timeout = 5000) => locator.waitFor({ timeout }).then(() => true, () => false);

/** The same, for something that ought to go away. */
export const disappears = (locator, timeout = 5000) => locator.waitFor({ state: 'detached', timeout }).then(() => true, () => false);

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
