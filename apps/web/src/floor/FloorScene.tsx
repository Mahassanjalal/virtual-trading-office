import { memo, useEffect, useMemo, useRef, type ElementRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { ApiMarketSnapshot, ApiPortfolio } from '../api';
import type { FloorAgent, FloorExchange } from './chat';
import { actorHome, deskSlot, huddleSpot, type Vec2, type Vec3 } from './layout';

export type CameraMode = 'overview' | 'follow' | 'top';

export interface FloorSceneProps {
  agents: FloorAgent[];
  selectedId: string;
  onSelect: (id: string) => void;
  exchanges: FloorExchange[];
  bubbles: Record<string, string>;
  talkingIds: Set<string>;
  automationRunning: boolean;
  killSwitch: boolean;
  portfolio: ApiPortfolio | null;
  market: ApiMarketSnapshot | null;
  cameraMode: CameraMode;
  reducedMotion: boolean;
  positionsRef: MutableRefObject<Map<string, Vec3>>;
}

function lerpAngle(current: number, target: number, amount: number): number {
  let delta = (target - current + Math.PI) % (Math.PI * 2);
  if (delta < 0) delta += Math.PI * 2;
  delta -= Math.PI;
  return current + delta * amount;
}

const Room = memo(function Room() {
  const windowZ = [-4.1, -0.9, 2.3];
  return <group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.7]} receiveShadow>
      <planeGeometry args={[19.5, 12.6]} />
      <meshStandardMaterial color="#102237" roughness={0.86} metalness={0.08} />
    </mesh>
    <gridHelper args={[19.2, 24, '#21425f', '#162c45']} position={[0, 0.015, -0.7]} scale={[1, 1, 0.64]} />
    <mesh position={[0, 1.9, -6.6]} receiveShadow>
      <boxGeometry args={[19.7, 3.8, 0.24]} /><meshStandardMaterial color="#0c1b2e" roughness={0.9} />
    </mesh>
    <mesh position={[-9.82, 1.9, -0.7]} receiveShadow>
      <boxGeometry args={[0.24, 3.8, 12.6]} /><meshStandardMaterial color="#0d1d32" roughness={0.9} />
    </mesh>
    <mesh position={[9.82, 1.9, -0.7]} receiveShadow>
      <boxGeometry args={[0.24, 3.8, 12.6]} /><meshStandardMaterial color="#0d1d32" roughness={0.9} />
    </mesh>
    <mesh position={[0, 0.16, -6.46]}>
      <boxGeometry args={[19.4, 0.08, 0.06]} /><meshStandardMaterial color="#2b6f8f" emissive="#2b6f8f" emissiveIntensity={0.45} />
    </mesh>
    {[-9.66, 9.66].map(x => windowZ.map(z => <group key={`${x}-${z}`} position={[x, 2.05, z]}>
      <mesh rotation={[0, x < 0 ? Math.PI / 2 : -Math.PI / 2, 0]}>
        <planeGeometry args={[2.1, 1.5]} />
        <meshStandardMaterial color="#17416b" emissive="#2f7fbf" emissiveIntensity={0.55} roughness={0.2} />
      </mesh>
      <mesh position={[x < 0 ? 0.03 : -0.03, 0, 0]}>
        <boxGeometry args={[0.05, 1.5, 0.06]} /><meshStandardMaterial color="#0a1626" />
      </mesh>
    </group>))}
    {[[-4.4, -2.6], [4.4, -2.6], [-4.4, 1.6], [4.4, 1.6]].map(([x, z]) => <mesh key={`${x}-${z}`} position={[x, 3.5, z]}>
      <boxGeometry args={[4.6, 0.07, 0.32]} /><meshBasicMaterial color="#cdeeff" />
    </mesh>)}
  </group>;
});

function Plant({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  return <group position={position} scale={scale}>
    <mesh position={[0, 0.22, 0]} castShadow>
      <cylinderGeometry args={[0.22, 0.17, 0.44, 16]} /><meshStandardMaterial color="#26384d" roughness={0.7} />
    </mesh>
    <mesh position={[0, 0.62, 0]} castShadow>
      <sphereGeometry args={[0.32, 12, 12]} /><meshStandardMaterial color="#1f6b55" roughness={0.85} />
    </mesh>
    <mesh position={[0.2, 0.84, 0.05]}>
      <sphereGeometry args={[0.2, 10, 10]} /><meshStandardMaterial color="#2b8a6c" roughness={0.85} />
    </mesh>
    <mesh position={[-0.18, 0.8, -0.08]}>
      <sphereGeometry args={[0.18, 10, 10]} /><meshStandardMaterial color="#23765d" roughness={0.85} />
    </mesh>
  </group>;
}

const Lounge = memo(function Lounge() {
  return <group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[6.4, 0.025, -4.55]}>
      <planeGeometry args={[4.4, 2.6]} /><meshStandardMaterial color="#18324c" roughness={0.95} />
    </mesh>
    <group position={[6.4, 0, -5.0]}>
      <mesh position={[0, 0.32, 0]} castShadow>
        <boxGeometry args={[2.5, 0.34, 0.86]} /><meshStandardMaterial color="#254868" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.72, -0.36]} castShadow>
        <boxGeometry args={[2.5, 0.66, 0.22]} /><meshStandardMaterial color="#1d3a56" roughness={0.8} />
      </mesh>
      {[-1.16, 1.16].map(x => <mesh key={x} position={[x, 0.5, 0]} castShadow>
        <boxGeometry args={[0.22, 0.56, 0.86]} /><meshStandardMaterial color="#1d3a56" roughness={0.8} />
      </mesh>)}
    </group>
    <mesh position={[6.4, 0.33, -3.85]} castShadow>
      <cylinderGeometry args={[0.52, 0.58, 0.08, 24]} /><meshStandardMaterial color="#3a5674" roughness={0.5} metalness={0.2} />
    </mesh>
    <mesh position={[6.4, 0.16, -3.85]}>
      <cylinderGeometry args={[0.07, 0.1, 0.28, 12]} /><meshStandardMaterial color="#1a2c42" />
    </mesh>
    <mesh position={[6.25, 0.4, -3.8]}>
      <cylinderGeometry args={[0.05, 0.045, 0.1, 14]} /><meshStandardMaterial color="#58d6bd" />
    </mesh>
    <Plant position={[8.55, 0, -5.2]} />
    <Plant position={[-8.6, 0, 3.8]} />
    <Plant position={[-8.6, 0, -5.2]} scale={0.82} />
  </group>;
});

const WallScreen = memo(function WallScreen({ portfolio, market, agents, automationRunning, killSwitch }: {
  portfolio: ApiPortfolio | null; market: ApiMarketSnapshot | null; agents: FloorAgent[];
  automationRunning: boolean; killSwitch: boolean;
}) {
  const equity = portfolio?.equity ?? 0;
  const pnl = portfolio ? portfolio.equity - portfolio.startingCash : 0;
  const activeCount = agents.filter(agent => agent.status === 'ACTIVE').length;
  return <Html transform position={[0, 2.32, -6.44]} distanceFactor={5.4} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
    <div className="wall-screen">
      <div className="wall-screen-head">
        <span>VIRTUAL TRADING OFFICE</span>
        <b>{killSwitch ? 'KILL SWITCH' : automationRunning ? 'BOTS RUNNING' : 'PAPER STANDBY'}</b>
      </div>
      <div className="wall-screen-main">
        <div>
          <small>PAPER EQUITY</small>
          <strong>${equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          <em className={pnl >= 0 ? 'up' : 'down'}>{pnl >= 0 ? '+' : '-'}${Math.abs(pnl).toFixed(2)} · {activeCount} active agents</em>
        </div>
        <div className="wall-quotes">
          {(market?.quotes ?? []).map(quote => <span key={quote.symbol}>
            <i>{quote.symbol}</i>
            <b>${quote.price.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>
            <em className={quote.change24hPct >= 0 ? 'up' : 'down'}>{quote.change24hPct >= 0 ? '+' : ''}{quote.change24hPct.toFixed(2)}%</em>
          </span>)}
        </div>
      </div>
      <div className="wall-bars">
        {Array.from({ length: 20 }, (_, index) => <i key={index} style={{ height: `${28 + ((index * 37 + agents.length * 11) % 64)}%` }} />)}
      </div>
    </div>
  </Html>;
});

const FloorBoard = memo(function FloorBoard() {
  return <Html transform position={[-7.7, 1.85, -6.42]} distanceFactor={5} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
    <div className="floor-board">
      <span>FLOOR NOTES</span>
      <ol>
        <li>Paper only. Live execution stays locked.</li>
        <li>Every order passes an independent risk check.</li>
        <li>Agents talk. The engine decides.</li>
        <li>Ledger reconciles before every order.</li>
      </ol>
    </div>
  </Html>;
});

const Workstation = memo(function Workstation({ position, color, status, selected }: {
  position: Vec3; color: string; status: FloorAgent['status']; selected: boolean;
}) {
  const statusColor = status === 'ACTIVE' ? '#39d6b0' : status === 'WATCHING' ? '#f7c35d' : '#fb7185';
  const screenGlow = status === 'ACTIVE' ? 1.15 : status === 'WATCHING' ? 0.7 : 0.25;
  return <group position={position}>
    <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
      <boxGeometry args={[1.6, 0.09, 0.88]} /><meshStandardMaterial color="#2c4059" roughness={0.55} metalness={0.25} />
    </mesh>
    <mesh position={[0, 0.76, 0.445]}>
      <boxGeometry args={[1.6, 0.025, 0.03]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
    </mesh>
    {[-0.7, 0.7].map(x => <mesh key={`f${x}`} position={[x, 0.36, 0.32]} castShadow>
      <boxGeometry args={[0.07, 0.72, 0.07]} /><meshStandardMaterial color="#1d2c40" metalness={0.4} />
    </mesh>)}
    {[-0.7, 0.7].map(x => <mesh key={`b${x}`} position={[x, 0.36, -0.32]}>
      <boxGeometry args={[0.07, 0.72, 0.07]} /><meshStandardMaterial color="#1d2c40" metalness={0.4} />
    </mesh>)}
    <mesh position={[0, 0.88, -0.22]}>
      <cylinderGeometry args={[0.05, 0.08, 0.22, 16]} /><meshStandardMaterial color="#1a283b" />
    </mesh>
    <mesh position={[0, 1.22, -0.24]} rotation={[-0.1, 0, 0]} castShadow>
      <boxGeometry args={[0.86, 0.5, 0.05]} /><meshStandardMaterial color="#0b1422" metalness={0.5} roughness={0.3} />
    </mesh>
    <mesh position={[0, 1.22, -0.205]} rotation={[-0.1, 0, 0]}>
      <planeGeometry args={[0.78, 0.42]} /><meshStandardMaterial color="#0f2f3c" emissive={statusColor} emissiveIntensity={screenGlow} roughness={0.4} />
    </mesh>
    {[0.08, 0, -0.08].map((offset, index) => <mesh key={index} position={[-0.08 + index * 0.04, 1.3 + offset, -0.178]} rotation={[-0.1, 0, 0]}>
      <planeGeometry args={[0.42 - index * 0.08, 0.025]} /><meshBasicMaterial color="#c8fff1" transparent opacity={0.55} />
    </mesh>)}
    <mesh position={[-0.05, 0.775, 0.16]}>
      <boxGeometry args={[0.56, 0.025, 0.2]} /><meshStandardMaterial color="#0f1c2c" />
    </mesh>
    <mesh position={[0.52, 0.82, 0.1]}>
      <cylinderGeometry args={[0.055, 0.05, 0.12, 14]} /><meshStandardMaterial color={color} />
    </mesh>
    <mesh position={[-0.56, 0.775, -0.05]} rotation={[0, 0.3, 0]}>
      <boxGeometry args={[0.26, 0.02, 0.18]} /><meshStandardMaterial color="#d8e3ee" />
    </mesh>
    <group position={[0, 0, -0.78]}>
      <mesh position={[0, 0.46, 0]} castShadow>
        <boxGeometry args={[0.56, 0.09, 0.52]} /><meshStandardMaterial color="#1d2e44" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.82, -0.26]} castShadow>
        <boxGeometry args={[0.52, 0.68, 0.08]} /><meshStandardMaterial color="#223650" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.22, 0]}>
        <cylinderGeometry args={[0.045, 0.045, 0.42, 12]} /><meshStandardMaterial color="#16243a" />
      </mesh>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.3, 0.3, 0.04, 18]} /><meshStandardMaterial color="#16243a" />
      </mesh>
    </group>
    {selected && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0.6]}>
      <ringGeometry args={[0.92, 1.02, 48]} /><meshBasicMaterial color="#7ff3da" transparent opacity={0.75} />
    </mesh>}
  </group>;
});

interface ActorProps {
  agent: FloorAgent;
  index: number;
  base: Vec3;
  target: Vec3;
  lookAt?: Vec2;
  selected: boolean;
  bubble?: string;
  talking: boolean;
  automationRunning: boolean;
  reducedMotion: boolean;
  onSelect: (id: string) => void;
  positionsRef: MutableRefObject<Map<string, Vec3>>;
}

const AgentActor = memo(function AgentActor({
  agent, index, base, target, lookAt, selected, bubble, talking, automationRunning, reducedMotion, onSelect, positionsRef,
}: ActorProps) {
  const root = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const led = useRef<THREE.MeshStandardMaterial>(null);
  const position = useRef(new THREE.Vector3(base[0], 0, base[2]));
  const yaw = useRef(0);
  const phase = index * 1.73;

  useFrame((state, delta) => {
    const group = root.current;
    if (!group) return;
    const step = Math.min(delta, 0.05);
    const time = state.clock.elapsedTime;
    const dx = target[0] - position.current.x;
    const dz = target[2] - position.current.z;
    const distance = Math.hypot(dx, dz);
    const moving = !reducedMotion && distance > 0.035;
    if (moving) {
      const stride = Math.min(distance, 2.3 * step);
      position.current.x += (dx / distance) * stride;
      position.current.z += (dz / distance) * stride;
      yaw.current = lerpAngle(yaw.current, Math.atan2(dx, dz), 1 - Math.exp(-step * 11));
    } else {
      const desiredYaw = lookAt ? Math.atan2(lookAt[0] - position.current.x, lookAt[1] - position.current.z) : 0;
      yaw.current = lerpAngle(yaw.current, desiredYaw, 1 - Math.exp(-step * 6));
    }
    group.position.set(position.current.x, moving ? Math.abs(Math.sin(time * 9 + phase)) * 0.05 : 0, position.current.z);
    group.rotation.y = yaw.current;
    positionsRef.current.set(agent.id, [position.current.x, 0, position.current.z]);

    const active = agent.status === 'ACTIVE';
    const typing = active && automationRunning && !moving && !talking;
    const wave = talking && !moving ? (Math.sin(time * 5.5 + phase) + 1) / 2 : 0;
    if (torso.current) {
      torso.current.position.y = reducedMotion || moving ? 0 : Math.sin(time * 1.8 + phase) * 0.012;
      torso.current.rotation.z = moving && !reducedMotion ? Math.sin(time * 9 + phase) * 0.035 : 0;
    }
    if (armL.current) {
      armL.current.rotation.x = reducedMotion ? 0
        : typing ? -0.95 + Math.sin(time * 12 + phase) * 0.22
        : moving ? Math.sin(time * 9 + phase) * 0.55
        : talking ? -1.45 - wave * 0.35
        : -0.12 + Math.sin(time * 1.6 + phase) * 0.05;
    }
    if (armR.current) {
      armR.current.rotation.x = reducedMotion ? 0
        : typing ? -0.95 + Math.sin(time * 12 + phase + 1.3) * 0.22
        : moving ? -Math.sin(time * 9 + phase) * 0.55
        : talking ? -0.7 - (1 - wave) * 0.5
        : -0.12 - Math.sin(time * 1.6 + phase) * 0.05;
    }
    if (head.current) {
      head.current.rotation.y = reducedMotion ? 0 : moving ? 0 : Math.sin(time * 0.8 + phase) * (talking ? 0.2 : 0.07);
      head.current.rotation.x = typing ? 0.24 : Math.sin(time * 1.2 + phase) * 0.03;
    }
    if (ring.current) {
      const scale = talking && !reducedMotion ? 1 + Math.sin(time * 6 + phase) * 0.09 : 1;
      ring.current.scale.set(scale, scale, 1);
    }
    if (led.current) led.current.emissiveIntensity = active ? 1.5 + Math.sin(time * 3.2 + phase) * 0.5 : 0.45;
  });

  return <group ref={root} position={base}
    onClick={event => { event.stopPropagation(); onSelect(agent.id); }}
    onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
    onPointerOut={() => { document.body.style.cursor = 'auto'; }}>
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
      <ringGeometry args={[0.37, 0.45, 36]} />
      <meshBasicMaterial color={selected ? '#7ff3da' : agent.color} transparent opacity={selected ? 0.95 : 0.4} />
    </mesh>
    {selected && <pointLight position={[0, 1.2, 0.5]} intensity={6} distance={3.2} color={agent.color} />}
    <group ref={torso}>
      <mesh position={[-0.11, 0.3, 0]} castShadow>
        <capsuleGeometry args={[0.075, 0.36, 4, 10]} /><meshStandardMaterial color="#1c2c42" roughness={0.7} />
      </mesh>
      <mesh position={[0.11, 0.3, 0]} castShadow>
        <capsuleGeometry args={[0.075, 0.36, 4, 10]} /><meshStandardMaterial color="#1c2c42" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.86, 0]} castShadow>
        <capsuleGeometry args={[0.22, 0.42, 6, 14]} /><meshStandardMaterial color="#2a3f5c" roughness={0.55} metalness={0.15} />
      </mesh>
      <mesh position={[0, 0.98, 0.2]}>
        <boxGeometry args={[0.16, 0.1, 0.04]} /><meshStandardMaterial color={agent.color} emissive={agent.color} emissiveIntensity={0.9} />
      </mesh>
      <mesh position={[-0.29, 1.17, 0]} castShadow>
        <sphereGeometry args={[0.1, 12, 12]} /><meshStandardMaterial color={agent.color} roughness={0.5} />
      </mesh>
      <mesh position={[0.29, 1.17, 0]} castShadow>
        <sphereGeometry args={[0.1, 12, 12]} /><meshStandardMaterial color={agent.color} roughness={0.5} />
      </mesh>
      <group ref={armL} position={[-0.31, 1.14, 0]}>
        <mesh position={[-0.02, -0.2, 0]} castShadow>
          <capsuleGeometry args={[0.06, 0.3, 4, 10]} /><meshStandardMaterial color="#24374f" roughness={0.6} />
        </mesh>
        <mesh position={[-0.02, -0.4, 0]}>
          <sphereGeometry args={[0.065, 10, 10]} /><meshStandardMaterial color="#e3d3c3" />
        </mesh>
      </group>
      <group ref={armR} position={[0.31, 1.14, 0]}>
        <mesh position={[0.02, -0.2, 0]} castShadow>
          <capsuleGeometry args={[0.06, 0.3, 4, 10]} /><meshStandardMaterial color="#24374f" roughness={0.6} />
        </mesh>
        <mesh position={[0.02, -0.4, 0]}>
          <sphereGeometry args={[0.065, 10, 10]} /><meshStandardMaterial color="#e3d3c3" />
        </mesh>
      </group>
      <group ref={head} position={[0, 1.5, 0]}>
        <mesh castShadow>
          <sphereGeometry args={[0.2, 20, 20]} /><meshStandardMaterial color="#e7d2bf" roughness={0.65} />
        </mesh>
        <mesh position={[0, 0.02, 0.17]}>
          <boxGeometry args={[0.28, 0.085, 0.06]} />
          <meshStandardMaterial ref={led} color="#07131f" emissive={agent.color} emissiveIntensity={1.4} toneMapped={false} />
        </mesh>
        <mesh position={[-0.2, 0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.07, 0.018, 8, 16]} /><meshStandardMaterial color="#0e1c2c" metalness={0.5} />
        </mesh>
        <mesh position={[0.11, 0.22, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.14, 8]} /><meshStandardMaterial color="#8aa2bd" />
        </mesh>
        <mesh position={[0.11, 0.3, 0]}>
          <sphereGeometry args={[0.035, 10, 10]} /><meshBasicMaterial color={agent.color} />
        </mesh>
      </group>
    </group>
    <Html position={[0, 2.02, 0]} center distanceFactor={7.5} zIndexRange={[12, 0]}>
      <button type="button" className={`agent-tag${selected ? ' selected' : ''}`}
        onClick={event => { event.stopPropagation(); onSelect(agent.id); }}>
        <i style={{ background: agent.color }} />
        <span>{agent.name}</span>
        <small>{agent.symbol} · {agent.status}</small>
      </button>
    </Html>
    {bubble && <Html key={bubble} position={[0, 2.92, 0]} center distanceFactor={8.5} zIndexRange={[30, 20]} style={{ pointerEvents: 'none' }}>
      <div className="speech-bubble" style={{ borderColor: agent.color }}>
        <span style={{ color: agent.color }}>{agent.name}</span>
        {bubble}
      </div>
    </Html>}
  </group>;
});

function CameraRig({ mode, selectedId, positionsRef }: {
  mode: CameraMode; selectedId: string; positionsRef: MutableRefObject<Map<string, Vec3>>;
}) {
  const controlsRef = useRef<ElementRef<typeof OrbitControls>>(null);
  const { camera } = useThree();
  const desiredPosition = useRef(new THREE.Vector3(9.6, 8.6, 13.2));
  const desiredTarget = useRef(new THREE.Vector3(0, 1.0, -0.8));

  useEffect(() => {
    if (mode === 'overview') {
      desiredPosition.current.set(9.6, 8.6, 13.2);
      desiredTarget.current.set(0, 1.0, -0.8);
    } else if (mode === 'top') {
      desiredPosition.current.set(0.01, 17.5, 3.4);
      desiredTarget.current.set(0, 0, 0.1);
    }
  }, [mode]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const release = () => {
      if (mode === 'follow') return;
      desiredPosition.current.copy(camera.position);
      desiredTarget.current.copy(controls.target);
    };
    controls.addEventListener('start', release);
    return () => { controls.removeEventListener('start', release); };
  }, [camera, mode]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const ease = 1 - Math.exp(-delta * 3);
    if (mode === 'follow' && selectedId) {
      const spot = positionsRef.current.get(selectedId);
      if (spot) {
        desiredTarget.current.set(spot[0], 1.05, spot[2]);
        desiredPosition.current.set(spot[0] + 5.4, 5.4, spot[2] + 7.8);
      }
    }
    camera.position.lerp(desiredPosition.current, ease);
    controls.target.lerp(desiredTarget.current, ease);
    controls.update();
  });

  return <OrbitControls ref={controlsRef} makeDefault enableDamping dampingFactor={0.08}
    minDistance={6} maxDistance={28} maxPolarAngle={Math.PI / 2.04} minPolarAngle={0.22} target={[0, 1.0, -0.8]} />;
}

export function FloorCanvas(props: FloorSceneProps) {
  const { agents, exchanges, bubbles, talkingIds, selectedId, onSelect, automationRunning, killSwitch,
    portfolio, market, cameraMode, reducedMotion, positionsRef } = props;

  const layout = useMemo(() => agents.map((agent, index) => {
    const home = actorHome(index);
    const exchange = exchanges.find(item => item.aId === agent.id || item.bId === agent.id);
    if (!exchange) return { id: agent.id, home, target: home, lookAt: undefined as Vec2 | undefined };
    if (exchange.aId === agent.id) {
      const listenerIndex = agents.findIndex(item => item.id === exchange.bId);
      const listenerHome = actorHome(listenerIndex >= 0 ? listenerIndex : 0);
      const spot = huddleSpot(home, listenerHome);
      return { id: agent.id, home, target: spot.target, lookAt: spot.lookAt };
    }
    const speakerIndex = agents.findIndex(item => item.id === exchange.aId);
    const speakerHome = actorHome(speakerIndex >= 0 ? speakerIndex : 0);
    return { id: agent.id, home, target: home, lookAt: [speakerHome[0], speakerHome[2]] as Vec2 };
  }), [agents, exchanges]);

  return <Canvas shadows camera={{ position: [9.6, 8.6, 13.2], fov: 42, near: 0.1, far: 90 }}
    dpr={[1, 1.5]} gl={{ antialias: true, powerPreference: 'high-performance' }} className="floor-canvas">
    <color attach="background" args={['#08131f']} />
    <fog attach="fog" args={['#08131f', 22, 46]} />
    <ambientLight intensity={0.85} color="#cfe6ff" />
    <hemisphereLight args={['#9cc7ff', '#0a1422', 0.75]} />
    <directionalLight position={[8, 14, 8]} intensity={2.1} color="#fff1dc" castShadow
      shadow-mapSize-width={1024} shadow-mapSize-height={1024}
      shadow-camera-left={-13} shadow-camera-right={13} shadow-camera-top={11} shadow-camera-bottom={-11} shadow-camera-far={40} />
    <pointLight position={[-7, 3.1, -2]} intensity={28} distance={13} color="#39d6b0" />
    <pointLight position={[7, 3.1, 3]} intensity={24} distance={13} color="#ffb86b" />
    <Room />
    {cameraMode === 'overview' && <>
      <WallScreen portfolio={portfolio} market={market} agents={agents} automationRunning={automationRunning} killSwitch={killSwitch} />
      <FloorBoard />
    </>}
    <Lounge />
    {agents.map((agent, index) => <Workstation key={agent.id} position={deskSlot(index)} color={agent.color} status={agent.status} selected={selectedId === agent.id} />)}
    {agents.map((agent, index) => {
      const slot = layout[index];
      return <AgentActor key={agent.id} agent={agent} index={index} base={slot.home} target={slot.target} lookAt={slot.lookAt}
        selected={selectedId === agent.id} bubble={bubbles[agent.id]} talking={talkingIds.has(agent.id)}
        automationRunning={automationRunning} reducedMotion={reducedMotion} onSelect={onSelect} positionsRef={positionsRef} />;
    })}
    {agents.length === 0 && <Html position={[0, 1.6, 0]} center>
      <div className="floor-empty">No agents in this account yet. Create one on the Agents page.</div>
    </Html>}
    <ContactShadows position={[0, 0.02, -0.4]} opacity={0.45} scale={26} blur={2.4} far={5} />
    <CameraRig mode={cameraMode} selectedId={selectedId} positionsRef={positionsRef} />
  </Canvas>;
}
