import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import FrameDriver from "../FrameDriver";
import ShaderWarmup from "../ShaderWarmup";
import { useStaticBatch } from "../batch/BWBatch";
import type { BakedScene } from "../batch/bakedScene";
import { useLoaded } from "../../../lib/hooks/useLoaded";
import ArenaView, { VIEW_H, VIEW_W, type View } from "./ArenaView";
import { loadBakedArena } from "./loadBakedArena";

// Start the download with the chunk, not on first render.
loadBakedArena().catch(() => {}); // reported by useLoaded() below

const BLEED_X = 280;
const BLEED_Y = 220;
const CORNERS: CSSProperties[] = [
  { top: -BLEED_Y, left: -BLEED_X },
  { top: -BLEED_Y, right: -BLEED_X },
  { bottom: -BLEED_Y, left: -BLEED_X },
  { bottom: -BLEED_Y, right: -BLEED_X },
];
const COLS = 2;
const ROWS = Math.ceil(CORNERS.length / COLS);

/** How long a corner stays loaded offscreen: long enough that a quick scroll
 *  away and back keeps its state, short enough to free memory after that. */
const UNMOUNT_DELAY_MS = 5000;

interface Slot {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  inView: boolean;
  mounted: boolean;
}

/** The visible part of a corner: a plain 2D canvas the stage copies frames to. */
function Corner({
  position,
  canvasRef,
  onChange,
}: {
  position: CSSProperties;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onChange: (change: Partial<Slot>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    const io = new IntersectionObserver(
      ([{ isIntersecting }]) => {
        window.clearTimeout(timer);
        onChange(isIntersecting ? { inView: true, mounted: true } : { inView: false });
        if (!isIntersecting) timer = window.setTimeout(() => onChange({ mounted: false }), UNMOUNT_DELAY_MS);
      },
      { rootMargin: "50px" },
    );
    io.observe(ref.current!);
    return () => {
      io.disconnect();
      window.clearTimeout(timer);
    };
  }, [onChange]);

  return (
    <div
      ref={ref}
      style={{ position: "absolute", width: VIEW_W, height: VIEW_H, overflow: "hidden", zIndex: 2, ...position }}
    >
      <canvas ref={canvasRef} style={{ display: "block", width: VIEW_W, height: VIEW_H }} />
    </div>
  );
}

/** Draws every view into its cell of the shared canvas, then copies each cell out. */
function AtlasRenderer({ views, slots }: { views: RefObject<Map<number, View>>; slots: RefObject<Slot[]> }) {
  // A priority above 0 replaces R3F's own render call.
  useFrame(({ gl }) => {
    const visible = [...views.current].filter(([i]) => slots.current[i].inView);
    gl.autoClear = false;
    gl.setScissorTest(true);
    for (const [i, { scene, camera }] of visible) {
      const x = (i % COLS) * VIEW_W;
      const y = Math.floor(i / COLS) * VIEW_H;
      gl.setViewport(x, y, VIEW_W, VIEW_H);
      gl.setScissor(x, y, VIEW_W, VIEW_H);
      gl.clear();
      gl.render(scene, camera);
    }
    const w = VIEW_W * gl.getPixelRatio();
    const h = VIEW_H * gl.getPixelRatio();
    for (const [i] of visible) {
      const canvas = slots.current[i].canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) continue;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      // GL counts rows from the bottom, drawImage from the top.
      const row = ROWS - 1 - Math.floor(i / COLS);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(gl.domElement, (i % COLS) * w, row * h, w, h, 0, 0, w, h);
    }
  }, 1);
  return null;
}

interface AtlasProps {
  baked: BakedScene;
  slots: Slot[];
  slotsRef: RefObject<Slot[]>;
}

function Views({ baked, slots, slotsRef, onWarm, warm }: AtlasProps & { onWarm: () => void; warm: boolean }) {
  const office = useStaticBatch(baked);
  const views = useRef(new Map<number, View>());
  const [registrars] = useState(() =>
    CORNERS.map((_, i) => (view: View) => {
      views.current.set(i, view);
      return () => {
        views.current.delete(i);
      };
    }),
  );
  const scenes = useCallback(() => [...views.current.values()].map((v) => v.scene), []);

  return (
    <>
      {slots.map(
        (slot, i) =>
          slot.mounted && <ArenaView key={i} office={office} register={registrars[i]} />,
      )}
      <AtlasRenderer views={views} slots={slotsRef} />
      {warm ? slots.some((s) => s.inView) && <FrameDriver /> : <ShaderWarmup scenes={scenes} onReady={onWarm} />}
    </>
  );
}

/** The offscreen WebGL canvas. Unmounting it frees the context. */
function Atlas(props: AtlasProps) {
  // Hold the first frame until the shaders are compiled.
  const [warm, setWarm] = useState(false);
  const onWarm = useCallback(() => setWarm(true), []);
  return (
    // Zero-size and clipped, so it can't be seen or make the page scrollable.
    <div aria-hidden style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
      <Canvas
        style={{ width: COLS * VIEW_W, height: ROWS * VIEW_H }}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        // Capped so HiDPI doesn't multiply the cost of decorative scenes.
        dpr={[1, 1.5]}
        frameloop={warm ? "demand" : "never"}
        // Keep the area around each office transparent; R3F defaults to opaque.
        onCreated={({ gl }) => gl.setClearAlpha(0)}
      >
        <Views {...props} warm={warm} onWarm={onWarm} />
      </Canvas>
    </div>
  );
}

/**
 * The four corner offices, drawn with one WebGL context. A context per corner
 * would mean creating, compiling and uploading everything four times.
 */
export default function ArenaStage() {
  const baked = useLoaded(loadBakedArena);
  const c0 = useRef<HTMLCanvasElement>(null);
  const c1 = useRef<HTMLCanvasElement>(null);
  const c2 = useRef<HTMLCanvasElement>(null);
  const c3 = useRef<HTMLCanvasElement>(null);
  const [slots, setSlots] = useState<Slot[]>(() =>
    [c0, c1, c2, c3].map((canvasRef) => ({ canvasRef, inView: true, mounted: true })),
  );
  // The render loop reads this without re-subscribing.
  const slotsRef = useRef(slots);
  useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);
  const [onChange] = useState(() =>
    CORNERS.map((_, i) => (change: Partial<Slot>) =>
      setSlots((prev) => prev.map((s, j) => (j === i ? { ...s, ...change } : s))),
    ),
  );

  return (
    <>
      {CORNERS.map((position, i) => (
        <Corner key={i} position={position} canvasRef={slots[i].canvasRef} onChange={onChange[i]} />
      ))}
      {baked && slots.some((s) => s.mounted) && <Atlas baked={baked} slots={slots} slotsRef={slotsRef} />}
    </>
  );
}
