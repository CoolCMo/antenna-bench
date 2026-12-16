// ParamControl.tsx - one control for one antenna setting. The recipe in templates.ts says
// what kind of setting it is, and this file picks the matching kind of control.

import type { Param } from '../model/templates';
import { formatLength, metersTo, toMeters, type Units } from '../model/units';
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
        label={`${param.label} (${units})`}
        value={Number(metersTo(units, value).toFixed(2))}
        min={Number(metersTo(units, param.min).toFixed(1))}
        max={Math.floor(metersTo(units, param.max))}
        onChange={v => onChange(toMeters(units, v))}
      />
    );
  }

  return (
    <label className="block">
      <span className="mb-0.5 flex justify-between gap-2">
        <span className="text-gray-400">{param.label}</span>
        <span className="mono shrink-0 text-gray-200">{describe(param, value, units)}</span>
      </span>
      {/* The slider always works in meters. Only the text above it changes to feet. */}
      <input type="range" min={param.min} max={param.max} step={param.step} value={value} onChange={e => onChange(Number(e.target.value))} className="w-full" />
    </label>
  );
}
