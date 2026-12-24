// FlatView.tsx - the antenna picture for browsers that can't show 3D graphics.
//
// It shows the same thing as Viewer3D.tsx, from the same spot, and it turns and zooms the
// same way. The difference is who does the work. Viewer3D hands the job to the computer's
// graphics hardware. Here we do the arithmetic ourselves and draw flat lines, which every
// browser can do, even on an old computer whose graphics keep crashing.
//
// PROGRAM FLOW
//   1. Work out the camera: where it stands and which way it looks.
//   2. For each end of each line, work out where it lands on the flat picture. Things
//      farther away land closer to the middle. That one division is all perspective is.
//   3. Draw the lines: ground first, then the antenna, then the pattern.
//
// JARGON
//   canvas    a blank rectangle on the page that a program can draw on.
//   pointer   the browser's one word for a mouse, a finger or a pen.

import { useEffect, useMemo, useRef, useState } from 'react';
import { antennaParts, aimCamera, COLORS, cross, dot, FIELD_OF_VIEW, groundSquares, measure, patternShape, shouldAim, type Aimed, subtract, toScene, travel, unit, type Point3 } from '../view/scene';
import { PictureCaption, type PictureProps } from './PictureCaption';

/** The camera. "turn" goes around the antenna, and "tilt" goes up and down, both in radians. */
interface Camera { target: Point3; turn: number; tilt: number; distance: number }

const limit = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Which way the camera is from the spot it looks at. */
const standing = (c: Camera): Point3 => [Math.cos(c.tilt) * Math.sin(c.turn), Math.sin(c.tilt), Math.cos(c.tilt) * Math.cos(c.turn)];

export function FlatView({ model, pattern, showPattern, showGrid, units, theme, fitKey }: PictureProps) {
  const sheet = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera | null>(null);

  const view = useMemo(() => measure(model), [model]);
  const square = groundSquares(units, view.radius);
  const gridOn = showGrid && model.ground !== 'free';
  const shape = useMemo(() => (pattern ? patternShape(pattern, view.lobeSize) : null), [pattern, view.lobeSize]);

  // Keep up with the size of the space we're given.
  useEffect(() => {
    const box = sheet.current?.parentElement;
    if (!box) return;
    const watcher = new ResizeObserver(() => setSize({ width: box.clientWidth, height: box.clientHeight }));
    watcher.observe(box);
    return () => watcher.disconnect();
  }, []);

  // Aim the camera when the antenna or the space changes a lot. See shouldAim().
  const aimed = useRef<Aimed>({ key: '', radius: 0, feed: [0, 0, 0] });
  useEffect(() => {
    const key = `${fitKey} ${size.width} ${size.height}`;
    if (!size.width || !size.height || !shouldAim(aimed.current, key, view)) return;
    aimed.current = { key, radius: view.radius, feed: view.feed };
    const { target, direction, distance } = aimCamera(view, size.width / size.height);
    setCamera({ target, distance, turn: Math.atan2(direction[0], direction[2]), tilt: Math.asin(direction[1]) });
  }, [fitKey, size, view]);

  // ---- the drawing itself ----
  useEffect(() => {
    const pen = sheet.current?.getContext('2d');
    if (!pen || !camera || !size.width || !size.height) return;
    const color = COLORS[theme];
    const { width, height } = size;

    // High-resolution screens have more than one dot per unit of page size.
    const sharp = limit(window.devicePixelRatio || 1, 1, 2);
    pen.canvas.width = Math.round(width * sharp);
    pen.canvas.height = Math.round(height * sharp);
    pen.scale(sharp, sharp);
    pen.fillStyle = color.back;
    pen.fillRect(0, 0, width, height);
    pen.lineCap = 'round';
    pen.lineJoin = 'round';

    // The camera's own three directions: toward it, to its right, and up.
    const toward = standing(camera);
    const right = unit(cross([0, 1, 0], toward));
    const up = cross(toward, right);
    const eye = travel(camera.target, toward, camera.distance);
    const closest = camera.distance / 100; // ignore anything nearer than this
    const scale = height / 2 / Math.tan((FIELD_OF_VIEW * Math.PI) / 360);

    /** The same point, measured from the camera: how far right, up, and away. */
    const seen = (p: Point3): Point3 => { const from = subtract(p, eye); return [dot(from, right), dot(from, up), -dot(from, toward)]; };
    /** Where it lands on the picture. Y counts downward on a page, so it flips. */
    const land = (s: Point3): [number, number] => [width / 2 + (s[0] * scale) / s[2], height / 2 - (s[1] * scale) / s[2]];

    /** Add one line to the path being drawn. */
    const addLine = (a: Point3, b: Point3) => {
      let from = seen(a), to = seen(b);
      if (from[2] < closest && to[2] < closest) return; // all of it is behind us
      // Part of it is behind us, so cut it off where it passes the camera.
      const cut = (s: Point3, other: Point3) => travel(s, subtract(other, s), (closest - s[2]) / (other[2] - s[2]));
      if (from[2] < closest) from = cut(from, to);
      else if (to[2] < closest) to = cut(to, from);
      pen.moveTo(...land(from));
      pen.lineTo(...land(to));
    };
    const line = (a: Point3, b: Point3, ink: string, thick: number) => {
      pen.beginPath(); addLine(a, b);
      pen.strokeStyle = ink; pen.lineWidth = thick; pen.stroke();
    };
    const ball = (p: Point3, radius: number, ink: string) => {
      const s = seen(p);
      if (s[2] < closest) return;
      pen.beginPath(); pen.arc(...land(s), Math.max(2.5, (radius * scale) / s[2]), 0, 2 * Math.PI);
      pen.fillStyle = ink; pen.fill();
    };

    // Ground lines. The two through the middle are darker.
    if (gridOn) {
      const half = (square.count / 2) * square.meters;
      for (const middle of [false, true]) {
        pen.beginPath();
        for (let i = -square.count / 2; i <= square.count / 2; i++) {
          if ((i === 0) !== middle) continue;
          const at = i * square.meters;
          addLine([at, 0, -half], [at, 0, half]);
          addLine([-half, 0, at], [half, 0, at]);
        }
        pen.strokeStyle = middle ? color.axis : color.grid; pen.lineWidth = 1; pen.stroke();
      }
    }

    const parts = antennaParts(model, view.radius);
    if (parts.mast) line(...parts.mast, color.mast, 2.5);
    if (parts.boom) line(...parts.boom, color.other, 3);
    for (const [a, b] of parts.spacers) line(a, b, color.spacer, 2);

    // Wires, farthest first, so nearer ones are drawn over them.
    const wires = model.wires.map(w => {
      const a = toScene(w.x1, w.y1, w.z1), b = toScene(w.x2, w.y2, w.z2);
      return { a, b, away: (seen(a)[2] + seen(b)[2]) / 2, ink: w.parasitic ? color.other : color.driven };
    }).sort((one, other) => other.away - one.away);
    for (const w of wires) line(w.a, w.b, w.ink, Math.max(1.25, (2 * parts.thickness * scale) / Math.max(closest, w.away)));
    ball(parts.feed, parts.thickness * 2.6, color.feed);
    for (const r of parts.resistors) ball(r.at, parts.thickness * 2.6, color.resistor);

    // The pattern. Every line is drawn faintly, and then the ones on the near side are
    // drawn again, stronger. A corner is on the near side if its patch of surface faces us.
    if (showPattern && shape) {
      const corner = (i: number): Point3 => [shape.corners[3 * i], shape.corners[3 * i + 1], shape.corners[3 * i + 2]];
      const count = shape.corners.length / 3;
      const places = Array.from({ length: count }, (_, i) => travel(corner(i), parts.feed, 1)); // moved to the feedpoint
      const facing = new Float64Array(count); // above zero means it faces us
      for (let i = 0; i < shape.triangles.length; i += 3) {
        const [a, b, c] = [shape.triangles[i], shape.triangles[i + 1], shape.triangles[i + 2]];
        const outward = cross(subtract(places[b], places[a]), subtract(places[c], places[a]));
        const amount = dot(outward, subtract(eye, places[a]));
        facing[a] += amount; facing[b] += amount; facing[c] += amount;
      }
      pen.strokeStyle = color.pattern; pen.lineWidth = 1;
      for (const nearOnly of [false, true]) {
        pen.beginPath();
        for (let i = 0; i < shape.pairs.length; i += 2) {
          const a = shape.pairs[i], b = shape.pairs[i + 1];
          if (!nearOnly || facing[a] + facing[b] > 0) addLine(places[a], places[b]);
        }
        pen.globalAlpha = nearOnly ? 0.75 : 0.24;
        pen.stroke();
      }
      pen.globalAlpha = 1;
    }
  }, [camera, size, model, view, shape, showPattern, gridOn, square.meters, square.count, theme]);

  // ---- turning and zooming ----
  // Every finger or mouse button that's down, and where it was last.
  const down = useRef(new Map<number, { x: number; y: number }>());
  const move = (dx: number, dy: number, zoom: number) => setCamera(c => c && {
    ...c,
    turn: c.turn - (2 * Math.PI * dx) / size.height, // a full turn takes a drag as long as the picture is tall
    tilt: limit(c.tilt + (2 * Math.PI * dy) / size.height, -1.55, 1.55),
    distance: limit(c.distance * zoom, view.radius * 0.05, view.radius * 60),
  });

  // The wheel and two-finger touches would also move the page, and React can't stop that
  // for us here, so we listen for these two directly.
  const moveNow = useRef(move);
  useEffect(() => { moveNow.current = move; });
  useEffect(() => {
    const box = sheet.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); moveNow.current(0, 0, 0.95 ** -Math.sign(e.deltaY)); };
    const onTouch = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    box.addEventListener('wheel', onWheel, { passive: false });
    box.addEventListener('touchstart', onTouch, { passive: false });
    return () => { box.removeEventListener('wheel', onWheel); box.removeEventListener('touchstart', onTouch); };
  }, []);

  const onPointerMove = (e: React.PointerEvent) => {
    const before = down.current.get(e.pointerId);
    if (!before) return;
    const now = { x: e.clientX, y: e.clientY };
    const other = [...down.current].find(([id]) => id !== e.pointerId)?.[1];
    down.current.set(e.pointerId, now);
    const dx = now.x - before.x, dy = now.y - before.y;
    if (!other) return move(dx, dy, 1);
    // Two fingers: spreading them zooms in, and each does half of the turning.
    const apart = (p: { x: number; y: number }) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
    move(dx / 2, dy / 2, apart(before) / apart(now));
  };
  const letGo = (e: React.PointerEvent) => down.current.delete(e.pointerId);

  return (
    <div className="absolute inset-0 overflow-hidden">
      <PictureCaption squares={gridOn ? square.name : null} />
      <canvas
        ref={sheet}
        role="img"
        aria-label="Drawing of the antenna and its radiation pattern"
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        style={{ touchAction: 'pan-y' }} // one finger up or down still scrolls the page
        onPointerDown={e => { down.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={onPointerMove}
        onPointerUp={letGo}
        onPointerCancel={letGo}
      />
    </div>
  );
}
