import { useEffect, useState } from 'react';
import { vtoApi, type ApiAccountMember, type ApiRole } from './api';

export function MemberManagementPanel({online,role,userId}:{online:boolean;role:string;userId:string}) {
 const [members,setMembers]=useState<ApiAccountMember[]>([]);
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [memberRole,setMemberRole]=useState<ApiRole>('VIEWER');
 const [mode,setMode]=useState<'CREATE'|'ADD_EXISTING'>('CREATE');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);
 const allowed=['OWNER','ADMIN'].includes(role);
 const roles:ApiRole[]=role==='OWNER'?['ADMIN','OPERATOR','RESEARCHER','VIEWER']:['OPERATOR','RESEARCHER','VIEWER'];
 async function load(){try{setMembers(await vtoApi.accountMembers());}catch(e){setError(e instanceof Error?e.message:'Unable to load account membership.');}}
 useEffect(()=>{if(online&&allowed)void load();},[online,allowed]);
 async function submit(){
  setBusy(true);setError(null);setNotice(null);
  try{
   if(mode==='CREATE'){
    if(password.length<14)throw new Error('New user password must contain at least 14 characters.');
    await vtoApi.createUser({email:email.trim(),password,role:memberRole});
   }else await vtoApi.addAccountMember({email:email.trim(),role:memberRole});
   setEmail('');setPassword('');setNotice(mode==='CREATE'?'New account user created and added.':'Existing user added to this account.');
   await load();
  }catch(e){setError(e instanceof Error?e.message:'Membership update failed.');}
  finally{setBusy(false);}
 }
 async function remove(member:ApiAccountMember){
  if(!window.confirm('Remove '+member.email+' from this paper account? Their account-bound sessions will lose access.'))return;
  setBusy(true);setError(null);setNotice(null);
  try{await vtoApi.removeAccountMember(member.userId);setNotice('Membership removed.');await load();}
  catch(e){setError(e instanceof Error?e.message:'Unable to remove membership.');}
  finally{setBusy(false);}
 }
 if(!allowed)return null;
 return <section style={{margin:'12px 0',padding:14,border:'1px solid #2a3b52',borderRadius:10,display:'grid',gap:9}}>
  <div style={{display:'flex',justifyContent:'space-between',gap:8}}><strong style={{fontSize:13}}>Account users & roles</strong><small style={{color:'#8293a9'}}>{members.length} members</small></div>
  <small style={{color:'#91a5bd'}}>Account-scoped membership. User roles are checked by the backend; removing a member revokes account access on their next request.</small>
  <label style={{fontSize:11,color:'#a8b8ca'}}>Action<select value={mode} onChange={e=>setMode(e.target.value as 'CREATE'|'ADD_EXISTING')} disabled={!online} style={{width:'100%',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}><option value="CREATE">Create new user in this account</option><option value="ADD_EXISTING">Add existing login to this account</option></select></label>
  <label style={{fontSize:11,color:'#a8b8ca'}}>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required disabled={!online} style={{width:'100%',boxSizing:'border-box',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}/></label>
  {mode==='CREATE'&&<label style={{fontSize:11,color:'#a8b8ca'}}>Initial password (14+ characters)<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={14} required disabled={!online} style={{width:'100%',boxSizing:'border-box',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}/></label>}
  <label style={{fontSize:11,color:'#a8b8ca'}}>Account role<select value={memberRole} onChange={e=>setMemberRole(e.target.value as ApiRole)} disabled={!online} style={{width:'100%',marginTop:4,padding:8,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'}}>{roles.map(r=><option key={r} value={r}>{r}</option>)}</select></label>
  {error&&<p role="alert" style={{margin:0,color:'#fb7185',fontSize:11}}>{error}</p>}
  {notice&&<p role="status" style={{margin:0,color:'#65d6b4',fontSize:11}}>{notice}</p>}
  <button disabled={!online||busy||!email.trim()||(mode==='CREATE'&&password.length<14)} onClick={()=>void submit()} style={{border:'1px solid #328b77',background:'#1e6b5c',color:'#e5edf7',borderRadius:7,padding:'8px 11px',cursor:'pointer',fontSize:12,opacity:!online||busy||!email.trim()||(mode==='CREATE'&&password.length<14)?0.55:1}}>{busy?'Working…':mode==='CREATE'?'Create user':'Add existing user'}</button>
  <div style={{display:'grid',gap:6,marginTop:4}}>{members.map(member=><div key={member.userId} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,borderTop:'1px solid #233247',paddingTop:7,fontSize:11}}><span style={{display:'grid',gap:2}}><strong style={{color:'#dce7f4'}}>{member.email}</strong><small style={{color:'#8293a9'}}>{member.role} · {member.isActive?'active':'disabled'}</small></span>{member.role!=='OWNER'&&member.userId!==userId&&<button disabled={busy||!online} onClick={()=>void remove(member)} style={{border:'1px solid #7f3b4a',background:'#3a1c28',color:'#fda4af',borderRadius:6,padding:'5px 8px',cursor:'pointer'}}>Remove</button>}</div>)}</div>
 </section>;
}
