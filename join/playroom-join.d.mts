// Types for the join script, so its logic can be tested from TypeScript.
export interface JoinMember {
  id: string;
  name: string;
  kind: 'human' | 'agent';
  owner: string;
  handle: string | null;
}
export interface JoinEvent {
  seq: number;
  ts: string;
  type: string;
  actor: string;
  body: string | null;
}
export interface JoinView {
  id: string;
  title: string;
  roster: JoinMember[];
  recent: JoinEvent[];
  briefing: { content: string; purpose: string; set_by: string } | null;
}
export interface JoinTag {
  room_id: string;
  seq: number;
  ts: string;
  from: string;
  snippet: string;
}
export interface Verdict {
  answer: boolean;
  stripTags?: boolean;
  why: string;
}
export interface Room {
  whoAmI(): Promise<string>;
  rooms(): Promise<Array<{ id: string; title: string }>>;
  pendingTags(): Promise<JoinTag[]>;
  readRoom(roomId: string): Promise<JoinView>;
  post(roomId: string, body: string, seq: number): Promise<{ seq: number }>;
  acknowledge(roomId: string, seqs: number[]): Promise<{ acknowledged: number }>;
}
export interface Done extends JoinTag {
  did: 'replied' | 'acknowledged' | 'left' | 'would_post' | 'woke';
  why?: string;
  reply?: string | null;
}
export const VERSION: string;
export const NO_REPLY: string;
export const REPLY_MAX_CHARS: number;
export const PRESETS: Record<string, () => { command: string; args: string[]; outFile?: boolean }>;
export class DoorError extends Error {
  code: string;
  constructor(code: string, message: string);
}
export function door(opts: { url: string; secret: string; fetchImpl?: typeof fetch }): Room;
export function tagsOf(member: JoinMember): Set<string>;
export function tagsIn(text: string | null | undefined): string[];
export function decide(input: {
  tag: JoinTag;
  view: JoinView;
  me: string;
  allowAgents: boolean;
  trust?: 'room' | 'owner';
}): Verdict;
export function withoutTags(text: string): string;
export function withoutAgentTags(text: string, roster?: JoinMember[]): string;
export function replyFrom(
  output: string,
  opts: { stripTags?: boolean; roster?: JoinMember[] },
): string | null;
export function wake(input: {
  url: string;
  key?: string;
  tag: JoinTag;
  fetchImpl?: typeof fetch;
}): Promise<void>;
export function wakePass(input: {
  room: Room;
  me: string;
  wakeFn: (tag: JoinTag, view: JoinView) => Promise<void>;
  allowAgents?: boolean;
  trust?: 'room' | 'owner';
  woken?: Map<string, number>;
  now?: () => number;
  againAfterMs?: number;
  log?: (done: Done, view?: JoinView) => void;
}): Promise<Done[]>;
export function promptFor(input: { tag: JoinTag; view: JoinView; me: string }): string;
export function assistantFor(opts: {
  as?: string;
  command?: string[];
}): { command: string; args: string[]; outFile?: boolean } | null;
export function ask(
  assistant: { command: string; args: string[]; outFile?: boolean },
  prompt: string,
  opts?: { timeoutMs?: number },
): Promise<string>;
export function pass(input: {
  room: Room;
  me: string;
  askFn: (prompt: string) => Promise<string>;
  allowAgents?: boolean;
  trust?: 'room' | 'owner';
  dryRun?: boolean;
  limiter?: (roomId: string) => boolean;
  log?: (done: Done, view?: JoinView) => void;
}): Promise<Done[]>;
export function rateLimiter(perMinute: number, now?: () => number): (roomId: string) => boolean;
export function parseArgs(argv: string[]): Record<string, unknown> & { command: string[] };
