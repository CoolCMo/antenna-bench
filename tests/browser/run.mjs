// run.mjs - the browser tests for Antenna Bench.
//
// HOW TO RUN (PowerShell, from the antenna-bench folder)
//   npm run build                  build the site into dist\ first
//   cd tests\browser
//   npm ci                         once, to get Playwright (about 10 MB)
//   npm run browsers               once, to get Firefox and WebKit (a few hundred MB)
//   npm test                       test the build in dist\ in Chrome
//   npm run test:all               the same in Chrome, Edge, Firefox and WebKit, one by one
//   node run.mjs firefox           just one browser: chrome, edge, firefox or webkit
//   node run.mjs https://bench.qdflabs.com/    test the live site
//   (Chrome and Edge are the copies already on your computer. WebKit is the engine in Safari.)
//
// PROGRAM FLOW
//   Each group() below opens a fresh tab, does what a person would do, and check()s what
//   the screen shows. A group that crashes is counted as a failure and the rest still run.
//   At the end, finish() prints the totals. Expect it to take 3 to 6 minutes: every one of
//   the 18 designs is solved for real, and the tuner does real work too.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  addressFromCommandLine, appears, bodyColors, browserKey, check, disappears, finish, fitsWidth, group, openBrowser, openPage, projectFolder, section, serve,
} from './harness.mjs';

const project = projectFolder(import.meta.url);
const version = JSON.parse(await readFile(join(project, 'package.json'), 'utf8')).version;

// Messages that look like errors but aren't ours to fix (see the handoff notes).
const HARMLESS = [/THREE\.Clock/i, /GPU stall due to ReadPixels/i, /Automatic fallback to software WebGL/i];

// The live site if one was named, otherwise the build in dist\ served from this computer.
const given = addressFromCommandLine();
const site = given ? { url: given, close: async () => {} } : await serve(join(project, 'dist'), { base: '/' });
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
  check('the footer links to the Azimuth Visualizer', (await footer.locator('a[href*="azimuth.qdflabs.com"]').count()) > 0);
  check('the footer links to What Antenna Fits', (await footer.locator('a[href*="fits.qdflabs.com"]').count()) > 0);
  await footer.getByRole('button', { name: 'Privacy' }).click();
  const privacy = page.getByRole('dialog', { name: 'Privacy' });
  check('the Privacy box says that visits are counted', (await privacy.innerText()).includes('We count visits using Cloudflare'));
  await privacy.getByRole('button', { name: 'Close' }).click();
  check('the Privacy box closes', !(await privacy.isVisible()));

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
  // Most browsers: never answer. WebKit holds back the 4-second timer for as long as a script
  // is still on its way, so there the download fails instead of hanging.
  await slow.route(/\/assets\/index-.*\.js/, route => { if (browserKey === 'webkit') route.abort(); });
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

// The next groups came from an outside test run by Mo (momentic.ai) on Dec 24, 2026.
await group('Number boxes keep what you typed', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  const typeIn = async (box, text) => { await box.click(); await box.fill(''); await box.pressSequentially(text); await box.press('Tab'); await page.waitForTimeout(150); return box.inputValue(); };

  await antennaList(page).selectOption({ label: 'Small Magnetic Loop' });
  await waitForSolve(page);
  const loss = page.getByLabel('Loss in the capacitor and joints, typed');
  check('the loop\'s starting loss shows as 0.03, not 0', (await loss.inputValue()) === '0.03', await loss.inputValue());
  check('a loss of 0.2 ohms can be typed', (await typeIn(loss, '0.2')) === '0.2', await loss.inputValue());
  const slider = Number(await page.getByLabel('Loss in the capacitor and joints', { exact: true }).inputValue());
  check('...and its slider agrees', Math.abs(slider - 0.2) < 1e-6, String(slider));
  const around = page.getByLabel('Distance around (% of λ), typed');
  check('a half percent can be typed', (await typeIn(around, '15.5')) === '15.5', await around.inputValue());
  const design = page.locator('section[aria-label="Design"]');
  check('the copper tip uses the control\'s real name', await design.getByText('Under "Made of", pick copper pipe').isVisible());

  await page.locator('summary', { hasText: 'Ground' }).first().click();
  await page.getByLabel('What is under it').selectOption({ label: 'My own figures' });
  const conductivity = page.getByLabel('Conductivity (S/m)');
  check('a conductivity of 0.00017 stays 0.00017', (await typeIn(conductivity, '0.00017')) === '0.00017', await conductivity.inputValue());

  await page.getByRole('tab', { name: 'Tools' }).click();
  await page.locator('summary', { hasText: 'Ferrite choke' }).click();
  const turns = page.getByLabel('Turns', { exact: true });
  check('typing too big a number puts back the old one, not part of what you typed', (await typeIn(turns, '38')) === '10', await turns.inputValue());
  await dropdown(page, 'Ferrite').selectOption({ label: 'Mix 61 (best above 100 MHz)' });
  await page.getByLabel('Core size').selectOption('ft114');
  await page.getByLabel('Frequency, MHz').fill('7.1');
  await page.waitForTimeout(300);
  check('the choke calculator doesn\'t ask for more turns than it takes', await page.getByText('over 30', { exact: true }).isVisible() && await page.getByText('More than 30 turns isn\'t practical').isVisible());
  await page.getByLabel('Frequency, MHz').fill('50.1');
  await page.waitForTimeout(300);
  const choke = page.locator('details', { hasText: 'Ferrite choke' }).last();
  check('above the mix\'s last figure, the choke calculator gives no estimate', await choke.getByText('Our figures for this mix stop at 30 MHz').isVisible() && !/about [\d,]+ Ω/.test(await choke.innerText()), await choke.innerText());
  await page.locator('summary', { hasText: 'Tuner settings' }).click().catch(() => {});
  const tuner = page.locator('details', { hasText: 'Use the feedpoint of the antenna on screen' }).last();
  await tuner.getByRole('checkbox').uncheck();
  await tuner.getByLabel('Antenna R').fill('50');
  await tuner.getByLabel('Antenna X').fill('50');
  await page.waitForTimeout(300);
  const parts = await tuner.innerText();
  check('the tuner never lists a 0 pF capacitor', parts.includes('63.5 pF') && parts.includes('nothing needed') && !/\b0 pF/.test(parts), parts);
  allErrors.push(...errors);
  await page.context().close();
});

await group('Calculators when the antenna has no answer', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  await page.locator('summary', { hasText: 'Ground' }).first().click();
  await page.getByLabel('What is under it').selectOption({ label: 'Perfect ground' });
  await page.getByLabel('Apex angle, typed').fill('90');
  await page.getByLabel('Height', { exact: true }).focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(500);
  check('an antenna touching the ground shows no feedpoint', (await figures(page)).Feedpoint.startsWith('—'), (await figures(page)).Feedpoint);
  await page.getByRole('tab', { name: 'Tools' }).click();
  const tuner = page.locator('details', { hasText: 'Use the feedpoint of the antenna on screen' }).last();
  check('the tuner says so, and suggests no parts', await tuner.getByText('no feedpoint to work from').isVisible() && (await tuner.getByText('In series').count()) === 0);
  await page.locator('summary', { hasText: 'Coax loss' }).click();
  const coax = page.locator('details', { hasText: 'Use the impedance of the antenna on screen' }).last();
  check('coax loss says so, and shows no figures', await coax.getByText('no feedpoint to work from').isVisible() && (await coax.getByText('Power reaching the antenna').count()) === 0);
  await coax.getByRole('checkbox').uncheck();
  check('...but still works with typed figures', await coax.getByText('Power reaching the antenna').isVisible());
  allErrors.push(...errors);
  await page.context().close();
});

await group('SWR charts at the edges', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  await page.getByRole('tab', { name: 'SWR', exact: true }).click();
  const range = async (from, to) => {
    const [start, stop] = [page.getByLabel('Start, MHz'), page.getByLabel('Stop, MHz')];
    await stop.fill(String(to)); await start.fill(String(from)); await start.press('Tab');
    await page.getByText(`The line runs from ${from.toFixed(2)} to ${to.toFixed(2)} MHz`).waitFor({ timeout: 60_000 });
  };
  await page.getByText('The line runs from 14.00 to 14.35 MHz').waitFor({ timeout: 60_000 });
  check('the Smith chart names its amber dot', await page.getByText('The amber dot is 14.15 MHz').isVisible());
  await range(15, 16);
  check('the Smith chart doesn\'t claim a dot it isn\'t showing', (await page.getByText('The amber dot').count()) === 0 && await page.getByText('14.15 MHz is outside this sweep').isVisible());
  await range(18, 20);
  check('SWR above 10 is labeled "10+" and explained', await page.getByText('10+', { exact: true }).isVisible() && await page.getByText('The SWR is above 10 everywhere').isVisible());

  await page.getByLabel('Measurement file').setInputFiles({ name: 'three.s1p', mimeType: 'text/plain', buffer: Buffer.from('# kHz S MA R 75\n14000 0 0\n14150 0.2 0\n14350 0.4 180\n') });
  check('a measurement outside the sweep says so', await appears(page.getByText('None of your measured points are inside')));
  const load = lines => page.getByLabel('Measurement file').setInputFiles({ name: 'mine.s1p', mimeType: 'text/plain', buffer: Buffer.from('# MHz S RI R 50\n' + lines.join('\n')) });
  await page.getByRole('button', { name: 'Remove' }).click();
  await load(['14.00 0 0', '14.15 0 0', '14.25 0 0', '14.35 0 0']);
  await range(13.9, 14.4);
  check('a flat measurement gets no advice about length', await page.getByText('about the same all the way across').isVisible() && (await page.getByText('acts a little').count()) === 0);
  await page.getByRole('button', { name: 'Remove' }).click();
  await load(['13.90 0.6 0', '14.00 0.3 0', '14.05 0.02 0', '14.20 0.3 0', '14.40 0.6 0']);
  check('a measurement with a real dip still does', await page.getByText('acts a little long').waitFor({ timeout: 5000 }).then(() => true, () => false), await page.locator('p', { hasText: 'Yours: best' }).allInnerTexts().then(t => t.join()));
  await page.getByRole('button', { name: 'Remove' }).click();
  await load(['14.00 0 0', '14.15 0.2 0', '14.35 0.4 0']);
  await range(14.02, 14.2);
  check('one measured point inside the sweep isn\'t called none', await page.getByText('Only one of your measured points is inside this sweep, at 14.150 MHz').isVisible());
  allErrors.push(...errors);
  await page.context().close();
});

await group('Changing the design while tuning', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  const band = dropdown(page, 'Band');
  const pick = async name => band.selectOption(await band.locator('option').filter({ hasText: new RegExp(`^${name}`) }).first().getAttribute('value'));
  await pick('30 m');
  await page.locator('summary', { hasText: 'Fine adjustments' }).click();
  await page.getByLabel('Length scale, typed').fill('0.95');
  await waitForSolve(page);
  await page.getByRole('button', { name: 'Tune it for me' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).waitFor();
  await pick('20 m');
  check('picking another band stops the tuning, and says so', await appears(page.getByText('You changed the design, so the tuning stopped')));
  await page.waitForTimeout(8000);
  check('...and the old answer never lands on the new band', (await page.getByLabel('Length scale, typed').inputValue()) === '0.95', await page.getByLabel('Length scale, typed').inputValue());
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByText('Before', { exact: true }).waitFor({ timeout: 120_000 });
  check('tuning again works, and changes the length', (await page.getByLabel('Length scale, typed').inputValue()) !== '0.95');
  await pick('17 m');
  check('results for the old band go away', await disappears(page.getByText('Before', { exact: true })));

  await antennaList(page).selectOption({ label: 'Fan Dipole (2 or 3 Bands)' });
  await page.getByLabel('Frequency, MHz').fill('7.1');
  await dropdown(page, 'Add another band').selectOption({ label: '20 m' });
  check('each fan dipole length names its band', await page.getByLabel('10 m dipole, scale, typed').isVisible() && await page.getByLabel('20 m dipole, scale, typed').isVisible());

  await antennaList(page).selectOption({ label: 'Cobweb (1 to 5 Bands)' });
  await page.getByLabel('Frequency, MHz').fill('29');
  await page.waitForTimeout(500);
  check('a cobweb that can\'t have all five bands says how many it has', await page.locator('section[aria-label="Design"]').getByText('You asked for 5 bands').isVisible());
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
  // Raising the antenna out of the picture has to bring the camera along.
  await setting(page, 'Units', 'Metric (m, mm)');
  const inked = () => plain.evaluate(c => { // how many dots aren't the background color
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 60) n++;
    return n;
  });
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.getByLabel('Height, typed').fill('20');
  await page.getByLabel('Height, typed').press('Tab');
  await waitForSolve(page);
  await page.waitForTimeout(1000);
  const followed = await inked();
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.waitForTimeout(500);
  check('raising the dipole to 20 m keeps it in the plain drawing', followed > 0.6 * await inked(), `${followed} dots, against ${await inked()} after Reset view`);
  await setting(page, 'Antenna picture', '3D graphics');
  await canvas3d(page).first().waitFor({ timeout: 20_000 }).catch(() => {});
  check('"3D graphics" brings the 3D picture back', (await canvas3d(page).count()) > 0);
  allErrors.push(...errors);
  await page.context().close();
});

await group('Losing 3D partway (old graphics drivers)', async () => {
  // The page is meant to notice the loss and log "WebGL stopped working". Firefox logs the same
  // error as the single word "Error", so allow that too, in this group only.
  const expected = browserKey === 'firefox' ? [/^Error$/] : [];
  const { page, errors } = await openPage(browser, site.url, { harmless: [...HARMLESS, /context lost/i, /WebGL/i, ...expected] });
  await waitForSolve(page);
  await canvas3d(page).first().waitFor({ timeout: 20_000 });
  // WEBGL_lose_context is a test switch built into browsers: it makes the 3D picture act
  // exactly as it does when a graphics driver crashes.
  const lost = await page.evaluate(() => {
    const canvas = document.querySelector('canvas:not([role="img"])');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    const switcher = gl?.getExtension('WEBGL_lose_context');
    switcher?.loseContext();
    return Boolean(switcher);
  });
  check('the browser let the test pull the 3D picture away', lost);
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

  // Every digit of the frequency has to survive the trip.
  await page.getByLabel('Frequency, MHz').fill('14.251234567');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Save or share' }).click();
  check('the link keeps every digit of the frequency', (await dialog.getByLabel('Link to this design').inputValue()).includes('f=14.251234567'));
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // A sweep that ends before it starts can't go in a link, so the box has to say so.
  check('nothing about the sweep when it\'s fine', (await dialog.getByText('Your SWR sweep').count()) === 0);
  await page.getByRole('tab', { name: 'SWR', exact: true }).click();
  await page.getByLabel('Start, MHz').fill('16');
  await page.getByRole('button', { name: 'Save or share' }).click();
  check('a backwards sweep is called out before you share it', await dialog.getByText('it can\'t be kept').isVisible() && await dialog.getByText('except for the SWR range').isVisible());
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // Someone else opening the link sees the same antenna.
  const { page: other, errors: otherErrors } = await openPage(browser, link, { harmless: HARMLESS });
  await waitForSolve(other);
  check('opening the link shows the Moxon', (await antennaList(other).inputValue()) === 'moxon');
  allErrors.push(...errors, ...otherErrors);
  await other.context().close();
  await page.context().close();
});

await group('Contact & feedback', async () => {
  const { page, errors } = await openPage(browser, site.url, { harmless: HARMLESS });
  await waitForSolve(page);
  await page.locator('footer').getByRole('button', { name: 'Contact & feedback' }).click();
  const dialog = page.getByRole('dialog', { name: 'Contact & feedback' });
  check('the feedback box opens', await dialog.isVisible());
  check('it shows the address', (await dialog.innerText()).includes('info@qdflabs.com'));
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
