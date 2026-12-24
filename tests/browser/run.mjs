// run.mjs - the browser tests for Antenna Bench.
//
// HOW TO RUN (PowerShell, from the antenna-bench folder)
//   npm run build                  build the site into dist\ first
//   cd tests\browser
//   npm ci                         once, to get Playwright (about 10 MB; it uses your own Chrome)
//   npm test                       test the build in dist\
//   node run.mjs https://coolcmo.github.io/antenna-bench/    test the live site instead
//
// PROGRAM FLOW
//   Each group() below opens a fresh tab, does what a person would do, and check()s what
//   the screen shows. A group that crashes is counted as a failure and the rest still run.
//   At the end, finish() prints the totals. Expect it to take 3 to 6 minutes: every one of
//   the 18 designs is solved for real, and the tuner does real work too.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  addressFromCommandLine, bodyColors, check, finish, fitsWidth, group, openBrowser, openPage, projectFolder, section, serve,
} from './harness.mjs';

const project = projectFolder(import.meta.url);
const version = JSON.parse(await readFile(join(project, 'package.json'), 'utf8')).version;

// Messages that look like errors but aren't ours to fix (see the handoff notes).
const HARMLESS = [/THREE\.Clock/i, /GPU stall due to ReadPixels/i, /Automatic fallback to software WebGL/i];

// The live site if one was named, otherwise the build in dist\ served from this computer.
const given = addressFromCommandLine();
const site = given ? { url: given, close: async () => {} } : await serve(join(project, 'dist'), { base: '/antenna-bench/' });
console.log(`Testing Antenna Bench ${given ? 'at' : `${version} build at`} ${site.url}`);

const browser = await openBrowser();

// ---------------------------------------------------------------------------
// Helpers that know about this page
// ---------------------------------------------------------------------------

/** The five big figures across the top, as { SWR: '1.39', 'Peak gain': '7.1', ... }. */
async function figures(page) {
  return page.locator('dl[aria-label="Results"]').evaluate(list => {
    const out = {};
    for (const dt of list.querySelectorAll('dt')) {
      const value = dt.nextElementSibling?.querySelector('span')?.firstChild?.textContent ?? '';
      out[dt.textContent.trim()] = value.trim();
    }
    return out;
  });
}

/** Wait until NEC-2 has answered: the SWR figure is a number, and nothing says "Solving…". */
async function waitForSolve(page, timeout = 60_000) {
  await page.waitForFunction(() => {
    const list = document.querySelector('dl[aria-label="Results"]');
    const swr = list?.querySelector('dd span')?.firstChild?.textContent ?? '';
    return /^(\d|Over)/.test(swr.trim()) && !list.textContent.includes('Solving');
  }, null, { timeout });
}

/** The page has been told NEC-2 failed to start (the message the in-chat viewer shows). */
async function engineFailed(page) {
  return page.getByText('could not start').count().then(n => n > 0);
}

/** The "Antenna" dropdown on the left (not "Antenna picture" in Settings). */
const antennaList = page => page.locator('section[aria-label="Design"] select').first();

/**
 * A dropdown found by the words above it. (Each label wraps its own words and the dropdown,
 * so the dropdown's name also includes every choice in it. Matching the words alone is surer.)
 */
const dropdown = (page, label) => page.locator('label').filter({ has: page.locator(`span:text-is("${label}")`) }).locator('select');

/** Open the Settings menu and pick a choice from one of its dropdowns. */
async function setting(page, label, choice) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await dropdown(page, label).selectOption({ label: choice });
  await page.keyboard.press('Escape');
}

/** The 3D picture's drawing surface. (The plain drawing is a canvas too, but it's marked as an image.) */
const canvas3d = page => page.locator('canvas:not([role="img"])');

const number = text => Number(String(text).replace(/[^\d.\-−]/g, '').replace('−', '-'));

// ---------------------------------------------------------------------------
// The tests
// ---------------------------------------------------------------------------

const allErrors = [];

await group('Opening the page (desktop, light colors)', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  check('the title says Antenna Bench', (await page.title()).includes('Antenna Bench'));
  check('the heading is on screen', await page.getByRole('heading', { name: 'Antenna Bench', level: 1 }).isVisible());
  await waitForSolve(page);
  const f = await figures(page);
  check('NEC-2 solved the starting dipole', /^\d/.test(f.SWR), JSON.stringify(f));
  check('the engine did not report a failure', !(await engineFailed(page)));
  check('the starting dipole has a sensible SWR (under 3:1)', number(f.SWR) < 3, `SWR ${f.SWR}`);
  check('peak gain is a number in dBi', Number.isFinite(number(f['Peak gain'])), f['Peak gain']);
  check('the feedpoint shows resistance and reactance (R ± jX)', /j\d/.test(f.Feedpoint), f.Feedpoint);
  check('there are 18 antennas to choose from', (await antennaList(page).locator('option').count()) === 18);

  // The 3D picture, or the plain drawing if this computer can't do 3D.
  await page.waitForTimeout(2000);
  const solid = await canvas3d(page).count();
  const flat = await page.getByRole('img', { name: 'Drawing of the antenna and its radiation pattern' }).count();
  check('an antenna picture is showing (3D or plain)', solid + flat > 0, `3D ${solid}, plain ${flat}`);

  const footer = page.locator('footer');
  const footerText = (await footer.innerText()).replace(/\u00a0/g, ' '); // a no-break space keeps "© 2026" together
  check('the footer has the copyright line', footerText.includes('© 2026 Christopher C. Moore'), footerText);
  check('the footer says every feature is free', footerText.includes('Every feature here is free'));
  check('the footer links to Ko-fi', (await footer.locator('a[href*="ko-fi.com/qsldesignfoundry"]').count()) > 0);
  check('the footer links to the Azimuth Visualizer', (await footer.locator('a[href*="great-circle-visualizer"]').count()) > 0);
  check('the footer does not link to What Antenna Fits yet (testers first)', (await footer.locator('a[href*="antenna-fits"]').count()) === 0);
  allErrors.push(...errors);
  await page.context().close();
});

await group('Before the program starts, or without scripts', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(site.url);
  const words = await page.locator('body').innerText();
  check('with scripts off, the page still says what it is', words.includes('free antenna modeler') && words.includes('NEC-2'), words.slice(0, 200));
  check('...and how to get it going', words.includes('It needs JavaScript'));
  await context.close();

  // With scripts on but the program held back, the introduction waits 4 seconds before showing.
  const slow = await (await browser.newContext()).newPage();
  await slow.route(/\/assets\/index-.*\.js/, () => {}); // never answer
  await slow.goto(site.url, { waitUntil: 'commit' });
  await slow.locator('#intro').waitFor({ state: 'attached' });
  check('the introduction doesn\'t flash by while the program loads', !(await slow.locator('#intro h1').isVisible()));
  await slow.waitForTimeout(5000);
  check('...but it shows if the program never starts', await slow.locator('#intro h1').isVisible());
  await slow.context().close();

  const { page: running, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(running);
  check('the introduction is gone once the program is running', (await running.locator('#intro').count()) === 0);
  allErrors.push(...errors);
  await running.context().close();
});

await group('Every built-in design solves', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  const options = await antennaList(page).locator('option').evaluateAll(list => list.map(o => ({ id: o.value, name: o.textContent })));
  for (const option of options) {
    await antennaList(page).selectOption(option.id);
    let ok = true;
    let detail = '';
    try {
      await waitForSolve(page, 90_000);
      const f = await figures(page);
      ok = /^(\d|Over)/.test(f.SWR) && /j/.test(f.Feedpoint) && !(await engineFailed(page));
      detail = `SWR ${f.SWR}, feedpoint ${f.Feedpoint}`;
    } catch (error) {
      ok = false;
      detail = String(error.message).split('\n')[0];
    }
    const alert = await page.locator('[role="alert"]').allInnerTexts();
    check(`${option.name} solves`, ok && alert.join('').trim() === '', alert.join(' ') || detail);
  }
  allErrors.push(...errors);
  await page.context().close();
});

await group('Sliders and typing boxes', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  const design = page.locator('section[aria-label="Design"]');
  const sliders = design.locator('input[type="range"]');
  const count = await sliders.count();
  check('the dipole has at least one slider', count > 0);
  // 1.7.0: every slider has a box beside it for typing an exact number.
  const boxes = await design.locator('input[aria-label$=", typed"]').count();
  check('every slider has a typing box beside it', boxes >= count, `${count} sliders, ${boxes} boxes`);

  const before = await figures(page);
  const firstBox = design.locator('input[aria-label$=", typed"]').first();
  const label = await firstBox.getAttribute('aria-label');
  const old = Number(await sliders.first().inputValue());
  const min = Number(await sliders.first().getAttribute('min'));
  const max = Number(await sliders.first().getAttribute('max'));
  const target = Number((old + (max - old) * 0.25).toFixed(1)); // a quarter of the way to the top
  await firstBox.fill(String(target));
  await firstBox.press('Enter');
  await page.waitForTimeout(300);
  await waitForSolve(page);
  const moved = Number(await sliders.first().inputValue());
  check(`typing in "${label}" moves its slider`, Math.abs(moved - old) > 1e-6, `slider ${old} -> ${moved}, typed ${target}`);
  const after = await figures(page);
  check('changing the antenna changes the answer', after.Feedpoint !== before.Feedpoint, `${before.Feedpoint} -> ${after.Feedpoint}`);

  // A number outside the slider's range shouldn't break anything.
  await firstBox.fill(String(max * 10 + 100));
  await firstBox.press('Enter');
  await page.waitForTimeout(300);
  const clamped = Number(await sliders.first().inputValue());
  check('a number past the end is held within the slider\'s range', clamped >= min && clamped <= max, `got ${clamped}, range ${min} to ${max}`);
  await firstBox.fill('');
  await firstBox.press('Enter');
  await page.waitForTimeout(300);
  check('an emptied box leaves a sensible number in place', Number.isFinite(Number(await sliders.first().inputValue())) && (await firstBox.inputValue()) !== '');

  await page.getByRole('button', { name: 'Reset this antenna' }).click();
  await waitForSolve(page);
  check('"Reset this antenna" puts the slider back', Number(await sliders.first().inputValue()) === old);
  allErrors.push(...errors);
  await page.context().close();
});

await group('The tuner ("Tune it for me")', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  const before = number((await figures(page)).SWR);
  await page.getByRole('button', { name: 'Tune it for me' }).click();
  // The nearest <section> around the panel's heading (the whole left column is a section too).
  const panel = page.getByRole('heading', { name: 'Tune it for me' }).locator('xpath=ancestor::section[1]');
  check('the tuner panel opens', await panel.isVisible());
  check('the tuner panel lists what it may change', (await panel.locator('input[type="checkbox"]').count()) > 0);
  await panel.getByRole('button', { name: 'Start', exact: true }).click();
  // The tuner shows either a before-and-after table or says why it can't help.
  await page.waitForFunction(() => {
    const text = [...document.querySelectorAll('section')].find(s => s.querySelector('h2')?.textContent === 'Tune it for me')?.innerText ?? '';
    return text.includes('Before') || text.includes("couldn't beat");
  }, null, { timeout: 180_000 });
  const text = await panel.innerText();
  check('the tuner finished with an answer', text.includes('Before') || text.includes("couldn't beat"));
  const box = await panel.boundingBox();
  const height = page.viewportSize().height;
  check('the tuner panel is in view when it finishes', box && box.y < height && box.y + Math.min(box.height, 200) > 0, JSON.stringify(box));
  if (text.includes('Before')) {
    await waitForSolve(page);
    const after = number((await figures(page)).SWR);
    check('the tuned SWR is no worse than before', after <= before + 0.005, `${before} -> ${after}`);
    const back = panel.getByRole('button', { name: 'Put it back the way it was' });
    check('there is a button to undo the tuning', await back.isVisible());
    await back.click();
    await waitForSolve(page);
    const undone = number((await figures(page)).SWR);
    check('undoing brings the old SWR back', Math.abs(undone - before) < 0.01, `${before} -> ${undone}`);
  } else {
    check('when it can\'t help, it says why', text.length > 40, text);
  }
  allErrors.push(...errors);
  await page.context().close();
});

await group('The tabs on the right', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  const tabs = [
    ['Pattern', 'From above'],
    ['SWR', 'SWR (50 Ω)'],
    ['Wires', 'Cut list'],
    ['Checks', 'Where the power goes'],
    ['Tools', 'Tuner settings'],
  ];
  for (const [tab, shows] of tabs) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await page.getByText(shows, { exact: true }).first().waitFor({ timeout: 60_000 }).catch(() => {});
    check(`the ${tab} tab shows "${shows}"`, await page.getByText(shows, { exact: true }).first().isVisible());
  }
  await page.getByRole('tab', { name: 'Checks', exact: true }).click();
  check('the Checks tab says to expect trimming', await page.getByText('Passing these checks means').isVisible());
  await page.getByRole('tab', { name: 'Pattern', exact: true }).click();
  check('the view from above says its angles aren\'t compass headings', await page.getByText('These aren\'t compass headings').isVisible());
  await page.getByRole('tab', { name: 'SWR', exact: true }).click();
  await page.getByRole('img', { name: 'Chart against frequency' }).first().waitFor({ timeout: 60_000 }).catch(() => {});
  check('the SWR tab draws its chart', (await page.getByRole('img', { name: 'Chart against frequency' }).count()) > 0);
  check('the SWR tab draws a Smith chart', (await page.getByRole('img', { name: 'Smith chart' }).count()) > 0);
  allErrors.push(...errors);
  await page.context().close();
});

await group('Settings: units, colors, and the antenna picture', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  const dimensions = page.locator('section[aria-label="Dimensions"]');

  await setting(page, 'Units', 'Metric (m, mm)');
  check('metric units show meters in Dimensions', /\d\s?m\b/.test(await dimensions.innerText()));
  await setting(page, 'Units', 'Imperial (ft, in)');
  check('imperial units show feet in Dimensions', /ft|′|'/.test(await dimensions.innerText()));

  await setting(page, 'Colors', 'Dark');
  check('Dark makes light text on a dark background', !(await bodyColors(page)).darkText, JSON.stringify(await bodyColors(page)));
  await setting(page, 'Colors', 'Light');
  check('Light makes dark text on a light background', (await bodyColors(page)).darkText, JSON.stringify(await bodyColors(page)));
  await setting(page, 'Colors', 'Match my computer');

  await setting(page, 'Antenna picture', 'Plain drawing');
  const plain = page.getByRole('img', { name: 'Drawing of the antenna and its radiation pattern' });
  check('"Plain drawing" shows the drawing', await plain.isVisible());
  check('"Plain drawing" turns the 3D picture off', (await canvas3d(page).count()) === 0);
  await page.reload();
  await waitForSolve(page);
  check('the plain drawing choice is remembered after a reload', await plain.isVisible());
  await setting(page, 'Antenna picture', '3D graphics');
  await canvas3d(page).first().waitFor({ timeout: 20_000 }).catch(() => {});
  check('"3D graphics" brings the 3D picture back', (await canvas3d(page).count()) > 0);
  allErrors.push(...errors);
  await page.context().close();
});

await group('Losing 3D partway (old graphics drivers)', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: [...HARMLESS, /context lost/i, /WebGL/i] });
  await waitForSolve(page);
  await canvas3d(page).first().waitFor({ timeout: 20_000 });
  // WEBGL_lose_context is a test switch built into Chrome: it makes the 3D picture act
  // exactly as it does when a graphics driver crashes.
  const lost = await page.evaluate(() => {
    const canvas = document.querySelector('canvas:not([role="img"])');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    const switcher = gl?.getExtension('WEBGL_lose_context');
    switcher?.loseContext();
    return Boolean(switcher);
  });
  check('Chrome let the test pull the 3D picture away', lost);
  await page.waitForTimeout(4000); // the plain drawing should take over after 3 seconds
  check('the plain drawing takes over after 3D is lost', await page.getByRole('img', { name: 'Drawing of the antenna and its radiation pattern' }).isVisible());
  const note = page.getByText("Plain drawing: this browser's 3D graphics are off");
  check('a note says the 3D graphics are off', await note.isVisible());
  await note.click(); // it folds open to show what to try
  check('the note gives the chrome://restart advice first', (await page.locator('details[role="status"] li').first().innerText()).includes('chrome://restart'));
  check('it offers to try 3D again', await page.getByRole('button', { name: 'Try 3D again' }).isVisible());
  check('it offers to always use the plain drawing', await page.getByRole('button', { name: 'Always use the plain drawing' }).isVisible());
  allErrors.push(...errors);
  await page.context().close();
});

await group('Save or share', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  await antennaList(page).selectOption('moxon');
  await waitForSolve(page);
  await page.getByRole('button', { name: 'Save or share' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save or share' });
  check('the share box opens', await dialog.isVisible());
  const link = await dialog.getByLabel('Link to this design').inputValue();
  check('the link holds the design', link.includes('#') && link.length > site.url.length + 10, link);
  await dialog.getByLabel('Name for this design').fill('Test moxon');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  check('a saved design shows in the list', await dialog.getByText('Test moxon', { exact: true }).isVisible());
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // Someone else opening the link sees the same antenna.
  const { page: other, errors: otherErrors } = await openPage(browser, link, { harmless: HARMLESS });
  await waitForSolve(other);
  check('opening the link shows the Moxon', (await antennaList(other).inputValue()) === 'moxon');
  allErrors.push(...errors, ...otherErrors);
  await other.context().close();
  await page.context().close();
});

await group('Send feedback', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  await page.locator('footer').getByRole('button', { name: 'Send feedback' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send feedback' });
  check('the feedback box opens', await dialog.isVisible());
  check('it shows the address', (await dialog.innerText()).includes('qsldesignfoundry@gmail.com'));
  const gmail = await dialog.getByRole('link', { name: 'Write in Gmail' }).getAttribute('href');
  check('the Gmail button names this tool and version', decodeURIComponent(gmail).includes(`Antenna Bench ${version}`), gmail);
  check('there is a button for an email program', (await dialog.getByRole('link', { name: 'My email program' }).getAttribute('href')).startsWith('mailto:'));
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  check('the feedback box closes', !(await dialog.isVisible()));
  allErrors.push(...errors);
  await page.context().close();
});

await group('Print report and .NEC export', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  // Stop the print dialog from opening in the report window; we only want to see the report.
  await page.context().addInitScript(() => { window.print = () => {}; });
  await page.getByRole('button', { name: 'Print or export' }).click();
  const [report] = await Promise.all([
    page.waitForEvent('popup', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Print report' }).click(),
  ]);
  await report.waitForLoadState().catch(() => {});
  const reportText = await report.locator('body').innerText();
  check('the printed report opens', reportText.length > 100);
  check('the report has the credit line', reportText.includes('Christopher C. Moore') || reportText.includes('Antenna Bench'), reportText.slice(0, 200));
  await report.close();

  await page.getByRole('button', { name: 'Print or export' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Export .NEC file' }).click(),
  ]);
  check('the .NEC file is named for the antenna', /\.nec$/i.test(download.suggestedFilename()), download.suggestedFilename());
  const deck = await readFile(await download.path(), 'utf8');
  check('the .NEC file has wires (GW) and an end card (EN)', /^GW/m.test(deck) && /^EN/m.test(deck));
  allErrors.push(...errors);
  await page.context().close();
});

for (const width of [320, 375]) {
  await group(`Phone, ${width} px wide (light, then dark)`, async () => {
    for (const colors of ['light', 'dark']) {
      const { page, errors } = await openPage(browser, site.url, { width, height: 740, colors, harmless: HARMLESS });
      await waitForSolve(page);
      check(`${colors}: nothing sticks out sideways`, await fitsWidth(page));
      check(`${colors}: the results are on screen`, await page.locator('dl[aria-label="Results"]').isVisible());
      check(`${colors}: the Antenna dropdown can be reached`, await antennaList(page).isEnabled());
      const c = await bodyColors(page);
      check(`${colors}: "Match my computer" follows the phone's ${colors} setting`, colors === 'light' ? c.darkText : !c.darkText, JSON.stringify(c));
      // On a phone, a slim bar keeps the answers in sight once the big figures scroll away.
      await page.mouse.wheel(0, 1500);
      await page.waitForTimeout(500);
      const sticky = await page.locator('div.sticky span').count();
      check(`${colors}: the slim figures bar appears after scrolling down`, sticky >= 3);
      allErrors.push(...errors);
      await page.context().close();
    }
  });
}

section('Errors');
check('no unexpected errors in the browser console', allErrors.length === 0, allErrors.slice(0, 5).join('\n        '));

await browser.close();
await site.close();
finish();
