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

import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { AntennaModel, Check, Impedance, PointResult, SweepPoint } from './types';
import { checkModel, checkPowerBalance, describeMatching, designMatching, findPeak, frontToBack, gainAt, lineSide, swr, wireLength } from './model/analysis';
import { BANDS } from './model/bands';
import { buildDesign } from './model/buildModel';
import { catalogVelocityFactor, conductorName, CONDUCTORS, getConductor } from './model/conductors';
import { designToText, FIRST_DESIGN, textToDesign, type DesignState } from './model/designLink';
import { pointDeck } from './model/necDeck';
import { reportHtml } from './model/report';
import { describeGround, getGround, GROUND_CHOICES, SOIL_LIMITS } from './model/soil';
import { getTemplate, startingParams, TEMPLATES, type ParamValues } from './model/templates';
import { atTheAntenna, type Measured } from './model/touchstone';
import { formatCut, formatImpedance, formatLength, metersTo, rememberUnits, startingUnits, wavelengthMeters, type Units } from './model/units';
import { cancelSweep, solvePoint, solveSweep } from './solver/solverClient';
import { About } from './components/About';
import { AutoTune } from './components/AutoTune';
import { BandTable } from './components/BandTable';
import { ChokeCalculator, CoaxCalculator, MatchCalculator, Row, Select, TunerCalculator } from './components/Calculators';
import { Designs } from './components/Designs';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Measurement } from './components/Measurement';
import { NumberField } from './components/NumberField';
import { ParamControl } from './components/ParamControl';
import { PolarPlot } from './components/PolarPlot';
import { SweepCharts } from './components/SweepCharts';

// The 3D library is the biggest part of the program. "lazy" downloads it separately,
// so the rest of the screen appears right away.
const Viewer3D = lazy(() => import('./components/Viewer3D').then(m => ({ default: m.Viewer3D })));

const UNIT_CHOICES = [
  { id: 'imperial', name: 'Imperial (ft, in)' },
  { id: 'metric', name: 'Metric (m, mm)' },
];

type LeftTab = 'build' | 'wires' | 'checks';
type RightTab = 'patterns' | 'sweep' | 'match' | 'coax' | 'choke';

/** A row of tab buttons. <T extends string> lets it work with either set of tab names. */
function Tabs<T extends string>({ tabs, active, onPick }: { tabs: Record<T, string>; active: T; onPick: (tab: T) => void }) {
  return (
    <div role="tablist" className="flex shrink-0 border-b border-gray-800 font-medium">
      {(Object.keys(tabs) as T[]).map(tab => (
        <button
          key={tab}
          role="tab"
          aria-selected={tab === active}
          onClick={() => onPick(tab)}
          className={`flex-1 border-b-2 py-2 ${tab === active ? 'border-sky-400 text-sky-400' : 'border-transparent text-gray-400 hover:text-gray-200'}`}
        >
          {tabs[tab]}
        </button>
      ))}
    </div>
  );
}

const CHECK_STYLES: Record<Check['level'], string> = {
  error: 'border-rose-500/50 bg-rose-500/10 text-rose-200',
  warn: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
};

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
  const [leftTab, setLeftTab] = useState<LeftTab>('build');
  const [rightTab, setRightTab] = useState<RightTab>('patterns');
  const [showPattern, setShowPattern] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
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
  const [sweep, setSweep] = useState<{ model: AntennaModel; points: SweepPoint[] } | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [sweepError, setSweepError] = useState<string | null>(null);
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

  // If the antenna changes during a sweep, the sweep is for the wrong antenna. Stop it.
  // The function returned here runs just before the model changes.
  useEffect(() => () => {
    cancelSweep();
    setSweeping(false);
  }, [model]);

  // ----- Step 4: work out what to show -----
  const isCurrent = solved?.model === model;
  const failure = failed?.model === model ? failed.message : null;
  const problem = blocked ?? failure;
  const result = problem ? null : (solved?.result ?? null); // keeps the last answer while the next is solved
  const solving = !problem && !isCurrent;
  const peak = useMemo(() => (result ? findPeak(result.pattern) : null), [result]);
  // The coax side of the feedpoint, after any transformer or coil. The parts are chosen
  // at the design frequency and then stay the same when other frequencies are checked.
  const matching = designMatching(result?.impedance ?? { R: 50, X: 0 }, frequencyMHz, template.match?.(params) ?? { transformer: 1 });
  const matchedBy = describeMatching(matching);
  const toLine = (z: Impedance, mhz: number) => lineSide(z, mhz, matching);
  const lineZ = result ? toLine(result.impedance, frequencyMHz) : null;
  const balance = isCurrent && solved ? checkPowerBalance(model, solved.result) : null;
  // Plots follow the strongest direction until you move their sliders.
  const azimuthElevation = azimuthCut ?? Math.max(0, peak?.elevation ?? 0);
  const elevationPhi = elevationCut ?? peak?.phi ?? 0;
  const band = BANDS.find(b => b.mhz === frequencyMHz)?.id ?? '';
  const sweepPoints = sweep?.model === model ? sweep.points : null; // an old sweep is not shown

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

  const runSweep = async (from = sweepFrom, to = sweepTo) => {
    setRightTab('sweep');
    setSweepError(null);
    if (blocked) return setSweepError(blocked);
    if (to <= from) return setSweepError('The stop frequency must be higher than the start.');
    setSweeping(true);
    try {
      setSweep({ model, points: await solveSweep(model, from, to, sweepSteps) });
    } catch (error) {
      setSweepError(error instanceof Error ? error.message : String(error));
    } finally {
      setSweeping(false); // runs whether it worked or not
    }
  };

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
  return (
    <div className="flex min-h-screen flex-col bg-gray-950 text-xs lg:h-screen lg:overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-gray-800 bg-gray-900 px-3 py-2">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <div className="mr-2 self-center">
            <h1 className="text-base font-semibold text-gray-100">Antenna Bench</h1>
            <p className="text-gray-400">NEC-2, in your browser</p>
          </div>
          <div className="w-28"><NumberField label="Frequency (MHz)" value={frequencyMHz} min={1} max={500} step={0.05} onChange={typeFrequency} /></div>
          <div className="w-24"><Select label="Band" value={band} options={band ? BANDS : [{ id: '', name: 'Custom' }, ...BANDS]} onChange={pickBand} /></div>
          <div className="w-40"><Select label="Ground" value={groundId} options={GROUND_CHOICES} onChange={id => change({ groundId: id })} /></div>
          {groundId === 'custom' && (
            <>
              <div className="w-28"><NumberField label="Dielectric const." value={soil.dielectric} min={SOIL_LIMITS.dielectric[0]} max={SOIL_LIMITS.dielectric[1]} onChange={dielectric => change({ soil: { ...soil, dielectric } })} /></div>
              <div className="w-32"><NumberField label="Conductivity (S/m)" value={soil.conductivity} min={SOIL_LIMITS.conductivity[0]} max={SOIL_LIMITS.conductivity[1]} step={0.001} onChange={conductivity => change({ soil: { ...soil, conductivity } })} /></div>
            </>
          )}
          <div className="w-36"><Select label="Units" value={units} options={UNIT_CHOICES} onChange={pickUnits} /></div>
        </div>
        <div className="flex gap-1.5">
          <button className="btn btn-primary" onClick={() => runSweep()} disabled={sweeping}>{sweeping ? 'Sweeping…' : 'Run sweep'}</button>
          <Designs design={design} onOpen={openDesign} />
          <button className="btn" onClick={exportNec}>Export .NEC</button>
          <button className="btn" onClick={printReport} disabled={!result || solving}>Print report</button>
        </div>
      </header>

      {problem && <div role="alert" className="border-b border-rose-700 bg-rose-950 px-3 py-1.5 text-rose-200">{problem}</div>}

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        {/* ---------- Left side: the antenna ---------- */}
        <aside className="order-2 flex shrink-0 flex-col border-gray-800 bg-gray-900 lg:order-1 lg:w-72 lg:border-r xl:w-80">
          <Tabs tabs={{ build: 'Build', wires: `Wires (${model.wires.length})`, checks: 'Checks' }} active={leftTab} onPick={setLeftTab} />
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {leftTab === 'build' && (
              <>
                <Select label="Antenna" value={templateId} options={TEMPLATES} onChange={pickTemplate} />
                <p className="text-gray-400">{template.description}</p>
                <div className="panel space-y-2.5">
                  {template.params.filter(p => p.showIf?.(params) ?? true).map(p => (
                    <ParamControl key={`${templateId} ${p.key}`} param={p} value={params[p.key]} units={units} onChange={v => change({ params: { ...params, [p.key]: v } })} />
                  ))}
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
                  buildWith={p => buildWith(p).model}
                  onResult={p => change({ params: p })}
                />
                {built.notes.filter(n => n.level === 'warn').map(n => (
                  <p key={n.text} className={`rounded border p-2 ${CHECK_STYLES.warn}`}>{n.text}</p>
                ))}
                <div className="panel space-y-2.5">
                  <Select label="Element type" value={conductorId} options={CONDUCTORS.map(c => ({ ...c, name: conductorName(c, units) }))} onChange={id => change({ conductorId: id, measuredVf: undefined })} />
                  <p className="text-gray-400">{conductor.group}</p>
                  <div className="grid grid-cols-2 items-end gap-2">
                    {conductor.insulation
                      ? <NumberField label="Velocity factor" value={measuredVf ?? Number(catalogVelocityFactor(conductor, frequencyMHz).toFixed(3))} min={0.8} max={1} step={0.005} onChange={v => change({ measuredVf: v })} />
                      : <Row label="Velocity factor">1.000</Row>}
                    <NumberField label="Segments per ½ λ" value={segments} min={9} max={61} step={2} whole onChange={v => change({ segments: v })} />
                  </div>
                  {conductor.insulation && (
                    <p className="text-gray-400">
                      {measuredVf === undefined ? 'Calculated from the insulation. Type over it if you have measured yours.' : 'Using your figure. '}
                      {measuredVf !== undefined && <button className="text-sky-300 underline" onClick={() => change({ measuredVf: undefined })}>Go back to the calculated one</button>}
                    </p>
                  )}
                  {conductor.note && <p className="text-gray-400">{conductor.note}</p>}
                </div>
                <button className="btn w-full" onClick={() => pickTemplate(templateId)}>Reset this antenna</button>

                <section className={`panel space-y-1 ${solving ? 'opacity-60' : ''}`} aria-live="polite">
                  <h2 className="mb-1 font-semibold text-gray-200">At {frequencyMHz} MHz {solving && '(solving…)'}</h2>
                  <Row label="Feedpoint impedance">{result ? formatImpedance(result.impedance) : '—'}</Row>
                  {matchedBy && <Row label={`After ${matchedBy}`}>{lineZ ? formatImpedance(lineZ) : '—'}</Row>}
                  <Row label="SWR (50 Ω)">{lineZ ? `${swr(lineZ).toFixed(2)}:1` : '—'}</Row>
                  <Row label="Peak gain">{peak ? `${peak.gain.toFixed(1)} dBi` : '—'}</Row>
                  <Row label={ground === 'free' ? 'Peak elevation' : 'Takeoff angle'}>{peak ? `${peak.elevation}°` : '—'}</Row>
                  <Row label="Front-to-back">{result && peak ? `${frontToBack(result.pattern, peak).toFixed(1)} dB` : '—'}</Row>
                  {model.resistors.length > 0 && (
                    <Row label="Heat in the resistor">{result ? `${result.resistorPct.toFixed(0)} W per 100 W` : '—'}</Row>
                  )}
                </section>
                {built.facts.length > 0 && (
                  <section className="panel space-y-1">
                    <h2 className="mb-1 font-semibold text-gray-200">Dimensions</h2>
                    {built.facts.map(f => <Row key={f.label} label={f.label}>{f.text ?? formatCut(units, f.meters ?? 0)}</Row>)}
                  </section>
                )}
              </>
            )}

            {leftTab === 'wires' && (
              <>
                <p className="text-gray-400">X is forward, Y is sideways, Z is up. Values are in {units === 'imperial' ? 'feet' : 'meters'}.</p>
                <div className="panel"><Row label="Total of all wires">{formatLength(units, model.wires.reduce((sum, w) => sum + wireLength(w), 0), 1)}</Row></div>
                {model.wires.map(w => {
                  const at = (n: number) => metersTo(units, n).toFixed(2);
                  return (
                    <div key={w.tag} className="panel space-y-1">
                      <div className="flex justify-between font-medium text-gray-200">
                        <span>{w.tag}. {w.label}</span>
                        <span className="mono text-sky-400">{formatCut(units, wireLength(w))}</span>
                      </div>
                      <p className="mono text-gray-400">({at(w.x1)}, {at(w.y1)}, {at(w.z1)}) → ({at(w.x2)}, {at(w.y2)}, {at(w.z2)})</p>
                      <p className="text-gray-400">{w.segments} {w.segments === 1 ? 'segment' : 'segments'}</p>
                    </div>
                  );
                })}
              </>
            )}

            {leftTab === 'checks' && (
              <>
                <p className="text-gray-400">These catch models that NEC-2 cannot solve accurately.</p>
                {[...checks, ...built.notes, ...(balance ? [balance] : [])].map(c => (
                  <p key={c.text} className={`rounded border p-2 ${CHECK_STYLES[c.level]}`}>{c.text}</p>
                ))}
                {result && (
                  <section className="panel space-y-1">
                    <h2 className="mb-1 font-semibold text-gray-200">Where the power goes</h2>
                    <Row label="Heat in the wire or pipe">{(100 - result.efficiencyPct - result.resistorPct).toFixed(1)}%</Row>
                    {model.resistors.length > 0 && <Row label="Heat in the resistor">{result.resistorPct.toFixed(1)}%</Row>}
                    {ground === 'real' && <Row label="Lost in the ground">{Math.max(0, result.efficiencyPct - result.radiatedPct).toFixed(1)}%</Row>}
                    <Row label="Radiated">{(ground === 'real' ? result.radiatedPct : result.efficiencyPct).toFixed(1)}%</Row>
                  </section>
                )}
                {ground !== 'real' && <p className="text-gray-400">The average gain test compares power in with power out. It only works without lossy soil.</p>}
                {ground === 'real' && <p className="text-gray-400">To run the average gain test, switch the ground to free space or perfect.</p>}
              </>
            )}
          </div>
        </aside>

        {/* ---------- Middle: the 3D view ---------- */}
        <main className="relative order-1 h-[60vh] min-w-0 lg:order-2 lg:h-auto lg:flex-1">
          <ErrorBoundary name="The 3D view">
            <Suspense fallback={<p className="p-4 text-gray-400">Loading the 3D view…</p>}>
              <div className="absolute inset-0">
                <Viewer3D
                  model={model}
                  pattern={result?.pattern ?? null}
                  showPattern={showPattern}
                  showGrid={showGrid}
                  units={units}
                  fitKey={`${templateId} ${frequencyMHz} ${ground} ${fitCount}`}
                />
              </div>
            </Suspense>
          </ErrorBoundary>
          <div className="absolute left-3 top-3 flex items-center gap-3 rounded border border-gray-700 bg-gray-900/90 px-2 py-1.5">
            <button className="px-1 text-sky-300 hover:text-sky-200" onClick={() => setFitCount(fitCount + 1)}>Fit</button>
            <label className="flex cursor-pointer items-center gap-1.5 text-gray-300">
              <input type="checkbox" checked={showPattern} onChange={e => setShowPattern(e.target.checked)} /> Pattern
            </label>
            {ground !== 'free' && (
              <label className="flex cursor-pointer items-center gap-1.5 text-gray-300">
                <input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} /> Ground grid
              </label>
            )}
          </div>
          <p className="pointer-events-none absolute bottom-3 left-3 right-3 text-gray-400">
            Drag to turn, scroll to zoom. <span className="text-sky-400">Blue</span> wires are driven, <span className="text-slate-300">gray</span> are not,
            and the <span className="text-amber-400">amber</span> dot is the feedpoint{model.resistors.length > 0 && <> and the <span className="text-rose-400">red</span> dot the resistor</>}. λ = {formatLength(units, wavelengthMeters(frequencyMHz))}
          </p>
        </main>

        {/* ---------- Right side: results and calculators ---------- */}
        <aside className="order-3 flex shrink-0 flex-col border-gray-800 bg-gray-900 lg:w-80 lg:border-l xl:w-96">
          <Tabs
            tabs={{ patterns: 'Patterns', sweep: 'Sweep', match: 'Match', coax: 'Coax', choke: 'Choke' }}
            active={rightTab}
            onPick={setRightTab}
          />
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {rightTab === 'patterns' && !result && <p className="text-gray-400">{problem ? 'Fix the problem above to see the patterns.' : 'Solving…'}</p>}

            {rightTab === 'patterns' && result && peak && (
              <div className={`space-y-3 ${solving ? 'opacity-60' : ''}`}>
                <section className="panel">
                  <div className="flex justify-between gap-2">
                    <h2 className="font-semibold text-gray-200">Azimuth, seen from above</h2>
                    <span className="text-gray-400">outer ring {peak.gain.toFixed(1)} dBi</span>
                  </div>
                  <label className="my-1.5 flex items-center gap-2 text-gray-400">
                    <span className="shrink-0">Elevation</span>
                    <input type="range" min={0} max={90} step={ground === 'free' ? 2 : 1} value={azimuthElevation} onChange={e => setAzimuthCut(Number(e.target.value))} className="min-w-0 flex-1" />
                    <span className="mono w-8 text-right text-gray-200">{azimuthElevation}°</span>
                  </label>
                  <PolarPlot pattern={result.pattern} peakGain={peak.gain} kind="azimuth" slice={azimuthElevation} overGround={ground !== 'free'} />
                </section>
                <section className="panel">
                  <div className="flex justify-between gap-2">
                    <h2 className="font-semibold text-gray-200">Elevation, seen from the side</h2>
                    <span className="text-gray-400">outer ring {peak.gain.toFixed(1)} dBi</span>
                  </div>
                  <label className="my-1.5 flex items-center gap-2 text-gray-400">
                    <span className="shrink-0">Azimuth</span>
                    <input type="range" min={0} max={360 - result.pattern.phiStep} step={result.pattern.phiStep} value={elevationPhi} onChange={e => setElevationCut(Number(e.target.value))} className="min-w-0 flex-1" />
                    <span className="mono w-8 text-right text-gray-200">{elevationPhi}°</span>
                  </label>
                  <PolarPlot pattern={result.pattern} peakGain={peak.gain} kind="elevation" slice={elevationPhi} overGround={ground !== 'free'} />
                </section>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-gray-400">
                    These cuts cross at {gainAt(result.pattern, azimuthElevation, elevationPhi) < -99 ? 'a null' : `${gainAt(result.pattern, azimuthElevation, elevationPhi).toFixed(1)} dBi`}.
                  </p>
                  {(azimuthCut !== null || elevationCut !== null) && (
                    <button className="btn shrink-0" onClick={() => { setAzimuthCut(null); setElevationCut(null); }}>Go to peak</button>
                  )}
                </div>
              </div>
            )}

            {rightTab === 'sweep' && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <NumberField label="Start (MHz)" value={sweepFrom} min={1} max={500} step={0.05} onChange={v => change({ sweepFrom: v })} />
                  <NumberField label="Stop (MHz)" value={sweepTo} min={1} max={500} step={0.05} onChange={v => change({ sweepTo: v })} />
                  <NumberField label="Steps" value={sweepSteps} min={3} max={101} step={2} whole onChange={v => change({ sweepSteps: v })} />
                </div>
                {sweepError && <p role="alert" className={`rounded border p-2 ${CHECK_STYLES.error}`}>{sweepError}</p>}
                {sweepPoints ? (
                  <SweepCharts points={sweepPoints} toLine={toLine} matchedBy={matchedBy} markerMHz={frequencyMHz} measured={measured ? atTheAntenna(measured) : []} />
                ) : (
                  <div className="panel space-y-2 text-gray-400">
                    <p>{sweeping ? 'Solving each frequency…' : 'A sweep keeps the antenna fixed and solves it at many frequencies, to show its bandwidth.'}</p>
                    {!sweeping && <button className="btn btn-primary w-full" onClick={() => runSweep()}>Run sweep</button>}
                  </div>
                )}
                <Measurement
                  measured={measured}
                  units={units}
                  error={measuredError}
                  onChange={(m, problem) => { setMeasured(m); setMeasuredError(problem ?? null); }}
                  onMatchSweep={(from, to) => {
                    // Stay inside what the sweep boxes allow.
                    const [low, high] = [Math.max(1, Number(from.toFixed(4))), Math.min(500, Number(to.toFixed(4)))];
                    change({ sweepFrom: low, sweepTo: high });
                    runSweep(low, high);
                  }}
                />
                <BandTable model={model} toLine={toLine} blocked={blocked} />
              </>
            )}

            {rightTab === 'match' && (
              <>
                <TunerCalculator frequencyMHz={frequencyMHz} feedZ={result?.impedance ?? null} />
                <MatchCalculator frequencyMHz={frequencyMHz} antennaZ={lineZ} units={units} />
              </>
            )}
            {rightTab === 'coax' && <CoaxCalculator frequencyMHz={frequencyMHz} antennaZ={lineZ} units={units} />}
            {rightTab === 'choke' && <ChokeCalculator frequencyMHz={frequencyMHz} units={units} />}
          </div>
        </aside>
      </div>
      <About />
    </div>
  );
}
