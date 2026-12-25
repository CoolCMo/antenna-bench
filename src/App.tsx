// App.tsx - the main screen. It holds the settings and passes them to everything else.
//
// PROGRAM FLOW
//   1. You change a setting. React stores it as "state" and runs App() again.
//   2. The template turns the settings into an antenna model (a list of wires).
//   3. Because the model changed, useEffect sends it to NEC-2 in the background.
//   4. The answer is stored as state, so App() runs once more and shows it.
//
// JARGON
//   state      a value React remembers. Changing it redraws the screen.
//   useState   gives you [current value, function that changes it].
//   useMemo    remembers a calculated value until its inputs change.
//   useEffect  runs something AFTER the screen is drawn, such as starting the solver.

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AntennaModel, Check, Impedance, PointResult, SweepPoint } from './types';
import { shownParams } from './model/recipe';
import { aimAdvice } from './model/advice';
import { checkModel, checkPowerBalance, describeMatching, designMatching, findPeak, frontToBack, gainAt, lineSide, swr, wireLength } from './model/analysis';
import { BANDS } from './model/bands';
import { buildDesign } from './model/buildModel';
import { catalogVelocityFactor, conductorName, CONDUCTORS, getConductor } from './model/conductors';
import { designToText, FIRST_DESIGN, textToDesign, type DesignState } from './model/designLink';
import { pointDeck } from './model/necDeck';
import { reportHtml } from './model/report';
import { describeGround, getGround, GROUND_CHOICES, SOIL_LIMITS } from './model/soil';
import { getTemplate, startingParams, TEMPLATES, type Param, type ParamValues } from './model/templates';
import { atTheAntenna, type Measured } from './model/touchstone';
import { formatCut, formatLength, metersTo, rememberUnits, startingUnits, wavelengthMeters, type Units } from './model/units';
import { cancelSweep, solvePoint, solveSweep } from './solver/solverClient';
import { About } from './components/About';
import { AutoTune } from './components/AutoTune';
import { BandTable } from './components/BandTable';
import { ChokeCalculator, CoaxCalculator, MatchCalculator, Row, Select, TunerCalculator } from './components/Calculators';
import { Designs } from './components/Designs';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Tip, TipsButton, TipsCheckbox } from './components/Tips';
import { Figure, Fold, Menu, StickyFigures, Tabs } from './components/Layout';
import { FlatView } from './components/FlatView';
import { No3D } from './components/No3D';
import { Measurement } from './components/Measurement';
import { NumberBox, NumberField } from './components/NumberField';
import { ParamControl } from './components/ParamControl';
import { PolarPlot } from './components/PolarPlot';
import { SweepCharts, SwrChart } from './components/SweepCharts';
import { Wordmark } from './components/Wordmark';
import { PICTURE_CHOICES, savedPicture, savePicture, type Picture } from './view/scene';
import { THEME_CHOICES, useTheme, type ThemeChoice } from './theme';

// The 3D library is the biggest part of the program. "lazy" downloads it separately,
// so the rest of the screen appears right away.
const Viewer3D = lazy(() => import('./components/Viewer3D').then(m => ({ default: m.Viewer3D })));

const UNIT_CHOICES = [
  { id: 'imperial', name: 'Imperial (ft, in)' },
  { id: 'metric', name: 'Metric (m, mm)' },
];

type Tab = 'pattern' | 'swr' | 'wires' | 'checks' | 'tools';

// Above this many segments a sweep takes long enough to notice, so it waits to be asked.
const QUICK_SEGMENTS = 220;

const CHECK_STYLES: Record<Check['level'], string> = {
  error: 'bg-bad-back text-bad',
  warn: 'bg-warn-back text-warn',
  ok: 'bg-good-back text-good',
};

/** What an SWR figure means, in a word or two. */
function rateSwr(ratio: number): string {
  return ratio <= 1.5 ? 'Good' : ratio <= 2 ? 'Fine' : ratio <= 5 ? 'Needs a tuner' : 'Far off';
}

/**
 * What the beginner tips say. Each one answers two questions: what is this, and what's normal?
 * They are kept together so they're easy to check and to reword.
 */
const TIPS = {
  swr: (
    <>
      <p>SWR is short for standing wave ratio. It tells you how well the antenna suits your radio and 50-ohm coax. Lower is better, and 1 is perfect.</p>
      <p>Up to 1.5 is good, and 2 is fine. Above that, many radios cut their power to protect themselves, so you'd use a tuner.</p>
    </>
  ),
  gain: (
    <>
      <p>How strong the signal is in its best direction, compared with an imaginary antenna that sends equally in every direction.</p>
      <p>A plain dipole is about 2 in free space, and often 5 to 8 over real ground. Verticals read lower but can still work far away. Adding 3 is like doubling your power in that direction.</p>
    </>
  ),
  takeoff: (
    <>
      <p>How high above the horizon the signal is strongest.</p>
      <p>Low angles, under about 20°, suit distant stations. High angles suit stations within a few hundred miles. Raising a horizontal antenna usually lowers the angle.</p>
    </>
  ),
  back: (
    <>
      <p>How much weaker the signal is behind the antenna than in front of it.</p>
      <p>Zero is normal for a dipole, which works the same both ways. Beams often reach 10 to 25.</p>
    </>
  ),
  feedpoint: (
    <>
      <p>What the coax "sees" where it connects to the antenna.</p>
      <p>For plain coax, the first number should be near 50, and the number after the j should be near 0. On a simple wire antenna, −j usually means the wire is a little short, and +j a little long.</p>
      <p>Some antennas are meant to be far from 50 and use a transformer or a tuner.</p>
    </>
  ),
  side: (
    <>
      <p>The same signal, seen from the side. The horizon is where the curve meets the left and right edges, and straight up is at the top.</p>
      <p>Bulges close to the horizon reach far. Bulges near the top cover stations nearby.</p>
    </>
  ),
};

/** What a takeoff angle is good for. */
function rateTakeoff(degrees: number): string {
  return degrees <= 20 ? 'Long distance' : degrees <= 45 ? 'Medium distance' : 'Nearby stations';
}

/** How much quieter the back is than the front. */
function rateBack(dB: number): string {
  return dB >= 20 ? 'Quiet off the back' : dB >= 10 ? 'Some rejection behind' : dB >= 1 ? 'Little difference behind' : 'Same front and back';
}

/** Impedance for the strip at the top, where space is short. Large ones drop the decimals. */
function shortImpedance(z: Impedance): string {
  const digits = Math.max(Math.abs(z.R), Math.abs(z.X)) >= 100 ? 0 : 1;
  const R = z.R < 1 ? z.R.toFixed(2) : z.R.toFixed(digits); // a small loop has a fraction of an ohm
  return `${R} ${z.X >= 0 ? '+' : '−'} j${Math.abs(z.X).toFixed(digits)}`;
}

export default function App() {
  // ----- Settings -----
  // Everything about the antenna lives in one object, so it can be saved, shared or put
  // back as a whole. It starts from the link you opened, if that link holds a design.
  const [design, setDesign] = useState<DesignState>(() => textToDesign(location.hash) ?? FIRST_DESIGN);
  const { templateId, params, frequencyMHz, groundId, conductorId, measuredVf, segments, sweepFrom, sweepTo, sweepSteps } = design;
  /** Change some of the settings and keep the rest. */
  const change = (part: Partial<DesignState>) => setDesign(old => ({ ...old, ...part }));
  const [units, setUnits] = useState<Units>(startingUnits);

  // ----- What is on screen -----
  const [tab, setTab] = useState<Tab>('pattern');
  const figuresBox = useRef<HTMLDListElement>(null); // the big figures, so phones know when they're out of sight
  const { choice: themeChoice, theme, pickTheme } = useTheme();
  const [showPattern, setShowPattern] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [picture, setPicture] = useState<Picture>(savedPicture); // 3D, or the plain drawing
  const pickPicture = (next: Picture) => { setPicture(next); savePicture(next); };
  const [fitCount, setFitCount] = useState(0); // goes up by 1 each time you press Fit
  const [azimuthCut, setAzimuthCut] = useState<number | null>(null); // null = follow the peak
  const [elevationCut, setElevationCut] = useState<number | null>(null);

  /** Show a different design: a saved one, or one from a link. */
  const openDesign = (d: DesignState) => {
    setDesign(d);
    setAzimuthCut(null);
    setElevationCut(null);
  };

  // ----- Answers. Each one remembers which model it belongs to. -----
  const [solved, setSolved] = useState<{ model: AntennaModel; result: PointResult } | null>(null);
  const [failed, setFailed] = useState<{ model: AntennaModel; message: string } | null>(null);
  const [sweep, setSweep] = useState<{ model: AntennaModel; range: string; points: SweepPoint[] } | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [sweepFailed, setSweepFailed] = useState<{ model: AntennaModel; range: string; message: string } | null>(null);
  const [sweepWanted, setSweepWanted] = useState<{ model: AntennaModel; range: string } | null>(null); // a slow one you asked for
  const [measured, setMeasured] = useState<Measured | null>(null); // from your analyzer
  const [measuredError, setMeasuredError] = useState<string | null>(null);

  // ----- Step 2: settings become an antenna model -----
  const template = getTemplate(templateId);
  const conductor = getConductor(conductorId);
  const ground = getGround(groundId).kind;
  const soil = getGround(groundId).soil ?? design.soil; // "My own figures" has none of its own
  // useCallback remembers a function the way useMemo remembers a value. The automatic
  // tuner uses this one to build the same antenna with other settings.
  const buildWith = useCallback(
    (p: ParamValues) => buildDesign(template, p, { frequencyMHz, ground, soil, conductor, measuredVf, segmentsPerHalfWave: segments }),
    [template, frequencyMHz, ground, soil, conductor, measuredVf, segments],
  );
  const built = useMemo(() => buildWith(params), [buildWith, params]);
  const { model } = built;

  const checks = useMemo(() => checkModel(model), [model]);
  const blocked = checks.find(c => c.level === 'error')?.text ?? null;

  // ----- Step 3: solve in the background whenever the model changes -----
  useEffect(() => {
    if (blocked) return; // NEC would only reject it
    let stale = false;
    // Wait a moment, so dragging a slider does not start a solve for every pixel.
    const timer = setTimeout(() => {
      solvePoint(model).then(
        result => { if (!stale) setSolved({ model, result }); },
        error => { if (!stale) setFailed({ model, message: error instanceof Error ? error.message : String(error) }); },
      );
    }, 80);
    // React runs this cleanup before the next solve. It cancels the one in progress.
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [model, blocked]);

  // Keep the design in the page address, so a bookmark or a refresh brings it back.
  // "replaceState" changes the address without loading anything or filling up the Back
  // button. Wait for a pause first: browsers complain if it changes too often.
  useEffect(() => {
    const text = designToText(design);
    if (location.hash === '' && text === designToText(FIRST_DESIGN)) return; // nothing to keep yet
    const timer = setTimeout(() => history.replaceState(null, '', `#${text}`), 250);
    return () => clearTimeout(timer);
  }, [design]);

  // Pasting a different link into this same tab changes only the part after #, which
  // does not reload the page. The browser announces it, so listen for that.
  useEffect(() => {
    const onNewLink = () => {
      const found = textToDesign(location.hash);
      if (found) openDesign(found);
    };
    window.addEventListener('hashchange', onNewLink);
    return () => window.removeEventListener('hashchange', onNewLink);
  }, []);

  // ----- The SWR curve -----
  // Once the antenna itself is solved, sweep it across the band without being asked. Big
  // antennas are the exception: they wait for the button, so your computer stays quick.
  const isCurrent = solved?.model === model;
  const range = `${sweepFrom} ${sweepTo} ${sweepSteps}`;
  const isSlow = model.wires.reduce((sum, w) => sum + w.segments, 0) > QUICK_SEGMENTS;
  const isWanted = !isSlow || (sweepWanted?.model === model && sweepWanted.range === range);
  const rangeProblem = sweepTo <= sweepFrom ? 'The stop frequency must be higher than the start.' : null;
  const readyToSweep = isCurrent && isWanted && !blocked && !rangeProblem;
  useEffect(() => {
    if (!readyToSweep) return;
    let stale = false;
    const timer = setTimeout(() => {
      setSweeping(true);
      solveSweep(model, sweepFrom, sweepTo, sweepSteps)
        .then(
          points => { if (!stale) setSweep({ model, range, points }); },
          error => { if (!stale) setSweepFailed({ model, range, message: error instanceof Error ? error.message : String(error) }); },
        )
        .finally(() => { if (!stale) setSweeping(false); });
    }, 350); // let you finish dragging first
    // If anything changes, the sweep is for the wrong antenna. Stop it.
    return () => {
      stale = true;
      clearTimeout(timer);
      cancelSweep();
      setSweeping(false);
    };
  }, [readyToSweep, model, range, sweepFrom, sweepTo, sweepSteps]);

  // ----- Step 4: work out what to show -----
  const failure = failed?.model === model ? failed.message : null;
  const problem = blocked ?? failure;
  const result = problem ? null : (solved?.result ?? null); // keeps the last answer while the next is solved
  const solving = !problem && !isCurrent;
  const peak = useMemo(() => (result ? findPeak(result.pattern) : null), [result]);
  // The coax side of the feedpoint, after any transformer or coil. The parts are chosen
  // at the design frequency and then stay the same when other frequencies are checked.
  const matching = designMatching(result?.impedance ?? { R: 50, X: 0 }, frequencyMHz, template.match?.(params) ?? { transformer: 1 });
  const matchedBy = describeMatching(matching);
  // The exception is a magnetic loop. Nobody moves one to another band without retuning it.
  const retunes = (mhz: number) => !!matching.loop && Math.abs(mhz / frequencyMHz - 1) > 0.05;
  const toLine = (z: Impedance, mhz: number) => lineSide(z, mhz, retunes(mhz) ? designMatching(z, mhz, { transformer: 1, tunedLoop: true }) : matching);
  const resistorName = matching.loop ? 'capacitor and joints' : 'resistor';
  const lineZ = result ? toLine(result.impedance, frequencyMHz) : null;
  const balance = isCurrent && solved ? checkPowerBalance(model, solved.result) : null;
  // Plots follow the strongest direction until you move their sliders.
  const azimuthElevation = azimuthCut ?? Math.max(0, peak?.elevation ?? 0);
  const elevationPhi = elevationCut ?? peak?.phi ?? 0;
  const band = BANDS.find(b => b.mhz === frequencyMHz)?.id ?? '';
  const sweepPoints = sweep?.model === model && sweep.range === range ? sweep.points : null; // an old sweep is not shown
  const sweepError = blocked ?? rangeProblem ?? (sweepFailed?.model === model && sweepFailed.range === range ? sweepFailed.message : null);
  const ratio = lineZ ? swr(lineZ) : null;
  const back = result && peak ? frontToBack(result.pattern, peak) : null;
  const where = BANDS.find(b => b.mhz === frequencyMHz)?.name ?? `${frequencyMHz} MHz`;

  // Settings you would trim with wire cutters fold away. The rest stay in view.
  const shown = shownParams(template.params, params);
  const mainParams = shown.filter(p => p.kind !== 'scale');
  const fineParams = shown.filter(p => p.kind === 'scale');
  const adjusted = fineParams.filter(p => params[p.key] !== p.start).length;
  const velocityFactor = measuredVf ?? Number(catalogVelocityFactor(conductor, frequencyMHz).toFixed(3));
  const details = [conductor.insulation && `VF ${velocityFactor.toFixed(3)}`, segments !== (template.segments ?? 15) && `${segments} segments`].filter(Boolean).join(', ');
  const warnings = [...checks, ...built.notes].filter(c => c.level === 'warn');

  // ----- What the buttons do -----
  const pickTemplate = (id: string) => {
    change({ templateId: id, params: startingParams(getTemplate(id)), segments: getTemplate(id).segments ?? 15 });
    setAzimuthCut(null);
    setElevationCut(null);
  };

  const pickUnits = (id: string) => {
    setUnits(id as Units);
    rememberUnits(id as Units); // so it is still set the next time you visit
  };

  const pickBand = (id: string) => {
    const b = BANDS.find(x => x.id === id);
    if (!b) return;
    change({ frequencyMHz: b.mhz, sweepFrom: b.from, sweepTo: b.to });
  };

  const typeFrequency = (mhz: number) => {
    // Sweep the ham band it falls in, or 3% either side if it is outside every band.
    const b = BANDS.find(x => mhz >= x.from && mhz <= x.to);
    change({
      frequencyMHz: mhz,
      sweepFrom: b?.from ?? Number((mhz * 0.97).toFixed(3)),
      sweepTo: b?.to ?? Number((mhz * 1.03).toFixed(3)),
    });
  };

  const askForSweep = () => setSweepWanted({ model, range });

  const exportNec = () => {
    // Browsers save a file by "clicking" a link that points at data in memory.
    const url = URL.createObjectURL(new Blob([pointDeck(model)], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${templateId}-${frequencyMHz}MHz.nec`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const printReport = () => {
    if (!result) return;
    const page = window.open('', '_blank');
    if (!page) return; // a pop-up blocker said no
    page.document.write(reportHtml({ template, model, result, conductor, velocityFactor: built.velocityFactor, facts: built.facts, matching, groundName: describeGround(groundId, soil), units }));
    page.document.close();
    page.print();
  };

  // ----- The screen -----
  const control = (p: Param) => (
    <ParamControl key={`${templateId} ${p.key}`} param={p} value={params[p.key]} units={units} onChange={v => change({ params: { ...params, [p.key]: v } })} />
  );
  const sweepButton = isSlow && !sweepPoints && !sweepError && (
    <>
      <p className="text-mute">{sweeping ? 'Solving each frequency…' : 'This antenna is big enough that a sweep takes a while.'}</p>
      {!sweeping && <button className="btn w-full" onClick={askForSweep}>Run sweep</button>}
    </>
  );

  // Both kinds of antenna picture take the same information.
  const pictureProps = {
    model, pattern: result?.pattern ?? null, showPattern, showGrid, units, theme,
    fitKey: `${templateId} ${frequencyMHz} ${ground} ${fitCount}`,
  };

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line bg-panel px-4 py-2 xl:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-4">
            <h1 className="text-xl leading-7 font-bold">Antenna Bench</h1>
            <p className="truncate text-mute">{template.name.replace(/ \(.*\)/, '')} for {where}</p>
          </div>
          <Wordmark className="h-4 text-mute" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Designs design={design} onOpen={openDesign} />
          <Menu label="Print or export">
            {close => (
              <>
                <button className="btn w-full" onClick={() => { printReport(); close(); }} disabled={!result || solving}>Print report</button>
                <button className="btn w-full" onClick={() => { exportNec(); close(); }}>Export .NEC file</button>
                <p className="text-sm text-mute">A .NEC file opens in 4nec2, EZNEC and xnec2c.</p>
              </>
            )}
          </Menu>
          <TipsButton />
          <Menu
            label="Settings"
            icon={(
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M2 6h7.8M14.2 6H18M2 14h3.8M10.2 14H18" /><circle cx="12" cy="6" r="2.2" /><circle cx="8" cy="14" r="2.2" />
              </svg>
            )}
          >
            {() => (
              <>
                <Select label="Units" value={units} options={UNIT_CHOICES} onChange={pickUnits} />
                <Select label="Colors" value={themeChoice} options={THEME_CHOICES} onChange={id => pickTheme(id as ThemeChoice)} />
                <Select label="Antenna picture" value={picture} options={PICTURE_CHOICES} onChange={id => pickPicture(id as Picture)} />
                <label className="flex min-h-9 cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={showPattern} onChange={e => setShowPattern(e.target.checked)} /> Show the pattern
                </label>
                <label className="flex min-h-9 cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} /> Show the ground lines
                </label>
                <TipsCheckbox />
              </>
            )}
          </Menu>
        </div>
      </header>

      <StickyFigures
        watch={figuresBox}
        dim={solving}
        figures={[
          ['SWR', ratio ? (ratio > 99 ? 'Over 99' : ratio.toFixed(2)) : '—'],
          ['Gain', peak ? `${peak.gain.toFixed(1)} dBi` : '—'],
          [ground === 'free' ? 'Peak' : 'Takeoff', peak ? `${peak.elevation}°` : '—'],
        ]}
      />

      {problem && <div role="alert" className="border-b border-bad bg-bad-back px-5 py-2 font-medium text-bad">{problem}</div>}

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        {/* ---------- Left: the design ---------- */}
        <section aria-label="Design" className="order-2 shrink-0 space-y-4 overflow-y-auto border-t border-line bg-panel p-4 lg:order-1 lg:w-72 lg:border-r lg:border-t-0 xl:w-78 xl:p-5">
          <div>
            <Select label="Antenna" value={templateId} options={TEMPLATES} onChange={pickTemplate} />
            <p className="mt-2 text-sm text-mute">{template.description}</p>
          </div>
          <div className="grid grid-cols-[5fr_6fr] gap-3">
            <Select label="Band" value={band} options={band ? BANDS : [{ id: '', name: 'Custom' }, ...BANDS]} onChange={pickBand} />
            <NumberField label="Frequency, MHz" value={frequencyMHz} min={1} max={500} step={0.05} onChange={typeFrequency} />
          </div>
          {mainParams.map(control)}
          <div>
            <Select label="Made of" value={conductorId} options={CONDUCTORS.map(c => ({ ...c, name: conductorName(c, units) }))} onChange={id => change({ conductorId: id, measuredVf: undefined })} />
            <p className="mt-2 text-sm text-mute">{conductor.group}{conductor.note && `. ${conductor.note}`}</p>
          </div>
          <AutoTune
            key={templateId} // a different antenna gets a fresh panel
            template={template}
            params={params}
            frequencyMHz={frequencyMHz}
            alsoAt={built.alsoAt}
            sweepFrom={sweepFrom}
            sweepTo={sweepTo}
            units={units}
            blocked={blocked}
            basis={JSON.stringify({ frequencyMHz, groundId, soil, conductorId, measuredVf, segments, sweepFrom, sweepTo })}
            buildWith={p => buildWith(p).model}
            onResult={p => change({ params: p })}
          />
          {warnings.map(n => <p key={n.text} className={`rounded-md p-3 text-sm ${CHECK_STYLES.warn}`}>{n.text}</p>)}

          <div>
            <Fold title="Ground" now={getGround(groundId).name}>
              <Select label="What is under it" value={groundId} options={GROUND_CHOICES} onChange={id => change({ groundId: id })} />
              {ground === 'real' && groundId !== 'custom' && <p className="text-sm text-mute">Dielectric constant {soil.dielectric}, conductivity {soil.conductivity} S/m.</p>}
              {groundId === 'custom' && (
                <div className="grid grid-cols-2 gap-3">
                  <NumberField label="Dielectric const." value={soil.dielectric} min={SOIL_LIMITS.dielectric[0]} max={SOIL_LIMITS.dielectric[1]} onChange={dielectric => change({ soil: { ...soil, dielectric } })} />
                  <NumberField label="Conductivity (S/m)" value={soil.conductivity} min={SOIL_LIMITS.conductivity[0]} max={SOIL_LIMITS.conductivity[1]} step={0.001} onChange={conductivity => change({ soil: { ...soil, conductivity } })} />
                </div>
              )}
            </Fold>
            {fineParams.length > 0 && (
              <Fold title="Fine adjustments" now={adjusted === 0 ? 'None' : `${adjusted} made`}>{fineParams.map(control)}</Fold>
            )}
            <Fold title="Modeling details" now={details || 'Standard'}>
              {conductor.insulation && (
                <>
                  <NumberField label="Velocity factor" value={velocityFactor} min={0.8} max={1} step={0.005} onChange={v => change({ measuredVf: v })} />
                  <p className="text-sm text-mute">
                    {measuredVf === undefined ? 'Calculated from the insulation. Type over it if you have measured yours.' : 'Using your figure. '}
                    {measuredVf !== undefined && <button className="link" onClick={() => change({ measuredVf: undefined })}>Go back to the calculated one</button>}
                  </p>
                </>
              )}
              <NumberField label="Segments per half wavelength" value={segments} min={9} max={61} step={2} whole onChange={v => change({ segments: v })} />
              <p className="text-sm text-mute">NEC-2 cuts each wire into short segments. More is slower, and rarely more accurate.</p>
            </Fold>
          </div>

          <section aria-label="Dimensions" className="space-y-1.5">
            <h2 className="heading">Dimensions</h2>
            {built.facts.map(f => <Row key={f.label} label={f.label}>{f.text ?? formatCut(units, f.meters ?? 0)}</Row>)}
            <Row label="One wavelength">{formatLength(units, wavelengthMeters(frequencyMHz))}</Row>
          </section>
          <button className="btn w-full" onClick={() => pickTemplate(templateId)}>Reset this antenna</button>
        </section>

        {/* ---------- Middle: the answers, and the 3D view ---------- */}
        <main className="order-1 flex min-w-0 flex-col lg:order-2 lg:flex-1">
          <dl ref={figuresBox} aria-live="polite" aria-label="Results" className={`grid shrink-0 grid-cols-2 gap-x-5 gap-y-2 border-b border-line bg-panel px-4 py-3 sm:grid-cols-3 xl:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.35fr)] xl:px-6 xl:py-4 ${solving ? 'opacity-60' : ''}`}>
            <Figure name="SWR" value={ratio ? (ratio > 99 ? 'Over 99' : ratio.toFixed(2)) : '—'} unit="to 1" note={ratio ? `${rateSwr(ratio)}${matchedBy ? ' with the match' : ' on 50 Ω coax'}` : undefined} tip={TIPS.swr} />
            <Figure name="Peak gain" value={peak ? peak.gain.toFixed(1) : '—'} unit="dBi" note={result && model.resistors.length > 0 ? `${result.resistorPct.toFixed(0)}% heats the ${resistorName}` : ground === 'real' ? `Over ${getGround(groundId).name.toLowerCase()}` : getGround(groundId).name} tip={TIPS.gain} />
            <Figure name={ground === 'free' ? 'Peak elevation' : 'Takeoff angle'} value={peak ? `${peak.elevation}°` : '—'} note={peak && ground !== 'free' ? rateTakeoff(peak.elevation) : undefined} tip={TIPS.takeoff} />
            <Figure name="Front-to-back" value={back === null ? '—' : back.toFixed(1)} unit="dB" note={back === null ? undefined : rateBack(back)} tip={TIPS.back} />
            <Figure name="Feedpoint" value={result ? shortImpedance(result.impedance) : '—'} unit="Ω" note={matchedBy && lineZ ? `${shortImpedance(lineZ)} Ω after the ${matchedBy}` : solving ? 'Solving…' : undefined} tip={TIPS.feedpoint} />
          </dl>
          <div className="relative h-[55vh] min-h-72 lg:h-auto lg:min-h-0 lg:flex-1">
            {picture === 'plain' ? <FlatView {...pictureProps} /> : (
              <ErrorBoundary name="The 3D view" explain={(message, retry) => (/webgl/i.test(message) ? <><div className="absolute inset-x-0 bottom-0 top-10"><FlatView {...pictureProps} /></div><No3D onRetry={retry} onKeepPlain={() => pickPicture('plain')} /></> : null)}>
                <Suspense fallback={<p className="p-5 text-mute">Loading the 3D view…</p>}>
                  <div className="absolute inset-0"><Viewer3D {...pictureProps} /></div>
                </Suspense>
              </ErrorBoundary>
            )}
            <button className="btn absolute bottom-3 right-3" onClick={() => setFitCount(fitCount + 1)}>Reset view</button>
          </div>
        </main>

        {/* ---------- Right: results in detail, and the calculators ---------- */}
        <section aria-label="Details" className="order-3 flex shrink-0 flex-col border-t border-line bg-panel lg:w-76 lg:border-l lg:border-t-0 xl:w-85">
          <Tabs tabs={{ pattern: 'Pattern', swr: 'SWR', wires: 'Wires', checks: 'Checks', tools: 'Tools' }} active={tab} onPick={setTab} />
          <div className="flex-1 space-y-4 overflow-y-auto p-4 xl:p-5">
            {tab === 'pattern' && !result && <p className="text-mute">{problem ? 'Fix the problem above to see the pattern.' : 'Solving…'}</p>}

            {tab === 'pattern' && result && peak && (
              <div className={`space-y-4 ${solving ? 'opacity-60' : ''}`}>
                <section className="panel">
                  <h2 className="heading">
                    <Tip
                      text={(
                        <>
                          <p>Your signal as a bird would see it, looking straight down. The farther the curve reaches, the stronger the signal goes that way.</p>
                          <p>{aimAdvice(model, result.pattern, peak)}</p>
                        </>
                      )}
                    >
                      From above
                    </Tip>
                  </h2>
                  <div className="my-1 flex items-center gap-2 text-mute">
                    <label htmlFor="cut-elevation" className="w-16 shrink-0">Elevation</label>
                    <input id="cut-elevation" type="range" min={0} max={90} step={ground === 'free' ? 2 : 1} value={azimuthElevation} onChange={e => setAzimuthCut(Number(e.target.value))} className="min-w-0 flex-1" />
                    <NumberBox label="Elevation, typed" value={azimuthElevation} min={0} max={90} digits={0} unit="°" snap={ground === 'free' ? 2 : 1} onChange={setAzimuthCut} />
                  </div>
                  <PolarPlot pattern={result.pattern} peakGain={peak.gain} kind="azimuth" slice={azimuthElevation} overGround={ground !== 'free'} />
                  {/* NEC counts angles the opposite way from a compass, so say so where it matters. */}
                  <p className="mt-1 text-sm text-mute">These aren't compass headings. NEC counts angles counterclockwise from forward, so 90° is to the left.</p>
                </section>
                <section className="panel">
                  <h2 className="heading"><Tip text={TIPS.side}>From the side</Tip></h2>
                  <div className="my-1 flex items-center gap-2 text-mute">
                    <label htmlFor="cut-azimuth" className="w-16 shrink-0">Azimuth</label>
                    <input id="cut-azimuth" type="range" min={0} max={360 - result.pattern.phiStep} step={result.pattern.phiStep} value={elevationPhi} onChange={e => setElevationCut(Number(e.target.value))} className="min-w-0 flex-1" />
                    {/* The pattern is solved every few degrees, so a typed heading snaps to the nearest one. 360 is the same as 0. */}
                    <NumberBox label="Azimuth, typed" value={elevationPhi} min={0} max={360} digits={0} unit="°" snap={result.pattern.phiStep} onChange={n => setElevationCut(n % 360)} />
                  </div>
                  <PolarPlot pattern={result.pattern} peakGain={peak.gain} kind="elevation" slice={elevationPhi} overGround={ground !== 'free'} />
                </section>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-mute">
                    The outer ring is {peak.gain.toFixed(1)} dBi. These two cuts cross at {gainAt(result.pattern, azimuthElevation, elevationPhi) < -99 ? 'a null' : `${gainAt(result.pattern, azimuthElevation, elevationPhi).toFixed(1)} dBi`}.
                  </p>
                  {(azimuthCut !== null || elevationCut !== null) && (
                    <button className="btn shrink-0" onClick={() => { setAzimuthCut(null); setElevationCut(null); }}>Go to peak</button>
                  )}
                </div>
                <section className="panel space-y-2">
                  <h2 className="heading">SWR from {sweepFrom} to {sweepTo} MHz</h2>
                  {sweepPoints && <SwrChart points={sweepPoints} toLine={toLine} markerMHz={frequencyMHz} />}
                  {sweepButton}
                  {!sweepPoints && !sweepButton && <p className="text-mute">{sweepError ?? 'Solving each frequency…'}</p>}
                </section>
              </div>
            )}

            {tab === 'swr' && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <NumberField label="Start, MHz" value={sweepFrom} min={1} max={500} step={0.05} onChange={v => change({ sweepFrom: v })} />
                  <NumberField label="Stop, MHz" value={sweepTo} min={1} max={500} step={0.05} onChange={v => change({ sweepTo: v })} />
                  <NumberField label="Steps" value={sweepSteps} min={3} max={101} step={2} whole onChange={v => change({ sweepSteps: v })} />
                </div>
                {sweepError && <p role="alert" className={`rounded-md p-3 ${CHECK_STYLES.error}`}>{sweepError}</p>}
                {sweepPoints && <SweepCharts points={sweepPoints} toLine={toLine} matchedBy={matchedBy} markerMHz={frequencyMHz} measured={measured ? atTheAntenna(measured) : []} />}
                {sweepButton}
                {!sweepPoints && !sweepButton && !sweepError && <p className="text-mute">Solving each frequency…</p>}
                <Measurement
                  measured={measured}
                  units={units}
                  error={measuredError}
                  onChange={(m, message) => { setMeasured(m); setMeasuredError(message ?? null); }}
                  onMatchSweep={(from, to) => {
                    // Stay inside what the sweep boxes allow.
                    const [low, high] = [Math.max(1, Number(from.toFixed(4))), Math.min(500, Number(to.toFixed(4)))];
                    change({ sweepFrom: low, sweepTo: high });
                    setSweepWanted({ model, range: `${low} ${high} ${sweepSteps}` });
                  }}
                />
                <BandTable retuned={!!matching.loop} model={model} toLine={toLine} blocked={blocked} />
              </>
            )}

            {tab === 'wires' && (
              <>
                <section className="panel space-y-1.5">
                  <h2 className="heading">Cut list</h2>
                  {model.wires.map(w => <Row key={w.tag} label={w.label}>{formatCut(units, wireLength(w))}</Row>)}
                  <div className="border-t border-line pt-1.5"><Row label="Total of all wires">{formatLength(units, model.wires.reduce((sum, w) => sum + wireLength(w), 0), 1)}</Row></div>
                </section>
                <section className="panel space-y-3">
                  <h2 className="heading">Where each wire runs</h2>
                  <p className="text-sm text-mute">X is forward, Y is sideways, Z is up. Values are in {units === 'imperial' ? 'feet' : 'meters'}.</p>
                  {model.wires.map(w => {
                    const at = (n: number) => metersTo(units, n).toFixed(2);
                    return (
                      <div key={w.tag} className="text-sm">
                        <div className="flex justify-between gap-2"><span className="font-medium">{w.tag}. {w.label}</span><span className="text-mute">{w.segments} {w.segments === 1 ? 'segment' : 'segments'}</span></div>
                        <p className="text-mute">({at(w.x1)}, {at(w.y1)}, {at(w.z1)}) to ({at(w.x2)}, {at(w.y2)}, {at(w.z2)})</p>
                      </div>
                    );
                  })}
                </section>
              </>
            )}

            {tab === 'checks' && (
              <>
                <p className="text-sm text-mute">These catch models that NEC-2 cannot solve accurately.</p>
                {[...checks, ...built.notes, ...(balance ? [balance] : [])].map(c => (
                  <p key={c.text} className={`rounded-md p-3 text-sm ${CHECK_STYLES[c.level]}`}>{c.text}</p>
                ))}
                {result && (
                  <section className="space-y-1.5 border-t border-line pt-4">
                    <h2 className="heading">Where the power goes</h2>
                    <Row label="Heat in the wire or pipe">{(100 - result.efficiencyPct - result.resistorPct).toFixed(1)}%</Row>
                    {model.resistors.length > 0 && <Row label={`Heat in the ${resistorName}`}>{result.resistorPct.toFixed(1)}%</Row>}
                    {ground === 'real' && <Row label="Lost in the ground">{Math.max(0, result.efficiencyPct - result.radiatedPct).toFixed(1)}%</Row>}
                    <Row label="Radiated">{(ground === 'real' ? result.radiatedPct : result.efficiencyPct).toFixed(1)}%</Row>
                  </section>
                )}
                <p className="text-sm text-mute">Passing these checks means the math is sound, not that the real antenna will match it exactly. Nearby trees, buildings and wires aren't in the model, so expect to trim.</p>
                <p className="text-sm text-mute">
                  {ground === 'real'
                    ? 'To run the average gain test, switch the ground to free space or perfect.'
                    : 'The average gain test compares power in with power out. It only works without lossy soil.'}
                </p>
              </>
            )}

            {tab === 'tools' && (
              <div>
                <p className="mb-3 text-sm text-mute">All of these work at {frequencyMHz} MHz.</p>
                <Fold title="Tuner settings" group="tools" startOpen><TunerCalculator frequencyMHz={frequencyMHz} feedZ={result?.impedance ?? null} /></Fold>
                <Fold title="Quarter-wave match" group="tools"><MatchCalculator frequencyMHz={frequencyMHz} antennaZ={lineZ} units={units} /></Fold>
                <Fold title="Coax loss" group="tools"><CoaxCalculator frequencyMHz={frequencyMHz} antennaZ={lineZ} units={units} /></Fold>
                <Fold title="Ferrite choke" group="tools"><ChokeCalculator frequencyMHz={frequencyMHz} units={units} /></Fold>
              </div>
            )}
          </div>
        </section>
      </div>
      <About />
    </div>
  );
}
