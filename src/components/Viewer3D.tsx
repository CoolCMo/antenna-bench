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
//
// The sizes, colors and positions come from view/scene.ts, which FlatView.tsx also uses.
// FlatView is the plain drawing people get when their browser can't do 3D.

import { Canvas, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Pattern, Wire } from '../types';
import { aimCamera, antennaParts, COLORS, FIELD_OF_VIEW, groundSquares, measure, patternShape, shouldAim, type Aimed, toScene, type Point3, type View } from '../view/scene';
import { PictureCaption, type PictureProps } from './PictureCaption';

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
    const { corners, triangles, pairs } = patternShape(pattern, size);
    const points = new THREE.Float32BufferAttribute(corners, 3);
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
  const aimed = useRef<Aimed>({ key: '', radius: 0, feed: [0, 0, 0] });
  const key = `${fitKey} ${size.width} ${size.height}`;

  useEffect(() => {
    if (!controls || !(camera instanceof THREE.PerspectiveCamera)) return;

    if (!shouldAim(aimed.current, key, view)) return;
    aimed.current = { key, radius: view.radius, feed: view.feed };

    const { target, direction, distance } = aimCamera(view, size.width / size.height);
    camera.position.set(...target).addScaledVector(new THREE.Vector3(...direction), distance);
    // oxlint-disable-next-line react/immutability -- three.js cameras are meant to be changed in place
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    controls.target.set(...target);
    controls.update();
    invalidate(); // ask for a fresh picture
  }, [key, view, size, camera, controls, invalidate]);

  return null; // draws nothing; it only moves the camera
}

/**
 * Notices when the graphics crash while the 3D view is up. Usually the browser repairs the
 * picture within a second. If it hasn't after three, we say it's gone, and Viewer3D gives way to the plain drawing.
 */
function CrashWatch({ setGone }: { setGone: (gone: boolean) => void }) {
  const canvas = useThree(state => state.gl.domElement);
  useEffect(() => {
    let timer = 0;
    const onLost = () => { timer = window.setTimeout(() => setGone(true), 3000); };
    const onRestored = () => window.clearTimeout(timer);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      window.clearTimeout(timer);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [canvas, setGone]);
  return null;
}

// ---------------------------------------------------------------------------
// The main component
// ---------------------------------------------------------------------------
export function Viewer3D({ model, pattern, showPattern, showGrid, units, theme, fitKey }: PictureProps) {
  // Throwing an error hands the job to the nearest <ErrorBoundary>. Ours, in App.tsx, looks
  // for the word "WebGL" and puts the plain drawing here instead.
  const [gone, setGone] = useState(false);
  if (gone) throw new Error('WebGL stopped working');

  const color = COLORS[theme];
  const view = measure(model);
  const parts = antennaParts(model, view.radius);
  const { feed: feedAt, thickness } = parts;
  const square = groundSquares(units, view.radius);

  const gridOn = showGrid && model.ground !== 'free';

  return (
    <>
    <PictureCaption squares={gridOn ? square.name : null} />
    <Canvas
      camera={{ fov: FIELD_OF_VIEW }}
      dpr={[1, 2]} // sharp on high-resolution screens, capped at 2x to save work
      frameloop="demand" // redraw only when something changes, which saves battery
      style={{ touchAction: 'pan-y' }} // see TouchRules
    >
      <color attach="background" args={[color.back]} />

      {/* "condition && <Thing/>" means: show Thing only when condition is true. */}
      {gridOn && (
        <gridHelper key={`${square.name}-${square.count}-${theme}`} args={[square.meters * square.count, square.count, color.axis, color.grid]} />
      )}

      {/* Mast, from the ground up to the feedpoint */}
      {parts.mast && <Line points={parts.mast} color={color.mast} lineWidth={2.5} />}

      {/* Yagi or Moxon boom, and Moxon tip insulators */}
      {parts.boom && <Line points={parts.boom} color={color.other} lineWidth={3} />}
      {parts.spacers.map((ends, i) => <Line key={i} points={ends} color={color.spacer} lineWidth={2} />)}

      {model.wires.map(w => <AntennaWire key={w.tag} wire={w} thickness={thickness} color={w.parasitic ? color.other : color.driven} />)}

      {/* Feedpoint */}
      <mesh position={feedAt}>
        <sphereGeometry args={[thickness * 2.6, 20, 20]} />
        <meshBasicMaterial color={color.feed} />
      </mesh>

      {/* Terminating resistor */}
      {parts.resistors.map(r => (
        <mesh key={r.tag} position={r.at}>
          <sphereGeometry args={[thickness * 2.6, 20, 20]} />
          <meshBasicMaterial color={color.resistor} />
        </mesh>
      ))}

      {showPattern && pattern && <PatternMesh pattern={pattern} center={feedAt} size={view.lobeSize} color={color.pattern} />}

      <OrbitControls makeDefault enableDamping touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }} />
      <TouchRules />
      <CrashWatch setGone={setGone} />
      <FitCamera view={view} fitKey={fitKey} />
    </Canvas>
    </>
  );
}
