// ParamControl.tsx - one control for one antenna setting. The recipe in templates.ts says
// what kind of setting it is, and this file picks the matching kind of control.

import type { Param } from '../model/templates';
import { formatLength, lengthUnit, metersTo, toMeters, type Units } from '../model/units';
import { Select } from './Calculators';
import { NumberField } from './NumberField';

interface ParamControlProps {
  param: Param;
  value: number;
  units: Units;
  onChange: (value: number) => void;
}

/** The text shown beside a slider. */
function describe(param: Param, value: number, units: Units): string {
  switch (param.kind) {
    case 'length': return formatLength(units, value, 1);
    case 'degrees': return `${value}°`;
    case 'percent': return `${value}%`;
    case 'scale': return `× ${value.toFixed(3)}`;
    case 'waves': return `${value.toFixed(2)} λ`;
    case 'ohms': return `${value} Ω`;
    default: return String(value);
  }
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

  return (
    <label className="block">
      <span className="mb-0.5 flex justify-between gap-2">
        <span className="text-gray-400">{param.label}</span>
        <span className="mono shrink-0 text-gray-200">{describe(param, value, units)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={scale(value)}
        onChange={e => onChange(isLength ? toMeters(units, Number(e.target.value)) : Number(e.target.value))}
        className="w-full"
      />
    </label>
  );
}
