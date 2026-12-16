// Calculators.tsx - the Match, Coax and Choke tabs.
// The math lives in src/model. These components only collect inputs and show results.

import { useState, type ReactNode } from 'react';
import type { Impedance } from '../types';
import { designLNetworks, partValue, swr } from '../model/analysis';
import { analyzeLine, COAX_TYPES } from '../model/coax';
import { chokeImpedance, coreName, FERRITE_CORES, FERRITE_MIXES, turnsFor } from '../model/ferrite';
import { formatCut, formatImpedance, lengthUnit, metersTo, toMeters, wavelengthMeters, type Units } from '../model/units';
import { NumberField } from './NumberField';

/** One line of results: a name on the left and a value on the right. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-gray-400">{label}</span>
      <span className="mono text-right text-gray-100">{children}</span>
    </div>
  );
}

interface Option {
  id: string;
  name: string;
  group?: string; // options that share a group are listed under its heading
}

/** A labeled drop-down list. */
export function Select({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (id: string) => void }) {
  // A Set keeps only one of each, so this lists every heading once, in order.
  const groups = [...new Set(options.map(o => o.group ?? ''))];
  const list = (group: string) => options.filter(o => (o.group ?? '') === group).map(o => <option key={o.id} value={o.id}>{o.name}</option>);
  return (
    <label className="block text-gray-400">
      <span className="mb-1 block">{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)} className="field">
        {groups.map(group => (group ? <optgroup key={group} label={group}>{list(group)}</optgroup> : list(group)))}
      </select>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Match: a quarter-wave section of coax used as a transformer
// ---------------------------------------------------------------------------
export function MatchCalculator({ frequencyMHz, antennaZ, units }: { frequencyMHz: number; antennaZ: Impedance | null; units: Units }) {
  const [z0, setZ0] = useState(50);
  const [load, setLoad] = useState(110);
  const [vf, setVf] = useState(0.66);

  const quarter = wavelengthMeters(frequencyMHz) / 4;
  const ideal = Math.sqrt(z0 * load);

  return (
    <div className="panel space-y-2.5">
      <h3 className="font-semibold text-gray-200">Quarter-wave matching section</h3>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Feedline Z₀ (Ω)" value={z0} min={1} max={1000} onChange={setZ0} />
        <NumberField label="Antenna R (Ω)" value={load} min={1} max={10000} onChange={setLoad} />
        <NumberField label="Velocity factor" value={vf} min={0.1} max={1} step={0.01} onChange={setVf} />
        <Select
          label="Set VF from cable"
          value=""
          options={[{ id: '', name: 'Choose…' }, ...COAX_TYPES]}
          onChange={id => setVf(COAX_TYPES.find(c => c.id === id)?.vf ?? vf)}
        />
      </div>
      {antennaZ && (
        <button className="btn w-full" onClick={() => setLoad(Math.max(1, Number(antennaZ.R.toFixed(1))))}>
          Use this antenna: R = {antennaZ.R.toFixed(1)} Ω
        </button>
      )}
      <div className="space-y-1 border-t border-gray-800 pt-2">
        <Row label="Section impedance √(Z₀·R)">{ideal.toFixed(1)} Ω</Row>
        <Row label="¼ λ in free space">{formatCut(units, quarter)}</Row>
        <Row label="¼ λ of this coax">{formatCut(units, quarter * vf)}</Row>
        <Row label="½ λ of this coax">{formatCut(units, quarter * 2 * vf)}</Row>
      </div>
      <p className="text-gray-400">This matches resistance only. Tune the antenna to resonance (X near 0) first.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tuner: an L-network, two parts that match any impedance to 50 ohms
// ---------------------------------------------------------------------------
export function TunerCalculator({ frequencyMHz, feedZ }: { frequencyMHz: number; feedZ: Impedance | null }) {
  const [followAntenna, setFollowAntenna] = useState(true);
  const [typedR, setTypedR] = useState(100);
  const [typedX, setTypedX] = useState(-50);
  const z = followAntenna && feedZ ? feedZ : { R: typedR, X: typedX };
  const networks = designLNetworks(z);

  return (
    <div className="panel space-y-2.5">
      <h3 className="font-semibold text-gray-200">L-network (what a tuner does)</h3>
      <label className="flex cursor-pointer items-center gap-2 text-gray-300">
        <input type="checkbox" checked={followAntenna} onChange={e => setFollowAntenna(e.target.checked)} />
        Use the feedpoint of the antenna on screen
      </label>
      {!followAntenna && (
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Antenna R (Ω)" value={typedR} min={0.1} max={20000} onChange={setTypedR} />
          <NumberField label="Antenna X (Ω)" value={typedX} min={-20000} max={20000} onChange={setTypedX} />
        </div>
      )}
      <Row label="Impedance to match">{formatImpedance(z)}</Row>
      {networks.map((n, i) => (
        <div key={i} className="space-y-1 border-t border-gray-800 pt-2">
          <Row label="In series">{partValue(n.seriesX, frequencyMHz)}</Row>
          <Row label={`To ground, at the ${n.shuntAcross}`}>{partValue(n.shuntX, frequencyMHz)}</Row>
        </div>
      ))}
      <p className="text-gray-400">
        Any one of these gives 1:1 at {frequencyMHz} MHz. They connect straight to the feedpoint, with no transformer. Parts are treated as perfect; real coils add loss, most of all when the mismatch is large.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Coax: loss and the impedance seen by the radio
// ---------------------------------------------------------------------------
export function CoaxCalculator({ frequencyMHz, antennaZ, units }: { frequencyMHz: number; antennaZ: Impedance | null; units: Units }) {
  const [coaxId, setCoaxId] = useState('rg8x');
  const [lengthFt, setLengthFt] = useState(50);
  const [followAntenna, setFollowAntenna] = useState(true);
  const [typedR, setTypedR] = useState(50);
  const [typedX, setTypedX] = useState(0);

  const coax = COAX_TYPES.find(c => c.id === coaxId) ?? COAX_TYPES[0];
  const load: Impedance = followAntenna && antennaZ ? antennaZ : { R: typedR, X: typedX };
  const line = analyzeLine(coax, lengthFt, frequencyMHz, load);
  const delivered = 100 * Math.pow(10, -line.totalLossDb / 10);

  return (
    <div className="panel space-y-2.5">
      <h3 className="font-semibold text-gray-200">Coax loss and SWR at {frequencyMHz} MHz</h3>
      <div className="grid grid-cols-2 gap-2">
        <Select label="Cable" value={coaxId} options={COAX_TYPES} onChange={setCoaxId} />
        <NumberField
          label={`Length (${lengthUnit(units)})`}
          value={Number(metersTo(units, lengthFt * 0.3048).toFixed(2))}
          min={0.1}
          max={units === 'imperial' ? 2000 : 600}
          onChange={v => setLengthFt(toMeters(units, v) / 0.3048)}
        />
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-gray-300">
        <input type="checkbox" checked={followAntenna} onChange={e => setFollowAntenna(e.target.checked)} />
        Use the impedance of the antenna on screen
      </label>
      {!followAntenna && (
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Load R (Ω)" value={typedR} min={0.1} max={20000} onChange={setTypedR} />
          <NumberField label="Load X (Ω)" value={typedX} min={-20000} max={20000} onChange={setTypedX} />
        </div>
      )}
      <div className="space-y-1 border-t border-gray-800 pt-2">
        <Row label="Load">{formatImpedance(load)}</Row>
        <Row label="SWR at the antenna">{swr(load, coax.z0).toFixed(2)}:1</Row>
        <Row label="SWR at the radio">{line.swrAtRadio.toFixed(2)}:1</Row>
        <Row label="Impedance at the radio">{formatImpedance(line.inputZ)}</Row>
        <Row label="Electrical length">{line.electricalWaves.toFixed(3)} λ ({((line.electricalWaves * 360) % 360).toFixed(0)}°)</Row>
        <Row label="Loss if perfectly matched">{line.matchedLossDb.toFixed(2)} dB</Row>
        <Row label="Total loss with this SWR">{line.totalLossDb.toFixed(2)} dB</Row>
        <Row label="Power reaching the antenna">{delivered.toFixed(0)}%</Row>
      </div>
      <p className="text-gray-400">Coax loss hides SWR: the radio always sees a better SWR than the antenna has.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Choke: turns of coax or wire through a ferrite core
// ---------------------------------------------------------------------------
export function ChokeCalculator({ frequencyMHz, units }: { frequencyMHz: number; units: Units }) {
  const [mixId, setMixId] = useState('31');
  const [coreId, setCoreId] = useState('ft240');
  const [stacked, setStacked] = useState(1);
  const [turns, setTurns] = useState(10);

  const mix = FERRITE_MIXES.find(m => m.id === mixId) ?? FERRITE_MIXES[0];
  const core = FERRITE_CORES.find(c => c.id === coreId) ?? FERRITE_CORES[0];
  const z = chokeImpedance(mix, core, stacked, turns, frequencyMHz);

  return (
    <div className="panel space-y-2.5">
      <h3 className="font-semibold text-gray-200">Common-mode choke at {frequencyMHz} MHz</h3>
      <div className="grid grid-cols-2 gap-2">
        <Select label="Ferrite" value={mixId} options={FERRITE_MIXES} onChange={setMixId} />
        <Select label="Core size" value={coreId} options={FERRITE_CORES.map(c => ({ id: c.id, name: coreName(c, units) }))} onChange={setCoreId} />
        <NumberField label="Cores stacked" value={stacked} min={1} max={8} whole onChange={setStacked} />
        <NumberField label="Turns" value={turns} min={1} max={30} whole onChange={setTurns} />
      </div>
      <div className="space-y-1 border-t border-gray-800 pt-2">
        <Row label="Estimated impedance">about {Number(z.toPrecision(2)).toLocaleString('en-US')} Ω</Row>
        <Row label="Turns for 500 Ω (minimum)">{turnsFor(500, mix, core, stacked, frequencyMHz)}</Row>
        <Row label="Turns for 5,000 Ω (good)">{turnsFor(5000, mix, core, stacked, frequencyMHz)}</Row>
      </div>
      <p className="text-gray-400">{mix.note}</p>
      <p className="text-gray-400">
        An upper estimate. Ferrite varies by about 20%, and stray capacitance lowers the real figure, especially above roughly 12 turns or 15 MHz.
      </p>
    </div>
  );
}
