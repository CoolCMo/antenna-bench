// designLink.ts - turns a whole design into a short piece of text, and back again.
//
// The text goes after the # in the page address:
//     .../antenna-bench/#a=yagi&f=14.15&g=sand&c=wd1a&elements=5
// so the address IS the design. Copy it, and whoever opens it sees the same antenna.
// Browsers never send the part after # to the web server, so designs stay private
// unless you share the link yourself. Saved designs are stored as the same text.
//
// NEVER TRUST A LINK. Anyone can type anything after the #. So every value is checked
// on the way in: unknown names are ignored, and numbers are held inside the limits the
// page itself allows. The worst a bad link can do is show you an ordinary dipole.

import type { Soil } from '../types';
import { CONDUCTORS } from './conductors';
import { AVERAGE_SOIL, GROUND_CHOICES, SOIL_LIMITS } from './soil';
import { getTemplate, startingParams, TEMPLATES, type Param, type ParamValues } from './templates';

/** Everything that makes one design different from another. */
export interface DesignState {
  templateId: string;
  params: ParamValues;
  frequencyMHz: number;
  groundId: string;
  soil: Soil; // your own figures, used when groundId is 'custom'
  conductorId: string;
  measuredVf?: number;
  segments: number; // per half wavelength
  sweepFrom: number;
  sweepTo: number;
  sweepSteps: number;
}

/** What the page shows the first time you visit. */
export const FIRST_DESIGN: DesignState = {
  templateId: 'dipole',
  params: startingParams(getTemplate('dipole')),
  frequencyMHz: 14.15,
  groundId: 'real',
  soil: AVERAGE_SOIL,
  conductorId: 'cu14',
  segments: 15,
  sweepFrom: 14.0,
  sweepTo: 14.35,
  sweepSteps: 29,
};

/**
 * Numbers as short text. Twelve figures keep everything you can type, and still drop the dust
 * that computer arithmetic leaves behind: 0.30000000000000004 becomes "0.3".
 */
const short = (n: number) => String(Number(n.toPrecision(12)));

export function designToText(d: DesignState): string {
  const template = getTemplate(d.templateId);
  // URLSearchParams builds "name=value&name=value" and handles odd characters for us.
  const out = new URLSearchParams({ a: d.templateId, f: short(d.frequencyMHz), g: d.groundId, c: d.conductorId });
  if (d.groundId === 'custom') {
    out.set('er', short(d.soil.dielectric));
    out.set('cond', short(d.soil.conductivity));
  }
  if (d.measuredVf !== undefined) out.set('vf', short(d.measuredVf));
  if (d.segments !== (template.segments ?? 15)) out.set('seg', short(d.segments));
  out.set('sweep', [d.sweepFrom, d.sweepTo, d.sweepSteps].map(short).join('-'));
  // Only list the settings you changed, to keep the link short. "p." marks them, so a
  // setting's name can never be confused with the names above.
  for (const p of template.params) {
    if (d.params[p.key] !== p.start) out.set(`p.${p.key}`, short(d.params[p.key]));
  }
  return out.toString();
}

/** A number from the link, or the fallback if it is missing, not a number, or out of range. */
function readNumber(text: string | null, low: number, high: number, fallback: number): number {
  const n = text === null || text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(n) && n >= low && n <= high ? n : fallback;
}

function readParam(p: Param, text: string | null): number {
  const n = readNumber(text, p.min, p.max, p.start);
  // Counts and choices must be whole numbers, or the recipe would look up entry 2.5.
  return (p.kind === 'count' || p.kind === 'choice') && !Number.isInteger(n) ? p.start : n;
}

/** Read a design back. Returns null if the text does not name one of our antennas. */
export function textToDesign(text: string): DesignState | null {
  const link = new URLSearchParams(text.replace(/^#/, ''));
  const template = TEMPLATES.find(t => t.id === link.get('a'));
  if (!template) return null;

  const frequencyMHz = readNumber(link.get('f'), 1, 500, FIRST_DESIGN.frequencyMHz);
  const known = (list: { id: string }[], id: string | null, fallback: string) => (list.some(x => x.id === id) ? id! : fallback);
  const segments = readNumber(link.get('seg'), 9, 61, template.segments ?? 15);
  const vf = readNumber(link.get('vf'), 0.8, 1, NaN);

  const [from, to, steps] = (link.get('sweep') ?? '').split('-');
  let sweepFrom = readNumber(from ?? null, 1, 500, NaN);
  let sweepTo = readNumber(to ?? null, 1, 500, NaN);
  if (!(sweepFrom < sweepTo)) { // also true when either one is NaN
    sweepFrom = Number((frequencyMHz * 0.97).toFixed(3));
    sweepTo = Number((frequencyMHz * 1.03).toFixed(3));
  }
  const sweepSteps = readNumber(steps ?? null, 3, 101, FIRST_DESIGN.sweepSteps);

  return {
    templateId: template.id,
    params: Object.fromEntries(template.params.map(p => [p.key, readParam(p, link.get(`p.${p.key}`))])),
    frequencyMHz,
    groundId: known(GROUND_CHOICES, link.get('g'), FIRST_DESIGN.groundId),
    soil: {
      dielectric: readNumber(link.get('er'), ...SOIL_LIMITS.dielectric, AVERAGE_SOIL.dielectric),
      conductivity: readNumber(link.get('cond'), ...SOIL_LIMITS.conductivity, AVERAGE_SOIL.conductivity),
    },
    conductorId: known(CONDUCTORS, link.get('c'), FIRST_DESIGN.conductorId),
    measuredVf: Number.isNaN(vf) ? undefined : vf,
    segments: Number.isInteger(segments) ? segments : (template.segments ?? 15),
    sweepFrom,
    sweepTo,
    sweepSteps: Number.isInteger(sweepSteps) ? sweepSteps : FIRST_DESIGN.sweepSteps,
  };
}

// ---------------------------------------------------------------------------
// Saved designs
// ---------------------------------------------------------------------------

export interface SavedDesign {
  name: string;
  text: string; // from designToText
}

const SHELF = 'designs'; // the name the browser files them under

/** Designs saved in this browser. An unreadable or damaged list counts as empty. */
export function loadSaved(): SavedDesign[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SHELF) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((d): d is SavedDesign => typeof d?.name === 'string' && typeof d?.text === 'string' && textToDesign(d.text) !== null);
  } catch {
    return [];
  }
}

/** Returns false if the browser refused, for example in a private window. */
export function storeSaved(list: SavedDesign[]): boolean {
  try {
    localStorage.setItem(SHELF, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
