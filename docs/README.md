# Antenna Bench

A free antenna modeler for hams. It runs in your browser, so there's nothing to install.

**Try it: https://coolcmo.github.io/antenna-bench/**

Most antenna software is powerful, and most of it looks like homework. I wanted something where you pick an antenna, tell it what you're building it out of, drag a few sliders and see what happens. Under the hood it's the real NEC-2 engine, not a rule-of-thumb calculator.

Everything runs on your own computer. Nothing gets uploaded, and there's no account to make.

## What you can model

Dipoles and inverted-Vs, delta loops, Moxons, Yagis from 2 to 7 elements, inverted-Ls, end-fed half waves, verticals (1/4, 1/2 and 5/8 wave), random wires, and rhombics.

Yes, rhombics. Tell it how much land you have, or how many wavelengths you want on each leg, and it works out the shape. It also tells you how much of your power the resistor has to eat, which is usually the bad news.

## What you can build it from

Real antennas aren't all bare 14 gauge copper, so there are 76 choices:

- Copper, aluminum and copper-clad wire
- House wire, speaker wire, bell wire, phone wire, and the insides of CAT5 and CAT6
- Military surplus field wire: WD-1A, WD-1, WF-16 and WD-36
- Copper pipe, aluminum tubing, and aluminum or galvanized conduit

Insulated wire comes with a velocity factor. If you've measured yours, type it in and the program will use your number.

You also get SWR sweeps, a check of how the antenna does on other bands, a tuner calculator, a quarter-wave match, coax loss and ferrite chokes. Work in feet and inches or in metric. The Units menu is at the top.

If you already use 4nec2, EZNEC or xnec2c, hit "Export .NEC" and take your antenna with you. It's the exact file the engine solved. (That file is always in meters, because NEC insists.)

## How far to trust it

Farther than a guess. Not as far as an antenna analyzer.

**What's been checked**

- The engine is `nec2c`. The browser version was run against two regular builds of it on 18 sample antennas, and they agreed, give or take rounding.
- The rhombic was compared with L. B. Cebik's published design on five bands. It lands within 0.6 dB and 1 degree. That check runs again with every `npm test`.

**What to take with a grain of salt**

- **Field wire.** WD-1 and WD-1A have steel strands in them. I couldn't find measured RF loss figures, so the loss is calculated from how the wire is built. Figure 15% either way. If you have real measurements, I'd love to see them.
- **Galvanized conduit.** Zinc thickness and steel both vary. Yours will be different, mostly below 10 MHz.
- **Insulation.** NEC-2 only knows bare wire, so insulation is faked with a slightly fatter wire and some added inductance. The velocity factors are calculated, not measured.
- **Your dirt.** "Average ground" means a dielectric constant of 13 and conductivity of 0.005 S/m. Your yard didn't read the book.
- **Transformers, coils and tuners** are treated as perfect. Real ones get warm.
- **Choke numbers** are estimates. The Choke tab says where each one comes from.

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

## Finding your way around the code

Follow it in the order it runs:

1. `src/App.tsx` is the main screen. It holds the settings.
2. `src/model/buildModel.ts` takes the recipe from `templates.ts` and the material from `conductors.ts` and makes a list of wires. `rhombic.ts` does the rhombic math.
3. `src/model/necDeck.ts` writes those wires out as a NEC-2 input file, called a "deck". The name goes back to punch cards.
4. `src/solver/` runs NEC-2 on the deck in the background, so the screen doesn't freeze.
5. `src/model/necOutput.ts` reads the numbers back out of NEC's report.
6. `src/model/analysis.ts` turns them into SWR, gain and front-to-back.
7. `src/components/` draws it all.

Every file starts with what it does and what the jargon means.

Directions work the way NEC does them: X is forward, Y is sideways, Z is up. Azimuth runs counterclockwise, which is backward from a compass. Don't blame me, blame 1981.

## Credits and license

The heavy lifting is done by `nec2c`, which Neoklis Kyriazis, 5B4AZ, translated from the original Fortran, mostly by hand. I use the version kept by [KJ7LNW](https://github.com/KJ7LNW/nec2c), with a few small changes listed in `engine/nec2c/CHANGES-ANTENNA-BENCH.txt`. To rebuild the engine, run `engine\build-engine.ps1`.

Copyright © 2026 Christopher C. Moore. `nec2c` is under the GNU GPL version 3, so this is too (version 3 or later, see `LICENSE`). You can use it, change it and pass it along. If you pass it along, the source code has to go with it, under the same license.
