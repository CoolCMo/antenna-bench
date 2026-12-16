// bands.ts - the ham bands, with US band edges used for sweeps.

export interface Band {
  id: string;
  name: string;
  mhz: number; // the frequency to model
  from: number;
  to: number;
}

export const BANDS: Band[] = [
  { id: '160', name: '160 m', mhz: 1.9, from: 1.8, to: 2.0 },
  { id: '80', name: '80 m', mhz: 3.65, from: 3.5, to: 4.0 },
  { id: '60', name: '60 m', mhz: 5.36, from: 5.33, to: 5.41 },
  { id: '40', name: '40 m', mhz: 7.15, from: 7.0, to: 7.3 },
  { id: '30', name: '30 m', mhz: 10.125, from: 10.1, to: 10.15 },
  { id: '20', name: '20 m', mhz: 14.15, from: 14.0, to: 14.35 },
  { id: '17', name: '17 m', mhz: 18.118, from: 18.068, to: 18.168 },
  { id: '15', name: '15 m', mhz: 21.225, from: 21.0, to: 21.45 },
  { id: '12', name: '12 m', mhz: 24.94, from: 24.89, to: 24.99 },
  { id: '10', name: '10 m', mhz: 28.4, from: 28.0, to: 29.7 },
  { id: '6', name: '6 m', mhz: 50.15, from: 50, to: 54 },
  { id: '2', name: '2 m', mhz: 146, from: 144, to: 148 },
  { id: '125', name: '1.25 m', mhz: 223.5, from: 222, to: 225 },
  { id: '70cm', name: '70 cm', mhz: 432.1, from: 420, to: 450 },
];
