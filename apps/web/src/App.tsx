import { Canvas } from '@react-three/fiber';
import { ContactShadows, Environment, Html, OrbitControls } from '@react-three/drei';
import { Activity, Bot, CircleDollarSign, Gauge, Pause, Play, ShieldCheck, VolumeX } from 'lucide-react';
import { useMemo, useState } from 'react';

type AgentStatus = 'ACTIVE' | 'WATCHING' | 'PAUSED';
type Trader = { id:string; name:string; symbol:string; strategy:string; status:AgentStatus; pnl:number; color:string };
const traders:Trader[]=[
 {id:'agent-01',name:'Atlas',symbol:'BTC/USD',strategy:'Trend following',status:'ACTIVE',pnl:128.42,color:'#58d6bd'},
 {id:'agent-02',name:'Nova',symbol:'ETH/USD',strategy:'Momentum',status:'ACTIVE',pnl:86.18,color:'#a78bfa'},
 {id:'agent-03',name:'Sage',symbol:'SOL/USD',strategy:'Mean reversion',status:'WATCHING',pnl:24.60,color:'#fbbf24'},
 {id:'agent-04',name:'Orion',symbol:'BTC/USD',strategy:'Breakout',status:'ACTIVE',pnl:-18.75,color:'#60a5fa'},
 {id:'agent-05',name:'Mira',symbol:'ETH/USD',strategy:'Volatility filter',status:'PAUSED',pnl:41.32,color:'#fb7185'},
 {id:'agent-06',name:'Zen',symbol:'SOL/USD',strategy:'Trend confirmation',status:'ACTIVE',pnl:57.90,color:'#34d399'},
 {id:'agent-07',name:'Quinn',symbol:'BTC/USD',strategy:'Paper scalper',status:'WATCHING',pnl:12.04,color:'#f97316'},
 {id:'agent-08',name:'Echo',symbol:'ETH/USD',strategy:'RSI signals',status:'ACTIVE',pnl:69.50,color:'#38bdf8'},
];

function Desk({trader,position,selected,onSelect}:{trader:Trader;position:[number,number,number];selected:boolean;onSelect:()=>void}){
 const screen=trader.status==='ACTIVE'?'#17433e':trader.status==='PAUSED'?'#402532':'#44391d';
 return <group position={position} onClick={onSelect}>
  <mesh position={[0,.72,0]} castShadow><boxGeometry args={[1.45,.12,.82]}/><meshStandardMaterial color={selected?'#d9e7f4':'#aab9c8'} roughness={.45}/></mesh>
  <mesh position={[0,.37,.03]}><boxGeometry args={[.12,.68,.12]}/><meshStandardMaterial color="#687b8e"/></mesh>
  <mesh position={[0,1.12,-.22]} rotation={[-.12,0,0]}><boxGeometry args={[.72,.43,.055]}/><meshStandardMaterial color="#111827" metalness={.4}/></mesh>
  <mesh position={[0,1.12,-.185]} rotation={[-.12,0,0]}><planeGeometry args={[.63,.34]}/><meshBasicMaterial color={screen}/></mesh>
  <mesh position={[0,.12,.5]}><cylinderGeometry args={[.23,.23,.08,20]}/><meshStandardMaterial color="#344256"/></mesh>
  <mesh position={[0,.43,.5]}><capsuleGeometry args={[.13,.28,4,8]}/><meshStandardMaterial color={trader.color}/></mesh>
  <mesh position={[0,.75,.38]}><sphereGeometry args={[.13,16,16]}/><meshStandardMaterial color="#d9b49b"/></mesh>
  <Html position={[0,1.62,.18]} center distanceFactor={10} occlude><button className={`agent-tag ${selected?'selected':''}`} onClick={e=>{e.stopPropagation();onSelect()}}><i style={{background:trader.color}}/>{trader.name}<small>{trader.symbol}</small></button></Html>
 </group>;
}
function OfficeScene({selected,onSelect}:{selected:string;onSelect:(id:string)=>void}){
 const positions=useMemo<[number,number,number][]>(()=>traders.map((_,i)=>[-4.8+(i%4)*3.2,0,-2.4+Math.floor(i/4)*3.6]),[]);
 return <>
  <color attach="background" args={['#a8b8c9']}/><fog attach="fog" args={['#a8b8c9',18,34]}/>
  <ambientLight intensity={1.5}/><directionalLight position={[6,10,5]} intensity={2.2} castShadow/><Environment preset="city"/>
  <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.1,0]} receiveShadow><planeGeometry args={[19,12]}/><meshStandardMaterial color="#d6dce3" roughness={.82}/></mesh>
  <mesh position={[0,1.2,-5.8]}><boxGeometry args={[19,2.8,.12]}/><meshStandardMaterial color="#26384b" transparent opacity={.82}/></mesh>
  <mesh position={[0,2.5,-5.68]}><boxGeometry args={[5.6,1.55,.08]}/><meshStandardMaterial color="#0b1322" metalness={.4}/></mesh>
  <Html position={[0,2.5,-5.6]} center transform><div className="wall-screen"><span>VIRTUAL TRADING OFFICE</span><strong>Paper portfolio</strong><b>+$381.21 <small>DEMO P&amp;L</small></b><div className="wall-bars">{Array.from({length:9},(_,i)=><i key={i} style={{height:`${35+(i*19)%60}%`}}/>)}</div></div></Html>
  {traders.map((t,i)=><Desk key={t.id} trader={t} position={positions[i]} selected={selected===t.id} onSelect={()=>onSelect(t.id)}/>)}
  <ContactShadows position={[0,-.08,0]} opacity={.35} scale={20} blur={2.5} far={5}/>
  <OrbitControls makeDefault target={[0,1,0]} minDistance={7} maxDistance={23} maxPolarAngle={Math.PI/2.05}/>
 </>;
}
export default function App(){
 const [selected,setSelected]=useState(traders[0].id);const [paused,setPaused]=useState(false);
 const current=traders.find(t=>t.id===selected)??traders[0];const pnl=traders.reduce((sum,t)=>sum+t.pnl,0);
 return <main className="app-shell">
  <header className="topbar"><div className="brand"><div className="brand-mark"><Activity size={18}/></div><div><strong>Virtual Trading Office</strong><span>v0.1.0 · PAPER / SYNTHETIC DEMO</span></div></div><div className="live-state"><i/> Simulation active <b>· No real orders</b></div><div className="top-profit"><span>Demo P&amp;L</span><strong className="positive">+${pnl.toFixed(2)}</strong><small>SIMULATED ONLY</small></div></header>
  <section className="metrics">
   <div><span><CircleDollarSign size={15}/> Virtual equity</span><strong>$10,381.21</strong><small>Seeded paper account</small></div>
   <div><span><Activity size={15}/> Demo net return</span><strong className="positive">+3.81%</strong><small>Mock metrics, not performance</small></div>
   <div><span><Bot size={15}/> Agents</span><strong>{paused?'0':'5'} <em>/ 8 running</em></strong><small>3 watching or paused</small></div>
   <div><span><ShieldCheck size={15}/> Risk guard</span><strong className="safe">PAPER SAFE</strong><small>Live execution disabled</small></div>
  </section>
  <section className="workspace"><div className="scene-panel">
   <div className="scene-heading"><div><strong>AI Trading Floor</strong><span>Click a trader to inspect · Drag to orbit · Scroll to zoom</span></div><div className="scene-actions"><button title="Sound is muted"><VolumeX size={15}/></button><button onClick={()=>setPaused(!paused)} className={paused?'resume':'stop'}>{paused?<Play size={15}/>:<Pause size={15}/>} {paused?'Resume demo':'Pause demo'}</button></div></div>
   <div className="scene-canvas"><Canvas shadows camera={{position:[11,10,13],fov:40}} dpr={[1,1.5]}><OfficeScene selected={selected} onSelect={setSelected}/></Canvas><div className="scene-watermark">3D OFFICE · SIMULATED AGENTS</div></div>
   <div className="floor-legend"><span><i className="green"/> Active</span><span><i className="yellow"/> Watching</span><span><i className="red"/> Paused</span><span><Gauge size={13}/> Synthetic event feed</span></div>
  </div><aside className="side-panel">
   <div className="panel-title"><div><strong>Trader profile</strong><span>Selected virtual agent</span></div><small>{current.id}</small></div>
   <div className="profile-card"><div className="avatar" style={{background:current.color}}><Bot size={24}/></div><div><strong>{current.name}</strong><span>{current.strategy}</span><small>{current.symbol}</small></div><em className={`status-pill ${current.status.toLowerCase()}`}>{current.status}</em></div>
   <div className="profile-stats"><div><span>Session P&amp;L</span><strong className={current.pnl>=0?'positive':'negative'}>{current.pnl>=0?'+':''}${current.pnl.toFixed(2)}</strong></div><div><span>Execution</span><strong>Paper only</strong></div><div><span>Risk budget</span><strong>$500.00</strong></div></div>
   <div className="panel-title activity-title"><div><strong><Activity size={15}/> Office activity</strong><span>Illustrative events · not live market activity</span></div></div>
   <div className="activity-list"><div><i className="event-dot green"/><section><strong>Atlas · BTC/USD</strong><p>Trend signal observed. Paper risk checks passed.</p><small>2 sec ago · simulated</small></section></div><div><i className="event-dot blue"/><section><strong>Nova · ETH/USD</strong><p>Monitoring momentum confirmation.</p><small>18 sec ago · simulated</small></section></div><div><i className="event-dot yellow"/><section><strong>Sage · SOL/USD</strong><p>No trade. Waiting for strategy conditions.</p><small>42 sec ago · simulated</small></section></div><div><i className="event-dot red"/><section><strong>Risk supervisor</strong><p>Live execution is locked. Paper mode enforced.</p><small>System policy</small></section></div></div>
   <div className="safety-note"><ShieldCheck size={16}/><span><strong>Safety guard enabled</strong><small>Demo data only. No exchange connection, API keys, or real orders.</small></span></div>
  </aside></section>
  <footer><span>Virtual Trading Office · Private workstation prototype</span><span>All balances, prices, events, and P&amp;L are synthetic.</span></footer>
 </main>;
}
