'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  MESSAGE_MAX_CHARS,
  WS_CLOSE_ROOM_NOT_FOUND,
  type ClientSend,
  type DecisionEvent,
  type ServerErrorFrame,
  type ServerEvent,
  type ServerHello,
} from '@playroom/shared';
import { MemberChip } from '../../MemberChip';
import { Face } from '../../Face';
import {
  insertTag,
  ownerLine,
  ownerTag,
  peopleLine,
  tagFor,
  tagMatches,
  tagQueryAt,
} from '../../room-people';
import { DecisionCard } from '../../DecisionCard';
import { OrderChip, type OrderItemView } from '../../OrderChip';
import {
  HandoffRow,
  SummonRow,
  TaskChip,
  type HandoffItemView,
  type SummonItemView,
  type TaskItemView,
} from '../../TaskChip';
import { InterruptChip, type InterruptItemView } from '../../InterruptChip';
import { PromotionRow, type PromotionItemView } from '../../PromotionRow';
import { BriefingRow, type BriefingItemView } from '../../BriefingRow';
import { Welcome } from '../../Welcome';
import { PanelPresence } from '../../Panel';
import { HOOK, pr } from '../../hooks';
import { PushControl } from '../../PushControl';
import { RoomTools } from '../../RoomTools';
import { AppBrand } from '../../AppBrand';
import { ThemeToggle } from '../../ThemeToggle';
import { isCommandRefusal } from '../../refusals';
import type { Principal, RosterMember } from '../../roster';
import { clockTime, dayMarks, splitTags, systemNote, tagIndex } from '../../room-talk';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// Socket lifecycle, as the client sees it.
type Status = 'connecting' | 'open' | 'closed';

// What a member sees. Three labelled states, not a bare coloured dot: F1 made
// refusal a real outcome, so it has to be legible at a glance rather than inferred
// from a colour. `reconnecting` covers both the first connect and a backoff retry —
// from the member's side those are the same situation.
type Conn = 'connected' | 'reconnecting' | 'refused';

type MessageItem = { kind: 'message'; key: string; author: string; body: string; ts: string };
type AgentItem = {
  kind: 'agent';
  key: string;
  adapter_id: string;
  /** When the turn began, so a reply carries the time it was asked for, not when it finished. */
  ts: string;
  text: string;
  streaming: boolean;
  success?: boolean;
  tokens_in?: number | null;
  tokens_out?: number | null;
  cost_usd?: number | null;
};
// A decision item exists only because a `decision` row arrived in the log. There is no constructor
// for one anywhere else in the room. Its `resolution` is mutated in place when a `decision.resolved`
// row arrives (S2.2) — the same card, now answered, never a second one; the same discipline as an
// interrupt lowered in place.
type DecisionItemView = {
  event: DecisionEvent;
  resolution: 'APPROVED' | 'DENIED' | null;
  signedBy: string | null;
};
type DecisionItem = { kind: 'decision'; key: string; view: DecisionItemView };
// A task chip exists because `task.created` arrived. Its state is mutated in place by later
// `task.state` and `task.handoff` events — one chip per task, where the work was asked for.
type TaskItem = { kind: 'task'; key: string; view: TaskItemView };
// A handoff is an ACT, so it gets its own row where it happened — see TaskChip.tsx for why the
// state chip alone is not enough.
type HandoffItem = { kind: 'handoff'; key: string; view: HandoffItemView };
// An interrupt is a claim on a member's attention. One chip per interrupt, updated in place when
// it is lowered — the downgrade changes the claim rather than making a second one.
type InterruptItem = { kind: 'interrupt'; key: string; view: InterruptItemView };
// A promotion is a DISCLOSURE that happened. One row where it happened, never updated in place:
// unlike a task or an interrupt there is no later event that changes it, because a disclosure has
// no second state — it cannot be lowered, moved or undone.
type PromotionItem = { kind: 'promotion'; key: string; view: PromotionItemView };
// A briefing is the room's owner-authored framing (S1.7). One row per set/replace/clear ACT, where it
// happened — never updated in place: a replace and a clear are their own acts with their own rows, so
// the transcript keeps what the room was told and when it changed, the same discipline as a handoff.
type BriefingItem = { kind: 'briefing'; key: string; view: BriefingItemView };
// An AGENT-INITIATED summon (S1.8): agent A summoned agent B through the tool-call channel. That is a
// visible ACT, unlike a human tag — which is already visible as the @-mention in the human's message.
// So ONLY agent-rooted summons render here; a human summon (requested_by is a human) does not.
type SummonItem = { kind: 'summon'; key: string; view: SummonItemView };
// A standing order (S-LOOP). One chip per order, updated in place as it changes state and cycles —
// the same discipline as an interrupt or a task, never a new chip per transition.
type OrderItem = { kind: 'order'; key: string; view: OrderItemView };
type Item =
  | MessageItem
  | AgentItem
  | DecisionItem
  | TaskItem
  | HandoffItem
  | InterruptItem
  | PromotionItem
  | BriefingItem
  | SummonItem
  | OrderItem;

/**
 * Group the event log into renderable items.
 *
 * AN ALLOWLIST, with no fallthrough: an event type this chain does not name produces no item.
 * That is deliberate and it is what keeps the transcript honest as the log grows — `route.selected`
 * is a record of how a turn came to happen, not a thing a member said, and an `else` branch would
 * have rendered it as an agent bubble the moment it was added.
 *
 * `summon` is the one that renders CONDITIONALLY: an agent-initiated summon (requested_by is an
 * agent, per `agentIds`) is a visible act and gets a row; a human summon is already visible as the
 * @-mention it was, so it is skipped — the same "not a second representation of a visible fact" rule.
 */
function buildItems(events: ServerEvent[], agentIds: Set<string>): Item[] {
  const turns = new Map<string, AgentItem>();
  const tasks = new Map<string, TaskItemView>();
  const interrupts = new Map<string, InterruptItemView>();
  // The claims raised about one thing, by that thing's id. A signed decision settles the claims that
  // asked for the signature, so the row under an approved card stops saying a signature is needed.
  const claimsAbout = new Map<string, InterruptItemView[]>();
  const decisions = new Map<string, DecisionItemView>();
  const orders = new Map<string, OrderItemView>();
  const order: Item[] = [];
  for (const ev of events) {
    if (ev.event_type === 'message') {
      order.push({
        kind: 'message',
        key: `m${ev.seq}`,
        author: ev.actor_id,
        body: ev.payload.body,
        ts: ev.ts,
      });
    } else if (ev.event_type === 'summon') {
      // ONLY agent-initiated summons: a human tag is already the visible @-mention. `depth` and
      // `root_actor` are provenance the log keeps; the row shows the ACT — this agent summoned that one.
      if (ev.payload.order_id) {
        // ORDER-ROOTED (S-LOOP): fired by a standing order, created by the human at the head. Renders
        // as its own act — nothing else in the transcript shows it, and it is not a human tag.
        order.push({
          kind: 'summon',
          key: `s${ev.seq}`,
          view: { kind: 'order', by: ev.payload.root_actor, member: ev.payload.member },
        });
      } else if (agentIds.has(ev.payload.requested_by)) {
        order.push({
          kind: 'summon',
          key: `s${ev.seq}`,
          view: { kind: 'agent', by: ev.payload.requested_by, member: ev.payload.member },
        });
      }
    } else if (ev.event_type === 'order.created') {
      // A STANDING ORDER (S-LOOP) — one chip, updated in place by later order.status/order.cycled.
      const view: OrderItemView = {
        order_id: ev.payload.order_id,
        creator: ev.payload.creator,
        action_member: ev.payload.action_member,
        status: 'ACTIVE',
        cycle_count: 0,
        reason: null,
      };
      orders.set(ev.payload.order_id, view);
      order.push({ kind: 'order', key: `o${ev.payload.order_id}`, view });
    } else if (ev.event_type === 'order.status') {
      // THE SAME CHIP, its state changed — paused, resumed, revoked, or a bound reached. Never a new
      // chip: the order did not become a second order, it changed. Out loud, with the reason.
      const view = orders.get(ev.payload.order_id);
      if (view) {
        view.status = ev.payload.status;
        view.reason = ev.payload.status === 'ACTIVE' ? null : ev.payload.reason;
      }
    } else if (ev.event_type === 'decision') {
      const view: DecisionItemView = { event: ev, resolution: null, signedBy: null };
      decisions.set(ev.payload.decision_id, view);
      order.push({ kind: 'decision', key: `d${ev.seq}`, view });
    } else if (ev.event_type === 'decision.resolved') {
      // THE SAME CARD, ANSWERED (S2.2). A resolution is not a new row; it turns the pending card into
      // an approved or denied one, in place. A card whose decision this room never showed produces
      // nothing — the resolution has no card of its own.
      const view = decisions.get(ev.payload.decision_id);
      if (view) {
        view.resolution = ev.payload.resolution === 'APPROVED' ? 'APPROVED' : 'DENIED';
        view.signedBy = ev.payload.signed_by;
      }
      for (const claim of claimsAbout.get(ev.payload.decision_id) ?? []) {
        claim.answered = ev.payload.resolution === 'APPROVED' ? 'APPROVED' : 'DENIED';
      }
    } else if (ev.event_type === 'task.created') {
      const view: TaskItemView = {
        task_id: ev.payload.task_id,
        state: ev.payload.state,
        assignee: ev.payload.assignee,
        action: ev.payload.action,
        badge_hash: null,
        handed_by: null,
      };
      tasks.set(ev.payload.task_id, view);
      order.push({ kind: 'task', key: `k${ev.payload.task_id}`, view });
    } else if (ev.event_type === 'task.state') {
      // NO CHIP IS CREATED HERE. A state change for a task whose creation this client has not
      // seen is dropped rather than rendered as a chip with invented fields — the same
      // no-fallthrough rule the transcript has followed since S-UI. On resume the log replays
      // in order, so `task.created` always arrives first.
      const view = tasks.get(ev.payload.task_id);
      if (view) {
        view.state = ev.payload.state;
        view.assignee = ev.payload.assignee;
      }
    } else if (ev.event_type === 'context.promoted') {
      // STRAIGHT FROM THE EVENT, with nothing derived. Every field the row shows is a field the
      // record wrote — who approved, why, how much, and the text — so the room cannot describe a
      // disclosure differently from the way it was recorded.
      order.push({
        kind: 'promotion',
        key: `p${ev.payload.promotion_id}`,
        view: {
          promotion_id: ev.payload.promotion_id,
          source_principal: ev.payload.source_principal,
          representation: ev.payload.representation,
          purpose: ev.payload.purpose,
          approved_by: ev.payload.approved_by,
          content: ev.payload.content,
        },
      });
    } else if (ev.event_type === 'briefing.set') {
      // STRAIGHT FROM THE EVENT, nothing derived — who set it, why, the framing itself, and whether it
      // REPLACED a prior one (replaces_hash present). One row per set/replace, where it happened.
      order.push({
        kind: 'briefing',
        key: `b${ev.seq}`,
        view: {
          kind: 'set',
          briefing_id: ev.payload.briefing_id,
          by: ev.payload.set_by,
          purpose: ev.payload.purpose,
          content: ev.payload.content,
          replaced: ev.payload.replaces_hash !== null,
        },
      });
    } else if (ev.event_type === 'briefing.cleared') {
      // The clear is its own act with its own row — so history shows a cleared room apart from one that
      // was never briefed. No content: a cleared briefing has none.
      order.push({
        kind: 'briefing',
        key: `b${ev.seq}`,
        view: {
          kind: 'cleared',
          briefing_id: ev.payload.briefing_id,
          by: ev.payload.cleared_by,
        },
      });
    } else if (ev.event_type === 'interrupt.raised') {
      const view: InterruptItemView = {
        interrupt_id: ev.payload.interrupt_id,
        urgency: ev.payload.urgency,
        raised_by: ev.payload.raised_by,
        addressed_to: ev.payload.addressed_to,
        summary: ev.payload.summary,
        budget_remaining: ev.payload.budget_remaining,
        downgraded: false,
        answered: null,
      };
      interrupts.set(ev.payload.interrupt_id, view);
      claimsAbout.set(ev.payload.about_id, [...(claimsAbout.get(ev.payload.about_id) ?? []), view]);
      order.push({ kind: 'interrupt', key: `i${ev.payload.interrupt_id}`, view });
    } else if (ev.event_type === 'interrupt.downgraded') {
      // THE SAME CHIP, LOWERED — and the budget number drops with it, which is where "visibly"
      // in the exit criterion lands. A second chip would read as a second claim.
      const view = interrupts.get(ev.payload.interrupt_id);
      if (view) {
        view.urgency = ev.payload.urgency;
        view.budget_remaining = ev.payload.budget_remaining;
        view.downgraded = true;
      }
    } else if (ev.event_type === 'task.handoff') {
      // THE CHIP MOVES. Same chip, new holder — the transfer is a change to the work, not a
      // second piece of work, and the log keeps every previous holder.
      const view = tasks.get(ev.payload.task_id);
      if (view) {
        view.state = ev.payload.state;
        view.assignee = ev.payload.to_member;
        view.action = ev.payload.action;
        view.badge_hash = ev.payload.badge_hash;
        view.handed_by = ev.actor_id;
      }
      // The act, in the transcript, at the point it happened — visible whether or not the chip
      // it moved is still on screen.
      order.push({
        kind: 'handoff',
        key: `x${ev.seq}`,
        view: {
          task_id: ev.payload.task_id,
          actor: ev.actor_id,
          from_member: ev.payload.from_member,
          to_member: ev.payload.to_member,
          action: ev.payload.action,
          badge_hash: ev.payload.badge_hash,
        },
      });
    } else if (ev.event_type === 'agent.turn.started') {
      const turn: AgentItem = {
        kind: 'agent',
        key: `t${ev.payload.turn_id}`,
        adapter_id: ev.payload.adapter_id,
        ts: ev.ts,
        text: '',
        streaming: true,
      };
      turns.set(ev.payload.turn_id, turn);
      order.push(turn);
    } else if (ev.event_type === 'agent.turn.delta') {
      const turn = turns.get(ev.payload.turn_id);
      if (turn) turn.text += ev.payload.text;
    } else if (ev.event_type === 'agent.turn.completed') {
      const p = ev.payload;
      let turn = turns.get(p.turn_id);
      if (!turn) {
        turn = {
          kind: 'agent',
          key: `t${p.turn_id}`,
          adapter_id: p.adapter_id,
          ts: ev.ts,
          text: '',
          streaming: false,
        };
        turns.set(p.turn_id, turn);
        order.push(turn);
      }
      turn.text = p.text;
      turn.streaming = false;
      turn.success = p.success;
      turn.tokens_in = p.tokens_in;
      turn.tokens_out = p.tokens_out;
      turn.cost_usd = p.cost_usd;
    }
  }
  return order;
}

function socketUrl(roomId: string, after: number, ticket: string): string {
  const base = API_URL.replace(/^http/, 'ws');
  // A TICKET, NOT THE CREDENTIAL (S1.3c). Something still travels in the query string, because a
  // browser cannot set headers on a WebSocket handshake — but it is worth one socket, on this
  // room, for thirty seconds, and it is spent the moment the handshake accepts it. An access log
  // holding it is holding something already useless.
  //
  // S13-N3 closed on both faces: this URL, and the page that used to carry the long-lived
  // credential to the client so it could be put here.
  return `${base}/rooms/${encodeURIComponent(roomId)}/ws?after=${after}&ticket=${encodeURIComponent(ticket)}`;
}

/**
 * Ask the web tier for a ticket.
 *
 * SAME-ORIGIN, so the credential stays in the server process that holds it — see
 * `app/api/ws-ticket/route.ts`. Called on every connect INCLUDING every reconnect, because a
 * ticket is single-use: a backoff retry that reused one would be refused, which is the property
 * working rather than a bug.
 */
async function fetchTicket(roomId: string): Promise<string> {
  const res = await fetch('/api/ws-ticket', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ room_id: roomId }),
  });
  if (!res.ok) throw new Error(`no ticket: HTTP ${res.status}`);
  const body: { ticket?: string } = await res.json();
  if (!body.ticket) throw new Error('no ticket in the response');
  return body.ticket;
}

/**
 * Fetch a bounded page of history through the same-origin BFF (S16b).
 *
 * No `before` → THE RECENT WINDOW (events after the summary floor, the span the agent's context also
 * uses). A `before` cursor → the OLDER PAGE just below it. `has_older` says whether there is more to
 * page to. This is how the client loads a long room without replaying it whole (S16-N2) and without a
 * stale cursor truncating it (S16-N1) — a WINDOW of a log whose rest is all still one request away.
 */
async function fetchHistory(
  roomId: string,
  before?: number,
): Promise<{ events: ServerEvent[]; has_older: boolean }> {
  const qs = new URLSearchParams({ room: roomId });
  if (before !== undefined) qs.set('before', String(before));
  const res = await fetch(`/api/history?${qs.toString()}`);
  if (!res.ok) throw new Error(`no history: HTTP ${res.status}`);
  const body: { events?: ServerEvent[]; has_older?: boolean } = await res.json();
  return {
    events: Array.isArray(body.events) ? body.events : [],
    has_older: Boolean(body.has_older),
  };
}

/**
 * What follows a speaker's name. An agent is "Sol [jerry]": the bracket says whose it is, in its
 * owner's colour. An agent whose owner has no handle yet falls back to words ("Jerry's agent"),
 * and a person shows their own handle.
 */
function BylineSub({ member }: { member?: RosterMember }) {
  if (!member) return null;
  const tag = ownerTag(member);
  if (tag !== '') {
    // Read aloud as words. "Sol, bracket, jerry, bracket" tells a listener nothing.
    return (
      <span className="byline-owner">
        <span aria-hidden="true">{tag}</span>
        <span className="sr-only">
          , {member.principal_name ? `${member.principal_name}’s agent` : 'an agent'}
        </span>
      </span>
    );
  }
  const line = ownerLine(member);
  return line === '' ? null : <span className="byline-sub">{line}</span>;
}

/** Who is speaking in a row, or null for a row that is not somebody speaking. */
/**
 * A line of talk with the tags in it coloured as the member each points at. Still text and only
 * text: nothing in it is read as markup, and a tag that points at nobody here is left plain.
 */
function Tagged({ text, index }: { text: string; index: Map<string, RosterMember> }) {
  return (
    <>
      {splitTags(text, index).map((part, i) => {
        if (!part.member) return part.text;
        const tint = part.member.accent ?? part.member.colour ?? null;
        return (
          <span key={i} className="tag" {...(tint != null ? { 'data-accent': tint } : {})}>
            {part.text}
          </span>
        );
      })}
    </>
  );
}

function speakerOf(it: Item | undefined): string | null {
  if (!it) return null;
  if (it.kind === 'message') return `m:${it.author}`;
  if (it.kind === 'agent') return `a:${it.adapter_id}`;
  return null;
}

/** A row that carries on from the same speaker directly above it: no second face, no second name. */
function continues(items: Item[], i: number): boolean {
  const mine = speakerOf(items[i]);
  return mine !== null && mine === speakerOf(items[i - 1]);
}

export function Room({
  roomId,
  title,
  roster,
  principals,
}: {
  roomId: string;
  /** The room's name as its creator gave it. The address slug is no longer what the room is called. */
  title: string;
  roster: RosterMember[];
  principals: Principal[];
}) {
  const [events, setEvents] = useState<ServerEvent[]>([]);
  const [status, setStatus] = useState<Status>('connecting');
  const [body, setBody] = useState<string>('');
  // THE TAG BEING TYPED, when there is one: where its `@` sits, what follows it so far, and which
  // suggestion is highlighted. Null whenever the caret is not inside a tag.
  const [pick, setPick] = useState<{ start: number; query: string; index: number } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [refusal, setRefusal] = useState<ServerErrorFrame | null>(null);
  // A NON-FATAL command refusal (an over-cap document, a not-owner briefing). Distinct from `refusal`,
  // which is the dead-socket banner: a command refusal leaves the room open — only the action failed.
  const [commandRefusal, setCommandRefusal] = useState<ServerErrorFrame | null>(null);
  // HOW FAR THIS PERSON HAS READ, told to the server a moment after the room goes quiet and only
  // while the page is actually in front of them. It is what lets the list of rooms show a dot
  // where something is new, and nowhere else.
  const topSeq = events.length > 0 ? events[events.length - 1].seq : 0;
  useEffect(() => {
    if (topSeq === 0) return;
    const tell = (): void => {
      if (document.visibilityState !== 'visible') return;
      void fetch(`/api/rooms/${encodeURIComponent(roomId)}/read`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ seq: topSeq }),
        keepalive: true,
      }).catch(() => {});
    };
    const soon = window.setTimeout(tell, 800);
    document.addEventListener('visibilitychange', tell);
    return () => {
      window.clearTimeout(soon);
      document.removeEventListener('visibilitychange', tell);
    };
  }, [roomId, topSeq]);
  // Whether the room's tools (a briefing, a document) are laid open by the plus beside the box.
  const [toolsOpen, setToolsOpen] = useState(false);
  // THE BOX GROWS WITH WHAT IS TYPED, up to a few lines, then scrolls. One fixed line hid the
  // start of a longer message from the person writing it.
  useEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 168)}px`;
  }, [body]);
  // WHICH MEMBER THIS SOCKET IS, from `hello`. Used only to decide whether to draw a control the
  // server would accept — the authorisation itself is the socket's, never this value.
  const [viewer, setViewer] = useState<string | null>(null);
  // THE PER-ROOM METER'S BASELINE (§18, S1.6), from `hello`: the room's spend to date, summed
  // server-side, and the high-water seq it was summed through. Authoritative, so a phone that just
  // reloaded shows the right number without holding the older events. Live turns and summaries after
  // `baselineSeq` add to it below and cannot double-count what the baseline already includes.
  const [baselineSpend, setBaselineSpend] = useState(0);
  const [baselineSeq, setBaselineSeq] = useState(0);
  // WINDOWED LOAD (S16b). `hasOlder` is whether history exists below what is loaded — the "load
  // earlier" control appears only when it would do something. `loadingOlder` makes the fetch VISIBLE
  // as loading rather than a freeze.
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  // THE WELCOME SCREEN SHOWS ONCE, and only for somebody who arrived through redemption — the join
  // route redirects with `?welcome=1`. Read from the URL rather than from storage so it cannot
  // reappear on a later visit, and so my own browser and the capture harness never see it: take 13
  // is the asset and a panel over the room would have changed the film.
  const [showWelcome, setShowWelcome] = useState(false);

  // URL state is browser-owned. Reading it in the state initializer made the client's first tree
  // differ from the server tree on `/r/:id?welcome=1`, which forced React to discard the hydrated
  // room. Reveal the panel only after the stable server/client tree has hydrated.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('welcome')) setShowWelcome(true);
  }, []);

  // Agent ids, for deciding which summons render — only agent-initiated ones (S1.8). From the roster
  // prop, so it is available before `items` is built.
  const agentIdSet = useMemo(
    () => new Set(roster.filter((m) => m.kind === 'agent').map((m) => m.id)),
    [roster],
  );
  const items = useMemo<Item[]>(() => buildItems(events, agentIdSet), [events, agentIdSet]);

  // LAND ON THE CARD THE ADDRESS NAMES (`#decision-<id>`), once, when it first exists on the page.
  // History arrives after the page does, so the browser's own jump to a fragment finds nothing; and
  // the room otherwise follows its newest message, which is rarely the thing waiting for a signature.
  const landedRef = useRef<boolean>(false);
  useEffect(() => {
    if (landedRef.current || typeof window === 'undefined') return;
    const wanted = window.location.hash.slice(1);
    if (!wanted.startsWith('decision-')) return;
    const card = document.getElementById(wanted);
    if (!card) return;
    landedRef.current = true;
    // After the room's own scroll-to-newest for this render, or that would win.
    requestAnimationFrame(() => {
      card.scrollIntoView({ block: 'center' });
      card.focus({ preventScroll: true });
    });
  }, [items]);
  // A SINGLE, discrete announcement for a screen reader — "X is responding" when a turn starts,
  // "X responded" when it finishes. The transcript <ul> is NOT a live region: a turn streams token
  // by token (agent.turn.delta concatenates onto `text`), and a polite live region wrapping the whole
  // list floods or garbles as that subtree mutates, and re-announces on history prepend. This value
  // changes only at the two milestones a reader actually needs, so those are all it announces.
  const liveMessage = useMemo(() => {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const it = items[i];
      if (it.kind === 'agent')
        return it.streaming ? `${it.adapter_id} is responding` : `${it.adapter_id} responded`;
    }
    return '';
  }, [items]);
  const conn: Conn = refusal ? 'refused' : status === 'open' ? 'connected' : 'reconnecting';

  // WHAT THIS ROOM HAS SPENT: the authoritative baseline plus every completed turn and summary the
  // client has seen SINCE it. A fact, not a warning — it shows what was spent and never predicts,
  // nags, or moralises. Distinct from the daily ceiling, which is one number that refuses; this is
  // per-room and only informs.
  const roomSpent = useMemo(() => {
    let live = 0;
    for (const e of events) {
      if (e.seq <= baselineSeq) continue;
      if (e.event_type === 'agent.turn.completed' && e.payload.cost_usd != null) {
        live += e.payload.cost_usd;
      } else if (e.event_type === 'room.summary' && e.payload.cost_usd != null) {
        live += e.payload.cost_usd;
      }
    }
    return baselineSpend + live;
  }, [events, baselineSpend, baselineSeq]);

  // EVERY member, for resolving NAMES — humans included as of S1.3, so a byline and the decision
  // card show "Prince" rather than the raw id.
  const byId = useMemo(() => new Map(roster.map((m) => [m.id, m])), [roster]);
  // The strip's chips are the AGENTS: they are the members with a badge to show, and the
  // human's chip is added below only once they have spoken. That composition is unchanged —
  // S1.3 widened who can be NAMED, not who is drawn in the header.
  const agents = useMemo(() => roster.filter((m) => m.kind === 'agent'), [roster]);

  // Human chips: the enrolled humans, plus anyone who has spoken, plus ALWAYS the viewer. Membership
  // is a table now (S1.1b), so a freshly-joined member should find themselves in the roster on arrival
  // rather than only after their first message — the Welcome panel says "the people here", so the header
  // must show them. The viewer is force-included even before the roster round-trip reflects them (the
  // dock already knows "Posting as"); the log fallback keeps guests who spoke visible in older rooms.
  const humans = useMemo<string[]>(() => {
    const agentIds = new Set(agents.map((m) => m.id));
    const ids = new Set<string>();
    for (const m of roster) if (m.kind === 'human') ids.add(m.id);
    for (const e of events) {
      if (e.event_type !== 'message') continue;
      if (e.actor_id === 'system' || agentIds.has(e.actor_id)) continue;
      ids.add(e.actor_id);
    }
    if (viewer) ids.add(viewer);
    return [...ids];
  }, [events, agents, roster, viewer]);

  // THE TRUST-CRITICAL BEAT, ANNOUNCED. A decision that needs THIS viewer's signature — and the resolution
  // of one — is the moment the product exists for, and it used to be silent to assistive tech (only
  // agent-turn milestones were announced). The viewer is the signer only if their roster membership is
  // bound to the decision's required principal (mirrors DecisionCard and the server). Two dedicated
  // regions below: an ASSERTIVE "a decision needs your signature" (it interrupts — it is a claim on YOU)
  // and a POLITE announcement of the resolution.
  const viewerPrincipal = viewer ? byId.get(viewer)?.principal : undefined;
  const attentionMessage = useMemo(() => {
    if (!viewer || byId.get(viewer)?.kind !== 'human' || !viewerPrincipal) return '';
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const it = items[i];
      if (it.kind === 'decision' && it.view.resolution === null) {
        const pd = it.view.event.payload;
        if (pd.required_signer && pd.required_signer === viewerPrincipal) {
          return `A decision needs your signature: ${pd.action}`;
        }
      }
    }
    return '';
  }, [items, viewer, viewerPrincipal, byId]);
  // WHO IS HERE, people first. The header's line and its faces read this; so does the list under it.
  const present = useMemo<RosterMember[]>(() => {
    const people = humans.map((h) => byId.get(h)).filter((m): m is RosterMember => m !== undefined);
    return [...people, ...agents];
  }, [humans, agents, byId]);

  // WHO A TYPED TAG COULD MEAN. Empty whenever no tag is being typed.
  const pickOptions = useMemo(
    () => (pick ? tagMatches(roster, pick.query, viewer) : []),
    [pick, roster, viewer],
  );

  // WHAT IS WAITING FOR A SIGNATURE, said once above the message box. The card can be anywhere in a
  // long room; this line is always in view, and its button goes to the card. It makes no decision
  // and offers no signature: the card is still the only place a signature is given.
  const waiting = useMemo(() => {
    const open = items.filter(
      (it): it is DecisionItem =>
        it.kind === 'decision' &&
        it.view.resolution === null &&
        it.view.event.payload.decision === 'CO_SIGN',
    );
    if (open.length === 0) return null;
    const viewerSigns = viewer !== null && byId.get(viewer)?.kind === 'human' && !!viewerPrincipal;
    const mine = viewerSigns
      ? open.filter((d) => d.view.event.payload.required_signer === viewerPrincipal)
      : [];
    const first = (mine[0] ?? open[0]).view.event.payload;
    const asker = byId.get(first.subject)?.display_name ?? first.subject;
    const signer = principals.find((x) => x.id === first.required_signer)?.display_name;
    let text: string;
    if (mine.length === 1) text = `${asker} is waiting for your signature on ${first.action}`;
    else if (mine.length > 1) text = `${mine.length} requests are waiting for your signature`;
    else if (open.length === 1) {
      text = signer
        ? `Waiting for ${signer} to sign ${first.action}`
        : `${first.action} is waiting for a signature`;
    } else text = `${open.length} requests are waiting for a signature`;
    return { text, decisionId: first.decision_id, mine: mine.length > 0 };
  }, [items, viewer, viewerPrincipal, byId, principals]);

  const decisionMessage = useMemo(() => {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const it = items[i];
      if (it.kind === 'decision' && it.view.resolution) {
        const who = it.view.signedBy
          ? (byId.get(it.view.signedBy)?.id ?? it.view.signedBy)
          : 'a signer';
        const verb = it.view.resolution === 'APPROVED' ? 'approved' : 'denied';
        return `${it.view.event.payload.action} ${verb} by ${who}`;
      }
    }
    return '';
  }, [items, byId]);

  const wsRef = useRef<WebSocket | null>(null);
  // THE RESUME CURSOR, IN MEMORY ONLY (S16b). It was persisted to sessionStorage, which is what
  // made a RELOAD resume from a stale point and show a truncated room (S16-N1). It now lives only for
  // the life of this mount — used to resume a DROPPED socket (which retains its events), never to
  // decide what a fresh open loads. A fresh open loads the window, always.
  const lastSeqRef = useRef<number>(0);
  const oldestSeqRef = useRef<number>(0); // oldest event loaded — the cursor for the next older page
  const seenRef = useRef<Set<number>>(new Set());
  const backoffRef = useRef<number>(500);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppedRef = useRef<boolean>(false);
  const pendingRef = useRef<string>(''); // last body sent, restored if it is refused
  const tailRef = useRef<HTMLLIElement | null>(null);
  // Set when a page of OLDER history is prepended, so the "keep the newest in frame" effect below
  // does NOT yank the reader to the bottom on a load-older — the one items change that must not scroll.
  const prependingRef = useRef<boolean>(false);

  /**
   * ONE TAP. The frame carries only the interrupt id: who is lowering it is the socket's
   * authenticated member, which the server reads for itself rather than believing a field.
   */
  const downgrade = useCallback((interruptId: string): void => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'downgrade',
        client_msg_id: `dg-${interruptId}`,
        interrupt_id: interruptId,
      }),
    );
  }, []);

  /**
   * COMPLETE A CO-SIGNATURE (S2.2). The frame carries only the decision id and the answer: WHO is
   * signing is the socket's authenticated member, which the server reads for itself and refuses if it
   * is not the human bound to the decision's required principal. The button is offered only to that
   * signer (see DecisionCard), but the server is the authority — the affordance is not the check.
   */
  const signDecision = useCallback(
    (decisionId: string, resolution: 'APPROVED' | 'DENIED'): void => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({
          type: 'sign_decision',
          client_msg_id: `sign-${decisionId}-${resolution}`,
          decision_id: decisionId,
          resolution,
        }),
      );
    },
    [],
  );

  /**
   * Load the page of history just before the oldest event held — S16b, item 10.
   *
   * WINDOWED, NOT TRUNCATED: the older messages were never lost, only not loaded, and this reaches
   * them. It prepends and flags `prependingRef` so the newest-in-frame effect leaves the reader where
   * they are. `has_older` from the response decides whether the control stays.
   */
  const loadOlder = useCallback((): void => {
    if (loadingOlder || oldestSeqRef.current <= 1) return;
    setLoadingOlder(true);
    void (async (): Promise<void> => {
      try {
        const { events: page, has_older } = await fetchHistory(roomId, oldestSeqRef.current);
        if (stoppedRef.current) return;
        const fresh = page.filter((ev) => !seenRef.current.has(ev.seq));
        if (fresh.length > 0) {
          for (const ev of fresh) seenRef.current.add(ev.seq);
          oldestSeqRef.current = fresh[0].seq;
          prependingRef.current = true;
          setEvents((prev) => [...fresh, ...prev].sort((a, b) => a.seq - b.seq));
        }
        setHasOlder(has_older);
      } catch {
        // Leave the control in place: a failed page is a retry, not a dead end.
      } finally {
        setLoadingOlder(false);
      }
    })();
  }, [roomId, loadingOlder]);

  const connect = useCallback((): void => {
    if (!roomId) return;
    setStatus('connecting');

    // THE TICKET COMES FIRST, and it is fetched per attempt. A failed exchange is treated exactly
    // like a failed socket: back off and try again, because both mean "not connected yet" and a
    // member watching the indicator cannot tell them apart anyway.
    void (async (): Promise<void> => {
      let ticket: string;
      try {
        ticket = await fetchTicket(roomId);
      } catch {
        if (stoppedRef.current) return;
        const wait = backoffRef.current;
        backoffRef.current = Math.min(wait * 2, 5000);
        timerRef.current = setTimeout(connect, wait);
        return;
      }
      if (stoppedRef.current) return; // a refusal or an unmount landed while we were asking

      const ws = new WebSocket(socketUrl(roomId, lastSeqRef.current, ticket));
      wsRef.current = ws;

      ws.onopen = (): void => {
        setStatus('open');
        backoffRef.current = 500; // reset backoff after a good connection
      };
      ws.onmessage = (e: MessageEvent): void => {
        // Wire boundary: JSON.parse returns `any`; assigning it to the union is not a
        // cast. The server sends validated frames (there is no zod at runtime in the
        // web app — a dep constraint). We then narrow on the discriminant below.
        let msg: ServerEvent | ServerHello | ServerErrorFrame;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        // An explicit refusal. Surface it and stop: the server has already closed the
        // socket, and retrying a room that does not exist would just loop.
        if (msg.type === 'error') {
          // A COMMAND refusal (an over-cap document, a not-owner briefing) leaves the socket OPEN —
          // the room is alive, only the action failed. Surface it in the tool and carry on; it is not
          // the dead-socket path below. Killing a live room over one is A4-F1 in reverse.
          if (isCommandRefusal(msg.code)) {
            setCommandRefusal(msg);
            return;
          }
          stoppedRef.current = true;
          setRefusal(msg);
          setStatus('closed');
          // Put the text back. It was cleared optimistically on send, and leaving the
          // box empty after a refusal is the whole bug: it reads as "sent". Only
          // restore if the member has not started typing something else.
          setBody((current) => (current.trim() ? current : pendingRef.current));
          return;
        }
        if (msg.type === 'hello') {
          setViewer(msg.member_id);
          // Re-baseline on every hello, including a reconnect: the server's number is authoritative
          // and supersedes whatever the client had accrued.
          setBaselineSpend(msg.room_spent_usd);
          setBaselineSeq(msg.last_seq);
          return;
        }
        if (msg.type !== 'event') return;
        if (seenRef.current.has(msg.seq)) return; // dedupe on seq
        seenRef.current.add(msg.seq);
        // In-memory only now (S16b): the cursor resumes a dropped socket, and is never persisted, so a
        // reload cannot resume from it and truncate the room (S16-N1). The oldest cursor only moves
        // BACKWARD, via loadOlder — a live event is always newer than the window, never older than it.
        if (msg.seq > lastSeqRef.current) lastSeqRef.current = msg.seq;
        setEvents((prev) => [...prev, msg].sort((a, b) => a.seq - b.seq));
      };
      ws.onclose = (e: CloseEvent): void => {
        setStatus('closed');
        // A refused room is permanent, not transient: reconnecting would loop until
        // the tab is closed. The close code says so without string-matching a reason.
        if (e.code === WS_CLOSE_ROOM_NOT_FOUND) stoppedRef.current = true;
        if (stoppedRef.current) return;
        const delay = backoffRef.current;
        backoffRef.current = Math.min(delay * 2, 5000); // 0.5s → 5s cap
        timerRef.current = setTimeout(connect, delay);
      };
      ws.onerror = (): void => ws.close();
    })();
  }, [roomId]);

  useEffect(() => {
    if (!roomId) return;
    // A FRESH OPEN LOADS THE WINDOW, NOT THE LOG (S16b). Reset, fetch the recent window over HTTP,
    // then connect the socket for the live tail from where the window ends. The client mirror of what
    // the summary already did for the agent: a bounded recent span, the rest reachable via loadOlder.
    // No stale cursor to truncate from (N1), no whole-room replay (N2).
    lastSeqRef.current = 0;
    oldestSeqRef.current = 0;
    seenRef.current = new Set();
    stoppedRef.current = false;
    setEvents([]);
    setHasOlder(false);
    setLoadingHistory(true);
    void (async (): Promise<void> => {
      try {
        const { events: recent, has_older } = await fetchHistory(roomId);
        if (stoppedRef.current) return;
        for (const ev of recent) seenRef.current.add(ev.seq);
        if (recent.length > 0) {
          oldestSeqRef.current = recent[0].seq;
          lastSeqRef.current = recent[recent.length - 1].seq;
        }
        setEvents([...recent].sort((a, b) => a.seq - b.seq));
        setHasOlder(has_older);
      } catch {
        // The window failed to load — connect anyway (from 0) so the room still opens rather than
        // showing nothing. That degrades to the pre-S16b full replay, which is no worse; the history
        // route shares a tier with the ticket route, so this is rare.
      }
      // THEN the live tail, resuming from where the window ended (lastSeqRef). Not after=0 on a loaded
      // window — the socket replays only the gap since the fetch, not the whole room.
      if (!stoppedRef.current) {
        setLoadingHistory(false);
        connect();
      }
    })();
    return () => {
      stoppedRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      wsRef.current?.close();
    };
  }, [roomId, connect]);

  // Keep the newest turn in frame. The transcript scrolls, not the page, so this
  // never drags the composer out of shot mid-take.
  useEffect(() => {
    // ON A LOAD-OLDER PREPEND, do not scroll to the tail: the reader is up in the history, and yanking
    // them to the newest message is the opposite of what they asked for. Every other items change —
    // the window loading, a live event — keeps the newest in frame.
    if (prependingRef.current) {
      prependingRef.current = false;
      return;
    }
    tailRef.current?.scrollIntoView({ block: 'end' });
  }, [items]);

  const submitMessage = (): void => {
    const text = body.trim();
    const ws = wsRef.current;
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
    const payload: ClientSend = {
      type: 'send',
      client_msg_id: crypto.randomUUID(),
      body: text,
    };
    pendingRef.current = text;
    ws.send(JSON.stringify(payload));
    setBody('');
  };
  /** Put the caret somewhere in the message box once React has written the new text. */
  const placeCaret = (at: number): void => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(at, at);
    });
  };
  /** Replace the tag being typed with the chosen member's address. */
  const chooseTag = (member: RosterMember): void => {
    if (!pick) return;
    const caret = inputRef.current?.selectionStart ?? body.length;
    const next = insertTag(body, pick.start, caret, tagFor(member));
    setBody(next.text);
    setPick(null);
    placeCaret(next.caret);
  };
  /** The @ button: start a tag at the caret and open the list, for someone who has never typed one. */
  const startTag = (): void => {
    const caret = inputRef.current?.selectionStart ?? body.length;
    const before = body.slice(0, caret);
    const lead = before === '' || /\s$/.test(before) ? '' : ' ';
    const text = `${before}${lead}@${body.slice(caret)}`;
    const at = before.length + lead.length + 1;
    setBody(text);
    setPick({ start: at - 1, query: '', index: 0 });
    placeCaret(at);
  };
  /** Begin a message addressed to one member: the first move in a room nobody has spoken in. */
  const startDraft = (member: RosterMember): void => {
    const text = `${tagFor(member)} `;
    setBody(text);
    setPick(null);
    placeCaret(text.length);
  };
  /** Bring a waiting card into view and put focus on it. */
  const showDecision = (decisionId: string): void => {
    const card = document.getElementById(`decision-${decisionId}`);
    if (!card) return;
    card.scrollIntoView({ block: 'center' });
    card.focus({ preventScroll: true });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    submitMessage();
  };

  // Send any client frame over the room socket — used by the room tools (briefing_set, document_upload).
  // Takes a plain object so a control need not import the wire union; a closed socket drops silently,
  // exactly as onSubmit does. The frame is validated server-side and refusals return as error frames.
  const sendFrame = (frame: Record<string, unknown>): void => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(frame));
  };

  // Draw the owner tools only for a human viewer — convenience, not the gate: the server refuses a
  // non-human by kind and a non-owner briefing by identity regardless of what is drawn.
  const viewerMember = roster.find((m) => m.id === viewer);
  const viewerIsHuman = viewerMember?.kind === 'human';
  // Where each day begins, and who each tag in the talk points at.
  const days = dayMarks(
    items.map((it) => (it.kind === 'message' || it.kind === 'agent' ? { ts: it.ts } : {})),
    new Date(),
  );
  const tags = tagIndex(present);
  const toolsShown = toolsOpen || commandRefusal !== null;

  return (
    <main className="room" {...pr(HOOK.room)}>
      {/* First focusable elements: a keyboard user reaches the conversation and the composer without
          tabbing through the brand, nav, theme toggle and every agent chip's badge disclosure first
          (the landing has a skip link; the room did not). */}
      <a className="room-skip-link" href="#room-transcript">
        Skip to messages
      </a>
      <a className="room-skip-link" href="#room-message">
        Skip to composer
      </a>
      {/* THE HEADER IS ONE BAR. It used to take a third of the screen to say what each agent was
          allowed to do, before anyone had read a word of the conversation; on a phone the first
          agent's permissions were cut off mid-phrase. The room is now introduced by its name and
          who is in it. Everything else about the room is one tap away under that line. */}
      <header className="room-header room-header--bar">
        <div className="room-topbar">
          {/* ON A PHONE THE WAY OUT IS A BACK ARROW, where a thumb expects it; the brand takes its
              place on a wider screen. Both go to the same list of rooms. */}
          <a className="room-back" href="/home" aria-label="Back to your rooms">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path
                d="M15 5l-7 7 7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>
          <AppBrand href="/home" />
          <div className="room-heading">
            <h1 className="room-title">{title}</h1>
            <details className="room-people" {...pr(HOOK.roomPeople)}>
              <summary className="room-people__summary">
                <span className="face-stack">
                  {present.slice(0, 5).map((m) => (
                    <Face key={m.id} member={m} name={m.id} size="sm" />
                  ))}
                </span>
                <span className="room-people__count">{peopleLine(present)}</span>
              </summary>
              <div className="room-people__panel">
                <div className="roster" role="list" aria-label="Room members" {...pr(HOOK.roster)}>
                  {humans.map((h) => (
                    <MemberChip key={h} member={byId.get(h)} name={h} />
                  ))}
                  {agents.map((m) => (
                    <MemberChip key={m.id} member={m} name={m.id} />
                  ))}
                </div>
                {/* THE PER-ROOM METER (§18, S1.6). Ambient and quiet — a member can see spend
                    accruing before they hit the ceiling, but it never nags. Shown only once there
                    is spend to show, so a fresh room carries nothing. It reads "this room" to stay
                    distinct from the daily ceiling, which is a different number on a different
                    surface (the refusal, when hit). */}
                <div className="room-ambient">
                  {roomSpent > 0 && (
                    <div className="room-meter" {...pr(HOOK.roomSpend)}>
                      This room · ${roomSpent.toFixed(4)}
                    </div>
                  )}
                  {/* S-PUSH: the notification control belongs to the room because the room is the
                      thing being notified ABOUT. It asks; it never springs a prompt on load. */}
                  <PushControl />
                  <a className="loops-link" href={`/r/${roomId}/loops`} {...pr(HOOK.loopsLink)}>
                    Standing orders
                  </a>
                </div>
              </div>
            </details>
          </div>
          <nav className="room-nav" aria-label="Room navigation">
            {/* `data-pr-state` carries the state as DATA. The harness read a `title` attribute
                here once and the attribute was removed by a redesign, matching nothing — a hook
                is a promise, a class name is not (S06-N1). A healthy connection is not news, so
                the pill is drawn only when there is trouble; it stays in the page either way,
                for the harness and for a screen reader. */}
            <span className={`conn conn-${conn}`} {...pr(HOOK.conn)} data-pr-state={conn}>
              <span className="dot" />
              {conn}
            </span>
            <ThemeToggle showLabel={false} />
          </nav>
        </div>
        {/* INSIDE THE HEADER, not as a fourth child of `.room`. The room is a three-row grid
            (header / transcript / composer) and a fourth child takes `1fr` off the transcript and
            pushes the composer into an implicit row — the layout collapses rather than shifting,
            which is a good deal worse than the panel being in the wrong place. */}
        {/* PanelPresence (SHELL-B3) lets the panel's exit play when the flag flips — the one site
            where a Panel leaves the DOM in the room. It owns the conditional, so the exit is
            structural; the wrapper comes from Panel, so this file imports nothing from
            framer-motion. */}
        <PanelPresence show={showWelcome}>
          <Welcome
            roster={roster}
            viewer={viewer}
            onDismiss={() => {
              setShowWelcome(false);
              // Take the flag out of the URL so a reload does not bring the panel back, and so a
              // shared link never carries somebody else's onboarding.
              window.history.replaceState(null, '', `/r/${roomId}`);
            }}
          />
        </PanelPresence>
      </header>

      {refusal && (
        <p role="alert" className="refusal" {...pr(HOOK.refusal)}>
          <strong>{refusal.message}</strong> — nothing you type here will be delivered.{' '}
          <span className="code">{refusal.code}</span>
        </p>
      )}

      {/* design.md's A11y line promises streaming text announces politely — but a live region must be
          a DEDICATED, discrete announcer, not the whole scrolling transcript (which would announce
          every token and re-announce on history prepend). So the transcript carries no aria-live; a
          visually-hidden status region below announces the two milestones a reader needs. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>
      {/* The RESOLUTION of a decision (the central moment) — polite, so it does not talk over a turn. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {decisionMessage}
      </div>
      {/* A decision that needs YOUR signature — assertive, because it is a claim on this reader. */}
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {attentionMessage}
      </div>
      <ul id="room-transcript" className="transcript" {...pr(HOOK.transcript)}>
        {loadingHistory && (
          <li className="history-loading" role="status">
            <span className="route-loading__mark" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>loading recent room history…</span>
          </li>
        )}
        {!loadingHistory && items.length === 0 && (
          <li className="transcript-empty">
            <span className="transcript-empty__mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {conn === 'reconnecting' ? (
              // A socket that keeps failing used to leave a blank room with only a tiny pulsing pill —
              // "every part working, nothing explaining it". Say it inline so it reads as a state.
              <>
                <strong>Still trying to connect&#8230;</strong>
                <span>The room hasn&rsquo;t loaded yet — this keeps retrying on its own.</span>
              </>
            ) : (
              // THE FIRST MOVE DEPENDS ON WHO IS HERE. The room used to tell someone sitting alone
              // to "mention an agent" when there was none to mention.
              <>
                <strong>
                  {present.length <= 1 ? 'It’s just you here.' : 'The room is ready.'}
                </strong>
                {agents.length > 0 ? (
                  <>
                    <span>Ask someone a question to begin.</span>
                    <span className="first-move" {...pr(HOOK.firstMove)}>
                      {agents.slice(0, 3).map((m) => (
                        <button key={m.id} type="button" onClick={() => startDraft(m)}>
                          Ask {m.display_name}
                        </button>
                      ))}
                    </span>
                  </>
                ) : (
                  <>
                    <span>Bring one of your agents in, then ask it something.</span>
                    <a className="first-move first-move--link" href="/home">
                      Add your agent
                    </a>
                  </>
                )}
              </>
            )}
          </li>
        )}
        {/* LOAD EARLIER — the top of a WINDOW, not the top of the room (S16b). It appears only when
            history exists below what is loaded, and reaching it is one request, never a lost message.
            An explicit control rather than scroll-detection: loading behaviour, no new UI look. */}
        {hasOlder && (
          <li className="load-older">
            <button
              type="button"
              className="load-older-btn"
              onClick={loadOlder}
              disabled={loadingOlder}
              {...pr(HOOK.loadOlder)}
            >
              {loadingOlder ? 'loading earlier messages…' : 'load earlier messages'}
            </button>
          </li>
        )}
        {items.map((it, i) =>
          it.kind === 'message' && it.author === 'system' ? (
            // THE ROOM ITSELF SPEAKING is a quiet line, not a speaker with a face: it has no name to
            // tag and nothing to reply to. A member's id at its start is said as their name.
            <li key={it.key} className="room-note" {...pr(HOOK.message)} data-pr-author="system">
              <span {...pr(HOOK.body)}>{systemNote(it.body, roster)}</span>
            </li>
          ) : it.kind === 'message' ? (
            // A SPEAKER HAS A PLACE: a face in a fixed column, then the name, whose agent it is and
            // its handle. A row that carries on from the same speaker repeats neither.
            <Fragment key={it.key}>
              {days.has(i) && <li className="day-mark">{days.get(i)}</li>}
              <li
                className={continues(items, i) && !days.has(i) ? 'speech is-continued' : 'speech'}
                {...pr(HOOK.message)}
                data-pr-author={it.author}
              >
                <Face member={byId.get(it.author)} name={it.author} />
                <div className="speech-main">
                  <div className="turn-head byline" {...pr(HOOK.byline)}>
                    {/* A human's byline is the same shape an agent gets — the face and the absence
                      of an accent are what distinguish them, not a word. */}
                    <span className="byline-name" {...pr(HOOK.author)}>
                      {byId.get(it.author)?.display_name ?? it.author}
                    </span>
                    <BylineSub member={byId.get(it.author)} />
                    <time className="byline-time" dateTime={it.ts}>
                      {clockTime(it.ts)}
                    </time>
                  </div>
                  <div className="msg-body" {...pr(HOOK.body)}>
                    <Tagged text={it.body} index={tags} />
                  </div>
                </div>
              </li>
            </Fragment>
          ) : it.kind === 'decision' ? (
            // Addressable, so Home's "Review" can land on this card and not merely in this room.
            <li
              key={it.key}
              id={`decision-${it.view.event.payload.decision_id}`}
              tabIndex={-1}
              className="decision-anchor"
            >
              <DecisionCard
                event={it.view.event}
                resolution={it.view.resolution}
                signedBy={it.view.signedBy}
                roster={roster}
                principals={principals}
                viewer={viewer}
                onSign={signDecision}
              />
            </li>
          ) : it.kind === 'task' ? (
            <li key={it.key}>
              <TaskChip task={it.view} roster={byId} />
            </li>
          ) : it.kind === 'interrupt' ? (
            <li key={it.key}>
              <InterruptChip
                interrupt={it.view}
                roster={byId}
                viewer={viewer}
                onDowngrade={downgrade}
              />
            </li>
          ) : it.kind === 'handoff' ? (
            <li key={it.key}>
              <HandoffRow handoff={it.view} roster={byId} />
            </li>
          ) : it.kind === 'summon' ? (
            <li key={it.key}>
              <SummonRow summon={it.view} roster={byId} />
            </li>
          ) : it.kind === 'order' ? (
            <li key={it.key}>
              <OrderChip order={it.view} roster={byId} />
            </li>
          ) : it.kind === 'promotion' ? (
            <li key={it.key}>
              <PromotionRow promotion={it.view} roster={byId} />
            </li>
          ) : it.kind === 'briefing' ? (
            <li key={it.key}>
              <BriefingRow briefing={it.view} roster={byId} />
            </li>
          ) : (
            /* `data-accent` on the ROW, so the caret and the working indicator inherit the
               speaking member's colour — custom properties cascade, a class would not. */
            <Fragment key={it.key}>
              {days.has(i) && <li className="day-mark">{days.get(i)}</li>}
              <li
                className={continues(items, i) && !days.has(i) ? 'speech is-continued' : 'speech'}
                {...pr(HOOK.turn)}
                data-pr-member={it.adapter_id}
                {...(byId.get(it.adapter_id)?.accent != null
                  ? { 'data-accent': byId.get(it.adapter_id)?.accent }
                  : {})}
              >
                <Face member={byId.get(it.adapter_id)} name={it.adapter_id} />
                <div className="speech-main">
                  <div className="turn-head byline">
                    <span className="byline-name" {...pr(HOOK.author)}>
                      {byId.get(it.adapter_id)?.display_name ?? it.adapter_id}
                    </span>
                    <BylineSub member={byId.get(it.adapter_id)} />
                    <time className="byline-time" dateTime={it.ts}>
                      {clockTime(it.ts)}
                    </time>
                    {/* SAID WHERE THE ANSWER WILL APPEAR, in words: "is replying", not a bare
                      status word that could have meant anything. */}
                    {it.streaming && <span className="working">is replying…</span>}
                  </div>
                  {/* Agent output is rendered as TEXT with whitespace preserved and
                  markdown left unparsed (.turn-body sets white-space: pre-wrap).
                  This is deliberate and closes A4-F8 in the direction §13 requires:
                  rendering model output as markup is an injection surface, while
                  preserving newlines is not. Do NOT "improve" this into a markdown
                  renderer — that needs a sanitisation story and an ADR first. */}
                  {/* aria-busy while streaming: a screen reader is told the body is mid-update and holds
                  off reading the churning text, deferring to the discrete milestone announcer above. */}
                  <div className="turn-body" {...pr(HOOK.body)} aria-busy={it.streaming}>
                    <Tagged text={it.text} index={tags} />
                    {it.streaming && (
                      <span className="caret" aria-hidden="true" {...pr(HOOK.caret)}>
                        {'▌'}
                      </span>
                    )}
                  </div>
                  {!it.streaming && it.success === false && (
                    <div className="turn-error">Turn failed.</div>
                  )}
                  {!it.streaming && (it.tokens_in != null || it.cost_usd != null) && (
                    <div className="meter" {...pr(HOOK.spend)}>
                      {/* toFixed(4), matching the room meter: the quiet tier must not go loud on a long
                      float (SHELL-B1). Formatting only — the value is the event's, untouched. */}
                      {it.tokens_in != null ? `${it.tokens_in}→${it.tokens_out} tok` : ''}
                      {it.cost_usd != null ? ` · $${it.cost_usd.toFixed(4)}` : ''}
                    </div>
                  )}
                </div>
              </li>
            </Fragment>
          ),
        )}
        <li ref={tailRef} className="transcript-tail" aria-hidden="true" />
      </ul>

      <footer className="room-dock">
        {/* FIRST IN THE DOCK, so it sits against the conversation it is about and never between the
            person and the box they are typing in. */}
        {waiting && (
          <div className="waiting-strip" data-pr-mine={waiting.mine} {...pr(HOOK.waiting)}>
            <span className="waiting-strip__text">{waiting.text}</span>
            <button type="button" onClick={() => showDecision(waiting.decisionId)}>
              {waiting.mine ? 'Review' : 'Show'}
            </button>
          </div>
        )}
        {/* THE TOOLS ARE BEHIND THE PLUS beside the message box, not a row of their own: a briefing or
            a document is given now and then, and the conversation is read all the time. A refusal
            lays them open, so what went wrong is never out of sight. */}
        {viewerIsHuman && (
          <RoomTools
            send={sendFrame}
            refusal={commandRefusal}
            onClear={() => setCommandRefusal(null)}
            open={toolsShown}
            onToggle={setToolsOpen}
          />
        )}
        <form className="composer composer--chat" onSubmit={onSubmit} {...pr(HOOK.composer)}>
          {/* TAGGING IS THE GESTURE THE ROOM IS BUILT ON, so it has its own control. Typing `@`
              opens the same list. Each row says who the member is and whose agent, and choosing
              one writes an address that means that member and no other: the handle when there is
              one, otherwise the member id. Never the display name, which two agents can share. */}
          {pick && pickOptions.length > 0 && (
            <ul
              id="tag-picker"
              className="tag-picker"
              role="listbox"
              aria-label="Tag someone"
              {...pr(HOOK.tagPicker)}
            >
              {pickOptions.map((m, idx) => (
                <li
                  key={m.id}
                  id={`tag-option-${idx}`}
                  role="option"
                  aria-selected={idx === pick.index}
                  className="tag-option"
                  {...pr(HOOK.tagOption)}
                  {...(m.accent != null ? { 'data-accent': m.accent } : {})}
                  // mousedown, not click: the box must not lose focus before the choice lands.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    chooseTag(m);
                  }}
                >
                  <Face member={m} name={m.id} size="sm" />
                  <span className="tag-option__who">
                    <span className="tag-option__name">
                      {m.display_name}
                      {ownerTag(m) !== '' && (
                        <span className="tag-option__owner" aria-hidden="true">
                          {' '}
                          {ownerTag(m)}
                        </span>
                      )}
                    </span>
                    <span className="tag-option__sub">
                      {m.kind === 'agent'
                        ? m.principal_name
                          ? `${m.principal_name}’s agent`
                          : 'agent'
                        : 'person'}
                    </span>
                  </span>
                  {/* Shown only when the name beside it does not already say it: "Claude [sam]" is the tag. */}
                  {ownerTag(m) === '' && <span className="tag-option__tag">{tagFor(m)}</span>}
                </li>
              ))}
            </ul>
          )}
          {viewerIsHuman && (
            <button
              type="button"
              className="composer-plus"
              aria-label="Give the room a document or a briefing"
              aria-expanded={toolsShown}
              onClick={() => setToolsOpen(!toolsShown)}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path
                  d="M12 5v14M5 12h14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          )}
          <div className="composer-field">
            {/* THE `you` INPUT IS GONE. It let a sender type their own name, which the server
            wrote down — the claim S1.2 exists to delete. Identity now comes from the
            credential on the socket, so a box labelled "you" would control nothing, and a
            control that changes nothing is a UI telling a lie about itself. */}
            <label className="sr-only" htmlFor="room-message">
              Message the room
            </label>
            {/* A TEXTAREA, not an input: agent output, briefings and order objectives all preserve
              whitespace on principle ("a person's line breaks are theirs"), so the one box a human types
              into must be able to make a line break too. Enter sends; Shift+Enter breaks. */}
            <textarea
              id="room-message"
              className="what"
              rows={1}
              placeholder="Message the room"
              // The server refuses a longer message whole; stopping at the cap here means nobody
              // writes one only to have it refused.
              maxLength={MESSAGE_MAX_CHARS}
              aria-describedby="composer-hint"
              aria-autocomplete="list"
              {...(pick && pickOptions.length > 0
                ? {
                    'aria-controls': 'tag-picker',
                    'aria-activedescendant': `tag-option-${Math.min(pick.index, pickOptions.length - 1)}`,
                  }
                : {})}
              ref={inputRef}
              value={body}
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
                const text = e.target.value;
                setBody(text);
                const typing = tagQueryAt(text, e.target.selectionStart ?? text.length);
                setPick(typing ? { ...typing, index: 0 } : null);
              }}
              onBlur={() => setPick(null)}
              onKeyDown={(e) => {
                // WHILE THE LIST IS OPEN the arrow keys move through it, Enter or Tab takes the
                // highlighted member, and Escape closes it and leaves the text as typed.
                if (pick && pickOptions.length > 0) {
                  const last = pickOptions.length - 1;
                  const at = Math.min(pick.index, last);
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const step = e.key === 'ArrowDown' ? 1 : -1;
                    setPick({ ...pick, index: (at + step + last + 1) % (last + 1) });
                    return;
                  }
                  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                    e.preventDefault();
                    chooseTag(pickOptions[at]);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setPick(null);
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitMessage();
                }
              }}
            />
            <button
              type="button"
              className="composer-at"
              aria-label="Tag someone"
              onClick={startTag}
              disabled={conn === 'refused'}
            >
              @
            </button>
          </div>
          <button
            type="submit"
            className="composer-send"
            aria-label="Send"
            disabled={conn === 'refused' || body.trim() === ''}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M12 19V5M6 11l6-6 6 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </form>
        {/* The @-convention as a PERSISTENT hint, not placeholder-only: a placeholder vanishes on focus
            and many screen readers skip it, so the instruction that matters lives here and is tied to the
            textarea with aria-describedby. On screen it is only who you are posting as: the keys have
            buttons beside the box that say the same thing, and four standing instructions under every
            message box were clutter. */}
        <p id="composer-hint" className="composer-hint">
          {viewerMember && <span>Posting as {viewerMember.display_name}</span>}
          <span className="sr-only">
            {viewerMember ? '. ' : ''}Enter sends. Shift+Enter for a line break. @ to tag someone.
          </span>
        </p>
      </footer>
    </main>
  );
}
