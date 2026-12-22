import { useEffect } from "react";
import { useThree } from "@react-three/fiber";

const FRAME_MS = 1000 / 60;

/**
 * Drives a frameloop="demand" canvas at no more than 60 fps. The agents'
 * limb and turn animations advance a fixed step per rendered frame, so on a
 * 144 Hz display an uncapped loop would play them at 2.4x speed (and spend
 * 2.4x the power) now that the scene is cheap enough to reach it.
 */
export default function FrameDriver() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let raf = 0;
    let next = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      // 1 ms of slack so 60 Hz jitter doesn't drop every other frame.
      if (now < next - 1) return;
      next = Math.max(next + FRAME_MS, now);
      invalidate();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [invalidate]);
  return null;
}
