// rhombic.ts - works out the shape of a rhombic antenna.
//
// WHAT A RHOMBIC IS. Four long wires in a diamond, level with the ground. You feed one
// sharp corner and put a resistor across the opposite one. The wave travels down the
// wires once and the resistor swallows what is left, so nothing bounces back. That gives
// one-way gain, and it works over a wide range of frequencies without retuning.
//
// WHY THE ANGLE MATTERS. A long wire with a wave traveling along it radiates a cone
// around itself. The longer the wire, the narrower the cone. Four wires make four cones,
// and the diamond's angle is chosen so that one side of every cone points the same way.
//
//     halfAngle   the angle between a leg and the centerline, at the feed corner
//     tilt angle  what older books quote: 90 minus halfAngle

/** Signal strength toward elevation `goalDeg`, straight ahead. Only good for comparing. */
export function rhombicStrength(legWaves: number, halfAngleDeg: number, goalDeg: number): number {
  const a = (halfAngleDeg * Math.PI) / 180;
  const goal = (goalDeg * Math.PI) / 180;
  // How far the traveling wave falls behind the radiated wave, per wavelength of leg.
  // (cos a * cos goal is the cosine of the angle between the wire and the target.)
  const lag = 1 - Math.cos(a) * Math.cos(goal);
  return (Math.sin(a) / lag) * Math.sin(Math.PI * legWaves * lag) ** 2;
}

export interface RhombicShape {
  leg: number; // meters
  halfAngleDeg: number;
}

/** Try every half-angle in steps of a quarter degree, and keep the strongest. */
function bestAngle(legAt: (halfAngleDeg: number) => number, wavelength: number, goalDeg: number): RhombicShape {
  let best = { leg: legAt(20), halfAngleDeg: 20, strength: -1 };
  for (let angle = 8; angle <= 60; angle += 0.25) {
    const leg = legAt(angle);
    const strength = rhombicStrength(leg / wavelength, angle, goalDeg);
    if (strength > best.strength) best = { leg, halfAngleDeg: angle, strength };
  }
  return { leg: best.leg, halfAngleDeg: best.halfAngleDeg };
}

/** You choose the leg length. */
export function shapeFromLeg(legMeters: number, wavelength: number, goalDeg: number): RhombicShape {
  return bestAngle(() => legMeters, wavelength, goalDeg);
}

/** You choose the space. Each angle gets the longest leg that still fits in it. */
export function shapeFromSpace(length: number, width: number, wavelength: number, goalDeg: number): RhombicShape {
  return bestAngle(angle => longestLeg(length, width, angle), wavelength, goalDeg);
}

/** Longest leg that fits in a rectangle at a given half-angle. */
export function longestLeg(length: number, width: number, halfAngleDeg: number): number {
  const a = (halfAngleDeg * Math.PI) / 180;
  return Math.min(length / (2 * Math.cos(a)), width / (2 * Math.sin(a)));
}

/** Height, in wavelengths, where the ground reflection adds best at an elevation angle. */
export function heightForGoal(goalDeg: number): number {
  return 1 / (4 * Math.sin((goalDeg * Math.PI) / 180));
}
