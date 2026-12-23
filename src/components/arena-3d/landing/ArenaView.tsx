import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "@react-three/fiber";
import * as THREE from "three";
import { DynamicBWBatch, StaticBWBatch, type StaticBatchParts } from "../batch/BWBatch";
import ShaderWarmup from "../ShaderWarmup";
import AgentCharacter from "../objects/AgentCharacter";
import {
  ArenaDoor,
  DebugMarkers,
  PingPongBalls,
  TickLoop,
  getAgentCount,
  useTunerAgent,
} from "../tuner/TunerScene";

export const VIEW_W = 700;
export const VIEW_H = 540;
/** Iso camera zoom. Lower = smaller office with more margin around it. */
const ZOOM = 21;

function createCamera() {
  const camera = new THREE.OrthographicCamera(-VIEW_W / 2, VIEW_W / 2, VIEW_H / 2, -VIEW_H / 2, 0.1, 100);
  camera.position.set(8, 10, 10);
  // Half wall height, so the visual mass sits centered rather than the floor.
  camera.lookAt(0, 0.55, 0);
  camera.zoom = ZOOM;
  camera.updateProjectionMatrix();
  return camera;
}

export interface View {
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
}

/**
 * One corner office: its own scene, camera and agent simulation. It doesn't
 * draw itself; ArenaStage renders every registered view with a shared context.
 */
export default function ArenaView({
  office,
  register,
}: {
  office: StaticBatchParts;
  register: (view: View) => () => void;
}) {
  const view = useMemo<View>(() => ({ scene: new THREE.Scene(), camera: createCamera() }), []);
  useLayoutEffect(() => register(view), [register, view]);

  const { cohort, stationIdxByAgent, miscTuning, agentRef, triggerJoin, triggerStandup, triggerDevAction, sendToStation, stations } =
    useTunerAgent({ initialCohort: "arena", initialAmbientAll: true, liveReadouts: false });

  // The office shows as soon as it can. Agents follow when their name-tag font
  // and text shader are ready, and start walking only then.
  const [agentsReady, setAgentsReady] = useState(false);
  const onAgentsReady = useCallback(() => setAgentsReady(true), []);
  const scenes = useCallback(() => [view.scene], [view]);

  // Hide agents until they're sent in through the door on the next frame, so
  // they never appear piled up on the spawn grid.
  useLayoutEffect(() => {
    for (const a of agentRef.current) a.hidden = true;
  }, [agentRef]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      for (let i = 0; i < agentRef.current.length; i++) triggerJoin();
    });
    return () => cancelAnimationFrame(id);
  }, [agentRef, triggerJoin]);

  // Pick a random visible (non-hidden) agent, pop an emoji over their head.
  const onEmoji = useCallback(() => {
    const visible = agentRef.current.flatMap((a, i) => (a.hidden ? [] : [i]));
    if (visible.length === 0) return;
    triggerDevAction(visible[Math.floor(Math.random() * visible.length)], "emoji");
  }, [agentRef, triggerDevAction]);

  // Send the first two idle agents to the ping-pong slots. When both arrive,
  // the tick loop pairs them (same table, opposite side) and starts the game.
  const onPingPong = useCallback(() => {
    const now = Date.now();
    const slots = stations.flatMap((s, i) => (s.pingPongTableUid ? [i] : []));
    if (slots.length < 2) return;
    const idle = agentRef.current.flatMap((a, i) => {
      const busy =
        a.hidden ||
        a.state === "walking" ||
        a.state === "working_out" ||
        a.pingPongTableUid ||
        [a.pingPongUntil, a.standupUntil, a.couchUntil, a.danceUntil].some((until) => (until ?? 0) > now);
      return busy ? [] : [i];
    });
    if (idle.length < 2) return;
    sendToStation(idle[0], slots[0]);
    sendToStation(idle[1], slots[1]);
  }, [agentRef, stations, sendToStation]);

  // The intro's side links fire these window events; every view answers.
  useEffect(() => {
    const handlers: Record<string, () => void> = {
      "arena:conference": () => triggerStandup("conference"),
      "arena:round_table": () => triggerStandup("round_table"),
      "arena:emoji": onEmoji,
      "arena:ping_pong": onPingPong,
    };
    for (const [name, fn] of Object.entries(handlers)) window.addEventListener(name, fn);
    return () => {
      for (const [name, fn] of Object.entries(handlers)) window.removeEventListener(name, fn);
    };
  }, [triggerStandup, onEmoji, onPingPong]);

  return createPortal(
    <>
      <StaticBWBatch parts={office} />
      <Suspense fallback={null}>
        <group visible={agentsReady}>
          <DynamicBWBatch>
            <ArenaDoor large agentsRef={agentRef} />
            {Array.from({ length: getAgentCount(cohort) }, (_, i) => (
              <AgentCharacter
                key={i}
                agentId={`tuner_agent_${i}`}
                agentName={String.fromCharCode(65 + i)}
                rank={i + 1}
                agentsRef={agentRef}
              />
            ))}
            <PingPongBalls agentsRef={agentRef} arcHeight={miscTuning.pingPongArcHeight} />
            <DebugMarkers
              stations={stations}
              stationIdxByAgent={stationIdxByAgent}
              agentRef={agentRef}
              showPaths
              showNav={false}
              navGrid={null}
              cohort={cohort}
            />
          </DynamicBWBatch>
        </group>
        {agentsReady ? (
          <TickLoop agentRef={agentRef} stations={stations} stationIdxByAgent={stationIdxByAgent} />
        ) : (
          <ShaderWarmup scenes={scenes} onReady={onAgentsReady} />
        )}
      </Suspense>
    </>,
    view.scene,
    { camera: view.camera },
  );
}
