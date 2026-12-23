import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";

const POLL_MS = 16;
/** Start rendering anyway if the driver never reports the shaders as ready. */
const MAX_WAIT_MS = 4000;

/**
 * Compiles the given scenes' shaders in the background and calls onReady when
 * they can be used without waiting. Rendering before then makes the first
 * frame block the main thread on the compiler.
 *
 * Mount it once the scenes are complete: three keys shaders on the number of
 * lights, so adding or removing one afterwards wastes the warmup.
 */
export default function ShaderWarmup({ scenes, onReady }: { scenes: () => THREE.Scene[]; onReady: () => void }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    const drawn: THREE.Object3D[] = [];
    for (const scene of scenes()) {
      scene.traverse((o) => {
        // Batched originals are on no layer: never drawn, so never compiled.
        if ("material" in o && o.layers.mask !== 0) drawn.push(o);
      });
    }
    // One compile call for the lot. Assigned rather than add()ed, which would
    // move the objects out of the scene.
    const list = new THREE.Object3D();
    list.children = drawn;
    gl.compile(list, camera);

    // Not gl.compileAsync(): its polling can't be cancelled, and throws if the
    // canvas unmounts while it's still waiting.
    const deadline = performance.now() + MAX_WAIT_MS;
    const poll = window.setInterval(() => {
      const programs = (gl.info.programs ?? []) as unknown as { isReady(): boolean }[];
      if (!programs.every((p) => p.isReady()) && performance.now() < deadline) return;
      window.clearInterval(poll);
      onReady();
    }, POLL_MS);
    return () => window.clearInterval(poll);
  }, [gl, camera, scenes, onReady]);

  return null;
}
