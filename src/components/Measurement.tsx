// Measurement.tsx - loads a file from a NanoVNA, so you can see the antenna you built
// beside the one you modeled.

import { useRef } from 'react';
import { COAX_TYPES } from '../model/coax';
import { readTouchstone, type Measured } from '../model/touchstone';
import { lengthUnit, metersTo, toMeters, type Units } from '../model/units';
import { Select } from './Calculators';
import { NumberField } from './NumberField';

interface MeasurementProps {
  measured: Measured | null;
  units: Units;
  error: string | null;
  onChange: (m: Measured | null, error?: string) => void;
  onMatchSweep: (fromMHz: number, toMHz: number) => void;
}

export function Measurement({ measured, units, error, onChange, onMatchSweep }: MeasurementProps) {
  const picker = useRef<HTMLInputElement>(null);

  const open = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChange({ fileName: file.name, points: readTouchstone(await file.text()), coaxId: measured?.coaxId ?? '', coaxFeet: measured?.coaxFeet ?? 50 });
    } catch (e) {
      onChange(null, e instanceof Error ? e.message : String(e));
    }
  };
  const first = measured?.points[0].frequencyMHz ?? 0;
  const last = measured?.points.at(-1)?.frequencyMHz ?? 0; // at(-1) = the last one

  return (
    <section className="panel space-y-2">
      <h3 className="font-medium text-gray-300">Compare with a real measurement</h3>
      {/* The browser's own file button is ugly and cannot be restyled, so hide it and
          let a button of ours press it. */}
      <input
        ref={picker}
        type="file"
        accept=".s1p,.S1P"
        className="hidden"
        aria-label="Measurement file"
        onChange={e => { open(e.target.files?.[0]); e.target.value = ''; }} // clearing it lets you pick the same file twice
      />
      {!measured && (
        <p className="text-gray-400">Built it? Open the .s1p file from your NanoVNA and it is drawn over the model. The file stays on your computer.</p>
      )}
      {measured && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-gray-200" title={measured.fileName}>{measured.fileName}</span>
            <button className="shrink-0 text-sky-300 underline" onClick={() => onChange(null)}>Remove</button>
          </div>
          <p className="text-gray-400">{measured.points.length} points, {first.toFixed(3)} to {last.toFixed(3)} MHz. Drawn as the white dashed line.</p>
          <div className="grid grid-cols-2 items-end gap-2">
            <Select
              label="Measured through"
              value={measured.coaxId}
              options={[{ id: '', name: 'Nothing, at the antenna' }, ...COAX_TYPES]}
              onChange={coaxId => onChange({ ...measured, coaxId })}
            />
            {measured.coaxId && (
              <NumberField
                label={`Coax length (${lengthUnit(units)})`}
                value={Number(metersTo(units, measured.coaxFeet * 0.3048).toFixed(2))}
                min={0.1}
                max={units === 'imperial' ? 2000 : 600}
                onChange={v => onChange({ ...measured, coaxFeet: toMeters(units, v) / 0.3048 })}
              />
            )}
          </div>
          {measured.coaxId && <p className="text-gray-400">The coax is taken out of the figures. Its length has to be right to within a few inches on the higher bands.</p>}
          <button className="btn w-full" onClick={() => onMatchSweep(first, last)}>Sweep the same range</button>
        </>
      )}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {!measured && <button className="btn w-full" onClick={() => picker.current?.click()}>Open .s1p file…</button>}
    </section>
  );
}
