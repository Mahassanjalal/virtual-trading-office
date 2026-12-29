const API_BASE=import.meta.env.VITE_API_BASE_URL??'/api/v1';
export interface ApiAgent{id:string;name:string;symbol:string;strategy:string;strategyParameters:Record<string,number>;strategyConfigVersion:number;status:'ACTIVE'|'WATCHING'|'PAUSED'|'STOPPED';riskBudgetUsd:number;}
export interface ApiPosition{agentId?:string;symbol:string;quantity:number;averageEntryPrice:number;markPrice:number;marketValueUsd:number;unrealizedPnlUsd:number;}
export interface ApiPortfolio{mode:'PAPER';currency:'USD';startingCash:number;cash:number;equity:number;realizedPnl:number;unrealizedPnl:number;fees:number;openPositions:number;ordersToday:number;dailyLossLimitUsd:number;positions:ApiPosition[];}
export interface ApiEvent{id:string;type:string;agentId?:string;message:string;timestamp:string;source:'SYSTEM'|'PAPER_ENGINE';mode:'PAPER';}
export type ApiMarketSource='BINANCE'|'SIMULATED';
export interface ApiMarketTick{symbol:string;price:number;timestamp:string;}
export interface ApiMarketCandle{symbol:string;timeframe:string;timestamp:string;open:number;high:number;low:number;close:number;volume:number;}
export interface ApiMarketQuote{symbol:string;price:number;change24hPct:number;source:ApiMarketSource;updatedAt:string;tickCount:number;}
export interface ApiMarketSnapshot{source:ApiMarketSource;status:'CONNECTING'|'RUNNING'|'STALE';tickIntervalMs:number;quotes:ApiMarketQuote[];lastUpdatedAt:string;lastError?:string;}
export interface ApiAutomationStatus{running:boolean;mode:'PAPER';marketSource:ApiMarketSource;intervalMs:number;cycles:number;signals:number;ordersSubmitted:number;lastCycleAt?:string;lastError?:string;}
export interface ApiHealth{status:'ok'|'degraded';mode:'PAPER';liveTradingEnabled:false;killSwitchActive:boolean;uptimeSeconds:number;storage:'IN_MEMORY'|'POSTGRES';}
export interface ApiRiskStatus{active:boolean;mode:'PAPER';accountId:string;}
export interface ApiReconciliation{reconciled:boolean;checkedAt:string;issueCount:number;issues:{code:string;subject:string;expected:number|string;actual:number|string}[];}
export interface ApiRiskPolicy{accountId:string;maxOrderNotionalUsd:number;maxOrdersPerDay:number;dailyLossLimitUsd:number;maxSymbolExposureUsd:number;maxPortfolioExposureUsd:number;maxAgentExposureUsd:number;maxDailyDrawdownPct:number;maxOrdersInWindow:number;orderRateWindowMs:number;maxExecutionErrorsInWindow:number;executionErrorWindowMs:number;version:number;updatedByUserId?:string;updatedAt:string;}
export type ApiRiskPolicyInput=Omit<ApiRiskPolicy,'accountId'|'version'|'updatedByUserId'|'updatedAt'>;
export type ApiBreakerName='DAILY_LOSS'|'DRAWDOWN'|'ORDER_RATE'|'EXECUTION_ERRORS'|'STALE_MARKET_DATA';
export interface ApiBreakerState{breaker:string;active:boolean;reason:string|null;trippedAt:string|null;resetAt:string|null;resetByUserId?:string;}
export interface ApiBreakerHistoryEntry{breaker:string;action:'TRIPPED'|'RESET';reason:string|null;actorUserId?:string;details:Record<string,unknown>;createdAt:string;}
export interface ApiBreakersView{breakers:ApiBreakerState[];history:ApiBreakerHistoryEntry[];}
export interface ApiAgentDecision{decisionId:string;agentId:string;cycleId:string;symbol:string;strategy:string;configVersion:number;action:'BUY'|'SELL'|'SKIPPED';reason:string;riskApproved:boolean|null;riskReasons:string[];orderId?:string;orderStatus?:string;detail:Record<string,unknown>;decidedAt:string;}
export interface ApiAuditEntry{auditId:string;actorUserId?:string;action:string;resourceType:string;resourceId?:string;details:Record<string,unknown>;createdAt:string;}
export interface ApiAuditSearch{entries:ApiAuditEntry[];total:number;limit:number;offset:number;}
export interface ApiEvidenceVerification{url:string;status:'VERIFIED'|'UNREACHABLE'|'INVALID';httpStatus:number|null;detail:string;checkedAt:string;}
export interface ApiAuditParams{action?:string;search?:string;from?:string;to?:string;limit?:number;offset?:number;}
const TOKEN_KEY='vto_access_token';
export class ApiRequestError extends Error{constructor(message:string,readonly status:number){super(message);this.name='ApiRequestError';}}
function clearStoredSession():void{try{if(typeof sessionStorage!=='undefined'){sessionStorage.removeItem(TOKEN_KEY);sessionStorage.removeItem('vto_account_id');sessionStorage.removeItem('vto_role');sessionStorage.removeItem('vto_user_id');}}catch{/* session storage may be unavailable */}}
async function responseError(response:Response):Promise<ApiRequestError>{const body=typeof response.json==='function'?await response.json().catch(()=>null) as {message?:string|string[]}|null:null;const message=Array.isArray(body?.message)?body.message.join('; '):body?.message??('VTO API '+response.status+' '+response.statusText);return new ApiRequestError(message,response.status);}
function readToken():string|null{try{return typeof sessionStorage==='undefined'?null:sessionStorage.getItem(TOKEN_KEY);}catch{return null;}}
function writeToken(token:string|null):void{try{if(typeof sessionStorage!=='undefined'){if(token)sessionStorage.setItem(TOKEN_KEY,token);else sessionStorage.removeItem(TOKEN_KEY);}}catch{/* storage may be disabled; token remains unavailable on reload */}}
function authHeaders(extra:Record<string,string>={}):Record<string,string>{const token=readToken();return {...extra,...(token?{Authorization:'Bearer '+token}:{})};}
async function get<T>(path:string):Promise<T>{const r=await fetch(API_BASE+path,{headers:authHeaders({Accept:'application/json'})});if(!r.ok)throw await responseError(r);return r.json() as Promise<T>;}
async function post<T>(path:string):Promise<T>{const r=await fetch(API_BASE+path,{method:'POST',headers:authHeaders()});if(!r.ok)throw await responseError(r);return r.json() as Promise<T>;}
async function postJson<T>(path:string,body:unknown):Promise<T>{const r=await fetch(API_BASE+path,{method:'POST',headers:authHeaders({'Content-Type':'application/json',Accept:'application/json'}),body:JSON.stringify(body)});if(!r.ok)throw await responseError(r);return r.json() as Promise<T>;}
async function patch<T>(path:string,body:unknown):Promise<T>{const r=await fetch(API_BASE+path,{method:'PATCH',headers:authHeaders({'Content-Type':'application/json'}),body:JSON.stringify(body)});if(!r.ok)throw await responseError(r);return r.json() as Promise<T>;}
export type ApiOrderStatus='PENDING'|'PARTIALLY_FILLED'|'FILLED'|'CANCELLED'|'REJECTED';
export interface ApiPaperOrder {
 id:string;proposal:{agentId?:string;symbol:string;side:'BUY'|'SELL';quantity:number;limitPrice:number;idempotencyKey:string;orderType?:'MARKET'|'LIMIT';timeInForce?:'IOC'|'GTC'|'FOK'};
 status:ApiOrderStatus;mode:'PAPER';notionalUsd:number;feesUsd:number;fillPrice:number|null;filledQuantity?:number;
 risk:{approved:boolean;reasons:string[];checkedAt:string};createdAt:string;
}
export type ApiRole='OWNER'|'ADMIN'|'OPERATOR'|'RESEARCHER'|'VIEWER';
export interface ApiAccountMember{userId:string;email:string;role:ApiRole;isActive:boolean;}
export interface ApiMembershipMutation{userId:string;email:string;role:ApiRole;accountId:string;}
export interface ApiStrategyConfigRevision{configVersion:number;strategyParameters:Record<string,number>;riskBudgetUsd:number;changedByUserId?:string;createdAt:string;}
export interface ApiResearchProposal {
 proposalId:string;strategyName:string;symbol:string;timeframe:string;
 parameters:Record<string,number|string|boolean>;thesis:string;evidence:string[];
 riskAssessment:Record<string,number|string|boolean>;
 status:'PROPOSED'|'APPROVED'|'REJECTED'|'DEPLOYED'|'ARCHIVED';
 createdBy:string;reviewedBy?:string;reviewedAt?:string;deploymentMode:'PAPER';
 createdAt:string;updatedAt:string;
 generation?:{runId:string;provider:'openai-compatible';model:string;promptVersion:string;inputTokens:number;outputTokens:number;estimatedCostUsd:number|null};
 evidenceVerification?:ApiEvidenceVerification[];
 deployValidation?:Record<string,unknown>|null;
 requiresIndependentHumanApproval?:boolean;activationRequired?:boolean;
}
export interface BacktestResult{runId:string;createdAt:string;strategy:string;candles:number;trades:{side:'BUY'|'SELL';timestamp:string;price:number;quantity:number;feeUsd:number;pnlUsd:number}[];startingCashUsd:number;endingEquityUsd:number;totalReturnPct:number;maxDrawdownPct:number;winRatePct:number;profitFactor:number|null;feesUsd:number;exposurePct:number;assumptions:string[];}
export interface ApiSession{accessToken:string;tokenType:'Bearer';expiresAt:string;user:{userId:string;accountId:string;email:string;role:'OWNER'|'ADMIN'|'OPERATOR'|'RESEARCHER'|'VIEWER'};}
export const vtoApi={
 login:async(email:string,password:string,accountId?:string)=>{const session=await postJson<ApiSession>('/auth/login',{email,password,...(accountId?{accountId}:{})});writeToken(session.accessToken);try{sessionStorage.setItem('vto_account_id',session.user.accountId);sessionStorage.setItem('vto_role',session.user.role);sessionStorage.setItem('vto_user_id',session.user.userId);}catch{}return session;},
 createPaperAccount:()=>post<{accountId:string;mode:'PAPER';currency:'USD';startingCash:number}>('/auth/accounts'),
 accountMembers:()=>get<ApiAccountMember[]>('/auth/members'),
 createUser:(input:{email:string;password:string;role:ApiRole})=>postJson<ApiMembershipMutation>('/auth/users',input),
 addAccountMember:(input:{email:string;role:ApiRole})=>postJson<ApiMembershipMutation>('/auth/members',input),
 removeAccountMember:(userId:string)=>fetch(API_BASE+'/auth/members/'+encodeURIComponent(userId),{method:'DELETE',headers:authHeaders()}).then(async response=>{if(!response.ok)throw await responseError(response);return response.json() as Promise<{removed:true;userId:string;accountId:string}>;}),
 clearSession:()=>{writeToken(null);clearStoredSession();},
 logout:async()=>{try{await post<{success:boolean}>('/auth/logout');}finally{clearStoredSession();}},
 health:()=>get<ApiHealth>('/health'),riskStatus:()=>get<ApiRiskStatus>('/risk/status'),killSwitch:()=>post<{active:true;message:string}>('/risk/kill-switch'),resume:()=>post<{active:false;message:string}>('/risk/resume'),
 reconciliation:()=>get<ApiReconciliation>('/orders/reconciliation'),
 riskPolicy:()=>get<ApiRiskPolicy>('/risk/policy'),
 updateRiskPolicy:(input:ApiRiskPolicyInput)=>patch<ApiRiskPolicy>('/risk/policy',input),
 riskBreakers:()=>get<ApiBreakersView>('/risk/breakers'),
 resetRiskBreaker:(breaker:string)=>post<ApiBreakerState>('/risk/breakers/'+encodeURIComponent(breaker)+'/reset'),
 auditSearch:(params:ApiAuditParams={})=>{const query=new URLSearchParams();for(const [key,value] of Object.entries(params)){if(value!==undefined&&value!=='')query.set(key,String(value));}const suffix=query.toString();return get<ApiAuditSearch>('/audit'+(suffix?'?'+suffix:''));},
 agentDecisions:(id:string,limit=30)=>get<ApiAgentDecision[]>('/agents/'+encodeURIComponent(id)+'/decisions?limit='+limit),
 agents:()=>get<ApiAgent[]>('/agents'),
 createAgent:(input:{name:string;symbol:string;strategy:string;strategyParameters?:Record<string,number>;riskBudgetUsd?:number})=>postJson<ApiAgent>('/agents',input),portfolio:()=>get<ApiPortfolio>('/portfolio'),events:()=>get<ApiEvent[]>('/events'),orders:()=>get<ApiPaperOrder[]>('/orders'),market:()=>get<ApiMarketSnapshot>('/market'),
 marketHistory:(symbol:string,limit=120)=>get<ApiMarketTick[]>('/market/'+symbol.replace('/','-')+'/history?limit='+limit),
 marketCandles:(symbol:string,timeframe:string,limit=500)=>get<{symbol:string;timeframe:string;candles:ApiMarketCandle[];updatedAt:string}>('/market/candles/provider?symbol='+encodeURIComponent(symbol)+'&timeframe='+encodeURIComponent(timeframe)+'&limit='+limit),
 automation:()=>get<ApiAutomationStatus>('/automation/status'),startAutomation:()=>post<ApiAutomationStatus>('/automation/start'),stopAutomation:()=>post<ApiAutomationStatus>('/automation/stop'),
 researchProposals:()=>get<ApiResearchProposal[]>('/research/proposals'),
 generateResearchProposal:(input:{researchBrief:string;symbol:string;timeframe:string;evidenceUrls?:string[]})=>postJson<ApiResearchProposal>('/research/proposals/generate',input),
 reviewResearchProposal:(id:string,decision:'approve'|'reject',comment?:string)=>postJson<ApiResearchProposal>('/research/proposals/'+encodeURIComponent(id)+'/'+decision,{comment}),
 deployResearchProposal:(id:string)=>post<ApiResearchProposal>('/research/proposals/'+encodeURIComponent(id)+'/deploy-paper'),
 verifyResearchEvidence:(id:string)=>post<ApiResearchProposal>('/research/proposals/'+encodeURIComponent(id)+'/verify-evidence'),
 runBacktest:(input:{strategy:string;candles:{timestamp:string;open:number;high:number;low:number;close:number;volume?:number}[];options?:{startingCashUsd?:number;feeRate?:number;slippageBps?:number;positionFraction?:number;warmupCandles?:number;strategyParameters?:Record<string,number>}})=>postJson<BacktestResult>('/backtests',input),
 submitOrder:(input:{symbol:string;side:'BUY'|'SELL';quantity:number;limitPrice:number;idempotencyKey:string;orderType:'MARKET'|'LIMIT';timeInForce:'IOC'|'GTC'})=>postJson<ApiPaperOrder>('/orders',input),
 cancelOrder:(id:string,reason='Cancelled from paper workstation')=>postJson<ApiPaperOrder>('/orders/'+encodeURIComponent(id)+'/cancel',{reason}),
 fillOrder:(id:string,input:{quantity:number;referencePrice:number})=>postJson<ApiPaperOrder>('/orders/'+encodeURIComponent(id)+'/fills',input),
 setAgentStatus:(id:string,status:ApiAgent['status'])=>patch<ApiAgent>('/agents/'+id+'/status',{status}),
 updateAgentConfig:(id:string,input:{strategyParameters?:Record<string,number>;riskBudgetUsd?:number})=>patch<ApiAgent>('/agents/'+encodeURIComponent(id)+'/config',input),
 agentConfigHistory:(id:string)=>get<ApiStrategyConfigRevision[]>('/agents/'+encodeURIComponent(id)+'/config/history'),
};
