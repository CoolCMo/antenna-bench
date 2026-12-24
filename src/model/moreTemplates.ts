// moreTemplates.ts - more built-in antennas, written the same way as templates.ts.

import type { Check } from '../types';
import { BANDS } from './bands';
import { baseParam, choice, heightParam, scaleParam, type Fact, type Template } from './recipe';
import { wavelengthMeters } from './units';
import { feedCenter, halfWaveElement, matchThickness, WireList, type BuildContext } from './wireList';

/**
 * Look up a value between the rows of a table, by drawing a straight line from one row
 * to the next. Every row is [x, value]. Past either end, the end row is used.
 */
function between(table: [x: number, value: number][], x: number): number {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i - 1];
    const [x2, y2] = table[i];
    if (x <= x2) return y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
  }
  return table[table.length - 1][1];
}

/** Wire thickness as designers of loops and beams use it: log10 of diameter in wavelengths. */
const logDiameter = (ctx: BuildContext) => Math.log10((2 * ctx.metalRadius) / wavelengthMeters(ctx.frequencyMHz));

// Two-element quad, all in wavelengths, from L. B. Cebik (W4RNL), "2-Element Quads as a
// Function of Wire Diameter". Each row: log10(wire diameter), size. Fat loops must be
// LONGER, the opposite of straight elements.
// https://antenna2.github.io/cebik/content/quad/q2l1.html
const QUAD_DRIVEN: [number, number][] = [[-4.5, 1.006], [-4, 1.0106], [-3.5, 1.01424], [-3, 1.01984], [-2.5, 1.02744], [-2, 1.05016]];
const QUAD_REFLECTOR: [number, number][] = [[-4.5, 1.05224], [-4, 1.0656], [-3.5, 1.07976], [-3, 1.1], [-2.5, 1.12992], [-2, 1.18432]];
const QUAD_SPACING: [number, number][] = [[-4.5, 0.142], [-4, 0.156], [-3.5, 0.16], [-3, 0.164], [-2.5, 0.167], [-2, 0.17]];

// J-pole, by log10(wire diameter): how far to stretch the half-wave radiator, and how high
// up the stub to connect the coax, in wavelengths. Found with this program's own NEC-2
// engine, aiming for 50 ohms in free space.
const JPOLE_RADIATOR: [number, number][] = [[-2.8, 1.1], [-2.6, 1.089], [-2.45, 1.067], [-2.3, 1.032], [-2, 0.976], [-1.8, 0.962]];
const JPOLE_TAP: [number, number][] = [[-4.5, 0.0303], [-4, 0.0284], [-2.6, 0.028], [-2.45, 0.0262], [-2.3, 0.0238], [-2, 0.0261], [-1.8, 0.033]];
const JPOLE_STUB = 0.245;
const JPOLE_SPACING = 0.03;

// Broadband hex beam, in wavelengths. The shape is Steve Hunt's (G3TXQ). The lengths were tuned with this
// program's own NEC-2 engine, for front-to-back near 20 dB and SWR under 1.8 on 20 m.
const HEX = { halfDriven: 0.2541, reflector: 0.4991, gap: 0.02 };

/**
 * The lower wires of a fan dipole are not plain half waves. The longer wire beside them
 * changes their tuning, and so do the jumpers that feed them. Trying 27 combinations of
 * bands and spacings showed a simple rule: start a little long, then take off this many
 * times the space between wires. First the top wire, then the second, then the third.
 * It gets close. "Tune it for me" does the rest.
 */
const FAN_TRIM = [0, 1.72, 2.2];

/**
 * A cobweb's dipoles, as a share of a wavelength. Row 1 is for one band alone, row 2 for two
 * bands, and so on, longest wire first. The wires pull on one another, so each row was tuned
 * with this program's own NEC-2 engine until every band came out level, starting from 20 m.
 */
const COBWEB = [
  [0.5097],
  [0.5089, 0.5094],
  [0.5085, 0.5087, 0.5072],
  [0.5082, 0.5084, 0.5065, 0.5026],
  [0.5082, 0.5081, 0.5054, 0.5018, 0.4992],
];
const COBWEB_GAP = 0.12; // space between the two tips, as a share of the square's side
const COBWEB_BOX = 0.18; // how far the feed box sits in front of the center, as a share of half the biggest wire
const COBWEB_STRIP = { half: 0.0012, step: 0.0014, fine: 0.0024 }; // the terminal strip in the box, in wavelengths of the lowest band

/** Bands a fan dipole can add. Number 0 in the list means "none". */
const FAN_BANDS = BANDS.filter(b => b.mhz > 3 && b.mhz < 60);
const FAN_CHOICES = ['None', ...FAN_BANDS.map(b => b.name)];

export const MORE_TEMPLATES: Template[] = [
  {
    id: 'ocfd',
    name: 'OCF Dipole (Windom)',
    group: 'Horizontal wires',
    description: 'A half-wave wire fed about a third of the way along, so one antenna gives a usable match on several bands.',
    match: p => ({ transformer: [4, 6, 1][p.ratio] }),
    params: [
      heightParam(10.5),
      scaleParam('length', 'Length scale'),
      { key: 'feed', label: 'Feedpoint, from the short end', kind: 'percent', min: 10, max: 50, step: 1, start: 33 },
      { key: 'apex', label: 'Apex angle', kind: 'degrees', min: 90, max: 180, step: 5, start: 180 },
      choice('ratio', 'Transformer', ['4:1', '6:1', 'None']),
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      // Cut about 3% long on purpose. On the higher bands the wire is several half waves
      // long, and those always tune a little above exact multiples of the lowest band.
      const total = halfWaveElement(0.505, ctx) * p.length;
      // Same plan as the dipole: a short level wire holds the feedpoint between two legs.
      const gap = list.segmentLength / 2;
      const short = (total * p.feed) / 100;
      const long = total - short;
      const halfApex = (p.apex / 2) * (Math.PI / 180);
      const tip = (leg: number): [number, number] => [gap + (leg - gap) * Math.sin(halfApex), p.height - (leg - gap) * Math.cos(halfApex)];
      const [shortY, shortZ] = tip(short);
      const [longY, longZ] = tip(long);
      list.add('Short leg', [0, -shortY, shortZ], [0, -gap, p.height]);
      const feed = list.add('Feedpoint', [0, -gap, p.height], [0, gap, p.height], { odd: true });
      list.add('Long leg', [0, gap, p.height], [0, longY, longZ]);
      return {
        wires: list.wires,
        feed: feedCenter(feed),
        facts: [{ label: 'Total length', meters: total }, { label: 'Short leg', meters: short }, { label: 'Long leg', meters: long }],
        notes: [{ level: 'ok', text: 'Set the band to the lowest one you want. The wire is cut slightly long so that the higher bands land where you need them, so the best match on the lowest band falls near its bottom edge. Use "Check bands" in the SWR tab to see them all.' }, { level: 'ok', text: 'The two sides are unequal, so this antenna pushes current onto the outside of the coax. Put a good choke at the transformer. The model assumes it works perfectly.' }],
      };
    },
  },
  {
    id: 'fan',
    name: 'Fan Dipole (2 or 3 Bands)',
    group: 'Horizontal wires',
    description: 'Two or three dipoles sharing one feedpoint. The frequency you pick sets the longest one; add the higher bands here.',
    params: [
      heightParam(10.5),
      scaleParam('length', 'Longest dipole, scale'),
      choice('second', 'Add a band', FAN_CHOICES, FAN_CHOICES.indexOf('10 m')),
      { ...scaleParam('length2', 'Second dipole, scale'), showIf: p => p.second > 0, nameIt: p => `${FAN_CHOICES[p.second]} dipole, scale` },
      choice('third', 'Add another band', FAN_CHOICES),
      { ...scaleParam('length3', 'Third dipole, scale'), showIf: p => p.third > 0, nameIt: p => `${FAN_CHOICES[p.third]} dipole, scale` },
      { key: 'spread', label: 'Space between the wires', kind: 'length', min: 0.1, max: 1.5, step: 0.05, start: 0.3 },
    ],
    build: (p, ctx) => {
      const notes: Check[] = [];
      const facts: Fact[] = [];
      const dipoles = [{ name: 'Longest', mhz: ctx.frequencyMHz, scale: p.length }];
      for (const [pick, scale] of [[p.second, p.length2], [p.third, p.length3]]) {
        if (pick === 0) continue;
        const band = FAN_BANDS[pick - 1];
        if (band.mhz < ctx.frequencyMHz * 1.15 || dipoles.some(d => d.name === band.name)) {
          notes.push({ level: 'warn', text: `${band.name} was left out. Each added band must be different, and higher than the ${ctx.frequencyMHz} MHz you picked.` });
        } else {
          dipoles.push({ name: band.name, mhz: band.mhz, scale });
        }
      }
      dipoles.sort((a, b) => a.mhz - b.mhz); // longest on top, shortest at the bottom

      // The dipoles hang one below another, held apart by spacers, and short jumpers at
      // the middle join them all to one feedpoint. (Wires fanned out from a single point
      // would nearly touch there, and NEC-2 gets that wrong.)
      // Cut the segments to suit the highest band, so every band is modeled equally well.
      const highest = dipoles[dipoles.length - 1].mhz;
      const list = new WireList({ ...ctx, frequencyMHz: highest });
      const gap = list.segmentLength / 2;
      let feedTag = 0;
      dipoles.forEach((d, i) => {
        // The shorter wires are cut for their own band, so work out their length there.
        const alone = halfWaveElement(i === 0 ? 0.488 : 0.507, { ...ctx, frequencyMHz: d.mhz });
        const total = (alone - p.spread * FAN_TRIM[i]) * d.scale;
        const reach = Math.max(gap * 1.5, total / 2);
        const z = p.height - i * p.spread;
        if (i === 0) {
          feedTag = list.add('Feedpoint', [0, -gap, z], [0, gap, z], { odd: true }).tag;
        } else {
          list.add(`Jumper ${i} L`, [0, -gap, z + p.spread], [0, -gap, z]);
          list.add(`Jumper ${i} R`, [0, gap, z + p.spread], [0, gap, z]);
        }
        list.add(`${d.name} leg L`, [0, -gap, z], [0, -reach, z]);
        list.add(`${d.name} leg R`, [0, gap, z], [0, reach, z]);
        // A lower wire drops to its own level before it heads outward, so the piece to cut is
        // longer than the distance it covers.
        facts.push({ label: `${d.name} dipole, each side to cut`, meters: reach + i * p.spread });
      });
      notes.push({ level: 'ok', text: 'To see the other bands, open the SWR tab and use "Check bands". The dipoles affect one another, so trim the longest first and the shortest last.' });
      return { wires: list.wires, feed: feedCenter(list.wires[feedTag - 1]), facts, notes, cutForMHz: highest, alsoAt: dipoles.slice(1).map(d => d.mhz) };
    },
  },
  {
    id: 'cobweb',
    name: 'Cobweb (1 to 5 Bands)',
    group: 'Horizontal wires',
    description: 'Half-wave dipoles bent into squares, one inside another. It works on up to five bands, all the way around, in about a quarter of the width.',
    segments: 23,
    match: p => ({ transformer: [0.25, 1][p.ratio] }),
    params: [
      heightParam(9),
      scaleParam('length', 'Length scale'),
      choice('bands', 'Bands', ['Just this one', 'This one and the next', '3 bands', '4 bands', '5 bands'], 4),
      choice('ratio', 'Transformer', ['1:4', 'None']),
    ],
    build: (p, ctx) => {
      const notes: Check[] = [];
      const facts: Fact[] = [];
      const above = BANDS.filter(b => b.mhz > ctx.frequencyMHz * 1.1 && b.mhz < 60).slice(0, p.bands);
      if (above.length < p.bands) notes.push({ level: 'warn', text: `You asked for ${p.bands + 1} bands, but ${above.length === 0 ? 'there are no higher ones to add from here, so this is a cobweb for one band' : `only ${above.length} higher one${above.length > 1 ? 's' : ''} can be added from here, so this is a cobweb for ${above.length + 1}`}. Start from a lower band to get more.` });
      const bands = [ctx.frequencyMHz, ...above.map(b => b.mhz)];
      const names = ['Biggest', ...above.map(b => b.name)];
      const highest = bands[bands.length - 1];
      // Cut the segments to suit the highest band, so every band is modeled equally well.
      const list = new WireList({ ...ctx, frequencyMHz: highest });
      const shares = COBWEB[bands.length - 1];

      // All the wires meet in a box in front of the center. Inside it is a strip with a row
      // of screws down each side, a pair for each band, which is how builders do it. (Joining
      // every wire at a single point looks simpler, but NEC-2 gets that wrong.)
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const g = Math.max(COBWEB_STRIP.half * wl, ctx.necRadius * 4); // half the width of the strip
      const step = Math.max(COBWEB_STRIP.step * wl, ctx.necRadius * 3); // from one pair of screws to the next
      const fine = Math.max(COBWEB_STRIP.fine * wl, ctx.necRadius * 3); // how much of each wire gets short segments
      const halves = bands.map((mhz, i) => (halfWaveElement(shares[i], { ...ctx, frequencyMHz: mhz }) * p.length) / 2);
      const box = COBWEB_BOX * halves[0]; // each half covers about two sides

      const feed = list.add('Feedpoint', [box, -g, p.height], [box, g, p.height], { segments: 1 });
      halves.forEach((half, i) => {
        const x = box - step * i;
        // From its screw, each half slants out to a front corner, runs to the back, and turns
        // in toward the middle. Find the square that uses up exactly this much wire.
        const lead = (side: number) => Math.hypot(side / 2 - x, side / 2 - g);
        let [small, large] = [0, half];
        for (let n = 0; n < 40; n++) {
          const middle = (small + large) / 2;
          if (lead(middle) + middle + (middle / 2) * (1 - COBWEB_GAP) > half) large = middle;
          else small = middle;
        }
        const s = (small + large) / 2;
        const share = Math.min(0.5, (fine * 4) / lead(s)); // where the short segments stop
        for (const [name, d] of [['L', 1], ['R', -1]] as [string, number][]) {
          const screw: [number, number, number] = [x, d * g, p.height];
          const corner: [number, number, number] = [s / 2, (d * s) / 2, p.height];
          const near: [number, number, number] = [x + (corner[0] - x) * share, d * g + (corner[1] - d * g) * share, p.height];
          const back: [number, number, number] = [-s / 2, (d * s) / 2, p.height];
          if (i > 0) list.add(`Strip ${i} ${name}`, [x + step, d * g, p.height], screw, { segments: 1 });
          list.add(`${names[i]} lead ${name}, near the box`, screw, near, { segments: lead(s) * share > ctx.necRadius * 10 ? 4 : 1 });
          list.add(`${names[i]} lead ${name}`, near, corner);
          list.add(`${names[i]} side ${name}`, corner, back);
          list.add(`${names[i]} tip ${name}`, back, [-s / 2, (d * s * COBWEB_GAP) / 2, p.height]);
        }
        facts.push({ label: `${names[i]} wire, each half`, meters: half }, { label: `${names[i]} square, each side`, meters: s });
      });
      facts.push({ label: 'Box, in front of the center', meters: box });
      notes.push({ level: 'ok', text: 'To see the other bands, open the SWR tab and use "Check bands". Bending a dipole into a square drops its resistance to around 12 ohms, which is why it needs a 1:4 transformer.' });
      return { wires: list.wires, feed: feedCenter(feed), facts, notes, cutForMHz: highest, alsoAt: bands.slice(1) };
    },
  },
  {
    id: 'jpole',
    name: 'J-Pole',
    group: 'Verticals',
    description: 'An end-fed half-wave vertical with its own matching stub at the bottom. Needs no radials. A favorite on 2 meters.',
    segments: 61,
    params: [
      { ...baseParam, start: 3 },
      scaleParam('length', 'Radiator scale'),
      { ...scaleParam('stub', 'Stub scale'), min: 0.85, max: 1.15 },
      { ...scaleParam('tap', 'Feedpoint height, scale'), min: 0.4, max: 2, step: 0.01 },
      { ...scaleParam('spacing', 'Stub spacing, scale'), min: 0.5, max: 2, step: 0.01 },
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const vf = ctx.velocityFactor;
      const radiator = halfWaveElement(0.484, ctx) * between(JPOLE_RADIATOR, logDiameter(ctx)) * p.length;
      const stub = JPOLE_STUB * wl * vf * p.stub;
      const tap = between(JPOLE_TAP, logDiameter(ctx)) * wl * vf * p.tap;
      // Keep fat pipes far enough apart for NEC-2, which assumes thin, separate wires.
      const space = Math.max(JPOLE_SPACING * wl, 3.1 * 2 * ctx.metalRadius) * p.spacing;
      const [bottom, feedZ, top] = [p.base, p.base + tap, p.base + stub];
      // Both sides are cut at the same heights, so their segments line up side by side.
      // NEC-2 needs that when wires run close together.
      // NEC-2's power-balance test came out best with one segment across the stub for
      // wire, and three for pipe.
      const across = logDiameter(ctx) < -2.4 ? 1 : 3;
      list.add('Bottom', [0, 0, bottom], [0, space, bottom], { segments: across });
      list.add('Long side, below feed', [0, 0, bottom], [0, 0, feedZ]);
      list.add('Long side, above feed', [0, 0, feedZ], [0, 0, top]);
      list.add('Radiator', [0, 0, top], [0, 0, top + radiator]);
      list.add('Short side, below feed', [0, space, bottom], [0, space, feedZ]);
      list.add('Short side, above feed', [0, space, feedZ], [0, space, top]);
      const feed = list.add('Feedpoint', [0, 0, feedZ], [0, space, feedZ], { odd: true, segments: across });
      return {
        wires: list.wires,
        feed: feedCenter(feed),
        facts: [
          { label: 'Long side, total', meters: stub + radiator },
          { label: 'Short side', meters: stub },
          { label: 'Feedpoint above the bottom', meters: tap },
          { label: 'Space between the sides', meters: space },
        ],
        notes: [{ level: 'ok', text: 'Lengths run from the middle of one pipe or wire to the middle of the next. Use a choke at the feedpoint: the coax and a metal mast both change the pattern, and the model leaves them out.' }],
      };
    },
  },
  {
    id: 'magloop',
    name: 'Small Magnetic Loop',
    group: 'Loops',
    description: 'A loop of pipe far smaller than a wavelength, tuned by a capacitor. It fits on a balcony, but it covers only a sliver of a band at a time.',
    match: () => ({ transformer: 1, tunedLoop: true }),
    params: [
      { ...baseParam, label: 'Bottom height', start: 1.5 },
      { key: 'around', label: 'Distance around (% of λ)', kind: 'percent', min: 8, max: 25, step: 0.5, start: 15 },
      { key: 'extra', label: 'Loss in the capacitor and joints', kind: 'ohms', min: 0, max: 1, step: 0.01, start: 0.03 },
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const around = (p.around / 100) * wavelengthMeters(ctx.frequencyMHz);
      const side = around / 8;
      const apothem = side / 2 / Math.tan(Math.PI / 8); // from the center to the middle of a side
      const corner = apothem / Math.cos(Math.PI / 8);
      const center = p.base + apothem;
      // Three pieces to a side, unless the pipe is too fat for pieces that short.
      const segments = side / 3 >= ctx.necRadius * 2.5 ? 3 : 1;
      const point = (n: number): [number, number, number] => {
        const angle = ((n + 0.5) * Math.PI) / 4; // radians. Half a step over, so one side lies flat on top.
        return [0, corner * Math.sin(angle), center + corner * Math.cos(angle)];
      };
      // Side 0 is the one across the top, with the capacitor in the middle of it.
      const top = list.add('Top, with the capacitor', point(-1), point(0), { segments });
      for (let n = 1; n < 8; n++) list.add(`Side ${n}`, point(n - 1), point(n), { segments });
      // Feeding the loop where the capacitor goes gives the same currents as a real coupling
      // loop does. The capacitor and the coupling loop are then worked out from the result.
      const feed = feedCenter(top);
      const notes: Check[] = [
        { level: 'ok', text: 'The feedpoint marks the capacitor. The coax goes to a separate small loop, about a fifth as wide, at the opposite side.' },
        { level: 'warn', text: 'The SWR chart is for one setting of the capacitor. A real one has to be retuned each time you move more than a few kilohertz. The capacitor sees thousands of volts, so keep hands away from it.' },
      ];
      if (ctx.metalRadius < 0.004) notes.push({ level: 'warn', text: 'Thin wire wastes most of the power in a loop this small. Under "Made of", pick copper pipe and watch the heat drop.' });
      return {
        wires: list.wires,
        feed,
        resistors: p.extra > 0 ? [{ ...feed, ohms: p.extra }] : [],
        facts: [{ label: 'Distance around', meters: around }, { label: 'Distance across', meters: apothem * 2 }, { label: 'Top height', meters: p.base + apothem * 2 }],
        notes,
      };
    },
  },
  {
    id: 'quad',
    name: 'Cubical Quad (2-El)',
    group: 'Beams',
    beam: true,
    description: 'Two full-wave square loops, one behind the other. A little more gain than a 2-element Yagi and a much deeper null behind.',
    match: p => ({ transformer: [2, 1][p.ratio] }),
    params: [
      { ...baseParam, label: 'Bottom wire height', max: 30, start: 8 },
      { ...scaleParam('driven', 'Driven loop, scale'), min: 0.9, max: 1.1, step: 0.002 },
      { ...scaleParam('reflector', 'Reflector loop, scale'), min: 0.9, max: 1.1, step: 0.002 },
      scaleParam('spacing', 'Spacing, scale'),
      choice('ratio', 'Transformer', ['2:1', 'None']),
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      const d = logDiameter(ctx);
      const vf = ctx.velocityFactor;
      const driven = between(QUAD_DRIVEN, d) * wl * vf * p.driven;
      const reflector = between(QUAD_REFLECTOR, d) * wl * vf * p.reflector;
      const spacing = between(QUAD_SPACING, d) * wl * p.spacing;
      // Both loops share one center height. The reflector is bigger, so it hangs lower.
      const center = p.base + reflector / 8;
      const loop = (name: string, around: number, x: number, parasitic: boolean) => {
        const h = around / 8; // half of one side
        const low = list.add(`${name} bottom`, [x, -h, center - h], [x, h, center - h], { odd: true, parasitic });
        list.add(`${name} side R`, [x, h, center - h], [x, h, center + h], { parasitic });
        list.add(`${name} top`, [x, h, center + h], [x, -h, center + h], { parasitic });
        list.add(`${name} side L`, [x, -h, center + h], [x, -h, center - h], { parasitic });
        return low;
      };
      const feed = loop('Driven', driven, spacing / 2, false);
      loop('Reflector', reflector, -spacing / 2, true);
      return {
        wires: list.wires,
        feed: feedCenter(feed),
        facts: [
          { label: 'Driven loop, all the way around', meters: driven },
          { label: 'Reflector loop, all the way around', meters: reflector },
          { label: 'Reflector, each side', meters: reflector / 4 },
          { label: 'Between the loops', meters: spacing },
          { label: 'Top height', meters: center + reflector / 8 },
        ],
      };
    },
  },
  {
    id: 'hex',
    name: 'Hex Beam (Broadband)',
    group: 'Beams',
    beam: true,
    description: 'Two bent wires on a six-armed frame, after G3TXQ. A little less gain than a full-size 2-element Yagi, in a much smaller circle.',
    params: [
      heightParam(12),
      { ...scaleParam('driven', 'Driven wire, scale'), min: 0.9, max: 1.1, step: 0.002 },
      { ...scaleParam('reflector', 'Reflector wire, scale'), min: 0.9, max: 1.1, step: 0.002 },
      { ...scaleParam('gap', 'Tip gap, scale'), min: 0.5, max: 2 },
    ],
    build: (p, ctx) => {
      const list = new WireList(ctx);
      const wl = wavelengthMeters(ctx.frequencyMHz);
      // Wire lengths in wavelengths, adjusted for thickness and insulation.
      const trim = (matchThickness(0.49, ctx.metalRadius / wl) / 0.49) * ctx.velocityFactor * wl;
      const halfDriven = HEX.halfDriven * trim * p.driven;
      const reflector = HEX.reflector * trim * p.reflector;
      const gap = HEX.gap * wl * p.gap;
      // The frame is a hexagon, and a hexagon's sides equal its arms. Each half of the
      // driven wire covers one arm plus part of a side. The reflector covers the three
      // rear sides plus a little of the next two. Adding up one half of the beam:
      //     halfDriven + gap + reflector / 2 = 3.5 arms
      const arm = (halfDriven + gap + reflector / 2) / 3.5;
      const z = p.height;
      const corner = (degrees: number): [number, number, number] => [arm * Math.cos((degrees * Math.PI) / 180), arm * Math.sin((degrees * Math.PI) / 180), z];
      /** A point part of the way (0 to 1) from a to b. */
      const along = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z];

      const g = list.segmentLength / 2;
      const feed = list.add('Feedpoint', [0, -g, z], [0, g, z], { odd: true });
      const driverTip = Math.min(0.98, Math.max(0.02, (halfDriven - arm) / arm)); // share of the side it covers
      const reflectorTip = Math.max(0.02, (reflector - 3 * arm) / 2 / arm);
      const notes: Check[] = [];
      for (const [side, s] of [['L', 1], ['R', -1]] as [string, number][]) {
        const front = corner(30 * s);
        const middle = corner(90 * s);
        list.add(`Driven arm ${side}`, [0, g * s, z], front);
        list.add(`Driven tail ${side}`, front, along(front, middle, driverTip));
        list.add(`Reflector tail ${side}`, middle, along(middle, front, reflectorTip), { parasitic: true });
        list.add(`Reflector side ${side}`, middle, corner(150 * s), { parasitic: true });
      }
      list.add('Reflector back', corner(150), corner(-150), { parasitic: true });
      return {
        wires: list.wires,
        feed: feedCenter(feed),
        facts: [
          { label: 'Driven wire, each half', meters: halfDriven },
          { label: 'Reflector wire', meters: reflector },
          { label: 'Gap between the tips', meters: gap },
          { label: 'Turning radius', meters: arm },
        ],
        notes,
      };
    },
  },
];
