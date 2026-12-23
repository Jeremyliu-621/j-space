import { Suspense } from "react";
import { createRoot, extend } from "@react-three/fiber";
import * as THREE from "three";
import { StaticScene, getArenaStations } from "../src/components/arena-3d/tuner/TunerScene";
import { bakeStatic } from "../src/components/arena-3d/batch/BatchBuffers";
import { encodeBakedScene } from "../src/components/arena-3d/batch/bakedScene";

/** Mounts the real office components against a renderer that draws nothing, then merges them. */
export async function bakeArena(): Promise<Uint8Array> {
  extend(THREE as never);
  const noop = () => {};
  const gl = {
    render: noop, setPixelRatio: noop, setSize: noop, dispose: noop, forceContextLoss: noop,
    shadowMap: {}, renderLists: { dispose: noop },
    xr: { addEventListener: noop, removeEventListener: noop },
  };
  const canvas = { width: 1, height: 1, style: {}, addEventListener: noop, removeEventListener: noop };
  const root = createRoot(canvas as never);
  await root.configure({
    gl: gl as never,
    frameloop: "never",
    size: { width: 1, height: 1, top: 0, left: 0 },
  });

  const { items, clusters } = getArenaStations();
  const group = await new Promise<THREE.Group>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("arena furniture never finished loading")), 30_000);
    root.render(
      <Suspense fallback={null}>
        <group ref={(g) => { if (g) { clearTimeout(timer); resolve(g); } }}>
          <StaticScene cohort="arena" items={items} clusters={clusters} />
        </group>
      </Suspense>,
    );
  });
  group.updateWorldMatrix(true, true);
  const buffers = bakeStatic(group);
  if (!buffers) throw new Error("the arena contains something that can't be merged");
  root.unmount();
  return encodeBakedScene(buffers);
}
