"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { RefObject } from "react";
import * as THREE from "three";

/**
 * صحنهٔ سه‌بعدی هیرو لندینگ (React Three Fiber v9 + Three.js):
 * یک هستهٔ چندوجهی درخشان با حلقه‌های مداری و اشکال آموزشی شناور.
 * فقط در هیرو لندینگ استفاده می‌شود، lazy بارگذاری می‌شود و با خروج از دید
 * frameloop آن متوقف می‌شود تا GPU بی‌دلیل کار نکند.
 */

const SHAPES: Array<{
  pos: [number, number, number];
  color: string;
  scale: number;
  speed: number;
  phase: number;
  kind: "octa" | "box" | "dodeca" | "sphere" | "tetra" | "torus";
}> = [
  { pos: [-2.05, 1.3, 0.4], color: "#2de2c5", scale: 0.3, speed: 0.9, phase: 0.2, kind: "octa" },
  { pos: [2.15, 1.55, -0.3], color: "#f6c56b", scale: 0.3, speed: 0.7, phase: 1.4, kind: "box" },
  { pos: [2.0, -1.5, 0.5], color: "#a78bfa", scale: 0.3, speed: 0.8, phase: 2.6, kind: "dodeca" },
  { pos: [-2.1, -1.4, 0.3], color: "#7aa2ff", scale: 0.24, speed: 1.05, phase: 3.3, kind: "sphere" },
  { pos: [0.15, 2.3, -0.5], color: "#f6c56b", scale: 0.26, speed: 0.95, phase: 4.1, kind: "tetra" },
  { pos: [-0.35, -2.3, 0.4], color: "#2de2c5", scale: 0.24, speed: 0.75, phase: 5.2, kind: "torus" },
];

function ShapeGeometry({ kind }: { kind: (typeof SHAPES)[number]["kind"] }) {
  if (kind === "octa") return <octahedronGeometry args={[1, 0]} />;
  if (kind === "box") return <boxGeometry args={[1.15, 1.15, 1.15]} />;
  if (kind === "dodeca") return <dodecahedronGeometry args={[1, 0]} />;
  if (kind === "sphere") return <sphereGeometry args={[1, 24, 24]} />;
  if (kind === "tetra") return <tetrahedronGeometry args={[1, 0]} />;
  return <torusGeometry args={[0.85, 0.32, 12, 28]} />;
}

function SceneContents() {
  const root = useRef<THREE.Group>(null);
  const core = useRef<THREE.Group>(null);
  const ringA = useRef<THREE.Mesh>(null);
  const ringB = useRef<THREE.Mesh>(null);
  const shapeRefs = useRef<Array<THREE.Mesh | null>>([]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const dt = Math.min(delta, 0.05);
    if (root.current) {
      const targetY = state.pointer.x * 0.32;
      const targetX = -state.pointer.y * 0.22;
      root.current.rotation.y = THREE.MathUtils.lerp(root.current.rotation.y, targetY, 0.045);
      root.current.rotation.x = THREE.MathUtils.lerp(root.current.rotation.x, targetX, 0.045);
    }
    if (core.current) {
      core.current.rotation.y += dt * 0.22;
      core.current.rotation.x += dt * 0.07;
      const pulse = 1 + Math.sin(t * 1.2) * 0.015;
      core.current.scale.setScalar(pulse);
    }
    if (ringA.current) ringA.current.rotation.z += dt * 0.16;
    if (ringB.current) ringB.current.rotation.z -= dt * 0.12;
    shapeRefs.current.forEach((mesh, index) => {
      const config = SHAPES[index];
      if (!mesh || !config) return;
      mesh.position.y = config.pos[1] + Math.sin(t * config.speed + config.phase) * 0.22;
      mesh.position.x = config.pos[0] + Math.cos(t * config.speed * 0.6 + config.phase) * 0.08;
      mesh.rotation.x += dt * 0.28;
      mesh.rotation.y += dt * 0.36;
    });
  });

  return (
    <group ref={root}>
      <ambientLight intensity={0.85} />
      <directionalLight position={[5, 6, 6]} intensity={2.4} color="#dbe6ff" />
      <pointLight position={[-5, -3, 3]} intensity={38} distance={14} decay={2} color="#8b5cf6" />
      <pointLight position={[4, -4, 2]} intensity={24} distance={12} decay={2} color="#2de2c5" />

      <group ref={core}>
        <mesh>
          <icosahedronGeometry args={[1.38, 1]} />
          <meshStandardMaterial
            color="#1a2b6b"
            roughness={0.24}
            metalness={0.62}
            emissive="#16307f"
            emissiveIntensity={0.55}
            flatShading
          />
        </mesh>
        <mesh scale={1.035}>
          <icosahedronGeometry args={[1.38, 1]} />
          <meshBasicMaterial color="#8ab0ff" wireframe transparent opacity={0.42} />
        </mesh>
        <mesh scale={0.62}>
          <icosahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            color="#2f5bff"
            emissive="#3b63f5"
            emissiveIntensity={0.9}
            roughness={0.2}
            metalness={0.4}
            transparent
            opacity={0.5}
          />
        </mesh>
      </group>

      <mesh ref={ringA} rotation={[1.18, 0.2, 0.25]}>
        <torusGeometry args={[2.05, 0.022, 10, 120]} />
        <meshStandardMaterial
          color="#a78bfa"
          emissive="#8b5cf6"
          emissiveIntensity={0.85}
          roughness={0.3}
          metalness={0.4}
        />
      </mesh>
      <mesh ref={ringB} rotation={[1.42, -0.5, -0.5]}>
        <torusGeometry args={[2.42, 0.016, 10, 120]} />
        <meshStandardMaterial
          color="#5eead4"
          emissive="#2dd4bf"
          emissiveIntensity={0.75}
          roughness={0.3}
          metalness={0.3}
          transparent
          opacity={0.8}
        />
      </mesh>

      {SHAPES.map((shape, index) => (
        <mesh
          key={index}
          ref={(node) => {
            shapeRefs.current[index] = node;
          }}
          position={shape.pos}
          scale={shape.scale}
        >
          <ShapeGeometry kind={shape.kind} />
          <meshStandardMaterial
            color={shape.color}
            emissive={shape.color}
            emissiveIntensity={0.28}
            roughness={0.3}
            metalness={0.35}
          />
        </mesh>
      ))}
    </group>
  );
}

export default function HeroScene({ active = true }: { active?: boolean }) {
  const containerRef: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  return (
    <div ref={containerRef} className="h-full w-full" aria-hidden>
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [0, 0, 6.5], fov: 42 }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        frameloop={active ? "always" : "never"}
      >
        <SceneContents />
      </Canvas>
    </div>
  );
}
