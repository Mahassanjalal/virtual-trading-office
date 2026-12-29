import { useEffect, useState } from 'react';
import { vtoApi, type ApiAgent, type ApiStrategyConfigRevision } from './api';

interface AgentConfigPanelProps {
  agent: ApiAgent;
  online: boolean;
  role: string;
  onSaved: () => Promise<void>;
}

export function AgentConfigPanel({agent,online,role,onSaved}:AgentConfigPanelProps) {
  const [parameters,setParameters]=useState(JSON.stringify(agent.strategyParameters??{},null,2));
  const [riskBudget,setRiskBudget]=useState(String(agent.riskBudgetUsd));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const [history,setHistory]=useState<ApiStrategyConfigRevision[]>([]);
  const canEdit=['OWNER','ADMIN','OPERATOR'].includes(role);

  useEffect(()=>{
    let active=true;
    setParameters(JSON.stringify(agent.strategyParameters??{},null,2));
    setRiskBudget(String(agent.riskBudgetUsd));
    setError(null);setNotice(null);
    void vtoApi.agentConfigHistory(agent.id).then(rows=>{if(active)setHistory(rows);}).catch(()=>{if(active)setHistory([]);});
    return()=>{active=false;};
  },[agent.id,agent.strategyConfigVersion,agent.riskBudgetUsd,agent.strategyParameters]);

  async function save(){
    setBusy(true);setError(null);setNotice(null);
    try{
      const parsed:unknown=JSON.parse(parameters);
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Strategy parameters must be a JSON object.');
      const values=parsed as Record<string,unknown>;
      if(Object.values(values).some(value=>typeof value!=='number'||!Number.isFinite(value)))throw new Error('Every strategy parameter must be a finite number.');
      const budget=Number(riskBudget);
      if(!Number.isFinite(budget)||budget<1||budget>1000)throw new Error('Risk budget must be between $1 and $1,000.');
      const updated=await vtoApi.updateAgentConfig(agent.id,{strategyParameters:values as Record<string,number>,riskBudgetUsd:budget});
      setNotice('Saved as config version '+updated.strategyConfigVersion+'. Automation uses this version on its next cycle.');
      await onSaved();
    }catch(e){setError(e instanceof Error?e.message:'Unable to save agent configuration.');}
    finally{setBusy(false);}
  }

  return <section style={{marginTop:14,padding:12,border:'1px solid #2a3b52',borderRadius:10,display:'grid',gap:8}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:8}}><strong style={{fontSize:12}}>Strategy configuration</strong><small style={{color:'#8293a9'}}>v{agent.strategyConfigVersion}</small></div>
    <small style={{color:'#91a5bd'}}>Supported fields depend on strategy. API validates bounds and writes an immutable history/audit revision.</small>
    <label style={{fontSize:11,color:'#a8b8ca'}}>Strategy parameters JSON<textarea value={parameters} onChange={e=>setParameters(e.target.value)} rows={4} spellCheck={false} disabled={!canEdit||!online} style={{width:'100%',boxSizing:'border-box',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7',fontFamily:'monospace',fontSize:11}}/></label>
    <label style={{fontSize:11,color:'#a8b8ca'}}>Agent risk budget USD<input type="number" min={1} max={1000} step={1} value={riskBudget} onChange={e=>setRiskBudget(e.target.value)} disabled={!canEdit||!online} style={{width:'100%',boxSizing:'border-box',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}/></label>
    {error&&<p role="alert" style={{margin:0,color:'#fb7185',fontSize:11}}>{error}</p>}
    {notice&&<p role="status" style={{margin:0,color:'#65d6b4',fontSize:11}}>{notice}</p>}
    {history.length>0&&<div style={{display:'grid',gap:5}}><small style={{color:'#91a5bd'}}>Recent immutable revisions</small>{history.slice(0,5).map(item=><div key={item.configVersion} style={{fontSize:10,color:'#8293a9',display:'flex',justifyContent:'space-between',gap:8}}><span>v{item.configVersion} · budget ${item.riskBudgetUsd.toFixed(2)}</span><span>{new Date(item.createdAt).toLocaleString()}</span></div>)}</div>}
    {canEdit&&<button disabled={!online||busy} onClick={()=>void save()} style={{border:'1px solid #328b77',background:'#1e6b5c',color:'#e5edf7',borderRadius:7,padding:'8px 11px',cursor:'pointer',fontSize:12,opacity:!online||busy?0.55:1}}>{busy?'Saving…':'Save config revision'}</button>}
  </section>;
}
