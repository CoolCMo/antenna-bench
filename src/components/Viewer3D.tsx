// Viewer3D.tsx - the 3D antenna view in the middle of the screen.
//
// PROGRAM FLOW
//   1. App.tsx hands <Viewer3D> the antenna model, the gain pattern and the switches.
//   2. Viewer3D measures the antenna and decides which pieces to show.
//   3. <Canvas> creates the 3D scene, and each piece draws itself inside it.
//
// JARGON
//   three.js    the 3D graphics library.
//   R3F         react-three-fiber. Lets us describe a three.js scene with React tags.
//   component   a function that returns something to draw.
//   hook        a React function whose name starts with "use" (useMemo, useThree ...).
//   mesh        a 3D object = a geometry (its shape) + a material (its surface).
//
// TWO RULES THE OLD VERSION BROKE
//   Rule A: R3F hooks such as useThree() only work in components that live INSIDE
//           <Canvas>. That is why FitCamera is its own component below.
//   Rule B: a component must call the same hooks in the same order on every draw.
//           So never "return" above a hook. Let the PARENT decide whether to show it.

import { Canvas, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { useEffect, useMemo, useRef } from 'react';
import type { AntennaModel, Pattern, Wire } from '../types';
import { plotRadius, segmentPosition } from '../model/analysis';
import type { Units } from '../model/units';

type Point3 = [number, number, number];

/** True on phones and tablets, where there is no mouse to hover with. */
const TOUCH_ONLY = window.matchMedia('(hover: none)').matches;

/**
 * Change from NEC's axes to three.js's axes.
 * NEC: X forward, Y sideways, Z up.   three.js: X right, Y up, Z toward you.
 */
function toScene(x: number, y: number, z: number): Point3 {
  return [y, z, x];
}

// ---------------------------------------------------------------------------
// One antenna wire, drawn as a cylinder with rounded ends
// ---------------------------------------------------------------------------
function AntennaWire({ wire, thickness, color }: { wire: Wire; thickness: number; color: string }) {
  const start = new THREE.Vector3(...toScene(wire.x1, wire.y1, wire.z1));
  const end = new THREE.Vector3(...toScene(wire.x2, wire.y2, wire.z2));
  const length = start.distanceTo(end);
  const middle = start.clone().add(end).multiplyScalar(0.5);

  // three.js builds cylinders standing up along Y. Work out the rotation that tips
  // "straight up" over to the direction this wire runs. A quaternion is three.js's
  // way of storing a rotation.
  const direction = end.clone().sub(start).normalize();
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);

  return (
    <mesh position={middle} quaternion={rotation}>
      {/* args = radius, length of the straight part, smoothness of the caps, sides */}
      <capsuleGeometry args={[thickness, length, 4, 12]} />
      {/* "Basic" means a flat color that ignores lighting, so the wire always stands out. */}
      <meshBasicMaterial color={color} />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// The radiation pattern: a see-through mesh, pushed in or out by the gain
// ---------------------------------------------------------------------------
//
// HOW THE FAR SIDE GETS FAINT. The same lines are drawn twice. In between, we draw the
// pattern's surface with color turned off. Nothing shows, but the graphics card still
// notes how far away the surface is, in its "depth buffer".
//   First pass:  every line, faint.
//   Then:        the invisible surface.
//   Second pass: every line, strong, but the card skips any that are behind the surface.
// "renderOrder" sets who goes first. Smaller numbers are drawn earlier.
function PatternMesh({ pattern, center, size, color }: { pattern: Pattern; center: Point3; size: number; color: string }) {
  // useMemo = keep the last result, and redo the work only when something in the
  // [list] at the bottom changes.
  const { surface, lines } = useMemo(() => {
    const { thetaCount, phiCount, thetaStep, phiStep, gain } = pattern;
    const peak = gain.reduce((a, b) => Math.max(a, b), -Infinity);

    // One corner point for every direction NEC solved. Each needs three numbers: x, y, z.
    const corners: number[] = [];
    for (let f = 0; f < phiCount; f++) {
      for (let t = 0; t < thetaCount; t++) {
        const r = size * plotRadius(peak - gain[f * thetaCount + t]);
        const theta = (t * thetaStep * Math.PI) / 180;
        const phi = (f * phiStep * Math.PI) / 180;
        // Angles and a distance, converted to a position (spherical to rectangular).
        corners.push(...toScene(r * Math.sin(theta) * Math.cos(phi), r * Math.sin(theta) * Math.sin(phi), r * Math.cos(theta)));
      }
    }
    const points = new THREE.Float32BufferAttribute(corners, 3);
    const at = (f: number, t: number) => (f % phiCount) * thetaCount + t; // which corner is which

    // The surface: two triangles fill each square patch, three corner numbers apiece.
    const triangles: number[] = [];
    for (let f = 0; f < phiCount; f++) {
      for (let t = 0; t < thetaCount - 1; t++) {
        triangles.push(at(f, t), at(f, t + 1), at(f + 1, t), at(f + 1, t), at(f, t + 1), at(f + 1, t + 1));
      }
    }

    // The lines. They run through every corner, so they curve smoothly, but there is one
    // only every 10 degrees. Big antennas have narrow beams, so theirs are closer.
    const fine = phiStep < 5;
    const around = Math.round((fine ? 6 : 10) / phiStep);
    const down = Math.round((fine ? 4 : 6) / thetaStep);
    const pairs: number[] = []; // each line piece is two corner numbers
    for (let t = down; t < thetaCount; t += down) {
      for (let f = 0; f < phiCount; f++) pairs.push(at(f, t), at(f + 1, t));
    }
    for (let f = 0; f < phiCount; f += around) {
      // All of these meet at the top, which would be a solid blot. Let only some reach it.
      const reachesTop = (f / around) % 3 === 0;
      for (let t = reachesTop ? 0 : down; t < thetaCount - 1; t++) pairs.push(at(f, t), at(f, t + 1));
    }

    const surface = new THREE.BufferGeometry();
    surface.setAttribute('position', points);
    surface.setIndex(triangles);
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', points);
    lines.setIndex(pairs);
    return { surface, lines };
  }, [pattern, size]);

  // Graphics memory is not freed automatically for shapes we build ourselves. The
  // function returned here runs when these shapes are replaced or removed.
  useEffect(() => () => { surface.dispose(); lines.dispose(); }, [surface, lines]);

  return (
    <group position={center}>
      <lineSegments geometry={lines} renderOrder={1}>
        <lineBasicMaterial color={color} transparent opacity={0.24} depthWrite={false} />
      </lineSegments>
      <mesh geometry={surface} renderOrder={2}>
        {/* polygonOffset pushes the surface back a hair, so it does not hide its own lines */}
        <meshBasicMaterial colorWrite={false} transparent side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={1.5} polygonOffsetUnits={1.5} />
      </mesh>
      <lineSegments geometry={lines} renderOrder={3}>
        <lineBasicMaterial color={color} transparent opacity={0.75} depthWrite={false} />
      </lineSegments>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Camera. This must be a component inside <Canvas> (Rule A).
// ---------------------------------------------------------------------------
interface View {
  center: Point3; // the spot to look at
  points: THREE.Vector3[]; // what must be in the picture
  radius: number; // size of a ball that holds everything we want to see
  lobeSize: number; // how big to draw the radiation pattern
}

/** On a phone, a thumb moving up or down must be able to scroll past the 3D view. */
function TouchRules() {
  const controls = useThree(state => state.controls) as { domElement?: HTMLElement } | null;
  useEffect(() => {
    const box = controls?.domElement;
    if (!box) return;
    // OrbitControls claims every touch for itself. Give up-and-down back to the page.
    box.style.setProperty('touch-action', 'pan-y');
    // Two fingers are always for the antenna, so stop the page from moving under them.
    const onTouch = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    box.addEventListener('touchstart', onTouch, { passive: false });
    return () => box.removeEventListener('touchstart', onTouch);
  }, [controls]);
  return null;
}

function FitCamera({ view, fitKey }: { view: View; fitKey: string }) {
  const camera = useThree(state => state.camera);
  const controls = useThree(state => state.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const size = useThree(state => state.size);
  const invalidate = useThree(state => state.invalidate);

  // What the camera was last aimed at. A ref remembers a value between redraws.
  const aimed = useRef({ key: '', radius: 0 });
  const key = `${fitKey} ${size.width} ${size.height}`;

  useEffect(() => {
    if (!controls || !(camera instanceof THREE.PerspectiveCamera)) return;

    // Small changes leave the camera alone, or the view would jump while you drag a
    // slider. Once the antenna has grown or shrunk by about two thirds, aim again.
    const change = view.radius / aimed.current.radius;
    if (key === aimed.current.key && change < 1.67 && change > 0.6) return;
    aimed.current = { key, radius: view.radius };

    // How far back must we stand for everything to fit the picture, both ways?
    const vertical = (camera.fov * Math.PI) / 360; // half the viewing angle, in radians
    const horizontal = Math.atan(Math.tan(vertical) * (size.width / size.height));
    const direction = new THREE.Vector3(0.62, 0.36, 0.7).normalize(); // from the front right, above
    const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize(); // the picture's own "right"
    const up = direction.clone().cross(right); // and its own "up"

    // Aim at the middle of everything, as seen from here...
    const along = (axis: THREE.Vector3) => view.points.map(p => p.dot(axis));
    const middleOf = (n: number[]) => (Math.min(...n) + Math.max(...n)) / 2;
    const target = new THREE.Vector3()
      .addScaledVector(right, middleOf(along(right)))
      .addScaledVector(up, middleOf(along(up)))
      .addScaledVector(direction, middleOf(along(direction)));
    // ...then step back until the last point fits, with a little room to spare.
    const distance = 1.14 * Math.max(...view.points.map(p => {
      const from = p.clone().sub(target);
      return from.dot(direction) + Math.max(Math.abs(from.dot(right)) / Math.tan(horizontal), Math.abs(from.dot(up)) / Math.tan(vertical));
    }));
    // Look slightly low, which lifts the picture clear of the caption and the button.
    target.addScaledVector(up, -0.07 * distance * Math.tan(vertical));
    camera.position.copy(target).addScaledVector(direction, distance);
    // oxlint-disable-next-line react/immutability -- three.js cameras are meant to be changed in place
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    controls.target.copy(target);
    controls.update();
    invalidate(); // ask for a fresh picture
  }, [key, view, size, camera, controls, invalidate]);

  return null; // draws nothing; it only moves the camera
}

/** Work out what the camera should look at, and how big it is. */
function measure(model: AntennaModel): View {
  const box = new THREE.Box3();
  for (const w of model.wires) {
    box.expandByPoint(new THREE.Vector3(...toScene(w.x1, w.y1, w.z1)));
    box.expandByPoint(new THREE.Vector3(...toScene(w.x2, w.y2, w.z2)));
  }
  const antennaRadius = Math.max(0.05, box.getSize(new THREE.Vector3()).length() / 2);
  const middle = box.getCenter(new THREE.Vector3());
  const bottom = box.min.y;

  // Leave room for the pattern. It is centered on the feedpoint, and over ground it
  // has no lower half.
  const lobeSize = antennaRadius * 1.2;
  const feed = segmentPosition(model, model.feed);
  const [fx, fy, fz] = toScene(feed.x, feed.y, feed.z);
  const reach = lobeSize * 0.8; // it rarely fills its whole box, so allow a bit less
  box.expandByPoint(new THREE.Vector3(fx - reach, fy, fz - reach));
  box.expandByPoint(new THREE.Vector3(fx + reach, fy + reach, fz + reach));
  if (model.ground === 'free') box.expandByPoint(new THREE.Vector3(fx, fy - reach, fz));

  // Include the ground when the antenna is reasonably near it. A tiny UHF beam on a
  // tall mast would be a speck, so in that case look only at the antenna.
  if (model.ground !== 'free' && bottom < antennaRadius * 5) {
    box.expandByPoint(new THREE.Vector3(middle.x, 0, middle.z));
  }
  const sphere = box.getBoundingSphere(new THREE.Sphere());

  // The points that must be in the picture: the ends of the wires, the foot of the mast,
  // and a ring and a cap where the lobes are likely to reach.
  const points = model.wires.flatMap(w => [new THREE.Vector3(...toScene(w.x1, w.y1, w.z1)), new THREE.Vector3(...toScene(w.x2, w.y2, w.z2))]);
  if (box.min.y === 0) points.push(new THREE.Vector3(middle.x, 0, middle.z));
  for (let angle = 0; angle < 360; angle += 45) {
    const turn = (angle * Math.PI) / 180;
    for (const rise of model.ground === 'free' ? [0.3, -0.3] : [0]) {
      points.push(new THREE.Vector3(fx + lobeSize * Math.cos(turn), fy + lobeSize * rise, fz + lobeSize * Math.sin(turn)));
    }
  }
  points.push(new THREE.Vector3(fx, fy + lobeSize, fz));

  return {
    points,
    center: [sphere.center.x, sphere.center.y, sphere.center.z],
    radius: sphere.radius * 0.88, // the ball's corners are mostly empty, so move in a little
    lobeSize,
  };
}

// ---------------------------------------------------------------------------
// The main component
// ---------------------------------------------------------------------------
/** Sizes the ground squares can be. */
const SQUARES: Record<Units, { name: string; meters: number }[]> = {
  imperial: [['3 in', 0.25], ['1 ft', 1], ['10 ft', 10], ['50 ft', 50], ['100 ft', 100], ['500 ft', 500]].map(([name, feet]) => ({ name: String(name), meters: Number(feet) * 0.3048 })),
  metric: [['10 cm', 0.1], ['1 m', 1], ['5 m', 5], ['10 m', 10], ['50 m', 50], ['100 m', 100]].map(([name, meters]) => ({ name: String(name), meters: Number(meters) })),
};

/**
 * Colors for the 3D view. three.js cannot read the CSS names in index.css, so these are
 * the same colors written out again. If you change one there, change it here too.
 */
const COLORS = {
  light: { back: '#e9eef6', grid: '#7f8fab', axis: '#5b6b89', pattern: '#0369a1', driven: '#121a2e', other: '#77859e', mast: '#8794ac', feed: '#d98200', resistor: '#b42318', spacer: '#b42318' },
  dark: { back: '#0a1020', grid: '#4b5f86', axis: '#7a90bb', pattern: '#4fc3f7', driven: '#e7ecf5', other: '#8f9db8', mast: '#6b7a98', feed: '#ffb020', resistor: '#ff9c8f', spacer: '#ff9c8f' },
};

interface Viewer3DProps {
  model: AntennaModel;
  pattern: Pattern | null;
  showPattern: boolean;
  showGrid: boolean;
  units: Units; // for the size of the ground squares
  theme: 'light' | 'dark';
  fitKey: string; // when this text changes, the camera re-centers
}

export function Viewer3D({ model, pattern, showPattern, showGrid, units, theme, fitKey }: Viewer3DProps) {
  const color = COLORS[theme];
  const view = measure(model);
  const feed = segmentPosition(model, model.feed);
  const feedAt = toScene(feed.x, feed.y, feed.z);

  // Real wire is about a millimeter thick and would be invisible, so draw it at a
  // thickness that suits the size of the view. The solver uses the true radius.
  // Antennas with a lot of wires, such as a cobweb, get thinner ones so they don't run together.
  const thickness = view.radius * (model.wires.length > 25 ? 0.0028 : 0.007);

  // Ground squares: pick the size that puts about 8 of them across half the view.
  // "reduce" walks the list and keeps whichever one is closest so far. Comparing
  // logarithms means "twice too big" counts the same as "twice too small".
  const miss = (s: { meters: number }) => Math.abs(Math.log(s.meters / (view.radius / 8)));
  const square = SQUARES[units].reduce((best, s) => (miss(s) < miss(best) ? s : best));
  const squares = 2 * Math.ceil((view.radius * 3) / square.meters);

  // Find special wires by name, to draw the parts that are not wires themselves.
  const find = (label: string) => model.wires.find(w => w.label === label);
  const reflector = find('Reflector');
  const tips = ['L', 'R'].map(side => [find(`Driven tail ${side}`), find(`Reflector tail ${side}`)]);
  const isMoxon = tips[0][0] !== undefined;
  const noseX = Math.max(...model.wires.map(w => Math.max(w.x1, w.x2)));

  const gridOn = showGrid && model.ground !== 'free';

  return (
    <>
    <p className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[60%] rounded bg-page px-2 py-1 text-sm text-mute">
      {gridOn && `Ground squares are ${square.name}. `}{TOUCH_ONLY ? 'Swipe sideways to turn, or use two fingers to tilt and zoom.' : 'Drag to turn, scroll to zoom.'}
    </p>
    <Canvas
      camera={{ fov: 40 }}
      dpr={[1, 2]} // sharp on high-resolution screens, capped at 2x to save work
      frameloop="demand" // redraw only when something changes, which saves battery
      style={{ touchAction: 'pan-y' }} // see TouchRules
    >
      <color attach="background" args={[color.back]} />

      {/* "condition && <Thing/>" means: show Thing only when condition is true. */}
      {gridOn && (
        <gridHelper key={`${square.name}-${squares}-${theme}`} args={[square.meters * squares, squares, color.axis, color.grid]} />
      )}

      {/* Mast, from the ground up to the feedpoint */}
      {model.ground !== 'free' && <Line points={[[feedAt[0], 0, feedAt[2]], feedAt]} color={color.mast} lineWidth={2.5} />}

      {/* Yagi or Moxon boom */}
      {reflector && <Line points={[toScene(reflector.x1, 0, reflector.z1), toScene(noseX, 0, reflector.z1)]} color={color.other} lineWidth={3} />}

      {/* Moxon tip insulators */}
      {isMoxon && tips.map(([a, b]) => a && b && (
        <Line key={a.tag} points={[toScene(a.x2, a.y2, a.z2), toScene(b.x2, b.y2, b.z2)]} color={color.spacer} lineWidth={2} />
      ))}

      {model.wires.map(w => <AntennaWire key={w.tag} wire={w} thickness={thickness} color={w.parasitic ? color.other : color.driven} />)}

      {/* Feedpoint */}
      <mesh position={feedAt}>
        <sphereGeometry args={[thickness * 2.6, 20, 20]} />
        <meshBasicMaterial color={color.feed} />
      </mesh>

      {/* Terminating resistor */}
      {model.resistors.map(r => {
        const at = segmentPosition(model, r);
        return (
          <mesh key={r.tag} position={toScene(at.x, at.y, at.z)}>
            <sphereGeometry args={[thickness * 2.6, 20, 20]} />
            <meshBasicMaterial color={color.resistor} />
          </mesh>
        );
      })}

      {showPattern && pattern && <PatternMesh pattern={pattern} center={feedAt} size={view.lobeSize} color={color.pattern} />}

      <OrbitControls makeDefault enableDamping touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }} />
      <TouchRules />
      <FitCamera view={view} fitKey={fitKey} />
    </Canvas>
    </>
  );
}
