import { Canvas } from '@react-three/fiber';
import { ContactShadows, Environment, Html, OrbitControls } from '@react-three/drei';
import { Activity, Bot, CircleDollarSign, Gauge, Pause, Play, ShieldCheck, VolumeX } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import BacktestPanel from './BacktestPanel';
import { AgentConfigPanel } from './AgentConfigPanel';
import { AgentCreationPanel } from './AgentCreationPanel';
import { MemberManagementPanel } from './MemberManagementPanel';
import { OrdersPanel } from './OrdersPanel';
import { ResearchPanel } from './ResearchPanel';
import MarketChart from './MarketChart';
import { vtoApi, ApiRequestError, type ApiAgent, type ApiAutomationStatus, type ApiEvent, type ApiMarketSnapshot, type ApiPortfolio, type ApiRiskStatus } from './api';

type AgentStatus = 'ACTIVE' | 'WATCHING' | 'PAUSED' | 'STOPPED';
type Trader = { id:string; name:string; symbol:string; strategy:string; status:AgentStatus; pnl:number; riskBudgetUsd:number; strategyParameters:Record<string,number>; strategyConfigVersion:number; color:string };
const demoTraders:Trader[]=[
 {id:'agent-01',name:'Atlas',symbol:'BTC/USD',strategy:'Trend following',status:'ACTIVE',pnl:128.42,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#58d6bd'},
 {id:'agent-02',name:'Nova',symbol:'ETH/USD',strategy:'Momentum',status:'ACTIVE',pnl:86.18,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#a78bfa'},
 {id:'agent-03',name:'Sage',symbol:'SOL/USD',strategy:'Mean reversion',status:'WATCHING',pnl:24.60,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#fbbf24'},
 {id:'agent-04',name:'Orion',symbol:'BTC/USD',strategy:'Breakout',status:'ACTIVE',pnl:-18.75,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#60a5fa'},
 {id:'agent-05',name:'Mira',symbol:'ETH/USD',strategy:'Volatility filter',status:'PAUSED',pnl:41.32,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#fb7185'},
 {id:'agent-06',name:'Zen',symbol:'SOL/USD',strategy:'Trend confirmation',status:'ACTIVE',pnl:57.90,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#34d399'},
 {id:'agent-07',name:'Quinn',symbol:'BTC/USD',strategy:'Paper scalper',status:'WATCHING',pnl:12.04,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#f97316'},
 {id:'agent-08',name:'Echo',symbol:'ETH/USD',strategy:'RSI signals',status:'ACTIVE',pnl:69.50,riskBudgetUsd:500,strategyParameters:{},strategyConfigVersion:1,color:'#38bdf8'},
];
const colors = new Map(demoTraders.map(t=>[t.id,t.color]));
function mapAgent(agent:ApiAgent):Trader{return {...agent,pnl:0,color:colors.get(agent.id)??'#58d6bd'};}
function Desk({trader,position,selected,onSelect}:{trader:Trader;position:[number,number,number];selected:boolean;onSelect:()=>void}){
 const screen=trader.status==='ACTIVE'?'#17433e':trader.status==='PAUSED'||trader.status==='STOPPED'?'#402532':'#44391d';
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
function OfficeScene({traders,selected,onSelect}:{traders:Trader[];selected:string;onSelect:(id:string)=>void}){
 const positions=useMemo<[number,number,number][]>(()=>traders.map((_,i)=>[-4.8+(i%4)*3.2,0,-2.4+Math.floor(i/4)*3.6]),[traders]);
 return <>
  <color attach="background" args={['#a8b8c9']}/><fog attach="fog" args={['#a8b8c9',18,34]}/>
  <ambientLight intensity={1.5}/><directionalLight position={[6,10,5]} intensity={2.2} castShadow/><Environment preset="city"/>
  <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.1,0]} receiveShadow><planeGeometry args={[19,12]}/><meshStandardMaterial color="#d6dce3" roughness={.82}/></mesh>
  <mesh position={[0,1.2,-5.8]}><boxGeometry args={[19,2.8,.12]}/><meshStandardMaterial color="#26384b" transparent opacity={.82}/></mesh>
  <mesh position={[0,2.5,-5.68]}><boxGeometry args={[5.6,1.55,.08]}/><meshStandardMaterial color="#0b1322" metalness={.4}/></mesh>
  <Html position={[0,2.5,-5.6]} center transform><div className="wall-screen"><span>VIRTUAL TRADING OFFICE</span><strong>Paper portfolio</strong><b>API / PAPER <small>NO LIVE ORDERS</small></b><div className="wall-bars">{Array.from({length:9},(_,i)=><i key={i} style={{height:`${35+(i*19)%60}%`}}/>)}</div></div></Html>
  {traders.map((t,i)=><Desk key={t.id} trader={t} position={positions[i]} selected={selected===t.id} onSelect={()=>onSelect(t.id)}/>)}
  <ContactShadows position={[0,-.08,0]} opacity={.35} scale={20} blur={2.5} far={5}/>
  <OrbitControls makeDefault target={[0,1,0]} minDistance={7} maxDistance={23} maxPolarAngle={Math.PI/2.05}/>
 </>;
}
export default function App(){
 const [traders,setTraders]=useState<Trader[]>(demoTraders);
 const [selected,setSelected]=useState(demoTraders[0].id);
 const [localPaused,setLocalPaused]=useState(false);
 const [apiRisk,setApiRisk]=useState<ApiRiskStatus|null>(null);
 const [portfolio,setPortfolio]=useState<ApiPortfolio|null>(null);
 const [apiEvents,setApiEvents]=useState<ApiEvent[]>([]);
 const [apiOnline,setApiOnline]=useState(false);
 const [apiError,setApiError]=useState<string|null>(null);
 const [market,setMarket]=useState<ApiMarketSnapshot|null>(null);
 const [automation,setAutomation]=useState<ApiAutomationStatus|null>(null);
 const [actionError,setActionError]=useState<string|null>(null);
 const [authToken,setAuthToken]=useState(()=>sessionStorage.getItem('vto_access_token')??'');
 const [authEmail,setAuthEmail]=useState('');
 const [authAccountId,setAuthAccountId]=useState(()=>sessionStorage.getItem('vto_account_id')??'');
 const [authRole,setAuthRole]=useState(()=>sessionStorage.getItem('vto_role')??'');
 const [authUserId,setAuthUserId]=useState(()=>sessionStorage.getItem('vto_user_id')??'');
 const [accountNotice,setAccountNotice]=useState<string|null>(null);
 const [authPassword,setAuthPassword]=useState('');
 const [authError,setAuthError]=useState<string|null>(null);
 const [authLoading,setAuthLoading]=useState(false);
 useEffect(()=>{
  if(!authToken)return;
  let mounted=true;
  const refresh=async()=>{try{
   const [risk,agents,account,events,quotes,runner]=await Promise.all([vtoApi.riskStatus(),vtoApi.agents(),vtoApi.portfolio(),vtoApi.events(),vtoApi.market(),vtoApi.automation()]);
   if(!mounted)return;
   setApiRisk(risk);setPortfolio(account);setApiEvents(events);setMarket(quotes);setAutomation(runner);setTraders(agents.map(mapAgent));setApiOnline(true);
  }catch(error){if(!mounted)return;if(error instanceof ApiRequestError&&error.status===401){vtoApi.clearSession();setAuthToken('');setAuthError('Your session expired or was revoked. Please sign in again.');setApiOnline(false);return;}setApiError(error instanceof Error?error.message:'The account API is unavailable.');setApiOnline(false);}};
  void refresh();const timer=window.setInterval(()=>void refresh(),5000);
  return()=>{mounted=false;window.clearInterval(timer);};
 },[authToken]);
 const current=traders.find(t=>t.id===selected)??traders[0]??demoTraders[0];
 async function signIn(event:FormEvent){event.preventDefault();setAuthLoading(true);setAuthError(null);try{const session=await vtoApi.login(authEmail,authPassword,authAccountId.trim()||undefined);setAuthToken(sessionStorage.getItem('vto_access_token')??'');setAuthRole(session.user.role);setAuthUserId(session.user.userId);setAuthAccountId(session.user.accountId);setAuthPassword('');setAccountNotice(null);}catch(error){setAuthError(error instanceof Error?error.message:'Sign in failed');}finally{setAuthLoading(false);}}
 async function signOut(){try{await vtoApi.logout();}finally{setAuthToken('');setAuthRole('');setAuthUserId('');setApiOnline(false);}}
 async function createPaperAccount(){try{setActionError(null);const account=await vtoApi.createPaperAccount();setAuthAccountId(account.accountId);setAccountNotice('New paper account created. Sign in again using this account ID: '+account.accountId);await signOut();}catch(error){setActionError(error instanceof Error?error.message:'Account provisioning failed');}}
 const paused=apiOnline&&apiRisk?apiRisk.active:localPaused;
 const totalPnl=portfolio?portfolio.equity-portfolio.startingCash:demoTraders.reduce((sum,t)=>sum+t.pnl,0);
 const equity=portfolio?.equity??10381.21;
 const returnPct=portfolio?((portfolio.equity-portfolio.startingCash)/portfolio.startingCash)*100:3.81;
 const runningCount=apiOnline?traders.filter(t=>t.status==='ACTIVE').length:5;
 async function togglePause(){if(apiOnline){try{setActionError(null);if(paused)await vtoApi.resume();else await vtoApi.killSwitch();setApiRisk(await vtoApi.riskStatus());}catch(error){setActionError(error instanceof Error?error.message:'Risk action failed');}}else setLocalPaused(!localPaused);}
 async function toggleAutomation(){try{setActionError(null);const next=automation?.running?await vtoApi.stopAutomation():await vtoApi.startAutomation();setAutomation(next);}catch(error){setActionError(error instanceof Error?error.message:'Automation action failed');}}
 async function toggleAgent(){try{setActionError(null);const next=current.status==='ACTIVE'?'PAUSED':'ACTIVE';await vtoApi.setAgentStatus(current.id,next);setTraders((await vtoApi.agents()).map(mapAgent));}catch(error){setActionError(error instanceof Error?error.message:'Agent status update failed');}}
 if(!authToken)return <main className="app-shell" style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#0b1220',color:'#e5edf7'}}><form onSubmit={signIn} style={{width:'min(420px,92vw)',padding:32,border:'1px solid #334155',borderRadius:18,background:'#111c2e',display:'grid',gap:14,boxShadow:'0 24px 80px #0008'}}><div style={{fontSize:12,letterSpacing:2,color:'#65d6b4'}}>VIRTUAL TRADING OFFICE</div><h1 style={{margin:0,fontSize:24}}>Sign in to your paper account</h1><p style={{margin:0,color:'#9fb0c4',fontSize:13}}>Authentication is required. Use the owner credentials configured with VTO_BOOTSTRAP_ADMIN_EMAIL and VTO_BOOTSTRAP_ADMIN_PASSWORD.</p><label style={{display:'grid',gap:6,fontSize:13}}>Email<input type="email" required autoComplete="username" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} style={{padding:12,borderRadius:8,border:'1px solid #40516a',background:'#0b1423',color:'#fff'}}/></label><label style={{display:'grid',gap:6,fontSize:13}}>Paper account ID <small style={{color:'#8293a9'}}>Leave blank to use the default account.</small><input type="text" value={authAccountId} onChange={e=>setAuthAccountId(e.target.value)} placeholder="default-paper or paper-[UUID]" style={{padding:12,borderRadius:8,border:'1px solid #40516a',background:'#0b1423',color:'#fff'}}/></label><label style={{display:'grid',gap:6,fontSize:13}}>Password<input type="password" required autoComplete="current-password" value={authPassword} onChange={e=>setAuthPassword(e.target.value)} style={{padding:12,borderRadius:8,border:'1px solid #40516a',background:'#0b1423',color:'#fff'}}/></label>{accountNotice&&<p style={{margin:0,color:'#65d6b4',fontSize:13}}>{accountNotice}</p>}{authError&&<p role="alert" style={{margin:0,color:'#fb7185',fontSize:13}}>{authError}</p>}<button disabled={authLoading} type="submit" style={{padding:12,border:0,borderRadius:8,background:'#4fd1ae',color:'#092019',fontWeight:700,cursor:'pointer'}}>{authLoading?'Signing in…':'Sign in'}</button><small style={{color:'#8293a9'}}>Paper mode only · No broker connection · No real orders</small></form></main>;
 if(!apiOnline)return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#0b1220',color:'#e5edf7',fontFamily:'system-ui'}}><section role="status" style={{width:'min(520px,92vw)',padding:30,border:'1px solid #334155',borderRadius:16,background:'#111c2e',display:'grid',gap:12}}><div style={{color:'#65d6b4',fontSize:12,letterSpacing:2}}>VIRTUAL TRADING OFFICE · ACCOUNT VIEW</div><h1 style={{margin:0,fontSize:23}}>{apiError?'Account API unavailable':'Connecting to your paper account…'}</h1><p style={{color:'#9fb0c4',fontSize:14,margin:0}}>{apiError?apiError:'Validating your session and loading persisted account state.'}</p><p style={{color:'#f7c35d',fontSize:12,margin:0}}>Dashboard metrics, agent state, orders and risk controls are hidden until authoritative API data is available. No demo balances or local-only trading controls are shown here. Automatic reconnection is in progress.</p><button onClick={()=>void signOut()} style={{padding:10,border:'1px solid #40516a',borderRadius:8,background:'#17243a',color:'#e5edf7',cursor:'pointer'}}>Sign out</button></section></main>;
 if(apiOnline&&traders.length===0)return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#0b1220',color:'#e5edf7',fontFamily:'system-ui'}}><section style={{width:'min(560px,92vw)',padding:30,border:'1px solid #334155',borderRadius:16,background:'#111c2e',display:'grid',gap:12}}><div style={{color:'#65d6b4',fontSize:12,letterSpacing:2}}>VIRTUAL TRADING OFFICE · PAPER ACCOUNT</div><h1 style={{margin:0,fontSize:23}}>No agents in this account yet</h1><p style={{color:'#9fb0c4',fontSize:14,margin:0}}>Your account is connected and its persisted portfolio is loaded. Create your first paused agent below; it will not submit orders until you activate it and explicitly start paper automation.</p><AgentCreationPanel online={apiOnline} role={authRole} onCreated={async agent=>{const next=(await vtoApi.agents()).map(mapAgent);setTraders(next);setSelected(agent.id);}}/><button onClick={()=>void signOut()} style={{padding:10,border:'1px solid #40516a',borderRadius:8,background:'#17243a',color:'#e5edf7',cursor:'pointer'}}>Sign out</button></section></main>;
 return <main className="app-shell">
  <header className="topbar"><div className="brand"><div className="brand-mark"><Activity size={18}/></div><div><strong>Virtual Trading Office</strong><span>v0.3.0 · PAPER / LIVE MARKET DATA</span></div></div><div className="live-state"><i style={{background:apiOnline?'#48d6a3':'#f7c35d'}}/> {apiOnline?'API connected · Paper mode':'Local demo · API offline'} <b>· No real orders</b></div><div className="top-profit">{authRole==='OWNER'&&<button onClick={()=>void createPaperAccount()} style={{border:'1px solid #41536a',background:'transparent',color:'#dce7f4',borderRadius:6,padding:'4px 8px',cursor:'pointer'}}>Create paper account</button>}<button onClick={()=>void signOut()} style={{border:'1px solid #41536a',background:'transparent',color:'#dce7f4',borderRadius:6,padding:'4px 8px',cursor:'pointer'}}>Sign out</button><span>{apiOnline?'Paper net P&L':'Demo P&L'}</span><strong className={totalPnl>=0?'positive':'negative'}>{totalPnl>=0?'+':''}${totalPnl.toFixed(2)}</strong><small>{apiOnline?'API ACCOUNT':'SYNTHETIC ONLY'}</small></div></header>
  <section className="metrics">
   <div><span><CircleDollarSign size={15}/> {apiOnline?'Paper equity':'Virtual equity'}</span><strong>${equity.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong><small>{apiOnline?'In-memory paper account':'Seeded demo balance'}</small></div>
   <div><span><Activity size={15}/> {apiOnline?'Account return':'Demo net return'}</span><strong className={returnPct>=0?'positive':'negative'}>{returnPct>=0?'+':''}{returnPct.toFixed(2)}%</strong><small>{apiOnline?'Includes only current ledger valuation':'Mock metric, not performance'}</small></div>
   <div><span><Bot size={15}/> Agents</span><strong>{runningCount} <em>/ {traders.length} configured</em></strong><small>{apiOnline?'Loaded from NestJS API':'Local synthetic agents'}</small></div>
   <div><span><ShieldCheck size={15}/> Risk guard</span><strong className="safe">{apiOnline&&apiRisk?.active?'KILL SWITCH':'PAPER SAFE'}</strong><small>Live execution disabled</small></div>
  </section>
  <section className="market-automation"><div className="market-strip"><div className="market-strip-title"><strong>Market watch</strong><span>{market?.source ?? 'CONNECTING'} · {market?.status ?? 'CONNECTING'} · paper execution only</span></div>{market?.quotes.map(quote=><div className="quote" key={quote.symbol}><span>{quote.symbol}</span><strong>{quote.price.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong><small className={quote.change24hPct>=0?'positive':'negative'}>{quote.change24hPct>=0?'+':''}{quote.change24hPct.toFixed(2)}%</small></div>)}</div><div className="runner-controls"><div><strong>Strategy automation</strong><span>{automation?.running?'RUNNING · PAPER ORDERS AUTO-SUBMITTED':'STOPPED · Awaiting operator start'} · {automation?.ordersSubmitted??0} orders · {automation?.cycles??0} cycles</span></div><button className={automation?.running?'stop':'resume'} disabled={!apiOnline} onClick={()=>void toggleAutomation()}>{automation?.running?<Pause size={15}/>:<Play size={15}/>} {automation?.running?'Stop bots':'Start paper bots'}</button></div>{actionError&&<p className="action-error">{actionError}</p>}</section>
  <MarketChart />
  <AgentCreationPanel online={apiOnline} role={authRole} onCreated={async agent=>{const next=(await vtoApi.agents()).map(mapAgent);setTraders(next);setSelected(agent.id);}}/>
  <MemberManagementPanel online={apiOnline} role={authRole} userId={authUserId}/>
  <OrdersPanel online={apiOnline} role={authRole}/>
  <BacktestPanel />
  <ResearchPanel online={apiOnline} role={authRole} userId={authUserId}/>
  <section className="workspace"><div className="scene-panel">
   <div className="scene-heading"><div><strong>AI Trading Floor</strong><span>Click a trader to inspect · Drag to orbit · Scroll to zoom</span></div><div className="scene-actions"><button title="Sound is muted"><VolumeX size={15}/></button><button onClick={()=>void togglePause()} className={paused?'resume':'stop'}>{paused?<Play size={15}/>:<Pause size={15}/>} {paused?'Resume paper':'Account stop'}</button></div></div>
   <div className="scene-canvas"><Canvas shadows camera={{position:[11,10,13],fov:40}} dpr={[1,1.5]}><OfficeScene traders={traders} selected={selected} onSelect={setSelected}/></Canvas><div className="scene-watermark">3D OFFICE · {apiOnline?'API AGENTS':'SIMULATED AGENTS'}</div></div>
   <div className="floor-legend"><span><i className="green"/> Active</span><span><i className="yellow"/> Watching</span><span><i className="red"/> Paused / stopped</span><span><Gauge size={13}/> {apiOnline?'API event journal':'Synthetic event feed'}</span></div>
  </div><aside className="side-panel">
   <div className="panel-title"><div><strong>Trader profile</strong><span>Selected virtual agent</span></div><small>{current.id}</small></div>
   <div className="profile-card"><div className="avatar" style={{background:current.color}}><Bot size={24}/></div><div><strong>{current.name}</strong><span>{current.strategy}</span><small>{current.symbol}</small></div><em className={`status-pill ${current.status.toLowerCase()}`}>{current.status}</em></div>
   <div className="profile-stats"><div><span>Session P&amp;L</span><strong className={apiOnline?'':'positive'}>{apiOnline?'Ledger-linked':'Demo sample'} </strong></div><div><span>Execution</span><strong>Paper only</strong></div><div><span>Risk budget</span><strong>${current.riskBudgetUsd.toFixed(2)}</strong></div></div><AgentConfigPanel agent={current} online={apiOnline} role={authRole} onSaved={async()=>setTraders((await vtoApi.agents()).map(mapAgent))}/><div className="agent-actions"><button disabled={!apiOnline} onClick={()=>void toggleAgent()}>{current.status==='ACTIVE'?<Pause size={14}/>:<Play size={14}/>} {current.status==='ACTIVE'?'Pause selected agent':'Activate selected agent'}</button><small>Agents in ACTIVE state can generate paper orders when the runner is on.</small></div>
   <div className="panel-title activity-title"><div><strong><Activity size={15}/> Office activity</strong><span>{apiOnline?'Latest backend events':'Illustrative demo events'}</span></div></div>
   <div className="activity-list">{apiOnline?apiEvents.length>0?apiEvents.slice(0,4).map(event=><div key={event.id}><i className={`event-dot ${event.type.includes('REJECT')?'red':event.type.includes('FILL')?'green':'blue'}`}/><section><strong>{event.agentId??'Office system'} · {event.type}</strong><p>{event.message}</p><small>{new Date(event.timestamp).toLocaleTimeString()} · paper API</small></section></div>) :<div className="empty-events">No account events recorded yet.</div>:<><div><i className="event-dot green"/><section><strong>Atlas · BTC/USD</strong><p>Trend signal observed. Demo only; no strategy runner yet.</p><small>Sample event</small></section></div><div><i className="event-dot blue"/><section><strong>Nova · ETH/USD</strong><p>Monitoring momentum confirmation.</p><small>Sample event</small></section></div><div><i className="event-dot yellow"/><section><strong>Sage · SOL/USD</strong><p>No trade. Waiting for strategy conditions.</p><small>Sample event</small></section></div><div><i className="event-dot red"/><section><strong>Risk supervisor</strong><p>Live execution is locked. Paper mode enforced.</p><small>System policy</small></section></div></>}</div>
   <div className="safety-note"><ShieldCheck size={16}/><span><strong>{apiOnline?'Backend paper safety':'Demo safety guard'} enabled</strong><small>{apiOnline?'Public market data only. All orders and fills remain simulated.':'API offline; no exchange execution or real orders.'}</small></span></div>
  </aside></section>
  <footer><span>Virtual Trading Office · Private workstation prototype</span><span>{apiOnline?'API connected · all fills simulated at submitted limit prices.':'All balances, prices, events, and P&L are synthetic.'}</span></footer>
 </main>;
}
