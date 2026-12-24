// NumberField.tsx - a box for typing a number, which waits until the number makes sense.
//
// While you type "14.2" the box passes through "", "1" and "14.". The old program
// sent every one of those to the solver and crashed on the empty one. This box keeps
// your raw typing to itself and only reports numbers inside the allowed range.
//
// One catch: typing 38 where 30 is the most passes through 3, which is allowed. So if you
// leave the box on a number that isn't, it goes back to what it was before you started,
// not to whatever your typing passed through.

import { useRef, useState } from 'react';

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
  const atStart = useRef(value); // the value when you clicked into the box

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
        value={draft ?? String(Number(value.toPrecision(8)))} // enough digits for 0.00017 as well as 14.0625
        title={`${min} to ${max}`}
        aria-invalid={draftIsBad}
        onChange={event => {
          setDraft(event.target.value);
          const n = parseFloat(event.target.value);
          if (isValid(n)) onChange(n);
        }}
        onFocus={() => { atStart.current = value; }}
        onBlur={() => {
          if (draftIsBad && value !== atStart.current) onChange(atStart.current);
          setDraft(null);
        }}
        className={`field ${draftIsBad ? 'field-bad' : ''}`}
      />
    </label>
  );
}

interface NumberBoxProps {
  label: string; // read out by screen readers, since the box has no words beside it
  value: number;
  min: number;
  max: number;
  digits: number; // decimal places to show when nobody is typing
  unit: string; // shown after the box, such as "ft" or "°"
  /** Snap what's typed to this step. Leave it out to keep exactly what was typed. */
  snap?: number;
  onChange: (value: number) => void;
}

/**
 * A small box that sits beside a slider, so you can type an exact number instead of
 * chasing it with the mouse. Like NumberField, it only passes on numbers in range.
 * Moving the slider changes the number in the box, and typing moves the slider.
 */
export function NumberBox({ label, value, min, max, digits, unit, snap, onChange }: NumberBoxProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const atStart = useRef(value); // the value when you clicked into the box
  const tidy = (n: number) => (snap ? Math.round(n / snap) * snap : n);
  const isValid = (n: number) => Number.isFinite(n) && tidy(n) >= min - 1e-9 && tidy(n) <= max + 1e-9;
  const draftIsBad = draft !== null && !isValid(parseFloat(draft));

  return (
    <span className="flex shrink-0 items-center gap-1">
      <input
        type="number"
        inputMode="decimal" // phones show a keyboard with a decimal point
        min={min}
        max={max}
        step="any" // any number may be typed; the arrow keys still move a little
        value={draft ?? String(Number(value.toFixed(digits)))}
        aria-label={label}
        aria-invalid={draftIsBad}
        title={`${Number(min.toFixed(digits))} to ${Number(max.toFixed(digits))}`}
        onChange={event => {
          setDraft(event.target.value);
          const n = parseFloat(event.target.value);
          if (isValid(n)) onChange(tidy(n));
        }}
        onFocus={() => { atStart.current = value; }}
        onBlur={() => {
          if (draftIsBad && value !== atStart.current) onChange(atStart.current);
          setDraft(null);
        }}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
        className={`h-8 w-[4.5rem] rounded border bg-field px-1.5 text-right font-medium text-ink [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none ${draftIsBad ? 'border-bad' : 'border-line'}`}
      />
      <span className="w-5 text-ink">{unit}</span>
    </span>
  );
}
