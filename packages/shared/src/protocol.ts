import { z } from 'zod';

// The room WebSocket wire format. Both sides parse with these schemas and never
// cast raw wire data — an untrusted frame is validated or dropped, never trusted.

// Client → server: a message send. `client_msg_id` is the idempotency key.
//
// THERE IS NO `author` FIELD, AND THAT IS THE POINT OF S1.2. It carried the sender's claim
// about who they were, and the server wrote what it was given: a caller could author as
// `claude-main` and the room rendered it with Claude's chip. Five findings and RT-005 rested
// on this one field.
//
// The actor is now resolved ONCE at the handshake from a credential and held in the socket's
// closure, so the frame has no way to express the claim. That is a stronger guarantee than
// validating the field would have been — a validated claim is still a claim, and every
// mechanism above it stays advisory for as long as it can be made.
export const ClientSend = z.object({
  type: z.literal('send'),
  client_msg_id: z.string().min(1),
  body: z.string(),
});
export type ClientSend = z.infer<typeof ClientSend>;

// Client → server: a request to perform a checked action on behalf of a member.
//
// This is the transport for the action surface the command layer already dispatches on
// — not a new product surface. It is the same shape a host sidecar sends (Bible §3.2:
// "Buzz calls the sidecar before protected actions"), with the Playroom client standing
// in as the caller until hosts exist.
//
// A chat message is NOT one of these. Room content is not a checked action: badges
// bind members to the principals who grant them (Bible §9.1), and a human typing in
// their own room acts as a principal, not under a badge.
//
// `subject` REMAINS A CLAIM, and deliberately so — it is not the same field as `author` was.
//
// The REQUESTER is authenticated as of S1.2: the connection resolves to a member, and that
// member is who the audit line and the decision event record as having asked. `subject` is the
// member the action is attributed to, which is a different party: a host sidecar asks on its
// member's behalf, and beat 5 of the film is exactly that — Prince's client asking under
// Claude's badge.
//
// So the narrowing is real but partial: WHO ASKED is now proven, WHOSE BADGE IT WAS ASKED
// UNDER is still asserted by the frame. Binding a subject to the authenticated caller needs the
// host-sidecar identity model, which is P4's connected-member work (ADR-004). Recorded rather
// than left implicit.
export const ClientRequestAction = z.object({
  type: z.literal('request_action'),
  client_msg_id: z.string().min(1),
  subject: z.string().min(1), // the member the action is attributed to
  action: z.string().min(1), // action type, matched against badge scope
  resource: z.string().min(1), // what it is against
});
export type ClientRequestAction = z.infer<typeof ClientRequestAction>;

/**
 * Client → server: hand a task to another member — Bible §21.3.
 *
 * "@Sol take review" is a TASK TRANSFER, not a mention, and this is the frame that carries it.
 * No UI sends one yet: like `request_action`, this is the wire format a host sidecar speaks,
 * and the composer only sends chat. The film's harness stands in for the sidecar exactly as it
 * does for beat 5.
 *
 * ── `action` IS REQUIRED, AND THAT IS THE POINT ──
 *
 * A handoff must say WHAT WORK is being handed over, because the receiving member's badge is
 * checked against it. Optional, it would make that check vacuous for every task created by
 * tagging a member in chat (whose action is null), and the refusal "their badge does not admit
 * this work" would quietly never fire.
 *
 * ── A HANDOFF CONFERS NO AUTHORITY ──
 *
 * The receiving member acts under THEIR OWN badge. Nothing in this frame can widen it, and
 * there is deliberately no field that could: no scope, no badge reference, no signer. In most
 * systems delegation passes permissions along; here it must not, and the absence of a field is
 * the strongest way to say so. See commands/handoff.ts.
 */
export const ClientHandoff = z.object({
  type: z.literal('handoff'),
  client_msg_id: z.string().min(1),
  task_id: z.string().min(1),
  to_member: z.string().min(1),
  /** The work being handed over, as an action type. Checked against the RECEIVER's badge. */
  action: z.string().min(1),
});
export type ClientHandoff = z.infer<typeof ClientHandoff>;

/**
 * Client → server: lower an interrupt's claim on you by one step (Bible §21.3's one tap).
 *
 * THE ONLY INTERRUPT FRAME. There is no raise frame, because nothing a client can do today raises
 * an interrupt — the co-sign path does, server-side, from a decision the fabric produced. Adding
 * a raise frame now would be a surface with no caller, and the first thing to reach for the day an
 * agent gets a tool-call channel, which is the wrong reason to have built it.
 *
 * And there is no upgrade frame, deliberately. See `InterruptDowngradedEvent`.
 */
export const ClientDowngrade = z.object({
  type: z.literal('downgrade'),
  client_msg_id: z.string().min(1),
  interrupt_id: z.string().min(1),
});
export type ClientDowngrade = z.infer<typeof ClientDowngrade>;

/**
 * Client → server: COMPLETE a co-signature — approve or deny a pending decision (S2.2).
 *
 * The act the DECISION card was always missing. `resolution` is the human's answer; the server
 * authenticates the socket's member as the SIGNER and refuses anyone who is not the human bound to
 * the decision's required principal — an agent can never send a resolution that lands, whatever this
 * frame says, because the check is against who the socket authenticated as, not what the frame claims.
 *
 * Unlike `request_action`/`handoff`, this frame names no subject and no badge: the decision already
 * carries whose authority it evaluated. All this frame supplies is WHICH decision and WHICH answer.
 */
export const ClientSignDecision = z.object({
  type: z.literal('sign_decision'),
  client_msg_id: z.string().min(1),
  decision_id: z.string().min(1),
  resolution: z.enum(['APPROVED', 'DENIED']),
});
export type ClientSignDecision = z.infer<typeof ClientSignDecision>;

/**
 * Client → server: CREATE a standing order (S-LOOP) — a human authorises recurring work.
 *
 * A standing order fires an order-rooted summon of `action_member` each time a turn of
 * `trigger_event_type` by `trigger_member` completes. It confers NO authority: the fired summon is
 * checked exactly as a human's would be. Only a HUMAN may create one — the server checks the
 * socket's authenticated member's kind, never this frame — because minting a standing authorisation
 * is delegated human intent, and an agent doing it would be self-authorisation (the co-sign reasoning).
 */
export const ClientOrderCreate = z.object({
  type: z.literal('order_create'),
  client_msg_id: z.string().min(1),
  trigger_event_type: z.string().min(1),
  trigger_member: z.string().min(1),
  action_member: z.string().min(1),
  /**
   * WHAT THIS ORDER IS FOR (S-TASK). Required in practice and OPTIONAL here, deliberately: a frame
   * that omits it must come back with `order_task_absent` — a named refusal a person can act on —
   * rather than a schema error that says only that the frame was wrong. The command is where the
   * rule lives, and the rule is one an old client should be told, not merely rejected by.
   */
  task: z.string().optional(),
  /** null / absent = no cycle cap. The attendance dial (max_unattended_cycles) always applies. */
  max_cycles: z.number().int().positive().nullable().optional(),
  /** Default 3 server-side: pause after this many cycles with no human message in the room. */
  max_unattended_cycles: z.number().int().positive().optional(),
  expires_at: z.string().datetime().nullable().optional(),
});
export type ClientOrderCreate = z.infer<typeof ClientOrderCreate>;

/**
 * Client → server: PAUSE, RESUME or REVOKE a standing order (S-LOOP).
 *
 * Pausing is the safe direction, so ANY human member may pause any order. Resume and revoke are the
 * creator's alone. An agent may do none of these. All three are checked against the socket's
 * authenticated member, never this frame.
 */
export const ClientOrderControl = z.object({
  type: z.literal('order_control'),
  client_msg_id: z.string().min(1),
  order_id: z.string().min(1),
  op: z.enum(['pause', 'resume', 'revoke']),
});
export type ClientOrderControl = z.infer<typeof ClientOrderControl>;

/**
 * Client → server: SET or REPLACE the room's briefing (S1.7) — owner-authored framing pinned to the
 * room, inherited by every summoned member and readable by every puller.
 *
 * A briefing CONFERS NO AUTHORITY, and there is deliberately no field on this frame that could: no
 * scope, no badge reference, no member. It carries framing (`content`) and why it was set
 * (`purpose`) and nothing else. Only the room OWNER, and only a HUMAN, may set one — the command
 * checks the socket's authenticated member against `rooms.created_by` and `members.kind`, never this
 * frame. Setting when a briefing already exists REPLACES it, as one evented before/after change.
 */
export const ClientBriefingSet = z.object({
  type: z.literal('briefing_set'),
  client_msg_id: z.string().min(1),
  content: z.string().min(1),
  purpose: z.string().min(1),
});
export type ClientBriefingSet = z.infer<typeof ClientBriefingSet>;

/**
 * Client → server: CLEAR the room's briefing (S1.7). Clearing is EXPLICIT — there is no implicit
 * empty briefing, and a room with no active briefing has nothing to clear (the command refuses it by
 * a named reason rather than writing a clear-of-nothing). Owner-only and human-only, like the set.
 */
export const ClientBriefingClear = z.object({
  type: z.literal('briefing_clear'),
  client_msg_id: z.string().min(1),
});
export type ClientBriefingClear = z.infer<typeof ClientBriefingClear>;

/**
 * Client → server: GIVE the room a document (S-UPLOAD) — reference material pinned into every summon,
 * after the briefing and before the conversation.
 *
 * The briefing's frame, one region over, and human-only for the same reason: a member that could put
 * text into every other member's context would have a channel that routes around the badge. Only a
 * HUMAN may give a room a document — the command checks the socket's AUTHENTICATED member's kind (never
 * this frame) and refuses an agent FIRST, before the screen and the caps. And like `send`, the frame
 * carries the document's fields and NOTHING about who gave it: the uploader is the authenticated
 * socket, not a claim the frame can make. A document CONFERS NO AUTHORITY and is INERT — its own event
 * type (`document.added`), never a `message`, so a document that reads like `@sol` summons nobody.
 */
export const ClientDocumentUpload = z.object({
  type: z.literal('document_upload'),
  client_msg_id: z.string().min(1),
  title: z.string().min(1),
  purpose: z.string().min(1),
  provenance: z.string().min(1),
  declared_type: z.string().min(1),
  content: z.string().min(1),
});
export type ClientDocumentUpload = z.infer<typeof ClientDocumentUpload>;

/**
 * Client → server: TAKE a document back (S-UPLOAD). Human-only, like giving one — an agent that could
 * remove a document could remove the framing another member is working from. Names WHICH document and
 * nothing else; a removal that names an unknown or already-removed document is refused by its own
 * reason rather than silently no-op'd, so absent and removed stay distinguishable.
 */
export const ClientDocumentRemove = z.object({
  type: z.literal('document_remove'),
  client_msg_id: z.string().min(1),
  document_id: z.string().min(1),
});
export type ClientDocumentRemove = z.infer<typeof ClientDocumentRemove>;

/** Every frame a client may send. Parsed as a union; an unknown `type` is dropped. */
export const ClientFrame = z.discriminatedUnion('type', [
  ClientSend,
  ClientRequestAction,
  ClientHandoff,
  ClientDowngrade,
  ClientSignDecision,
  ClientOrderCreate,
  ClientOrderControl,
  ClientBriefingSet,
  ClientBriefingClear,
  ClientDocumentUpload,
  ClientDocumentRemove,
]);
export type ClientFrame = z.infer<typeof ClientFrame>;

// Server → client: a persisted event, replayed on resume and tailed live.
// Fields common to every event; the discriminator is `event_type`.
const eventBase = {
  type: z.literal('event'),
  seq: z.number(),
  room_id: z.string(),
  ts: z.string(),
  actor_id: z.string(),
};

// A human (or system) chat message.
export const MessageEvent = z.object({
  ...eventBase,
  event_type: z.literal('message'),
  payload: z.object({ body: z.string() }),
});

// An agent turn is streamed as: started → many delta → completed. All three
// share a `turn_id` so the client groups deltas into one bubble and resume
// reassembles the same text. Deltas are prunable; completed carries the whole.
/**
 * A turn begins, and it arrives STAMPED — Bible §4.1, §8.1.
 *
 * `principal_id` and `badge_hash` are the stamp: who this member speaks for, and under which
 * badge document, recorded on the first event anything sees of the turn. All three fields come
 * from records — the member row, its principal binding, the badge file — so there is nothing
 * here a client could influence.
 *
 * The point is not that the gateway needs convincing. It is that nothing downstream has to
 * TRUST an unstamped turn: a projection, a receipt or a host adapter reading this event has the
 * authority context in hand rather than having to ask, and a turn without it is visibly
 * different from one with it.
 */
export const AgentTurnStarted = z.object({
  ...eventBase,
  event_type: z.literal('agent.turn.started'),
  payload: z.object({
    turn_id: z.string(),
    adapter_id: z.string(),
    principal_id: z.string(),
    /** Null when the member has no badge. Omitted authority, never a placeholder. */
    badge_hash: z.string().nullable(),
  }),
});
export const AgentTurnDelta = z.object({
  ...eventBase,
  event_type: z.literal('agent.turn.delta'),
  payload: z.object({ turn_id: z.string(), text: z.string() }),
});
export const AgentTurnCompleted = z.object({
  ...eventBase,
  event_type: z.literal('agent.turn.completed'),
  payload: z.object({
    turn_id: z.string(),
    adapter_id: z.string(),
    text: z.string(),
    success: z.boolean(),
    tokens_in: z.number().nullable(),
    tokens_out: z.number().nullable(),
    cost_usd: z.number().nullable(),
    error_class: z.string().nullable(),
  }),
});

// A cross-boundary action the fabric stopped, awaiting a co-signature (§4.3 CO_SIGN,
// §12.1 DECISION). Nothing emits this yet — S2.2 builds the co-sign flow and S2.1 the
// engine that decides. It lives in the wire format now so the DECISION card has exactly
// one possible input: a `decision` row in the event log. There is deliberately no
// other way to make that card appear, because a demo surface able to display a block
// the fabric did not produce would make the product a lie.
// Bible §9.3's decision shape, minus `signature` (badges are unsigned in v0 —
// omit, never stub) and minus the replay fields `nonce` / `expires_at` / `request_id`
// (S2.1 owns replay protection and the decisions table they live in). `room_id` is
// already on the event envelope, so it is not duplicated into the payload.
//
// This REPLACED an earlier shape invented in S-UI (`attempted_by`, a human-readable
// `reason`) which predated the Bible landing in the repository. The canonical shape
// wins and the card yields to it: `subject` is the member, and the human sentence is
// derived from `reason_code` in the UI, because the code is data and the sentence is
// presentation.
/**
 * A COMPACT SCREENING ROLL-UP (S2.4 / ADR-017). What inbound screening SAW in a piece of untrusted text —
 * the aggregate risk, the distinct steer shapes present, and how many findings in total. Small enough to
 * ride in an event. It INFORMS a reader; it never blocked anything (the badge check is the guard).
 */
export const ScreeningSummary = z.object({
  risk: z.enum(['none', 'low', 'elevated']),
  /** Distinct signal kinds (e.g. 'instruction_override', 'exfiltration_lure'), deduped. */
  signals: z.array(z.string()),
  /** Total findings — a single text may trip one signal several times. */
  findings: z.number(),
});
export type ScreeningSummary = z.infer<typeof ScreeningSummary>;

/**
 * A COMPACT EGRESS ROLL-UP (ADR-018). What egress DLP saw in OUTBOUND content — the aggregate risk, the
 * distinct secret kinds, and how many. Carries NO secret bytes (labels are kind-names). Mirror of the
 * inbound {@link ScreeningSummary}.
 */
export const EgressSummary = z.object({
  risk: z.enum(['none', 'elevated', 'critical']),
  /** Distinct secret-kind labels (e.g. 'GitHub token', 'canary token'), deduped. Never a secret byte. */
  labels: z.array(z.string()),
  findings: z.number(),
});
export type EgressSummary = z.infer<typeof EgressSummary>;

/**
 * WHAT THE FABRIC INSPECTED FOR A DECISION (ADR-019). The inbound-screening and egress-DLP summaries a
 * checked cycle computed, bound onto the decision (and carried to its resolution) so they ride into the
 * tamper-evident audit chain and the detached receipt — a co-signer sees what the input tried and whether
 * the output leaked, and a third party can verify the same record afterwards. Both halves optional: a
 * decision with neither (a plain pr.merge) omits the field entirely, and every decision predating this parses.
 */
export const DecisionInspections = z.object({
  inbound: ScreeningSummary.optional(),
  egress: EgressSummary.optional(),
});
export type DecisionInspections = z.infer<typeof DecisionInspections>;

/** A held summon (S1.8) — the first executable kind an APPROVED co-sign can fire. */
export const PendingSummonAction = z.object({
  kind: z.literal('summon.initiate'),
  member: z.string(), // the RESOLVED target — a room agent id, not a raw token
  cause_seq: z.number(), // the emitting turn's event, so the fired summon answers what asked
  intent: z.string(), // the sentence the summon's task records (tasks.intent is NOT NULL)
  root_actor: z.string(), // the human at the head of the chain, preserved across the pause
  root_is_human: z.boolean(),
  depth: z.number(), // the summon's own depth, already incremented and cap-checked
});

/** A held OUTBOUND WRITE (ADR-020) — the second executable kind. An APPROVED co-sign fires it through the
 *  write seam (an X reply, a GitHub comment, an email). Carries the exact co-signed body + its hash. */
export const PendingWriteAction = z.object({
  kind: z.literal('write.perform'),
  medium: z.string(), // == the co-signed action, e.g. 'x.reply'
  target: z.string(), // where it goes — a post URL, a repo issue/PR, an email recipient
  body: z.string(), // the exact content co-signed (egress-screened before co-sign)
  body_hash: z.string(), // sha256 of body — the commitment the co-signature is over
});

/** The executable action a CO_SIGN decision holds — a discriminated union, summon or outbound write. */
export const PendingAction = z.discriminatedUnion('kind', [
  PendingSummonAction,
  PendingWriteAction,
]);
export type PendingAction = z.infer<typeof PendingAction>;

export const DecisionEvent = z.object({
  ...eventBase,
  event_type: z.literal('decision'),
  payload: z.object({
    decision_id: z.string(),
    subject: z.string(), // the member whose badge was evaluated
    /**
     * THE AUTHENTICATED MEMBER WHO ASKED (S1.3).
     *
     * `actor_id` on the event has carried this since S1.2, and the payload says it too because a
     * projection, a receipt or a host adapter reading the payload alone must not have to infer
     * the requester from an envelope field. Both halves of §9.3's question — whose badge was
     * evaluated, and who asked — are now in the record the card renders from.
     */
    requested_by: z.string(),
    /**
     * WHICH RECORD entitled the requester to name that subject: `self`, `delegated_task` or
     * `handoff`. Never null on a decision that exists — a request whose subject no record
     * justifies is refused before the evaluator runs, so it produces no decision at all.
     */
    subject_basis: z.string(),
    principal: z.string(), // who that member speaks for
    action: z.string(), // e.g. "pr.merge"
    resource: z.string(), // e.g. "repo:playroom/playroom#pr-41"
    arguments_hash: z.string(), // sha256 over the canonical arguments
    decision: z.string(), // ALLOW | CO_SIGN | BLOCK — open per the code convention
    reason_code: z.string(), // e.g. PROTECTED_ACTION — open string, see above
    required_signer: z.string().nullable(), // null unless a human must sign
    effective_badge_hash: z.string().nullable(),
    policy_version: z.string().nullable(),
    /**
     * THE EXECUTABLE ACTION A PENDING CO-SIGN HOLDS (S2.2).
     *
     * A CO_SIGN decision used to end at a ruling: `action` and `resource` are two opaque strings and
     * `arguments_hash` is a hash — none executable. So an approval had nothing to fire. This carries
     * what an approval needs to actually run the action, and it is present ONLY when the action has an
     * internal executor: a summon (S1.8). A `pr.merge` decision OMITS it — there is no executor until
     * S2.6, and approving one records the sign-off and runs nothing (RT-005 holds: no external effect).
     *
     * Optional, so every decision written before S2.2 — and every `pr.merge` since — parses unchanged.
     * `summon.initiate` was the first kind; `write.perform` (ADR-020) is the second — the union lands here.
     */
    pending_action: PendingAction.optional(),
    /**
     * WHAT WAS INSPECTED (ADR-019). The inbound-screening / egress-DLP summaries a checked cycle attached
     * when it constructed this decision — so a co-signer sees what the input tried and whether the output
     * leaked, tamper-evidently (this payload is hashed into the audit chain). Optional: a plain decision
     * omits it, and every decision written before ADR-019 parses. Attached only by a TRUSTED in-process
     * constructor, never accepted from the wire (a caller cannot assert its own clean screening verdict).
     */
    inspections: DecisionInspections.optional(),
  }),
});

// A summon: the durable record that an agent turn was ASKED FOR, and by whom.
// Canonical — Bible §19 lists `summon` in the event_type enum.
//
// The invariant this exists to make checkable: EVERY AGENT TURN TRACES TO A HUMAN
// SUMMON. `root_actor` / `root_is_human` are recorded here at write time rather than
// resolved later, because members are not in the database until S1.1 and so there is
// nothing for SQL to look them up in.
//
// `depth` is CARRIED here and enforced in S0.5b. It is 0 for a human-rooted summon; since
// S1.8 an agent can raise one through the tool-call channel, which sits at depth 1 and is
// capped there — `root_actor` / `root_is_human` still name the HUMAN at the head of the chain.
export const SummonEvent = z.object({
  ...eventBase,
  event_type: z.literal('summon'),
  payload: z.object({
    summon_id: z.string(),
    member: z.string(), // the member asked to take a turn
    requested_by: z.string(), // the actor whose message raised this summon
    root_actor: z.string(), // the actor at the head of the chain
    root_is_human: z.boolean(), // judged against the roster when written, then frozen
    depth: z.number(), // 0 = human-rooted. S0.5b enforces a cap on this.
    cause_seq: z.number(), // the event that triggered it — the log's first back-reference
    /**
     * THE STANDING ORDER THAT FIRED THIS SUMMON (S-LOOP), if one did — else absent.
     *
     * An order-rooted summon is still HUMAN-rooted: `root_actor` is the order's human creator and
     * `root_is_human` is true, so it resolves in the §19 drift query exactly like a human tag. This
     * marks it as the SECOND resolving class — a human authored the order, not this particular ask —
     * so the drift ledger can report human-rooted and order-rooted separately (both must resolve;
     * unprompted stays zero). Threaded down the cycle's chain, so a summon an order-fired turn emits
     * inherits it and the whole cycle reads as order-rooted. Optional, so every prior summon parses.
     */
    order_id: z.string().optional(),
  }),
});
export type SummonEvent = z.infer<typeof SummonEvent>;

/**
 * A STANDING ORDER FIRED A CYCLE (S-LOOP) — the recurring "payment".
 *
 * One per (order, triggering completion), enforced at the database (migration 022). It carries the
 * cycle number (for the chip) and the seq of the completed turn that triggered it (the idempotency
 * key and the fired summon's cause). The summon it fires is a separate `summon` event, order-rooted.
 */
export const OrderCycledEvent = z.object({
  ...eventBase,
  event_type: z.literal('order.cycled'),
  payload: z.object({
    order_id: z.string(),
    cycle: z.number(), // 1-based; the chip's cycle count is the highest of these
    trigger_seq: z.number(), // the completed turn that fired it
    member: z.string(), // the member it summoned this cycle (the order's action)
  }),
});
export type OrderCycledEvent = z.infer<typeof OrderCycledEvent>;

/**
 * A route was selected for a member's turn — Bible §6.2: "record which route was selected and
 * why".
 *
 * A NEW EVENT TYPE, not a field on `summon`, because it is a different fact with a different
 * lifetime: a summon says a member was ASKED, a route selection says HOW they were reached.
 * When a member has two routes and the first fails, there will be two selections for one
 * summon, and a field could not carry that.
 *
 * `reason` is an open string (CONTRIBUTING: open strings for taxonomies that grow) and today
 * it is trivially `only_available_route` — there is one route per member, so selection is not
 * a decision. That is honest, and the value is the record rather than the sophistication: when
 * a second route exists the reason stops being trivial and nothing else has to move.
 */
export const RouteSelectedEvent = z.object({
  ...eventBase,
  event_type: z.literal('route.selected'),
  payload: z.object({
    summon_id: z.string(),
    member: z.string(),
    route_id: z.string(),
    /** `hosted` | `connected` | `bridged`. Never a provider name — §6. */
    route_type: z.string(),
    reason: z.string(),
  }),
});
export type RouteSelectedEvent = z.infer<typeof RouteSelectedEvent>;

/**
 * TASK STATE, as A2A shapes it — Bible §21.3, §6.2, §11, §14.
 *
 * Four states, every one reachable today: `working`, `input-required`, `held`, `done`. See
 * migration 011 for what each one means and why `submitted` is deliberately absent.
 *
 * ── WHY TRANSITIONS ARE EVENTS ──
 *
 * The `tasks` row carries the CURRENT state; these events carry the HISTORY. The room's log is
 * the source of truth and the row is a projection of it, which is the same rule that makes the
 * transcript rebuildable on resume: a task whose state only ever existed as a column update
 * could not be replayed, could not be audited, and could not be rendered by a client that
 * reconnected. §11 says task state changes "render as chips the moment they commit" — that
 * only works if committing means appending.
 */
export const TaskCreatedEvent = z.object({
  ...eventBase,
  event_type: z.literal('task.created'),
  payload: z.object({
    task_id: z.string(),
    state: z.string(), // open string, per the reason-code convention
    assignee: z.string(),
    /** The checked action this task names, or null when it names none. Never a placeholder. */
    action: z.string().nullable(),
    intent: z.string(),
    created_by: z.string(),
  }),
});
export type TaskCreatedEvent = z.infer<typeof TaskCreatedEvent>;

export const TaskStateEvent = z.object({
  ...eventBase,
  event_type: z.literal('task.state'),
  payload: z.object({
    task_id: z.string(),
    state: z.string(),
    /** Where it came FROM, so a reader does not have to fold the whole log to know. */
    from_state: z.string(),
    /**
     * WHY, in the room's own words — the failed route constraint, the adapter's error class.
     *
     * Never null: a state change with no stated reason is the shape a member cannot argue
     * with. §6.2's failure rule is explicitly about telling the human which constraint failed.
     */
    reason: z.string(),
    assignee: z.string(),
  }),
});
export type TaskStateEvent = z.infer<typeof TaskStateEvent>;

/**
 * A task moved from one member to another — Bible §21.3's exit criterion, as a record.
 *
 * "moves the task with state and badge reference, logged" is this event: `from_member` and
 * `to_member` are the move, `state` is where the task now stands, `badge_hash` is the document
 * the RECEIVING member acts under, and `actor_id` on the event is the authenticated member who
 * performed the transfer.
 *
 * THE ACTOR IS THE ADDITION THAT CLOSES S12-N2. Bible §21.3 names state, badge reference and
 * logging; it does not name who did it. Without that, a task could move and nothing would record
 * which member decided it should — and the whole reason a handoff exists in this slice is to be
 * the record that makes acting-for-another legitimate. A record of a delegation that cannot say
 * who delegated is not a record of a delegation.
 *
 * `badge_hash` identifies WHICH document was in force. It does not prove anyone authorised it —
 * the badge is still an unsigned file (S04-N2), and S2.1 is what changes that.
 */
export const TaskHandoffEvent = z.object({
  ...eventBase,
  event_type: z.literal('task.handoff'),
  payload: z.object({
    task_id: z.string(),
    from_member: z.string(),
    to_member: z.string(),
    /** The work handed over. Never null on a handoff — a transfer must say what it transfers. */
    action: z.string(),
    /** The receiving member's badge, by hash. Null only if they hold none. */
    badge_hash: z.string().nullable(),
    state: z.string(),
  }),
});
export type TaskHandoffEvent = z.infer<typeof TaskHandoffEvent>;

/**
 * SOMETHING CLAIMS A MEMBER'S ATTENTION — Bible §21.3, §12.1.
 *
 * `raised_by` and `addressed_to` are MEMBERS, never people. Per-human identity does not exist
 * (S04-N2) and this slice does not invent it: a record naming a person would have to be reshaped
 * the day a second human appears behind a principal, and a record naming a member does not.
 *
 * `urgency` is an open string like every other taxonomy here, and the three values differ in
 * BEHAVIOUR: BLOCKER halts the owning task, DECISION queues, FYI never interrupts.
 */
export const InterruptRaisedEvent = z.object({
  ...eventBase,
  event_type: z.literal('interrupt.raised'),
  payload: z.object({
    interrupt_id: z.string(),
    urgency: z.string(),
    raised_by: z.string(),
    addressed_to: z.string(),
    about_kind: z.string(),
    about_id: z.string(),
    /** The sentence the room shows. Written by the raiser, never assembled by the reader. */
    summary: z.string(),
    /**
     * WHAT THE RAISER HAD LEFT AFTER MAKING THIS CLAIM — §18, and design.md's principle 4.
     *
     * A SNAPSHOT, not a gauge, and the difference is worth stating: it is what was left at the
     * moment the claim was made, which is the number that belongs beside the claim. A live
     * remaining-budget would need polling and would make an old row appear to change its mind.
     *
     * Null when the member holds no badge and therefore no limit — reported as absent rather
     * than as a large number, so a reader can tell "unlimited" from "plenty".
     */
    budget_remaining: z.number().nullable(),
  }),
});
export type InterruptRaisedEvent = z.infer<typeof InterruptRaisedEvent>;

/**
 * The recipient lowered the claim, and the RAISER paid for it.
 *
 * `raised_by` is carried on the downgrade as well as the raise, so the budget can be counted from
 * the log without a join — and so the record says, in one row, who was charged.
 *
 * There is no `interrupt.upgraded`. A recipient may lower a claim on their attention; nobody may
 * raise it after the fact, because a second attempt that cost nothing would make the budget a
 * suggestion.
 */
export const InterruptDowngradedEvent = z.object({
  ...eventBase,
  event_type: z.literal('interrupt.downgraded'),
  payload: z.object({
    interrupt_id: z.string(),
    urgency: z.string(),
    from_urgency: z.string(),
    raised_by: z.string(),
    addressed_to: z.string(),
    /** The raiser's remaining budget AFTER this downgrade charged them. The visible decrement. */
    budget_remaining: z.number().nullable(),
  }),
});
export type InterruptDowngradedEvent = z.infer<typeof InterruptDowngradedEvent>;

/**
 * SOMEONE MOVED A PRIVATE ITEM INTO THIS ROOM — Bible §7.2, and RA-005.
 *
 * ── WHY THIS IS NOT A `message` ──
 *
 * It would be easier to render if it were, and that is the trap. Barrier 1 of the activation
 * boundary reads text from `message` events and from nothing else, so a promoted `@sol` inside a
 * message would summon Sol: a member pastes their private note, and an agent belonging to a
 * different principal takes a turn because of text neither of them wrote. Carrying the disclosure
 * on its own event type makes the span INERT by construction rather than by a rule someone has to
 * remember — see RA-005, which is the criterion this satisfies.
 *
 * The payload is the record's fields, not a rendered sentence. §5.2 wants a promotion to look
 * different from native content, and a reader that receives who / why / how-much can say so in its
 * own vocabulary — a pre-formatted string would fix the phrasing in the log forever and force the
 * next surface to parse English.
 */
export const ContextPromotedEvent = z.object({
  ...eventBase,
  event_type: z.literal('context.promoted'),
  payload: z.object({
    promotion_id: z.string(),
    /** Whose private context this was. The room can say whose without reading the store. */
    source_principal: z.string(),
    /** 'verbatim' or 'summary' — HOW MUCH was disclosed, visible to everyone who can read it. */
    representation: z.string(),
    /** Why, in the promoter's words. Never a template. */
    purpose: z.string(),
    /** The human member who consented. A promotion with no named approver is not a promotion. */
    approved_by: z.string(),
    /** SHA-256 of `content`, so the line shown can be checked against the record. */
    content_hash: z.string(),
    content: z.string(),
  }),
});
export type ContextPromotedEvent = z.infer<typeof ContextPromotedEvent>;

/**
 * THE ROOM'S ROLLING SUMMARY (Bible §15, §21.3, and S1.6).
 *
 * A compression of the room's OLDER messages, so an agent summoned into a long room stays
 * oriented without the window replaying every message — the older span is folded into this and
 * only the recent window is carried verbatim. It is DERIVED ROOM STATE: reconstructible from the
 * messages it compresses (which still exist), never the only copy of anything.
 *
 * ── WHY THIS IS A SERVER EVENT AND NOT A TABLE, AND WHY IT IS IN THE UNION ──
 *
 * Two reasons it lands here. First, the summary is common ground — a compression of the room's own
 * log — so it belongs in that log like every other projection, rebuildable on replay. Second, and
 * this is the one S-LIVE's rollback finding forces: `ServerEvent` is a STRICT discriminated union,
 * and `rowToServerEvent` parses every replayed row through it. A `room.summary` row that the union
 * did not know would throw inside replay, and a room holding one would not open at all — empty, not
 * degraded. So the type has to exist here the moment the server can write one.
 *
 * The client does NOT render it: `buildItems` is an allowlist with no fallthrough, so a
 * `room.summary` event produces no transcript item. It is context for the agent and cost for the
 * meter, not something a member reads. `cost_usd` rides in the payload (as it does on a completed
 * turn) so the meter can read a summary's cost off the wire without a second query.
 */
export const RoomSummaryEvent = z.object({
  ...eventBase,
  event_type: z.literal('room.summary'),
  payload: z.object({
    summary_id: z.string(),
    /** The highest message seq this summary represents. The window is the messages after it. */
    covers_through_seq: z.number(),
    /** How many messages are folded into `text`, cumulative — for the compression ratio (§15). */
    covers_message_count: z.number(),
    /** The compressed, attributed summary itself. Plain prose, common ground, nobody's private context. */
    text: z.string(),
    /** The summariser call's own cost, so it can be counted, never hidden (S1.6 item 8). */
    tokens_in: z.number().nullable(),
    tokens_out: z.number().nullable(),
    cost_usd: z.number().nullable(),
    /** Which summariser prompt produced it (§18.1 reproducibility). Null only if unreadable. */
    prompt_hash: z.string().nullable(),
  }),
});
export type RoomSummaryEvent = z.infer<typeof RoomSummaryEvent>;

/**
 * A CO-SIGNATURE COMPLETED (S2.2) — the transition a decision was missing.
 *
 * A CO_SIGN decision event is a PENDING decision; this is a person ANSWERING it: APPROVE or DENY,
 * signed by a human member acting as the required principal. There is no status column that mutates —
 * a decision's status is DERIVED from whether this event exists (see decisions.ts): PENDING when it
 * does not, APPROVED/DENIED when it does, EXPIRED only when the window passed with none. So nothing
 * times out INTO a resolution (§15.3) — a resolution is only ever an event a human wrote.
 *
 * Single-use is a DATABASE fact (migration 020): at most one `decision.resolved` per decision_id per
 * room. An approved action therefore fires at most once. In the union for the same reason the summary
 * is: `rowToServerEvent` parses every replayed row through the strict union, so a room holding one
 * would not open at all if the type were unknown here. The client renders it in S2.2's final commit;
 * until then `buildItems`' allowlist ignores it, which is degradation-free.
 */
export const DecisionResolvedEvent = z.object({
  ...eventBase,
  event_type: z.literal('decision.resolved'),
  payload: z.object({
    decision_id: z.string(), // the CO_SIGN decision this answers
    resolution: z.string(), // APPROVED | DENIED — open string on the wire, dispatched-on in the engine
    signed_by: z.string(), // the HUMAN member who signed; an agent can never appear here (S2.2)
    signer_principal: z.string(), // the required_signer principal they signed as
    /**
     * CARRIED FORWARD FROM THE DECISION (ADR-019). The resolution copies the decision's inspections so the
     * DETACHED RECEIPT — built from this event — carries them too, and a third party verifying the receipt
     * sees the same screening/egress summary the co-signer saw. Optional (mirrors the decision's field).
     */
    inspections: DecisionInspections.optional(),
  }),
});
export type DecisionResolvedEvent = z.infer<typeof DecisionResolvedEvent>;

/**
 * AN OUTBOUND WRITE WAS PERFORMED (ADR-020) — the record that an APPROVED co-signed `write.perform` action
 * actually ran through the write seam. The executor's analogue of the `summon` event: it records WHAT happened
 * (medium, target, backend, ref or coded failure), never the body again (that is on the decision, egress-
 * screened). `actor_id` on the event is 'system' — the executor, not a member, performed it.
 */
export const WritePerformedEvent = z.object({
  ...eventBase,
  event_type: z.literal('write.performed'),
  payload: z.object({
    decision_id: z.string(), // the co-signed decision whose approval fired this
    medium: z.string(), // e.g. 'x.reply'
    target: z.string(), // where it went
    backend: z.string(), // which backend performed it — 'mock' | 'x' | 'github' | …
    ref: z.string().nullable(), // the id/URL of what was written, or null on failure
    ok: z.boolean(),
    error: z.string().nullable(), // a coded WriteFailure when !ok, never a credential
  }),
});
export type WritePerformedEvent = z.infer<typeof WritePerformedEvent>;

/**
 * A STANDING ORDER WAS CREATED (S-LOOP) — a human authorised recurring work.
 *
 * The order confers no authority; this event records what recurs and who authorised it. `creator` is
 * the human at the head of every summon the order fires — the order is human-rooted through this row.
 * In the union for the same reason the summary is: `rowToServerEvent` parses every replayed row
 * through the strict union, so a room holding one would not open at all if the type were unknown here.
 */
export const OrderCreatedEvent = z.object({
  ...eventBase,
  event_type: z.literal('order.created'),
  payload: z.object({
    order_id: z.string(),
    creator: z.string(), // the human member who authorised it
    trigger_event_type: z.string(),
    trigger_member: z.string(),
    action_member: z.string(),
    max_cycles: z.number().nullable(),
    max_unattended_cycles: z.number(),
    expires_at: z.string().nullable(),
    /**
     * WHAT THE ORDER IS FOR (S-TASK) — on the creation event, because it is set once at creation and
     * never after, so the event that records the authorisation is the event that records the ask.
     *
     * OPTIONAL FOR REPLAY, not because it is optional to supply. Orders created before S-TASK wrote
     * this payload without the key, and `rowToServerEvent` validates every stored row against this
     * union — a required field here would make those rows unparseable and take their rooms' history
     * down with them. The requirement lives in the command; this field's optionality is the log
     * being honest that older rows were written under an older rule.
     */
    task: z.string().optional(),
  }),
});
export type OrderCreatedEvent = z.infer<typeof OrderCreatedEvent>;

/**
 * A STANDING ORDER CHANGED STATE (S-LOOP) — paused, resumed, revoked, expired, or hit a limit.
 *
 * One event type for every transition after creation (the `task.state` shape), carrying WHY out loud
 * and WHO did it. `actor` is a human for a deliberate pause/resume/revoke, or `system` when the runner
 * paused it (attendance, a budget refusal, an error terminal, or a limit reached) — nothing changes an
 * order's state silently.
 */
export const OrderStatusEvent = z.object({
  ...eventBase,
  event_type: z.literal('order.status'),
  payload: z.object({
    order_id: z.string(),
    status: z.string(), // ACTIVE | PAUSED | REVOKED | EXPIRED | LIMIT_REACHED
    reason: z.string(), // the human sentence: who paused it, or which bound was reached
    actor: z.string(), // the human who acted, or 'system' for an automatic transition
  }),
});
export type OrderStatusEvent = z.infer<typeof OrderStatusEvent>;

/**
 * A STANDING ORDER'S TERMS WERE EDITED (S-UI3) — the dial, the limits, or the expiry.
 *
 * Carries `before` and `after` so the change is legible from the log alone, not reconstructed by
 * diffing two projection reads. The editable config is exactly these three fields: the WIRING —
 * trigger, action, members — is immutable and is deliberately ABSENT here, because an order.updated
 * can never record a rewiring (that is revoke-and-recreate). `actor` is always the creator, because
 * only the creating human may edit. An edit takes effect at the NEXT cycle: the runner reads a fresh
 * row per trigger, so an in-flight cycle keeps the terms it opened under.
 */
const OrderTerms = z.object({
  max_cycles: z.number().nullable(),
  max_unattended_cycles: z.number(),
  expires_at: z.string().nullable(),
});
export const OrderUpdatedEvent = z.object({
  ...eventBase,
  event_type: z.literal('order.updated'),
  payload: z.object({
    order_id: z.string(),
    before: OrderTerms,
    after: OrderTerms,
    actor: z.string(), // the creator — only a human creator may edit
  }),
});
export type OrderUpdatedEvent = z.infer<typeof OrderUpdatedEvent>;

/**
 * THE ROOM'S BRIEFING WAS SET OR REPLACED (S1.7) — owner-authored framing pinned to the room.
 *
 * ── WHY THIS IS ITS OWN EVENT TYPE, AND NOT A `message` ──
 *
 * The same reason `context.promoted` is not (RA-005): barrier 1 of the activation boundary reads
 * text from `message` events and from nothing else (`memberAuthoredText`), so a briefing that said
 * `@sol` inside a message would summon Sol. Carrying the briefing on its own event type makes the
 * span INERT by construction — a briefing's `@sol` resolves to NOT_ROOM_CONTENT and summons nobody.
 * A briefing is delivered as assembled CONTEXT, never as a tool and never as room content that can
 * activate; this event is what the room RENDERS and what a puller reads, derived from the record.
 *
 * `replaces_hash` is the BEFORE to this event's AFTER (the `order.updated` shape): the content hash
 * of the briefing this one replaced, or null when the room had no briefing before. So a replacement
 * is legible from the log alone — what the room was told, and what it was told before.
 *
 * In the union for the same reason the summary is: `rowToServerEvent` parses every replayed row
 * through the strict union, so a room holding one would not open at all if the type were unknown here.
 */
export const BriefingSetEvent = z.object({
  ...eventBase,
  event_type: z.literal('briefing.set'),
  payload: z.object({
    briefing_id: z.string(),
    /** The framing itself. Non-empty by construction — absent and empty are different states. */
    content: z.string(),
    /** SHA-256 of `content`, so the line shown can be checked against the record. */
    content_hash: z.string(),
    /** Why this framing was set, in the owner's words. Never a template. */
    purpose: z.string(),
    /** The room owner who set it. A briefing an agent set does not exist — the command refuses it. */
    set_by: z.string(),
    /** The prior briefing's hash (the BEFORE), or null when this is the room's first briefing. */
    replaces_hash: z.string().nullable(),
  }),
});
export type BriefingSetEvent = z.infer<typeof BriefingSetEvent>;

/**
 * THE ROOM'S BRIEFING WAS CLEARED (S1.7) — explicitly, by the owner.
 *
 * Clearing is an ACT with a record, not the absence of one: a room that was briefed and then cleared
 * is a different history from a room that never had a briefing, and this event is that difference.
 * After it, assembly and the read side deliver no briefing region — absent again, but on the record.
 */
export const BriefingClearedEvent = z.object({
  ...eventBase,
  event_type: z.literal('briefing.cleared'),
  payload: z.object({
    briefing_id: z.string(), // the briefing that was cleared
    content_hash: z.string(), // its hash, so the cleared briefing is identifiable in the log
    cleared_by: z.string(), // the room owner who cleared it
  }),
});
export type BriefingClearedEvent = z.infer<typeof BriefingClearedEvent>;

/**
 * A DOCUMENT WAS GIVEN TO THE ROOM (S-UPLOAD).
 *
 * An upload is a promotion (S1.5): this event is DERIVED from the `room_documents` row, so the log
 * cannot describe a document the record does not have.
 *
 * THE BODY IS DELIBERATELY ABSENT. Every reader replays the whole log, and a document is up to 8,000
 * characters — carrying it in the payload would make every replay, forever, pay for every document
 * the room has ever held. The HASH is here instead, which is what a reader needs to check that what a
 * member read is what was given, and the content lives in the record it was written to.
 *
 * In the union for the same reason the briefing is: `rowToServerEvent` parses every replayed row
 * through the strict union, so a room holding one would not open at all if the type were unknown.
 */
export const DocumentAddedEvent = z.object({
  ...eventBase,
  event_type: z.literal('document.added'),
  payload: z.object({
    document_id: z.string(),
    /** What a reader sees it called. */
    title: z.string(),
    /** Why it was given, in the uploader's words — what lets a member judge its relevance. */
    purpose: z.string(),
    /** The filename or origin as given. PROVENANCE, never a claim about the content. */
    provenance: z.string(),
    /** SHA-256 of the text stored, so what was read can be checked against what was given. */
    content_hash: z.string(),
    size_chars: z.number(),
    /** What the uploader SAID it is; the mechanical screen checks the CONTAINER (is it text?), not intent. */
    declared_type: z.string(),
    /** The human who gave it. A document an agent uploaded does not exist — the command refuses it. */
    uploaded_by: z.string(),
    /** What inbound screening (ADR-017) saw in the content. OPTIONAL: absent on events written before
     *  screening existed, so a room that predates it still replays. Present = it was screened. */
    screening: ScreeningSummary.optional(),
  }),
});
export type DocumentAddedEvent = z.infer<typeof DocumentAddedEvent>;

/**
 * A DOCUMENT WAS TAKEN BACK (S-UPLOAD) — explicitly, by a human.
 *
 * Absent and removed are different states, and this event is that difference. Same reasoning as the
 * briefing's clear: a room that never held a document and a room whose document was withdrawn have
 * different histories, and a reader must be able to tell which one they are in.
 */
export const DocumentRemovedEvent = z.object({
  ...eventBase,
  event_type: z.literal('document.removed'),
  payload: z.object({
    document_id: z.string(),
    title: z.string(),
    content_hash: z.string(),
    removed_by: z.string(),
  }),
});
export type DocumentRemovedEvent = z.infer<typeof DocumentRemovedEvent>;

export const ServerEvent = z.discriminatedUnion('event_type', [
  WritePerformedEvent,
  DocumentAddedEvent,
  DocumentRemovedEvent,
  SummonEvent,
  RouteSelectedEvent,
  MessageEvent,
  AgentTurnStarted,
  AgentTurnDelta,
  AgentTurnCompleted,
  DecisionEvent,
  DecisionResolvedEvent,
  TaskCreatedEvent,
  TaskStateEvent,
  TaskHandoffEvent,
  InterruptRaisedEvent,
  InterruptDowngradedEvent,
  ContextPromotedEvent,
  RoomSummaryEvent,
  OrderCreatedEvent,
  OrderStatusEvent,
  OrderCycledEvent,
  OrderUpdatedEvent,
  BriefingSetEvent,
  BriefingClearedEvent,
]);
export type ServerEvent = z.infer<typeof ServerEvent>;
export type DecisionEvent = z.infer<typeof DecisionEvent>;

// Server → client: the first frame, carrying the room's high-water sequence.
export const ServerHello = z.object({
  type: z.literal('hello'),
  last_seq: z.number(),
  /**
   * WHO THIS SOCKET IS, told to the client (S1.4).
   *
   * The browser holds no credential any more — it presents a ticket minted server-side (S1.3c) —
   * so it cannot know which member it became. It needs to: only the member an interrupt is
   * ADDRESSED TO may lower its claim on them, and a control shown to everyone would be a control
   * the server refuses, which is a UI lying about itself.
   *
   * This is a statement OF the server, not a claim BY the client. Nothing downstream trusts it:
   * the downgrade is authorised from the socket's own authenticated member, and this field only
   * decides what is worth drawing.
   */
  member_id: z.string(),
  /**
   * WHAT THIS ROOM HAS SPENT, to date — the per-room meter's authoritative baseline (S1.6).
   *
   * Summed server-side at connect over the room's turns and summaries, so the meter is correct the
   * instant the room opens — even on a phone that just reloaded and holds none of the older events.
   * The client shows this and increments it live from completed turns and summaries arriving with
   * `seq > last_seq`; the two never double-count, because the baseline covers everything up to
   * `last_seq` and the increment covers only what comes after. It is INFORMATION, not the daily
   * ceiling: this accrues per room and only shows spend, where the ceiling is one daily number that
   * refuses (item 13).
   */
  room_spent_usd: z.number(),
});
export type ServerHello = z.infer<typeof ServerHello>;

// Server → client: an explicit refusal. Deny-by-default is only half a guarantee
// if a refused action is indistinguishable from an accepted one, so every refusal
// the client could otherwise mistake for success travels as one of these (A4-F1).
//
// `code` is an open string, deliberately, and this is the one place the repo does
// not close a union. A closed enum would make an older client fail to parse a code
// added later — and a frame that fails to parse is a frame that gets dropped, which
// is precisely the silent-failure class this schema exists to end. Unknown code =
// still rendered as a refusal. Known codes are listed below.
export const ServerErrorFrame = z.object({
  type: z.literal('error'),
  code: z.string().min(1),
  message: z.string().min(1),
  room_id: z.string().optional(), // snake_case, matching every other wire field
});
export type ServerErrorFrame = z.infer<typeof ServerErrorFrame>;

// Known `code` values. Add here as new refusals appear; never remove one.
export const ERROR_ROOM_NOT_FOUND = 'room_not_found';
/** No credential was presented at all — a client that was never configured. */
export const ERROR_CREDENTIAL_REQUIRED = 'credential_required';
/** A credential was presented and is not valid — revoked, mistyped, or another deployment's. */
export const ERROR_CREDENTIAL_INVALID = 'credential_invalid';
/**
 * THE SOCKET PRESENTED NO TICKET (S1.3c).
 *
 * Kept apart from `ticket_invalid` for the usual reason: a client that was never wired to fetch
 * one and a client whose ticket was refused send someone to different places.
 */
export const ERROR_TICKET_REQUIRED = 'ticket_required';
/**
 * The ticket was refused — and the caller is not told which of the four reasons applied.
 *
 * Fabricated, already consumed, expired, or minted for a different room: one answer at the door.
 * A refusal that diagnoses is a refusal that can be probed, and here it would leak whether a
 * ticket ever existed. The log names the reason; S1.3b's ruling, applied one layer in.
 */
export const ERROR_TICKET_INVALID = 'ticket_invalid';

/**
 * The raising member has no interrupt budget left today — `limits.interrupts_per_day` (S1.4).
 *
 * ITS OWN CODE, because an exhausted budget is not an out-of-scope action and must not be reported
 * as one: the member may do this, and has done it too often. Reporting it as OUT_OF_SCOPE would
 * send someone to edit a badge scope when the answer is to wait for tomorrow or to raise less.
 */
export const ERROR_INTERRUPT_BUDGET = 'interrupt_budget_exhausted';
/** A downgrade names an interrupt that is not there, is not yours, or is already at the floor. */
export const ERROR_DOWNGRADE_REFUSED = 'downgrade_refused';

/** The bytes were not JSON. A broken client or a corrupted frame, not a rejected request. */
export const ERROR_FRAME_MALFORMED = 'frame_malformed';
/**
 * THE FOUR HANDOFF REFUSALS, kept apart because they are four different mistakes.
 *
 * Collapsing them into one "handoff refused" would be correct and useless — the standing rule
 * since `NOT_IN_ROOM` was split from `UNKNOWN_MEMBER`: a refusal that does not say which
 * constraint failed sends someone to check the wrong thing.
 */
/** No such task in this room. A client bug, or a task id from another room. */
export const ERROR_UNKNOWN_TASK = 'unknown_task';
/** The caller is neither the task's creator nor the member currently holding it. */
export const ERROR_NOT_YOUR_TASK = 'not_your_task';
/** One of the two members is not in this room — the roster rule (§9.2 counterparties). */
export const ERROR_HANDOFF_ROSTER = 'handoff_roster_violation';
/** The receiving member's badge does not admit the work. They would BLOCK on arrival. */
export const ERROR_HANDOFF_BADGE = 'handoff_badge_does_not_admit';

/**
 * The requester named a subject no record entitles them to name — S12-N2, closed.
 *
 * NOT a badge verdict, and deliberately not written as a `decision` event: the fabric never
 * evaluated anything, because the room refused the ATTRIBUTION. A BLOCK card reading "requested
 * under Sol's badge" would repeat the very claim being rejected, which is why this refusal
 * travels to the caller and leaves the room's log alone.
 */
export const ERROR_SUBJECT_NOT_JUSTIFIED = 'subject_not_justified';

/**
 * THE CO-SIGN REFUSALS (S2.2), kept apart because they are different mistakes — the same discipline
 * as the four handoff refusals. A signature refused for the wrong reason sends someone to fix the
 * wrong thing: an expired card must be RE-REQUESTED, a stale one means the authority moved, a wrong
 * signer means it is not yours to sign, and an agent trying to sign is the one that must never work.
 */
/** No such decision to sign — an id from another room, or a decision that was never written. */
export const ERROR_DECISION_UNKNOWN = 'decision_unknown';
/** The decision is not awaiting a signature (an ALLOW/BLOCK, not a CO_SIGN). Nothing to complete. */
export const ERROR_DECISION_NOT_SIGNABLE = 'decision_not_signable';
/**
 * AN AGENT TRIED TO SIGN. Its own code, and the one refusal that must never become an ALLOW: the
 * co-signature is the human in the loop, and an agent completing it would defeat the entire machine.
 */
export const ERROR_SIGNER_NOT_HUMAN = 'signer_not_human';
/** A human signed, but not the one bound to the decision's required principal. Names the signer. */
export const ERROR_WRONG_SIGNER = 'wrong_signer';
/** The decision was already approved or denied — single-use, and the log already has its answer. */
export const ERROR_DECISION_ALREADY_RESOLVED = 'decision_already_resolved';
/** The co-sign window passed. Nothing timed out INTO a verdict; the action must be re-requested. */
export const ERROR_DECISION_EXPIRED = 'decision_expired';
/**
 * The badge evaluated is no longer the member's current badge (hashes differ). Approving would
 * endorse authority that was not the authority evaluated — refused; the action must be re-requested.
 */
export const ERROR_DECISION_STALE = 'decision_stale';

/**
 * THE STANDING-ORDER REFUSALS (S-LOOP), kept apart because they are different mistakes.
 *
 * The load-bearing one is the first: an AGENT tried to create, resume or revoke an order. Minting or
 * widening a standing authorisation is delegated HUMAN intent; an agent doing it is self-authorisation,
 * the same reasoning that keeps an agent from signing a co-signature. Pausing is the safe direction and
 * is not on this list — any human may pause any order.
 */
export const ERROR_ORDER_NOT_HUMAN = 'order_not_human';
/** No such standing order — an id from another room, or one that was never created. */
export const ERROR_ORDER_UNKNOWN = 'order_unknown';
/** Resume and revoke are the creator's alone; someone else asked. Pause would have been allowed. */
export const ERROR_ORDER_NOT_CREATOR = 'order_not_creator';
/** The order names a trigger or action member that is not an agent member of this room. */
export const ERROR_ORDER_MEMBER_UNKNOWN = 'order_member_unknown';
/** The op does not apply in the order's current state (resuming a revoked order, pausing a dead one). */
export const ERROR_ORDER_BAD_STATE = 'order_bad_state';
/** An edit carried an out-of-range value — the dial below 1, a non-positive cycle cap, a bad date. */
export const ERROR_ORDER_INVALID_CONFIG = 'order_invalid_config';

/**
 * A DIAL ABOVE 1 WITH NOTHING TO STOP IT (S-DIAL).
 *
 * The attendance dial was the bound that made an unbounded loop safe: at 1, a person saw every cycle
 * before the next one ran. SP-4's observation lifted that gate — a raised hand now reaches a phone —
 * so the dial may exceed 1, and the loop can run further between check-ins.
 *
 * What it may NOT do is run with no end at all. The remaining bounds are a COUNT (max_cycles), a
 * CLOCK (expires_at) and a BUDGET (the daily ceiling) — and the ceiling is the wrong shape for this:
 * it PAUSES at its limit and RESUMES after the UTC midnight reset, which makes an unbounded loop one
 * that never finishes rather than one that stops. So an order that checks in rarely must carry a
 * count or a deadline, and the refusal says which to add.
 */
export const ERROR_ORDER_UNBOUNDED_DIAL = 'order_unbounded_dial';

/**
 * THE TASK REFUSALS (S-TASK), and they fire AT CREATION rather than at fire time on purpose.
 *
 * An order with no objective is the bug SL2-N5 named: the loop runs, and spends a paid turn asking
 * what the work is. The cheap fix would be to check when a cycle fires; the honest one is to refuse
 * where the HUMAN is, at the moment they authorise recurring work, because that is the only moment
 * anyone can supply what is missing. Same discipline as S1.7's oversize briefing.
 *
 * THREE CODES, not one, because they are three different mistakes with three different fixes: a
 * caller that never sent the field (a client that has not been updated), a human who submitted an
 * empty box, and an objective too long to be one.
 */
export const ERROR_ORDER_TASK_ABSENT = 'order_task_absent';
/** The task was present and empty, or nothing but whitespace — an absent task wearing a string. */
export const ERROR_ORDER_TASK_BLANK = 'order_task_blank';
/** Only a human may give a room a document (S-UPLOAD) — the briefing's line, for the same reason. */
export const ERROR_DOCUMENT_NOT_HUMAN = 'document_not_human';
/** The mechanical screen refused it: not text by declared type, extension, or its first bytes. */
export const ERROR_DOCUMENT_NOT_TEXT = 'document_not_text';
/** Over `DOCUMENT_MAX_CHARS`. Refused at upload, never truncated at assembly. */
export const ERROR_DOCUMENT_TOO_LARGE = 'document_too_large';
/** The room's total would exceed `ROOM_DOCUMENTS_MAX_CHARS` — a per-document cap alone allows ten. */
export const ERROR_DOCUMENT_ROOM_FULL = 'document_room_full';
/** A required field was missing or blank — a document with no purpose is unplaceable reference material. */
export const ERROR_DOCUMENT_MALFORMED = 'document_malformed';
/** No such document in this room, or it was already removed. */
export const ERROR_DOCUMENT_UNKNOWN = 'document_unknown';

/** Over `ORDER_TASK_MAX_CHARS`. Refused, never truncated: a cut-off objective is a different one. */
export const ERROR_ORDER_TASK_TOO_LARGE = 'order_task_too_large';

/**
 * HOW LONG AN ORDER'S TASK MAY BE — 1000 characters, half the briefing's cap, and both numbers are
 * arguments rather than round numbers.
 *
 * COST: the task rides in every cycle's window, like the briefing. At the ~4 chars/token estimate
 * (which S-LOOP2 measured as reading LOW — SL2-N6) a full task is ~250-320 input tokens, ≈$0.0003 a
 * cycle at claude-main's $0.001/1k. A loop of 288 cycles/day pays ~$0.09 against a $5 ceiling: under
 * 2%, and knowable in advance, which is the point of having a cap at all.
 *
 * SHAPE: it is HALF the briefing's 2000 because it is a different kind of text. A briefing is a
 * room's standing document and can be replaced when it stops fitting; a task is WIRING — set once,
 * never edited, and changed only by creating a new order. A cap generous enough to hold a document
 * would invite writing one that can never be revised. If an objective needs more than a thousand
 * characters, what it needs is a briefing (for the framing) and a shorter task (for the ask).
 */
export const ORDER_TASK_MAX_CHARS = 1000;

/**
 * THE SIZE OF THINGS A MEMBER CAN PUT IN A ROOM.
 *
 * One number per kind of text, enforced at every door that accepts it and refused out loud, never
 * truncated. The HTTP message door already held messages to 8000 characters; the socket and the
 * assistants' door did not, so a single message could be hundreds of thousands of characters and
 * every agent in the room would be handed all of it on the next tag. A document's body was capped
 * while its title and stated purpose were not, and those two are shown to every agent on every turn.
 */
export const MESSAGE_MAX_CHARS = 8000;
export const ACTION_NAME_MAX_CHARS = 64;
export const ACTION_RESOURCE_MAX_CHARS = 512;
export const DOCUMENT_TITLE_MAX_CHARS = 120;
export const DOCUMENT_PURPOSE_MAX_CHARS = 400;
export const DOCUMENT_PROVENANCE_MAX_CHARS = 200;
export const DOCUMENT_TYPE_MAX_CHARS = 64;
/** A message over `MESSAGE_MAX_CHARS`, or empty. Refused, never cut: a cut message is a different one. */
export const ERROR_MESSAGE_TOO_LARGE = 'message_too_large';
/** A request for an action whose name or subject is missing or over its cap. */
export const ERROR_ACTION_MALFORMED = 'action_malformed';

/**
 * THE BRIEFING REFUSALS (S1.7), kept apart because they are different mistakes.
 *
 * The load-bearing one is the first: an AGENT tried to set, replace or clear a briefing. A briefing
 * configures FRAMING, and letting an agent set one — directly, or by being talked into it through its
 * own context — is the fabric routing around itself, the same self-authorisation reasoning that keeps
 * an agent from signing a co-signature or minting a standing order. Checked against the authenticated
 * member's kind, and refused before ownership so an agent-owner is stopped by kind, not by identity.
 */
export const ERROR_BRIEFING_NOT_HUMAN = 'briefing_not_human';
/** A human who is not the room's owner tried to set, replace or clear it. Names the owner-only rule. */
export const ERROR_BRIEFING_NOT_OWNER = 'briefing_not_owner';
/** The room predates owner records (`created_by` is NULL), so no one can brief it. Fail-closed, honest. */
export const ERROR_BRIEFING_NO_ROOM_OWNER = 'briefing_no_room_owner';
/** Blank content or blank purpose — the S1.5 shape requires both, and neither may be empty. */
export const ERROR_BRIEFING_MALFORMED = 'briefing_malformed';
/**
 * The briefing exceeds the size cap. ITS OWN CODE, because a briefing is paid on every summon and the
 * answer is to shorten it, not that the frame was broken — refused AT SET TIME, never truncated at
 * assembly, so a briefing the room believes it has is always the one the model saw.
 */
export const ERROR_BRIEFING_TOO_LARGE = 'briefing_too_large';
/** Clearing a room that has no active briefing. Nothing to clear — absent and cleared are distinct. */
export const ERROR_BRIEFING_ABSENT = 'briefing_absent';

/**
 * THE ADMIT REFUSALS (ADR-009, the room door).
 *
 * Scoped room admission: a new room now enrols only its creator, and every other member is let in by a
 * deliberate act. The load-bearing rule is the same one the briefing shares — an AGENT may not admit. Who
 * is in a room is an authority boundary (membership is what makes a member addressable and what the reads
 * are scoped by), so an agent talking itself into widening the room is the fabric routing around itself.
 * Checked against the authenticated member's kind, before ownership, so an agent-owner is stopped by kind.
 */
export const ERROR_ADMIT_NOT_HUMAN = 'admit_not_human';
/** A human who is not the room's owner tried to admit a member. Names the owner-only rule out loud. */
export const ERROR_ADMIT_NOT_OWNER = 'admit_not_owner';
/** The room predates owner records (`created_by` is NULL), so no one can admit to it. Fail-closed. */
export const ERROR_ADMIT_NO_ROOM_OWNER = 'admit_no_room_owner';
/** The named member does not exist. A named refusal instead of a foreign-key violation from the DB. */
export const ERROR_ADMIT_NO_SUCH_MEMBER = 'admit_no_such_member';

/**
 * THE PUSH REFUSALS (S-PUSH).
 *
 * A notification is a claim on a PERSON's attention delivered outside the room, so the first rule is
 * the one every other self-authorisation rule in this file shares: an agent has no path. It is not
 * that an agent's subscription would be refused at send time — there is no route by which one can
 * exist, and this code is what a member of the wrong kind meets if it tries.
 */
export const ERROR_PUSH_NOT_HUMAN = 'push_not_human';
/** The subscription body was not a Web Push subscription — no endpoint, or no keys. */
export const ERROR_PUSH_MALFORMED = 'push_malformed';
/** The endpoint's origin is not on the allowlist (S-PUSH). Recorded as a refusal, never dropped. */
export const ERROR_PUSH_ENDPOINT_NOT_ALLOWED = 'push_endpoint_not_allowed';

/**
 * Valid JSON, and not a frame this server accepts.
 *
 * Kept apart from `frame_malformed` for the usual reason: a client sending mangled bytes and a
 * client asking for something the server does not offer are different mistakes with different
 * fixes. Both were a SILENT DROP until S1.2 — indistinguishable from a lost socket, and
 * indistinguishable from the server having accepted the frame and done nothing, which is the
 * one shape this codebase refuses to leave in place.
 *
 * `ClientFrame` admits `send` and `request_action` and nothing else. In particular there is no
 * frame that starts an agent turn: a caller inventing `{"type":"triggerAgentTurn"}` now gets
 * this refusal, and the refusal is the evidence that the gateway path is the only path.
 */
export const ERROR_FRAME_UNRECOGNISED = 'frame_unrecognised';

// Application WebSocket close codes (4000-4999 is the application-reserved range).
// The frame carries the human-readable reason; the close code is what a client can
// branch on without string matching — in particular, to stop reconnecting to a room
// that does not exist rather than looping on it.
export const WS_CLOSE_ROOM_NOT_FOUND = 4404;
/**
 * The connection presented no usable credential. 4401 by analogy with HTTP 401.
 *
 * A distinct code from 4404 because a client must react differently: a room that does not
 * exist is permanent and reconnecting is pointless, whereas a credential problem is fixed by
 * configuring the client and retrying. Both stop the reconnect loop; only one is worth a
 * message telling the operator what to change.
 */
export const WS_CLOSE_UNAUTHENTICATED = 4401;
