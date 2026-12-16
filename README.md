# Antenna Bench

Model wire antennas with the real NEC-2 engine, right in your browser.

**Live site: https://coolcmo.github.io/antenna-bench/**

Pick an antenna, move the sliders, and see its impedance, SWR, gain and 3D pattern. Nothing is uploaded: all the math runs on your own computer. "Export .NEC" saves the exact file the engine solved, so you can open the same antenna in 4nec2, EZNEC or xnec2c.

## Run it on your PC

You need [Node.js](https://nodejs.org) 22.12 or newer. In PowerShell:

```powershell
cd C:\Users\Muffahound\projects\antenna-bench
npm ci            # download the exact library versions listed in package-lock.json
npm run dev       # start a test server; open the address it prints
```

| Command | What it does |
|---|---|
| `npm run dev` | Test server. The page updates when you save a file. |
| `npm test` | Checks the physics against theory and published figures. |
| `npm run build` | Checks the code and builds the finished site in `dist\`. |
| `npm run preview` | Shows the finished build, exactly as it will go live. |
| `npm run deploy` | Builds, then publishes `dist\` to the live site. |

Saving your source and updating the live site are separate steps:

```powershell
git add .
git commit -m "Describe what you changed"
git push          # saves the source to the main branch
npm run deploy    # updates the live site, which is kept on the gh-pages branch
```

## How the program flows

1. **`src/App.tsx`** holds the settings. Changing one redraws the screen.
2. **`src/model/templates.ts`** turns the settings into a list of wires.
3. **`src/model/necDeck.ts`** writes the wires as a NEC-2 input file, called a "deck".
4. **`src/solver/solverClient.ts`** sends the deck to a background worker.
5. **`src/solver/necWorker.ts`** and **`engine.ts`** run NEC-2 on it.
6. **`src/model/necOutput.ts`** reads the numbers out of NEC's printed report.
7. **`src/model/analysis.ts`** works out SWR, peak gain and front-to-back.
8. **`src/components/`** draws the results.

A good first reading order is `types.ts`, `templates.ts`, `necDeck.ts`, then `App.tsx`. Each file starts by explaining its job and its jargon.

## Coordinates

X is forward, Y is sideways, Z is up, and the ground is at Z = 0, the same as NEC-2. Azimuth runs counterclockwise from forward when seen from above. That is NEC's convention, and the opposite of a compass.

## How far to trust it

- The engine is `nec2c`. On 18 of its sample models, the browser version matched two ordinary compiled versions.
- NEC-2 has known limits. It does not model insulated wire, buried wire, or wires of very different thickness joined together.
- "Average ground" means a dielectric constant of 13 and conductivity of 0.005 S/m. Your soil will differ.
- Built antennas usually need trimming. Nearby objects, wire insulation and end insulators all shift resonance.
- The EFHW's 49:1 transformer is treated as perfect. A real one adds loss.
- Choke figures are estimates. The Choke tab says where each one comes from.

## License

GNU GPL version 3 or later (see `LICENSE`), because the included `nec2c` engine uses it. You may use, change and sell this program, but anyone you give it to must be able to get the source code under the same license.

`nec2c` was translated from the original Fortran by Neoklis Kyriazis, 5B4AZ. It is included from https://github.com/KJ7LNW/nec2c with small changes listed in `engine/nec2c/CHANGES-ANTENNA-BENCH.txt`. To rebuild it, run `engine\build-engine.ps1`.

Antenna Bench began as a repair of OpenNEC Studio.
