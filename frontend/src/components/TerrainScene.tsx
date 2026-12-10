import React, { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Float, Lightformer } from "@react-three/drei";
import * as THREE from "three";

export type TerrainMode = "idle" | "running" | "results";

interface TerrainProps {
  mode: TerrainMode;
  shockNonce: number;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}

function KineticTerrain({ mode, shockNonce, pointerRef }: TerrainProps) {
  const groupRef = useRef<THREE.Group>(null);
  const solidGeomRef = useRef<THREE.PlaneGeometry>(null);
  const wireGeomRef = useRef<THREE.PlaneGeometry>(null);
  const wireMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const shockStartRef = useRef<number>(-10);
  const lastNonceRef = useRef<number>(0);

  const segX = 68;
  const segY = 50;

  const baseCoords = useMemo(() => {
    const g = new THREE.PlaneGeometry(18, 12, segX, segY);
    const pos = g.attributes.position;
    const arr = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      arr[i * 2] = pos.getX(i);
      arr[i * 2 + 1] = pos.getY(i);
    }
    g.dispose();
    return arr;
  }, []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (shockNonce !== lastNonceRef.current) {
      lastNonceRef.current = shockNonce;
      shockStartRef.current = t;
    }

    const isRunning = mode === "running";
    const isResults = mode === "results";
    const isPortrait = state.size.width < 768;

    // Camera reactivity
    const targetCamZ = (isRunning ? 5.25 : isResults ? 6.5 : 6.0) + (isPortrait ? 0.9 : 0);
    const targetCamX = pointerRef.current.x * 0.4;
    const targetCamY = pointerRef.current.y * 0.25 + 0.35;

    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, targetCamX, 0.05);
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, targetCamY, 0.05);
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, targetCamZ, 0.05);
    state.camera.lookAt(0, -0.4, 0);

    if (groupRef.current) {
      const targetY = isResults ? -1.85 : -1.05;
      groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, targetY, 0.05);
      groupRef.current.rotation.z = THREE.MathUtils.lerp(
        groupRef.current.rotation.z,
        pointerRef.current.x * 0.06,
        0.04
      );
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        -1.08 + pointerRef.current.y * 0.07,
        0.04
      );
    }

    if (wireMatRef.current) {
      const targetOp = isRunning ? 0.55 : isResults ? 0.16 : 0.34;
      wireMatRef.current.opacity = THREE.MathUtils.lerp(wireMatRef.current.opacity, targetOp, 0.06);
    }

    const solid = solidGeomRef.current;
    const wire = wireGeomRef.current;
    if (!solid || !wire) return;

    const sPos = solid.attributes.position as THREE.BufferAttribute;
    const wPos = wire.attributes.position as THREE.BufferAttribute;

    const px = pointerRef.current.x * 6.5;
    const py = pointerRef.current.y * 4.5;
    const shockAge = t - shockStartRef.current;
    const shockActive = shockAge >= 0 && shockAge < 3.0;
    const shockRadius = shockAge * 5.2;

    const speed = isRunning ? 1.85 : 0.65;
    const amp = isResults ? 0.24 : isRunning ? 0.58 : 0.42;

    for (let i = 0; i < sPos.count; i++) {
      const x = baseCoords[i * 2];
      const y = baseCoords[i * 2 + 1];

      // Multi-harmonic topographic elevation
      let z =
        Math.sin(x * 0.55 + t * speed) * Math.cos(y * 0.6 - t * speed * 0.7) * amp +
        Math.sin((x + y) * 0.38 - t * speed * 0.5) * (amp * 0.55);

      // Localized cursor elevation ripple
      const dx = x - px;
      const dy = y - py;
      const d2 = dx * dx + dy * dy;
      const cursorBump = Math.exp(-d2 * 0.22) * (0.55 + Math.sin(Math.sqrt(d2) * 3.0 - t * 4.0) * 0.18);
      z += cursorBump;

      // Submission shockwave across the topographic grid
      if (shockActive) {
        const dist = Math.sqrt(x * x + y * y);
        const ring = Math.exp(-Math.pow(dist - shockRadius, 2) * 0.55) * (1 - shockAge / 3.0);
        z += ring * 1.15;
      }

      sPos.setZ(i, z);
      wPos.setZ(i, z + 0.014);
    }

    sPos.needsUpdate = true;
    wPos.needsUpdate = true;
    solid.computeVertexNormals();
  });

  return (
    <Float speed={mode === "running" ? 1.6 : 0.6} rotationIntensity={0.03} floatIntensity={0.12}>
      <group ref={groupRef} position={[0, -1.05, -0.6]} rotation={[-1.08, 0, 0]}>
        <mesh receiveShadow>
          <planeGeometry ref={solidGeomRef} args={[18, 12, segX, segY]} />
          <meshPhysicalMaterial
            color="#111319"
            metalness={0.86}
            roughness={0.28}
            clearcoat={0.7}
            clearcoatRoughness={0.22}
            ior={1.5}
            reflectivity={0.9}
          />
        </mesh>
        <mesh>
          <planeGeometry ref={wireGeomRef} args={[18, 12, segX, segY]} />
          <meshBasicMaterial
            ref={wireMatRef}
            color="#F97316"
            wireframe
            transparent
            opacity={0.34}
          />
        </mesh>
      </group>
    </Float>
  );
}

class CanvasErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export function TerrainCanvas({
  mode,
  shockNonce,
}: {
  mode: TerrainMode;
  shockNonce: number;
}) {
  const pointerRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    function update(cx: number, cy: number) {
      pointerRef.current.x = (cx / window.innerWidth) * 2 - 1;
      pointerRef.current.y = -((cy / window.innerHeight) * 2 - 1);
    }
    function onMove(e: MouseEvent) {
      update(e.clientX, e.clientY);
    }
    function onTouch(e: TouchEvent) {
      if (e.touches[0]) update(e.touches[0].clientX, e.touches[0].clientY);
    }
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("touchmove", onTouch, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchmove", onTouch);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
      <CanvasErrorBoundary>
        <Canvas
          dpr={[1, 2]}
          camera={{ position: [0, 0.35, 6], fov: 45 }}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        >
          <color attach="background" args={["#070709"]} />
          <fog attach="fog" args={["#070709", 5, 14]} />
          <ambientLight intensity={0.2} />
          <directionalLight position={[-4, 6, 3]} intensity={1.2} color="#cbd5e1" />
          <pointLight position={[3, 2, 2]} intensity={2.0} color="#F97316" distance={12} />

          <Environment resolution={256}>
            <Lightformer
              form="rect"
              intensity={2.2}
              color="#e2e8f0"
              position={[-5, 5, 3]}
              scale={[7, 2, 1]}
              target={[0, 0, 0]}
            />
            <Lightformer
              form="rect"
              intensity={3.0}
              color="#F97316"
              position={[5, 1.5, -2]}
              scale={[6, 2, 1]}
              target={[0, -1, 0]}
            />
          </Environment>

          <KineticTerrain mode={mode} shockNonce={shockNonce} pointerRef={pointerRef} />
        </Canvas>
      </CanvasErrorBoundary>
    </div>
  );
}
