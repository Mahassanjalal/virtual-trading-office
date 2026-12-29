import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiEvent, ApiMarketSnapshot, ApiPortfolio, ApiRiskPolicy } from '../api';

export interface FloorAgent {
  id: string; name: string; symbol: string; strategy: string;
  status: 'ACTIVE' | 'WATCHING' | 'PAUSED' | 'STOPPED';
  strategyParameters: Record<string, number>; riskBudgetUsd: number; color: string;
}

export interface ChatTurn { at: number; speakerId: string; text: string; }
export interface FloorExchange {
  id: string; aId: string; bId: string; startedAt: number; endsAt: number;
  turns: ChatTurn[]; topic: string;
}
export interface FloorChatMessage {
  id: string; at: number; speakerId: string; speakerName: string; listenerId?: string; listenerName?: string;
  text: string; kind: 'TALK' | 'EVENT';
}

export interface FloorChatterParams {
  agents: FloorAgent[]; events: ApiEvent[]; market: ApiMarketSnapshot | null;
  portfolio: ApiPortfolio | null; automationRunning: boolean; killSwitch: boolean; policy: ApiRiskPolicy | null;
}

export type StrategyProfile = 'trend' | 'momentum' | 'mean' | 'breakout' | 'volatility' | 'scalp';

export function strategyProfile(strategy: string): StrategyProfile {
  const name = strategy.toLowerCase();
  if (name.includes('trend')) return 'trend';
  if (name.includes('momentum')) return 'momentum';
  if (name.includes('mean') || name.includes('rsi')) return 'mean';
  if (name.includes('breakout')) return 'breakout';
  if (name.includes('volatility')) return 'volatility';
  return 'scalp';
}

interface ChatterContext {
  market: ApiMarketSnapshot | null; portfolio: ApiPortfolio | null;
  automationRunning: boolean; killSwitch: boolean; policy: ApiRiskPolicy | null;
}

const TURN_MS = 3400;
const MAX_MESSAGES = 80;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pct(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function quoteChange(context: ChatterContext, symbol: string): number | undefined {
  return context.market?.quotes.find(quote => quote.symbol === symbol)?.change24hPct;
}

function guardNote(context: ChatterContext): string {
  if (context.killSwitch) return ' Kill switch is on, so I send no orders.';
  if (!context.automationRunning) return ' The runner is stopped, so I am only watching.';
  return '';
}

function openingLine(agent: FloorAgent, context: ChatterContext): string {
  const change = quoteChange(context, agent.symbol);
  const move = change === undefined ? null : pct(change);
  const guard = guardNote(context);
  switch (strategyProfile(agent.strategy)) {
    case 'trend':
      return `${agent.symbol} EMA spread is ${change !== undefined && change < 0 ? 'tilting down' : 'tilting up'}${move ? ` (${move} 24h)` : ''}. I ${agent.status === 'ACTIVE' ? 'stay with the trend' : 'wait for a cleaner slope'}.${guard}`;
    case 'momentum':
      return `Momentum on ${agent.symbol}${move ? ` is ${move} over 24h` : ' is still forming'}. ${change !== undefined && change < 0 ? 'Sellers are pressing' : 'Buyers hold the tape'}.${guard}`;
    case 'mean':
      return `RSI on ${agent.symbol} is ${change !== undefined && Math.abs(change) > 1 ? 'stretched' : 'near the middle of the band'}${move ? ` after ${move}` : ''}. I only fade extremes.${guard}`;
    case 'breakout':
      return `I am tracking the range on ${agent.symbol}. A break with follow-through is my trigger.${guard}`;
    case 'volatility':
      return `Volatility on ${agent.symbol} looks ${change !== undefined && Math.abs(change) > 1 ? 'expanded' : 'contained'} today. My sizing stays small.${guard}`;
    default:
      return `Scalping ${agent.symbol} in short bursts. Fees and spread eat small edges, so I stay selective.${guard}`;
  }
}

function replyLine(listener: FloorAgent, context: ChatterContext): string {
  const params = listener.strategyParameters ?? {};
  const change = quoteChange(context, listener.symbol) ?? 0;
  const active = listener.status === 'ACTIVE';
  switch (strategyProfile(listener.strategy)) {
    case 'trend':
      return `My ${params.fastEmaPeriod ?? 5}/${params.slowEmaPeriod ?? 15} EMA filter on ${listener.symbol} is ${change < 0 ? 'defensive' : 'long-biased'}. I stay ${active ? 'ready' : 'patient'}.`;
    case 'momentum':
      return `I need ${params.momentumThresholdPct ?? 0.25}% over ${params.momentumLookback ?? 12} ticks on ${listener.symbol}. Right now I ${Math.abs(change) >= (params.momentumThresholdPct ?? 0.25) ? 'see enough movement' : 'do not'}.`;
    case 'mean':
      return `My RSI band on ${listener.symbol} is ${params.rsiOversold ?? 35}-${params.rsiOverbought ?? 65}. I wait for the edges.`;
    case 'breakout':
      return `I need a break of my ${params.breakoutLookback ?? 20}-tick range on ${listener.symbol} before I commit.`;
    case 'volatility':
      return `Then we keep size small. My budget is $${listener.riskBudgetUsd} and the account stays paper-only.`;
    default:
      return `Keep it quick. I stay inside my $${listener.riskBudgetUsd} budget and watch my fees.`;
  }
}

function closingLine(speaker: FloorAgent, context: ChatterContext, random: () => number): string {
  const options = [
    'Risk first. Paper fills only.',
    'Good talk. I will log the idea and watch the next ticks.',
    'Let us keep each other honest.',
    'One idea at a time. Stay inside the plan.',
  ];
  const offset = (context.policy?.version ?? 0) + speaker.name.length + Math.floor(random() * options.length);
  return options[offset % options.length];
}

function marketTurns(speaker: FloorAgent, listener: FloorAgent, context: ChatterContext, random: () => number): string[] {
  const lines = [openingLine(speaker, context), replyLine(listener, context)];
  if (random() > 0.3) lines.push(closingLine(speaker, context, random));
  return lines;
}

function trim(text: string, max = 150): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function eventTurns(event: ApiEvent, listener: FloorAgent, context: ChatterContext): string[] {
  const text = trim(event.message);
  if (event.type.includes('PAPER_FILL') || event.type.includes('PAPER_PARTIAL_FILL')) {
    return [
      `Fill update: ${text}`,
      `${listener.symbol} is my focus now. I am checking whether the move carries over.`,
      'Good. Keep every fill simulated and inside policy.',
    ];
  }
  if (event.type.includes('REJECT')) {
    return [
      `Risk stopped an order: ${text}`,
      'That guard protects the whole account. I will stay inside my budget.',
      'Agreed. No exceptions.',
    ];
  }
  if (event.type.includes('KILL_SWITCH')) {
    return [
      'The account kill switch is active. All new paper orders are blocked.',
      'Standing down. No orders from me.',
      'Same here. We review when the operator resumes paper.',
    ];
  }
  if (event.type.includes('SYSTEM_RESUME')) {
    return [
      'Paper trading resumed by the operator. I am back on watch.',
      'Copy that. Live execution stays locked.',
    ];
  }
  if (event.type.includes('RISK_POLICY_UPDATED')) {
    return [
      `Risk policy changed: ${text}`,
      'Same here. I am re-checking my sizing against the new limits.',
      'Good. Smaller size first, then new ideas.',
    ];
  }
  if (event.type.includes('STRATEGY_SIGNAL')) {
    return [
      text,
      `I hear you. My ${listener.strategy.toLowerCase()} view on ${listener.symbol} stays ${context.killSwitch ? 'paused' : 'active'}.`,
    ];
  }
  if (event.type.includes('AUTOMATION')) {
    return [
      `Runner update: ${text}`,
      `I see it. I am watching ${listener.symbol} either way.`,
    ];
  }
  return [`Floor update: ${text}`, `Copy that. I am still watching ${listener.symbol}.`];
}

function isChatterEvent(type: string): boolean {
  return /PAPER_FILL|PAPER_PARTIAL_FILL|ORDER_REJECTED|KILL_SWITCH|SYSTEM_RESUME|RISK_POLICY_UPDATED|STRATEGY_SIGNAL|AUTOMATION/.test(type);
}

interface ChatterState {
  exchanges: FloorExchange[];
  messages: FloorChatMessage[];
  nextAt: number;
  counter: number;
  lastEventId?: string;
  pending?: ApiEvent;
}

function messageFor(exchange: FloorExchange, turn: ChatTurn, agents: FloorAgent[]): FloorChatMessage {
  const speaker = agents.find(agent => agent.id === turn.speakerId);
  const listenerId = turn.speakerId === exchange.aId ? exchange.bId : exchange.aId;
  const listener = agents.find(agent => agent.id === listenerId);
  return {
    id: `${exchange.id}-${turn.at}`, at: turn.at, speakerId: turn.speakerId,
    speakerName: speaker?.name ?? 'Agent', listenerId, listenerName: listener?.name,
    text: turn.text, kind: exchange.topic === 'MARKET_TALK' ? 'TALK' : 'EVENT',
  };
}

/**
 * Derives live "floor talk" between agents from real account data: market moves,
 * agent strategy settings, policy state and recent backend events. Each exchange
 * is a short scripted dialogue between two agents. The 3D floor uses the active
 * exchanges to walk agents to each other and show speech bubbles.
 */
export function useFloorChatter(params: FloorChatterParams) {
  const { agents, events, market, portfolio, automationRunning, killSwitch, policy } = params;
  const [tick, setTick] = useState(() => Date.now());
  const [exchanges, setExchanges] = useState<FloorExchange[]>([]);
  const [messages, setMessages] = useState<FloorChatMessage[]>([]);
  const agentsRef = useRef(agents);
  const contextRef = useRef<ChatterContext>({ market, portfolio, automationRunning, killSwitch, policy });
  const eventsRef = useRef(events);
  const stateRef = useRef<ChatterState>({ exchanges: [], messages: [], nextAt: Date.now() + 2200, counter: 0 });

  useEffect(() => { agentsRef.current = agents; }, [agents]);
  useEffect(() => { eventsRef.current = events; }, [events]);
  useEffect(() => { contextRef.current = { market, portfolio, automationRunning, killSwitch, policy }; }, [market, portfolio, automationRunning, killSwitch, policy]);

  useEffect(() => {
    const runTick = () => {
      const now = Date.now();
      const state = stateRef.current;
      const list = agentsRef.current;
      const context = contextRef.current;

      let changed = false;
      const remaining: FloorExchange[] = [];
      const archived: FloorChatMessage[] = [];
      for (const exchange of state.exchanges) {
        if (now >= exchange.endsAt) {
          for (const turn of exchange.turns) archived.push(messageFor(exchange, turn, list));
          changed = true;
        } else {
          remaining.push(exchange);
        }
      }
      if (archived.length) {
        archived.sort((a, b) => b.at - a.at);
        state.messages = [...archived, ...state.messages].slice(0, MAX_MESSAGES);
      }

      const latestEvent = eventsRef.current[0];
      if (latestEvent && latestEvent.id !== state.lastEventId) {
        state.lastEventId = latestEvent.id;
        if (isChatterEvent(latestEvent.type) && Math.abs(Date.now() - Date.parse(latestEvent.timestamp)) < 30000) {
          state.pending = latestEvent;
        }
      }

      const talkers = list.filter(agent => agent.status === 'ACTIVE' || agent.status === 'WATCHING');
      const maxConcurrent = talkers.length >= 6 ? 2 : 1;
      const busy = new Set<string>();
      for (const exchange of remaining) { busy.add(exchange.aId); busy.add(exchange.bId); }

      while (remaining.length < maxConcurrent && (state.pending || now >= state.nextAt)) {
        const free = talkers.filter(agent => !busy.has(agent.id));
        if (free.length < 2) { state.pending = undefined; state.nextAt = now + 5000; break; }
        const random = mulberry32((state.counter + 1) * 2654435761 + Math.floor(now / TURN_MS));
        const speaker = state.pending?.agentId ? list.find(agent => agent.id === state.pending?.agentId && free.includes(agent)) ?? free[Math.floor(random() * free.length)] : free[Math.floor(random() * free.length)];
        const others = free.filter(agent => agent.id !== speaker.id);
        const sameSymbol = others.filter(agent => agent.symbol === speaker.symbol);
        const pool = sameSymbol.length ? sameSymbol : others;
        const listener = pool[Math.floor(random() * pool.length)];
        if (!listener) break;
        const anchored = state.pending;
        state.pending = undefined;
        const lines = anchored ? eventTurns(anchored, listener, context) : marketTurns(speaker, listener, context, random);
        const exchange: FloorExchange = {
          id: `${now}-${state.counter}`, aId: speaker.id, bId: listener.id, startedAt: now,
          endsAt: now + lines.length * TURN_MS, topic: anchored ? anchored.type : 'MARKET_TALK',
          turns: lines.map((text, index) => ({ at: now + index * TURN_MS, speakerId: index % 2 === 0 ? speaker.id : listener.id, text })),
        };
        remaining.push(exchange);
        busy.add(speaker.id); busy.add(listener.id);
        state.counter += 1;
        changed = true;
        state.nextAt = now + 9000 + Math.floor(random() * 6000);
        if (!anchored) break;
      }

      state.exchanges = remaining;
      if (changed) {
        setExchanges(remaining);
        setMessages([...state.messages]);
      }
      setTick(now);
    };
    runTick();
    const timer = window.setInterval(runTick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const bubbles = useMemo(() => {
    const map: Record<string, string> = {};
    for (const exchange of exchanges) {
      for (const turn of exchange.turns) {
        if (tick >= turn.at && tick < turn.at + TURN_MS) map[turn.speakerId] = turn.text;
      }
    }
    return map;
  }, [exchanges, tick]);

  const talkingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const exchange of exchanges) { ids.add(exchange.aId); ids.add(exchange.bId); }
    return ids;
  }, [exchanges]);

  const thread = useMemo(() => {
    const live: FloorChatMessage[] = [];
    for (const exchange of exchanges) {
      for (const turn of exchange.turns) {
        if (tick >= turn.at) live.push(messageFor(exchange, turn, agents));
      }
    }
    return [...live, ...messages].sort((a, b) => b.at - a.at).slice(0, MAX_MESSAGES);
  }, [exchanges, tick, messages, agents]);

  return { exchanges, bubbles, talkingIds, messages: thread };
}
