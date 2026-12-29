import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { vtoApi, type ApiPaperOrder } from './api';

const field:CSSProperties={width:'100%',boxSizing:'border-box',padding:9,borderRadius:7,border:'1px solid #40516a',background:'#0b1423',color:'#e5edf7'};
const button:CSSProperties={border:'1px solid #40516a',background:'#16243a',color:'#e5edf7',borderRadius:7,padding:'8px 11px',cursor:'pointer',fontSize:12};

export function OrdersPanel({online,role}:{online:boolean;role:string}) {
 const [orders,setOrders]=useState<ApiPaperOrder[]>([]);
 const [symbol,setSymbol]=useState('BTC/USD');
 const [side,setSide]=useState<'BUY'|'SELL'>('BUY');
 const [quantity,setQuantity]=useState('0.001');
 const [limitPrice,setLimitPrice]=useState('50000');
 const [orderType,setOrderType]=useState<'MARKET'|'LIMIT'>('MARKET');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);\n const [fillValues,setFillValues]=useState<Record<string,{quantity:string;price:string}>>({});
 const canTrade=['OWNER','ADMIN','OPERATOR'].includes(role);
 const refresh=useCallback(async()=>{if(!online)return;try{setOrders(await vtoApi.orders());}catch(e){setError(e instanceof Error?e.message:'Unable to load account orders.');}},[online]);
 useEffect(()=>{void refresh();},[refresh]);

 async function submit(event:FormEvent){
  event.preventDefault();setBusy(true);setError(null);setNotice(null);
  try{
   const order=await vtoApi.submitOrder({
    symbol,side,quantity:Number(quantity),limitPrice:Number(limitPrice),idempotencyKey:crypto.randomUUID(),
    orderType,timeInForce:orderType==='LIMIT'?'GTC':'IOC',
   });
   setNotice(order.status==='REJECTED'?'Order rejected by paper risk checks.':`Paper order ${order.status.toLowerCase()}.`);
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Paper order submission failed.');}
  finally{setBusy(false);}
 }
 async function cancel(order:ApiPaperOrder){
  setBusy(true);setError(null);setNotice(null);
  try{await vtoApi.cancelOrder(order.id);setNotice('Open paper order cancelled.');await refresh();}
  catch(e){setError(e instanceof Error?e.message:'Order cancellation failed.');}
  finally{setBusy(false);}
 }
 function fillValue(order:ApiPaperOrder,remaining:number){return fillValues[order.id]??{quantity:String(remaining),price:String(order.proposal.limitPrice)};}\n function updateFillValue(orderId:string,fieldName:'quantity'|'price',value:string){setFillValues(current=>({...current,[orderId]:{...current[orderId],quantity:current[orderId]?.quantity??'',price:current[orderId]?.price??'', [fieldName]:value}}));}\n async function fill(order:ApiPaperOrder,quantity:number,referencePrice:number){
  setBusy(true);setError(null);setNotice(null);
  try{const updated=await vtoApi.fillOrder(order.id,{quantity,referencePrice});setNotice(`Simulated fill recorded; order is ${updated.status.toLowerCase()}.`);await refresh();}
  catch(e){setError(e instanceof Error?e.message:'Paper fill failed.');}
  finally{setBusy(false);}
 }
 return <section style={{margin:'18px 0',padding:18,border:'1px solid #26384e',borderRadius:14,background:'#111c2e',color:'#e5edf7',display:'grid',gap:14}}>
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,flexWrap:'wrap'}}>
   <div><strong style={{fontSize:16}}>Paper order blotter</strong><div style={{fontSize:12,color:'#91a5bd',marginTop:4}}>Account-scoped order lifecycle · simulated fills only</div></div>
   <span style={{fontSize:11,color:online?'#65d6b4':'#f7c35d'}}>{orders.length} recent orders · {online?'CONNECTED':'OFFLINE'}</span>
  </div>
  {canTrade&&<form onSubmit={submit} style={{display:'grid',gap:10}}>
   <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:9}}>
    <label style={{fontSize:12,color:'#a8b8ca'}}>Symbol<select value={symbol} onChange={e=>setSymbol(e.target.value)} style={{...field,marginTop:5}}><option>BTC/USD</option><option>ETH/USD</option><option>SOL/USD</option></select></label>
    <label style={{fontSize:12,color:'#a8b8ca'}}>Side<select value={side} onChange={e=>setSide(e.target.value as 'BUY'|'SELL')} style={{...field,marginTop:5}}><option>BUY</option><option>SELL</option></select></label>
    <label style={{fontSize:12,color:'#a8b8ca'}}>Order type<select value={orderType} onChange={e=>setOrderType(e.target.value as 'MARKET'|'LIMIT')} style={{...field,marginTop:5}}><option value="MARKET">Market / IOC</option><option value="LIMIT">Limit / GTC</option></select></label>
   </div>
   <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:9}}>
    <label style={{fontSize:12,color:'#a8b8ca'}}>Quantity<input type="number" min="0.000001" step="0.000001" value={quantity} onChange={e=>setQuantity(e.target.value)} required style={{...field,marginTop:5}}/></label>
    <label style={{fontSize:12,color:'#a8b8ca'}}>Reference / limit price (USD)<input type="number" min="0.01" step="0.01" value={limitPrice} onChange={e=>setLimitPrice(e.target.value)} required style={{...field,marginTop:5}}/></label>
   </div>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,flexWrap:'wrap'}}>
    <small style={{color:'#8293a9'}}>Market orders simulate immediate adverse spread/slippage. Limit GTC orders require PostgreSQL and stay pending until matched or manually filled/cancelled.</small>
    <button type="submit" disabled={!online||busy||Number(quantity)<=0||Number(limitPrice)<=0} style={{...button,background:side==='BUY'?'#1e6b5c':'#7a3c4b',opacity:!online||busy?0.55:1}}>{busy?'Working…':`Submit paper ${side}`}</button>
   </div>
  </form>}
  {error&&<p role="alert" style={{margin:0,color:'#fb7185',fontSize:12}}>{error}</p>}
  {notice&&<p role="status" style={{margin:0,color:'#65d6b4',fontSize:12}}>{notice}</p>}
  <div style={{display:'grid',gap:9}}>
   <div style={{fontSize:12,color:'#91a5bd'}}>Recent orders</div>
   {orders.length===0?<p style={{fontSize:12,color:'#8293a9',margin:0}}>No paper orders have been submitted for this account.</p>:orders.slice(0,20).map(order=>{
    const open=order.status==='PENDING'||order.status==='PARTIALLY_FILLED';
    const remaining=Math.max(0,order.proposal.quantity-(order.filledQuantity??0));
    const defaultFillPrice=order.proposal.limitPrice;
    return <article key={order.id} style={{border:'1px solid #2a3b52',borderRadius:10,padding:12,display:'grid',gap:8}}>
     <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:10,flexWrap:'wrap'}}>
      <div><strong style={{fontSize:13}}>{order.proposal.side} · {order.proposal.symbol}</strong><div style={{fontSize:11,color:'#91a5bd',marginTop:3}}>{order.proposal.orderType??'MARKET'} / {order.proposal.timeInForce??'IOC'} · {new Date(order.createdAt).toLocaleString()}</div></div>
      <span style={{fontSize:10,padding:'3px 7px',borderRadius:20,border:'1px solid #41536a'}}>{order.status}</span>
     </div>
     <div style={{fontSize:12,color:'#c3d0df'}}>Qty {order.proposal.quantity} · Filled {order.filledQuantity??(order.status==='FILLED'?order.proposal.quantity:0)} · Remaining {remaining.toFixed(6)} · Limit/reference ${order.proposal.limitPrice.toFixed(2)}</div>
     <div style={{fontSize:11,color:'#91a5bd'}}>Simulated notional ${order.notionalUsd.toFixed(2)} · Fees ${order.feesUsd.toFixed(2)} · Fill price {order.fillPrice===null?'—':'$'+order.fillPrice.toFixed(2)}</div>
     {order.status==='REJECTED'&&order.risk.reasons.length>0&&<small style={{color:'#fb7185'}}>Risk: {order.risk.reasons.join(', ')}</small>}
     {open&&canTrade&&<div style={{display:'flex',gap:8,alignItems:'end',flexWrap:'wrap'}}>
      <label style={{fontSize:11,color:'#a8b8ca',flex:'1 1 100px'}}>Fill qty<input aria-label={'Fill quantity for '+order.id} type="number" min="0.000001" max={remaining} step="0.000001" value={fillValue(order,remaining).quantity} onChange={e=>updateFillValue(order.id,'quantity',e.target.value)} style={{...field,marginTop:4}}/></label>
      <label style={{fontSize:11,color:'#a8b8ca',flex:'1 1 100px'}}>Market reference<input aria-label={'Fill reference price for '+order.id} type="number" min="0.01" step="0.01" value={fillValue(order,remaining).price} onChange={e=>updateFillValue(order.id,'price',e.target.value)} style={{...field,marginTop:4}}/></label>
      <button disabled={busy} onClick={()=>void fill(order,Number(fillValue(order,remaining).quantity),Number(fillValue(order,remaining).price))} style={button}>Record simulated fill</button>
      <button disabled={busy} onClick={()=>void cancel(order)} style={{...button,color:'#fb7185'}}>Cancel</button>
     </div>}
    </article>;
   })}
  </div>
 </section>;
}
