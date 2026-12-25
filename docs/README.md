# Antenna Bench

A free antenna modeler for hams. It runs in your browser, so there's nothing to install.

**Try it: https://coolcmo.github.io/antenna-bench/**

Most antenna software is powerful, and most of it looks like homework. I wanted something where you pick an antenna, tell it what you're building it out of, drag a few sliders and see what happens. Under the hood it's the real NEC-2 engine, not a rule-of-thumb calculator.

Everything runs on your own computer. Nothing gets uploaded, and there's no account to make.

## What you can model

- **Wires:** dipoles and inverted-Vs, off-center-fed dipoles, fan dipoles, end-fed half waves, random wires
- **Verticals:** 1/4, 1/2 and 5/8 wave, J-poles, inverted-Ls
- **Loops:** delta loop
- **Beams:** Yagis from 2 to 7 elements, Moxon, hex beam, cubical quad, rhombic

Yes, rhombics. Tell it how much land you have, or how many wavelengths you want on each leg, and it works out the shape. It also tells you how much of your power the resistor has to eat, which is usually the bad news.

## What you can build it from

Real antennas aren't all bare 14 gauge copper, so there are 76 choices:

- Copper, aluminum and copper-clad wire
- House wire, speaker wire, bell wire, phone wire, and the insides of CAT5 and CAT6
- Military surplus field wire: WD-1A, WD-1, WF-16 and WD-36
- Copper pipe, aluminum tubing, and aluminum or galvanized conduit

Insulated wire comes with a velocity factor. If you've measured yours, type it in and the program will use your number.

## What else it does

- **Tune it for me.** Pick what you want (low SWR, more gain, quiet off the back) and tick what it's allowed to change. It tries up to 160 versions and shows you before and after. If you liked it better before, there's a button for that.
- **Compare with the real thing.** Open the .s1p file from your NanoVNA and it's drawn right over the model, on the SWR chart and on a Smith chart. Measured it from the shack? Tell it what coax you used and how long it is, and it takes the coax back out.
- **Share it.** The whole design fits in the link. Post it, email it, and whoever opens it sees your antenna. You can save designs in your browser, too.
- **Pick your dirt.** Salt water, sand, rock, farmland, city, or your own figures. If you're putting up a vertical, this matters more than you'd think.
- **The usual tools.** SWR sweeps, how it does on other bands, a tuner calculator, a quarter-wave match, coax loss and ferrite chokes.

Work in feet and inches or in metric, on a light screen or a dark one. Both are under Settings. It starts out matching your computer, and it remembers what you pick.

If you already use 4nec2, EZNEC or xnec2c, use "Print or export" and take your antenna with you. It's the exact file the engine solved. (That file is always in meters, because NEC insists.)

## How far to trust it

Farther than a guess. Not as far as an antenna analyzer.

**What's been checked**

- The engine is `nec2c`. The browser version was run against two regular builds of it on 18 sample antennas, and they agreed, give or take rounding.
- The rhombic was compared with L. B. Cebik's published design on five bands. It lands within 0.6 dB and 1 degree.
- The cubical quad was compared with Cebik's, too. Same gain, within 2 ohms on the feedpoint.
- A 2 meter J-pole in 1/2 inch copper pipe comes out within an inch and a half of one that people have been building for years.
- All of those checks run again with every `npm test`.

**What to take with a grain of salt**

- **Field wire.** WD-1 and WD-1A have steel strands in them. I couldn't find measured RF loss figures, so the loss is calculated from how the wire is built. Figure 15% either way. If you have real measurements, I'd love to see them.
- **Galvanized conduit.** Zinc thickness and steel both vary. Yours will be different, mostly below 10 MHz.
- **Insulation.** NEC-2 only knows bare wire, so insulation is faked with a slightly fatter wire and some added inductance. The velocity factors are calculated, not measured.
- **Your dirt.** The soil figures are the ones in the ARRL Antenna Book. Your yard didn't read the book.
- **Hex beam gain.** This model says about 4.7 dBi in free space. Makers advertise 5.3 to 5.9. I'd believe the lower one until you've measured it.
- **Transformers, coils and tuners** are treated as perfect. Real ones get warm.
- **Choke numbers** are estimates. The ferrite choke calculator says where each one comes from.

NEC-2 also can't do buried wire, or thick and thin pieces joined together. That's why the whole antenna, radials included, uses one material.

Cut it long and trim it. You knew that already.

## Running it yourself

You need [Node.js](https://nodejs.org) 22.12 or newer. Open PowerShell in the project folder:

```powershell
npm ci            # gets the libraries it needs
npm run dev       # starts it up; open the address it prints
```

The other commands:

| Command | What it does |
|---|---|
| `npm test` | Checks the math against theory and published figures |
| `npm run build` | Builds the finished site in `dist\` |
| `npm run preview` | Shows you the finished build before it goes live |
| `npm run deploy` | Builds it and puts it on the live site |

Saving the code and updating the live site are two separate jobs:

```powershell
git add .
git commit -m "What you changed"
git push          # saves the code to GitHub
npm run deploy    # updates the live site
```

## Checking it in a real browser

`npm test` checks the antenna math. The browser tests in `tests/browser` open the built site in
Chrome, Edge, Firefox or WebKit, without a window, and use it the way a person would: every design, the tuner, the
tabs, settings, sharing, printing, phone widths, and light and dark colors. In PowerShell:

```powershell
npm run build
cd tests\browser
npm ci           # the first time only: gets Playwright, which drives the browsers
npm test         # Chrome only, a minute or two; every line says PASS or FAIL
npm run browsers # the first time only: gets Firefox and WebKit, a few hundred MB
npm run test:all # Chrome, Edge, Firefox and WebKit, one after another
node run.mjs https://coolcmo.github.io/antenna-bench/   # the live site instead
```

Chrome and Edge are the copies already on your computer. WebKit is the engine inside Safari. It's the
closest thing to Safari that Windows can run, but it isn't Safari itself, so a check on a real Mac or
iPhone is still worth asking a tester for. To run just one browser, name it: `node run.mjs firefox`.

`harness.mjs` and `all.mjs` in `tests/browser` are the same in all three QDF tools. Change one, change all three.

## Finding your way around the code

Follow it in the order it runs:

1. `src/App.tsx` is the main screen. It holds the settings. `designLink.ts` packs them into the link.
2. `src/model/buildModel.ts` takes the recipe from `templates.ts` or `moreTemplates.ts` and the material from `conductors.ts` and makes a list of wires. `rhombic.ts` does the rhombic math.
3. `src/model/necDeck.ts` writes those wires out as a NEC-2 input file, called a "deck". The name goes back to punch cards.
4. `src/solver/` runs NEC-2 on the deck in the background, so the screen doesn't freeze.
5. `src/model/necOutput.ts` reads the numbers back out of NEC's report.
6. `src/model/analysis.ts` turns them into SWR, gain and front-to-back. `optimize.ts` is the part that tunes, and `touchstone.ts` reads the NanoVNA files.
7. `src/components/` draws it all.

Every file starts with what it does and what the jargon means.

Directions work the way NEC does them: X is forward, Y is sideways, Z is up. Azimuth runs counterclockwise, which is backward from a compass. Don't blame me, blame 1981.

## Credits and license

The heavy lifting is done by `nec2c`, which Neoklis Kyriazis, 5B4AZ, translated from the original Fortran, mostly by hand. I use the version kept by [KJ7LNW](https://github.com/KJ7LNW/nec2c), with a few small changes listed in `engine/nec2c/CHANGES-ANTENNA-BENCH.txt`. To rebuild the engine, run `engine\build-engine.ps1`.

Copyright © 2026 Christopher C. Moore. `nec2c` is under the GNU GPL version 3, so this is too (version 3 or later, see `LICENSE`). You can use it, change it and pass it along. If you pass it along, the source code has to go with it, under the same license.
