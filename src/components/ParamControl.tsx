// ParamControl.tsx - one control for one antenna setting. The recipe in templates.ts says
// what kind of setting it is, and this file picks the matching kind of control.

import type { Param } from '../model/recipe';
import { lengthUnit, metersTo, toMeters, type Units } from '../model/units';
import { Select } from './Calculators';
import { NumberBox, NumberField } from './NumberField';

interface ParamControlProps {
  param: Param;
  value: number;
  units: Units;
  onChange: (value: number) => void;
}

export function ParamControl({ param, value, units, onChange }: ParamControlProps) {
  if (param.kind === 'choice') {
    const options = (param.options ?? []).map((name, i) => ({ id: String(i), name }));
    return <Select label={param.label} value={String(value)} options={options} onChange={id => onChange(Number(id))} />;
  }

  if (param.kind === 'typedLength') {
    return (
      <NumberField
        label={`${param.label} (${lengthUnit(units)})`}
        value={Number(metersTo(units, value).toFixed(2))}
        min={Number(metersTo(units, param.min).toFixed(1))}
        max={Math.floor(metersTo(units, param.max))}
        onChange={v => onChange(toMeters(units, v))}
      />
    );
  }

  // Lengths slide in the units you picked: half a foot or a tenth of a meter per step.
  // Other kinds (degrees, percent and so on) are the same in both systems.
  const isLength = param.kind === 'length';
  const step = isLength && units === 'imperial' ? 0.5 : param.step;
  const scale = (n: number) => (isLength ? metersTo(units, n) : n);
  // Round the ends inward to a whole step, so the slider stops on tidy numbers.
  const min = isLength ? Number((Math.ceil(scale(param.min) / step - 1e-6) * step).toFixed(3)) : param.min;
  const max = isLength ? Number((Math.floor(scale(param.max) / step + 1e-6) * step).toFixed(3)) : param.max;

  // What goes after the typing box, and how many decimals it shows.
  const unit = { length: lengthUnit(units), degrees: '°', percent: '%', scale: '×', waves: 'λ', ohms: 'Ω' }[param.kind as string] ?? '';
  const digits = param.kind === 'scale' ? 3 : param.kind === 'waves' ? 2 : isLength ? (units === 'imperial' ? 1 : 2) : (String(param.step).split('.')[1] ?? '').length; // as many as its step has: 0.01 needs 2
  const id = `slider-${param.key}`;

  return (
    <div>
      <span className="mb-0.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-mute">{param.label}</label>
        <NumberBox
          label={`${param.label}, typed`}
          value={scale(value)}
          // Typing may go a little past the slider's tidy ends, to the setting's true limits.
          min={scale(param.min)}
          max={scale(param.max)}
          digits={digits}
          unit={unit}
          snap={digits === 0 ? 1 : undefined}
          onChange={n => onChange(isLength ? toMeters(units, n) : n)}
        />
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={scale(value)}
        onChange={e => onChange(isLength ? toMeters(units, Number(e.target.value)) : Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
}
