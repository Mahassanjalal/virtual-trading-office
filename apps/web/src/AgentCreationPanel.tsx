import { useState } from 'react';
import { vtoApi, type ApiAgent } from './api';

const strategies=['Regime trend','Trend following','Momentum','Mean reversion','Breakout','Volatility filter','Paper scalper','RSI signals','Trend confirmation'];
const defaults:Record<string,Record<string,number>>={
 'Regime trend':{fastEmaPeriod:8,slowEmaPeriod:21,atrPeriod:14,minTrendGapPct:0.05,maxAtrPct:1.5},
 'Trend following':{fastEmaPeriod:5,slowEmaPeriod:15},
 'Trend confirmation':{fastEmaPeriod:5,slowEmaPeriod:15},
 'Momentum':{momentumLookback:12,momentumThresholdPct:0.25},
 'Mean reversion':{rsiPeriod:14,rsiOversold:35,rsiOverbought:65},
 'RSI signals':{rsiPeriod:14,rsiOversold:30,rsiOverbought:70},
 'Breakout':{breakoutLookback:20},
 'Volatility filter':{momentumLookback:8,momentumThresholdPct:0.3},
 'Paper scalper':{momentumLookback:4,momentumThresholdPct:0.12},
};
export function AgentCreationPanel({online,role,onCreated}:{online:boolean;role:string;onCreated:(agent:ApiAgent)=>Promise<void>}) {
 const [name,setName]=useState('');
 const [symbol,setSymbol]=useState('BTC/USD');
 const [strategy,setStrategy]=useState('Regime trend');
 const [riskBudget,setRiskBudget]=useState('250');
 const [parameters,setParameters]=useState(JSON.stringify(defaults['Regime trend'],null,2));
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);
 const allowed=['OWNER','ADMIN','OPERATOR'].includes(role);
 async function create(){
  setBusy(true);setError(null);setNotice(null);
  try{
   const parsed:unknown=JSON.parse(parameters);
   if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Strategy parameters must be a JSON object.');
   const values=parsed as Record<string,unknown>;
   if(Object.values(values).some(value=>typeof value!=='number'||!Number.isFinite(value)))throw new Error('Every strategy parameter must be a finite number.');
   const budget=Number(riskBudget);
   if(!Number.isFinite(budget)||budget<1||budget>1000)throw new Error('Risk budget must be between $1 and $1,000.');
   const agent=await vtoApi.createAgent({name:name.trim(),symbol,strategy,strategyParameters:values as Record<string,number>,riskBudgetUsd:budget});
   await onCreated(agent);
   setNotice('Created paused agent '+agent.name+' ('+agent.id+').');
   setName('');
  }catch(e){setError(e instanceof Error?e.message:'Agent creation failed.');}
  finally{setBusy(false);}
 }
 if(!allowed)return null;
 return <section style={{margin:'12px 0',padding:14,border:'1px solid #2a3b52',borderRadius:10,display:'grid',gap:8}}>
  <div style={{display:'flex',justifyContent:'space-between',gap:8}}><strong style={{fontSize:13}}>Create paper agent</strong><small style={{color:'#8293a9'}}>Starts PAUSED</small></div>
  <small style={{color:'#91a5bd'}}>Creates an account-scoped agent with a validated deterministic strategy. It cannot trade until separately activated and automation is operator-started.</small>
  <label style={{fontSize:11,color:'#a8b8ca'}}>Agent name<input value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={32} required disabled={!online} style={{width:'100%',boxSizing:'border-box',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}/></label>
  <label style={{fontSize:11,color:'#a8b8ca'}}>Symbol<select value={symbol} onChange={e=>setSymbol(e.target.value)} disabled={!online} style={{width:'100%',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}><option>BTC/USD</option><option>ETH/USD</option><option>SOL/USD</option></select></label>
  <label style={{fontSize:11,color:'#a8b8ca'}}>Strategy<select value={strategy} onChange={e=>{setStrategy(e.target.value);setParameters(JSON.stringify(defaults[e.target.value],null,2));}} disabled={!online} style={{width:'100%',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}>{strategies.map(s=><option key={s}>{s}</option>)}</select></label>
  <label style={{fontSize:11,color:'#a8b8ca'}}>Risk budget USD<input type="number" min={1} max={1000} step={1} value={riskBudget} onChange={e=>setRiskBudget(e.target.value)} disabled={!online} style={{width:'100%',boxSizing:'border-box',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}/></label>
  <label style={{fontSize:11,color:'#a8b8ca'}}>Strategy parameters JSON<textarea value={parameters} onChange={e=>setParameters(e.target.value)} rows={4} spellCheck={false} disabled={!online} style={{width:'100%',boxSizing:'border-box',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7',fontFamily:'monospace',fontSize:11}}/></label>
  {error&&<p role="alert" style={{margin:0,color:'#fb7185',fontSize:11}}>{error}</p>}
  {notice&&<p role="status" style={{margin:0,color:'#65d6b4',fontSize:11}}>{notice}</p>}
  <button disabled={!online||busy||name.trim().length<2} onClick={()=>void create()} style={{border:'1px solid #328b77',background:'#1e6b5c',color:'#e5edf7',borderRadius:7,padding:'8px 11px',cursor:'pointer',fontSize:12,opacity:!online||busy||name.trim().length<2?0.55:1}}>{busy?'Creating…':'Create paused agent'}</button>
 </section>;
}
