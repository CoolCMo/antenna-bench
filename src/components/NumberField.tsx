// NumberField.tsx - a box for typing a number, which waits until the number makes sense.
//
// While you type "14.2" the box passes through "", "1" and "14.". The old program
// sent every one of those to the solver and crashed on the empty one. This box keeps
// your raw typing to itself and only reports numbers inside the allowed range.

import { useState } from 'react';

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  whole?: boolean; // true = whole numbers only
  onChange: (value: number) => void;
}

export function NumberField({ label, value, min, max, step = 1, whole = false, onChange }: NumberFieldProps) {
  // draft = what is being typed right now, or null when nobody is typing.
  const [draft, setDraft] = useState<string | null>(null);

  const isValid = (n: number) => Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n));
  const draftIsBad = draft !== null && !isValid(parseFloat(draft));

  return (
    <label className="block text-mute">
      <span className="mb-1.5 block truncate">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft ?? String(Number(value.toFixed(4)))}
        title={`${min} to ${max}`}
        aria-invalid={draftIsBad}
        onChange={event => {
          setDraft(event.target.value);
          const n = parseFloat(event.target.value);
          if (isValid(n)) onChange(n);
        }}
        onBlur={() => setDraft(null)} // leaving the box shows the last good value
        className={`field ${draftIsBad ? 'field-bad' : ''}`}
      />
    </label>
  );
}
