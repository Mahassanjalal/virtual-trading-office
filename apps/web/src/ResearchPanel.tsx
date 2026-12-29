import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { vtoApi, type ApiResearchProposal } from './api';

interface ResearchPanelProps {
  online: boolean;
  role: string;
  userId: string;
}

const inputStyle: CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: 10, borderRadius: 8,
  border: '1px solid #40516a', background: '#0b1423', color: '#e5edf7',
};
const verificationColor: Record<string, string> = { VERIFIED: '#65d6b4', UNREACHABLE: '#f7c35d', INVALID: '#fb7185' };

export function ResearchPanel({ online, role, userId }: ResearchPanelProps) {
  const [proposals,setProposals]=useState<ApiResearchProposal[]>([]);
  const [brief,setBrief]=useState('');
  const [symbol,setSymbol]=useState('BTC/USD');
  const [timeframe,setTimeframe]=useState('1h');
  const [evidence,setEvidence]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const canGenerate=['OWNER','ADMIN','RESEARCHER'].includes(role);
  const canReview=['OWNER','ADMIN'].includes(role);
  const canDeploy=['OWNER','ADMIN','OPERATOR'].includes(role);

  const refresh=useCallback(async()=>{
    if(!online)return;
    try{setProposals(await vtoApi.researchProposals());}catch(e){setError(e instanceof Error?e.message:'Unable to load research proposals.');}
  },[online]);

  useEffect(()=>{void refresh();},[refresh]);

  async function generate(){
    setBusy(true);setError(null);setNotice(null);
    try{
      const result=await vtoApi.generateResearchProposal({
        researchBrief:brief.trim(),symbol,timeframe,
        evidenceUrls:evidence.split('\n').map(value=>value.trim()).filter(Boolean),
      });
      setNotice('AI draft created. It remains PROPOSED and requires independent human approval.');
      setBrief('');await refresh();
      setProposals(current=>[result,...current.filter(item=>item.proposalId!==result.proposalId)]);
    }catch(e){setError(e instanceof Error?e.message:'AI research generation failed.');}
    finally{setBusy(false);}
  }

  async function review(proposal:ApiResearchProposal,decision:'approve'|'reject'){
    setBusy(true);setError(null);setNotice(null);
    try{
      await vtoApi.reviewResearchProposal(proposal.proposalId,decision);
      setNotice(decision==='approve'?'Proposal independently approved.':'Proposal rejected.');
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'Proposal review failed.');}
    finally{setBusy(false);}
  }

  async function deploy(proposal:ApiResearchProposal){
    setBusy(true);setError(null);setNotice(null);
    try{
      await vtoApi.deployResearchProposal(proposal.proposalId);
      setNotice('Paper agent created in PAUSED state after parameter, budget and smoke-backtest validation. An operator must activate it and start automation separately.');
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'Paper deployment failed.');}
    finally{setBusy(false);}
  }

  async function verifyEvidence(proposal:ApiResearchProposal){
    setBusy(true);setError(null);setNotice(null);
    try{
      const updated=await vtoApi.verifyResearchEvidence(proposal.proposalId);
      setNotice('Evidence links re-checked. Verification is a reachability check only, not an endorsement of the source.');
      setProposals(current=>current.map(item=>item.proposalId===updated.proposalId?updated:item));
    }catch(e){setError(e instanceof Error?e.message:'Evidence verification failed.');}
    finally{setBusy(false);}
  }

  const buttonStyle:React.CSSProperties={border:'1px solid #40516a',background:'#16243a',color:'#e5edf7',borderRadius:7,padding:'8px 11px',cursor:'pointer',fontSize:12};
  return <section style={{margin:'18px 0',padding:18,border:'1px solid #26384e',borderRadius:14,background:'#111c2e',color:'#e5edf7',display:'grid',gap:14}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
      <div><strong style={{fontSize:16}}>AI research &amp; strategy proposals</strong><div style={{fontSize:12,color:'#91a5bd',marginTop:4}}>Draft generation only · built-in strategy names only · independent approval required · evidence links checked automatically</div></div>
      <span style={{fontSize:11,color:online?'#65d6b4':'#f7c35d'}}>{online?'ACCOUNT CONNECTED':'API OFFLINE'}</span>
    </div>
    {canGenerate&&<div style={{display:'grid',gap:9}}>
      <label style={{fontSize:12,color:'#a8b8ca'}}>Research brief (30–3,000 characters)
        <textarea value={brief} onChange={e=>setBrief(e.target.value)} rows={3} maxLength={3000} placeholder="Describe the hypothesis, market regime, constraints and evidence. Generated strategy names must match built-in strategies…" style={{...inputStyle,marginTop:5,resize:'vertical'}}/>
      </label>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:9}}>
        <label style={{fontSize:12,color:'#a8b8ca'}}>Symbol<select value={symbol} onChange={e=>setSymbol(e.target.value)} style={{...inputStyle,marginTop:5}}><option>BTC/USD</option><option>ETH/USD</option><option>SOL/USD</option></select></label>
        <label style={{fontSize:12,color:'#a8b8ca'}}>Timeframe<select value={timeframe} onChange={e=>setTimeframe(e.target.value)} style={{...inputStyle,marginTop:5}}>{['1m','5m','15m','1h','4h','1d'].map(value=><option key={value}>{value}</option>)}</select></label>
      </div>
      <label style={{fontSize:12,color:'#a8b8ca'}}>Evidence URLs (one HTTPS URL per line; checked for reachability, not endorsed)
        <textarea value={evidence} onChange={e=>setEvidence(e.target.value)} rows={2} placeholder="https://example.com/research-source" style={{...inputStyle,marginTop:5,resize:'vertical'}}/>
      </label>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
        <small style={{color:'#8293a9'}}>Provider must be configured by the operator. Only built-in strategies are deployable. Deployment validates parameters against the strategy schema, the risk budget ($1–$1,000) and runs a deterministic smoke backtest before creating a PAUSED agent.</small>
        <button disabled={!online||busy||brief.trim().length<30} onClick={()=>void generate()} style={{...buttonStyle,background:'#1e6b5c',borderColor:'#328b77',opacity:!online||busy||brief.trim().length<30?0.55:1}}>{busy?'Working…':'Generate proposal'}</button>
      </div>
    </div>}
    {error&&<p role="alert" style={{margin:0,color:'#fb7185',fontSize:12}}>{error}</p>}
    {notice&&<p role="status" style={{margin:0,color:'#65d6b4',fontSize:12}}>{notice}</p>}
    <div style={{display:'grid',gap:9}}>
      <div style={{fontSize:12,color:'#91a5bd'}}>Recent proposals · {proposals.length}</div>
      {proposals.length===0?<p style={{fontSize:12,color:'#8293a9',margin:0}}>No proposals in this account yet.</p>:proposals.slice(0,8).map(proposal=>{
        const verification=proposal.evidenceVerification??[];
        const validation=proposal.deployValidation;
        return <article key={proposal.proposalId} style={{border:'1px solid #2a3b52',borderRadius:10,padding:12,display:'grid',gap:7}}>
        <div style={{display:'flex',justifyContent:'space-between',gap:10,alignItems:'flex-start'}}>
          <div><strong style={{fontSize:13}}>{proposal.strategyName}</strong><div style={{fontSize:11,color:'#91a5bd',marginTop:3}}>{proposal.symbol} · {proposal.timeframe} · {new Date(proposal.createdAt).toLocaleString()}</div></div>
          <span style={{fontSize:10,padding:'3px 7px',borderRadius:20,border:'1px solid #41536a',whiteSpace:'nowrap'}}>{proposal.status}</span>
        </div>
        <p style={{fontSize:12,color:'#c3d0df',lineHeight:1.5,margin:0}}>{proposal.thesis}</p>
        <div style={{fontSize:10,color:'#8293a9'}}>Evidence references: {proposal.evidence.length} · Created by {proposal.createdBy===userId?'you':proposal.createdBy}</div>
        {verification.length>0&&<div style={{display:'flex',gap:6,flexWrap:'wrap',fontSize:10}}>
          {verification.map((item,index)=><span key={`${item.url}-${index}`} title={item.detail} style={{border:'1px solid #2a3b52',borderRadius:6,padding:'2px 6px',color:verificationColor[item.status]??'#91a5bd'}}>
            {item.status}{item.httpStatus?` ${item.httpStatus}`:''} · {item.url.replace(/^https?:\/\//,'').slice(0,40)}
          </span>)}
        </div>}
        {validation&&<div style={{fontSize:10,color:'#8293a9'}}>
          Deploy check · {String(validation.candles??'—')} synthetic candles · {String(validation.trades??'—')} trades · return {Number(validation.totalReturnPct??0).toFixed(2)}% · max drawdown {Number(validation.maxDrawdownPct??0).toFixed(2)}% · budget ${String(validation.riskBudgetUsd??'—')}. Smoke check only, not a forecast.
        </div>}
        {proposal.generation&&<div style={{fontSize:10,color:'#8293a9'}}>AI · {proposal.generation.model} · {proposal.generation.inputTokens+proposal.generation.outputTokens} tokens · {proposal.generation.estimatedCostUsd===null?'cost unknown':'~$'+proposal.generation.estimatedCostUsd.toFixed(6)}</div>}
        <div style={{display:'flex',gap:7,flexWrap:'wrap'}}>
          {canReview&&proposal.status==='PROPOSED'&&proposal.createdBy!==userId&&<><button disabled={busy} onClick={()=>void review(proposal,'approve')} style={buttonStyle}>Approve</button><button disabled={busy} onClick={()=>void review(proposal,'reject')} style={buttonStyle}>Reject</button></>}
          {canReview&&proposal.status==='PROPOSED'&&proposal.createdBy===userId&&<small style={{color:'#f7c35d'}}>Independent reviewer required; you cannot review your own proposal.</small>}
          {canDeploy&&proposal.status==='APPROVED'&&<button disabled={busy} onClick={()=>void deploy(proposal)} style={buttonStyle}>Deploy paused paper agent</button>}
          {canGenerate&&proposal.evidence.length>0&&<button disabled={busy||!online} onClick={()=>void verifyEvidence(proposal)} style={buttonStyle}>Re-check evidence links</button>}
        </div>
      </article>;})}
    </div>
  </section>;
}
