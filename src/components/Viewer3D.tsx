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
function AntennaWire({ wire, thickness }: { wire: Wire; thickness: number }) {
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
      <meshStandardMaterial
        color={wire.parasitic ? '#94a3b8' : '#38bdf8'}
        emissive={wire.parasitic ? '#334155' : '#0284c7'}
        emissiveIntensity={0.4}
        roughness={0.4}
      />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// The 3D radiation lobe: a ball whose surface is pushed in or out by the gain
// ---------------------------------------------------------------------------
function RadiationLobe({ pattern, center, size }: { pattern: Pattern; center: Point3; size: number }) {
  // useMemo = keep the last result, and redo the work only when something in the
  // [list] at the bottom changes.
  const geometry = useMemo(() => {
    const { thetaCount, phiCount, thetaStep, phiStep, gain } = pattern;
    const peak = gain.reduce((a, b) => Math.max(a, b), -Infinity);
    const skip = 3; // use every 3rd elevation angle: plenty for a picture
    const rows = Math.floor((thetaCount - 1) / skip) + 1;

    // Corner points. Each needs three numbers: x, y, z.
    const corners: number[] = [];
    for (let f = 0; f < phiCount; f++) {
      for (let row = 0; row < rows; row++) {
        const t = row * skip;
        const r = size * plotRadius(peak - gain[f * thetaCount + t]);
        const theta = (t * thetaStep * Math.PI) / 180;
        const phi = (f * phiStep * Math.PI) / 180;
        // Angles and a distance, converted to a position (spherical to rectangular).
        corners.push(...toScene(r * Math.sin(theta) * Math.cos(phi), r * Math.sin(theta) * Math.sin(phi), r * Math.cos(theta)));
      }
    }

    // Triangles. Each is three corner numbers; two triangles fill one square patch.
    const triangles: number[] = [];
    for (let f = 0; f < phiCount; f++) {
      const next = (f + 1) % phiCount; // after the last column comes the first again
      for (let row = 0; row < rows - 1; row++) {
        const a = f * rows + row;
        const b = next * rows + row;
        triangles.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }

    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    shape.setIndex(triangles);
    return shape;
  }, [pattern, size]);

  // Graphics memory is not freed automatically for shapes we build ourselves. The
  // function returned here runs when this shape is replaced or removed.
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group position={center}>
      <mesh geometry={geometry}>
        <meshBasicMaterial color="#e879f9" transparent opacity={0.1} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh geometry={geometry}>
        <meshBasicMaterial color="#e879f9" wireframe transparent opacity={0.22} depthWrite={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Camera. This must be a component inside <Canvas> (Rule A).
// ---------------------------------------------------------------------------
interface View {
  center: Point3; // the spot to look at
  radius: number; // size of a ball that holds everything we want to see
  lobeSize: number; // how big to draw the radiation pattern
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

    // How far back must we stand for the ball to fit the picture, both ways?
    const vertical = (camera.fov * Math.PI) / 360; // half the viewing angle, in radians
    const horizontal = Math.atan(Math.tan(vertical) * (size.width / size.height));
    const distance = (view.radius * 1.1) / Math.sin(Math.min(vertical, horizontal));

    const target = new THREE.Vector3(...view.center);
    const direction = new THREE.Vector3(0.62, 0.36, 0.7).normalize(); // from the front right, above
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
  return {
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

interface Viewer3DProps {
  model: AntennaModel;
  pattern: Pattern | null;
  showPattern: boolean;
  showGrid: boolean;
  units: Units; // for the size of the ground squares
  fitKey: string; // when this text changes, the camera re-centers
}

export function Viewer3D({ model, pattern, showPattern, showGrid, units, fitKey }: Viewer3DProps) {
  const view = measure(model);
  const feed = segmentPosition(model, model.feed);
  const feedAt = toScene(feed.x, feed.y, feed.z);

  // Real wire is about a millimeter thick and would be invisible, so draw it at a
  // thickness that suits the size of the view. The solver uses the true radius.
  const thickness = view.radius * 0.007;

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
    {gridOn && <p className="pointer-events-none absolute right-3 top-3 z-10 text-gray-400">Ground squares: {square.name}</p>}
    <Canvas
      camera={{ fov: 40 }}
      dpr={[1, 2]} // sharp on high-resolution screens, capped at 2x to save work
      frameloop="demand" // redraw only when something changes, which saves battery
      style={{ touchAction: 'none' }}
    >
      <color attach="background" args={['#090d16']} />
      <ambientLight intensity={1.2} />
      <directionalLight position={[20, 30, 25]} intensity={1.6} />
      <directionalLight position={[-20, 12, -20]} intensity={0.8} color="#7dd3fc" />

      {/* "condition && <Thing/>" means: show Thing only when condition is true. */}
      {gridOn && (
        <gridHelper key={`${square.name}-${squares}`} args={[square.meters * squares, squares, '#334155', '#1b2638']} />
      )}

      {/* Mast, from the ground up to the feedpoint */}
      {model.ground !== 'free' && <Line points={[[feedAt[0], 0, feedAt[2]], feedAt]} color="#22c55e" lineWidth={1.5} transparent opacity={0.55} />}

      {/* Yagi or Moxon boom */}
      {reflector && <Line points={[toScene(reflector.x1, 0, reflector.z1), toScene(noseX, 0, reflector.z1)]} color="#64748b" lineWidth={2} />}

      {/* Moxon tip insulators */}
      {isMoxon && tips.map(([a, b]) => a && b && (
        <Line key={a.tag} points={[toScene(a.x2, a.y2, a.z2), toScene(b.x2, b.y2, b.z2)]} color="#f43f5e" lineWidth={2} />
      ))}

      {model.wires.map(w => <AntennaWire key={w.tag} wire={w} thickness={thickness} />)}

      {/* Feedpoint */}
      <mesh position={feedAt}>
        <sphereGeometry args={[thickness * 2.6, 20, 20]} />
        <meshBasicMaterial color="#fbbf24" />
      </mesh>

      {/* Terminating resistor */}
      {model.resistors.map(r => {
        const at = segmentPosition(model, r);
        return (
          <mesh key={r.tag} position={toScene(at.x, at.y, at.z)}>
            <sphereGeometry args={[thickness * 2.6, 20, 20]} />
            <meshBasicMaterial color="#f43f5e" />
          </mesh>
        );
      })}

      {showPattern && pattern && <RadiationLobe pattern={pattern} center={feedAt} size={view.lobeSize} />}

      <OrbitControls makeDefault enableDamping />
      <FitCamera view={view} fitKey={fitKey} />
    </Canvas>
    </>
  );
}
