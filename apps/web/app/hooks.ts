/**
 * STABLE SELECTOR HOOKS — a promise the app owns, not test ids bolted on.
 *
 * S06-N1: the capture harness selected on structural CSS classes, and when S-UI rewrote
 * the room those selectors matched NOTHING rather than failing. `ul.messages` became
 * `ul.transcript`, the streaming caret changed glyph, the status dot lost its `title` —
 * three silent zero-matches, in a harness that lives outside the repo and outside CI, so
 * nothing could notice. That is RT-001's shape in an instrument: the silent path looked
 * identical to the passing one.
 *
 * These names are therefore part of the app's surface. `data-pr` marks them as such —
 * they are read by the film harness and by the hook test below, and renaming one is a
 * change to a promise, not a refactor. A class name is free to change; a hook is not.
 *
 * THE GUARANTEE LIVES IN TWO PLACES, because neither is sufficient alone:
 *   1. `hooks.test.ts` in this repo asserts every hook is still referenced by a
 *      component. That catches deletion and rename in CI, where the harness cannot run.
 *   2. The harness itself fails a take on a zero-match selector. That catches a hook
 *      that is still in the source but no longer reaches the DOM — a condition no
 *      source-level check can see.
 */
export const HOOK = {
  /** The room shell. */
  room: 'room',
  /** The connection state indicator. Its `data-pr-state` carries connected|reconnecting|refused. */
  conn: 'conn',
  /** The roster strip at the top of the room. */
  roster: 'roster',
  /** One roster entry. Carries `data-pr-member`. */
  rosterMember: 'roster-member',
  /** The compact badge summary inside a roster entry. Also the disclosure trigger. */
  badgeSummary: 'badge-summary',
  /** The full badge detail, revealed on demand from a roster entry. */
  badgeDetail: 'badge-detail',
  /** The transcript list. */
  transcript: 'transcript',
  /** The "load earlier messages" control at the top of a windowed transcript (S16b). */
  loadOlder: 'load-older',
  /** A human message row. */
  message: 'message',
  /** An agent turn row. Carries `data-pr-member`. */
  turn: 'turn',
  /** The author/member name on a row. */
  author: 'author',
  /** The body text of a message or turn. */
  body: 'body',
  /** The streaming caret. Present only while a turn is streaming. */
  caret: 'caret',
  /** The quiet spend + token line on a completed turn. */
  spend: 'spend',
  /** The ambient per-room spend meter in the header (§18, S1.6). Distinct from the daily ceiling. */
  roomSpend: 'room-spend',
  /** The DECISION card. */
  decision: 'decision',
  /** The decision verdict (ALLOW | CO_SIGN | BLOCK). */
  decisionVerdict: 'decision-verdict',
  /** The action the decision is about. */
  decisionAction: 'decision-action',
  /** The human sentence explaining the refusal. */
  decisionReason: 'decision-reason',
  /** The reason code, as a small tag. */
  decisionCode: 'decision-code',
  /** Who must co-sign. */
  decisionSigner: 'decision-signer',
  /** The effective badge hash. */
  decisionHash: 'decision-hash',
  /** The home screen: needs you, working, done, across every room. */
  hub: 'hub',
  /** The home screen's headline: how many things need the viewer. */
  hubHeadline: 'hub-headline',
  /** The group of co-signs waiting on the viewer. */
  hubNeedsYou: 'hub-needs-you',
  /** The group of agents replying right now. */
  hubWorking: 'hub-working',
  /** The group of decisions answered in the last day. */
  hubDone: 'hub-done',
  /** The viewer's own handle, beside their name. */
  hubHandle: 'hub-handle',
  /** The viewer's agents and the address each answers to. */
  hubAgents: 'hub-agents',
  /** The viewer's rooms. */
  hubRooms: 'hub-rooms',
  /** One of the viewer's agents, as a contact: its face, its rooms, what can be done with it. */
  agentProfile: 'agent-profile',
  /** The viewer's own face, which opens who is signed in and the way out. */
  accountMenu: 'account-menu',
  /** The viewer's other rooms, beside an open conversation on a wide screen. */
  roomRail: 'room-rail',
  /** The line that says the screen has ended. */
  hubEnd: 'hub-end',
  /** What approving would do: the destination, the content, who it wakes. */
  decisionEffect: 'decision-effect',
  /** A block of text supplied by the requester, shown exactly as sent. Carries `data-pr-part`. */
  decisionSupplied: 'decision-supplied',
  /** The scans recorded on the decision, as sentences. */
  decisionChecks: 'decision-checks',
  /** The (disabled) co-sign controls. */
  decisionActions: 'decision-actions',
  /** A task chip. Carries `data-pr-state` — working | input-required | held | done. */
  task: 'task',
  /** The task's state, in words. */
  taskState: 'task-state',
  /** The action a task names, once a handoff has said what the work is. */
  taskAction: 'task-action',
  /** The badge the current assignee acts under, after a handoff. */
  taskBadge: 'task-badge',
  /** A handoff row — the act of moving a task. Carries `data-pr-to`. */
  handoff: 'handoff',
  /** A summon row — one agent summoned another through the channel (S1.8). Carries `data-pr-to`. */
  summon: 'summon',
  /** A standing-order chip — recurring work a human authorised (S-LOOP). Carries `data-pr-status`. */
  order: 'order',
  /** An interrupt chip. Carries `data-pr-urgency` — BLOCKER | DECISION | FYI. */
  interrupt: 'interrupt',
  /** The urgency, in words. */
  interruptUrgency: 'interrupt-urgency',
  /** The raiser's remaining interrupt budget, ambient (§18). */
  interruptBudget: 'interrupt-budget',
  /** The one-tap downgrade control, shown only to the member the interrupt addresses. */
  interruptDowngrade: 'interrupt-downgrade',
  /** The kind glyph inside a member's marker. Carries `data-pr-kind` — human | agent. */
  memberGlyph: 'member-glyph',
  face: 'face',
  roomPeople: 'room-people',
  byline: 'byline',
  tagPicker: 'tag-picker',
  tagOption: 'tag-option',
  waiting: 'waiting',
  firstMove: 'first-move',
  /** The one-screen welcome panel, shown once after redeeming a code. */
  welcome: 'welcome',
  /** Its single dismiss control. */
  welcomeDismiss: 'welcome-dismiss',
  /** The join form — a room code and a first name, the only screen before the room. */
  join: 'join',
  /** The room-code field. */
  joinCode: 'join-code',
  /** The first-name field. */
  joinName: 'join-name',
  /** The submit control. */
  joinSubmit: 'join-submit',
  /** The refusal, when a code does not work. */
  joinError: 'join-error',
  /** A promotion row — somebody moved a private note into the room. Carries `data-pr-representation`. */
  promotion: 'promotion',
  /** The quiet sentence: who shared, and how much. */
  promotionHead: 'promotion-head',
  /** WHY it was shared, in the promoter's words. */
  promotionPurpose: 'promotion-purpose',
  /** The disclosed text itself, quoted and inset. */
  promotionBody: 'promotion-body',
  /** The room briefing (S1.7) — owner-authored framing pinned to the room. Carries `data-pr-kind`. */
  briefing: 'briefing',
  /** The quiet head: the room briefing, set/updated/cleared, by whom, and why. */
  briefingHead: 'briefing-head',
  /** The briefing content itself, inset. Absent on a cleared briefing. */
  briefingBody: 'briefing-body',
  /** The notification control (S-PUSH) — asked for, never sprung. */
  pushControl: 'push-control',
  /** Its on/off button. */
  pushToggle: 'push-toggle',
  /** The visible state: on, and how many devices. */
  pushState: 'push-state',
  /** The composer form. */
  composer: 'composer',
  // ── ROOM TOOLS (S-UPLOAD / S1.7) — the surface for giving a document and setting a briefing ──
  /** The owner tools disclosure — set a briefing, give a document. */
  roomTools: 'room-tools',
  /** A non-fatal command refusal shown in place (an over-cap document, a not-owner briefing). */
  roomToolsError: 'room-tools-error',
  /** Set-briefing submit. */
  briefingSetSubmit: 'briefing-set-submit',
  /** Give-document submit. */
  docUploadSubmit: 'doc-upload-submit',
  /** Pick a file to fill the document form (S-UPLOAD). */
  docUploadFile: 'doc-upload-file',
  /** The room refusal banner (RT-001). */
  refusal: 'refusal',
  // ── THE LOOPS SCREEN (S-UI3) — orders as a form, not a bash script ─────────────────
  /** The link FROM the room TO the loops screen. */
  loopsLink: 'loops-link',
  /** The loops screen shell. */
  loops: 'loops',
  /** The link back to the room. */
  loopsBack: 'loops-back',
  /** The honest empty state, shown when a room has no standing orders. */
  loopsEmpty: 'loops-empty',
  /** One order row in the list. Carries `data-pr-status`. */
  loopRow: 'loop-row',
  /** An order row's status word. */
  loopStatus: 'loop-status',
  /** An order row's cycle count. */
  loopCycles: 'loop-cycles',
  /** When an order last fired, or "never". */
  loopFired: 'loop-fired',
  /** Why an order is paused/terminal, when it is. */
  loopReason: 'loop-reason',
  /** Pause — any human. */
  loopPause: 'loop-pause',
  /** Resume — the creator only; rendered disabled-with-reason for a non-creator. */
  loopResume: 'loop-resume',
  /** Revoke — the creator only. */
  loopRevoke: 'loop-revoke',
  /** The edit toggle — the creator only; reveals the edit form. */
  loopEdit: 'loop-edit',
  /** The per-row edit form: dial, cap, expiry, save. */
  loopEditForm: 'loop-edit-form',
  /** Save an edit. */
  loopEditSave: 'loop-edit-save',
  /** The create form. */
  loopCreate: 'loop-create',
  /** The trigger-member picker. */
  loopTriggerMember: 'loop-trigger-member',
  /** The action-member picker. */
  loopActionMember: 'loop-action-member',
  /** The attendance-dial field (default 3). */
  loopTask: 'loop-task',
  loopDial: 'loop-dial',
  /** The cycle-cap field (optional). */
  loopCap: 'loop-cap',
  /** The expiry field (optional). */
  loopExpiry: 'loop-expiry',
  /** Submit the create form. */
  loopSubmit: 'loop-submit',
  /** A refusal or error, shown in place — never a silent failure. */
  loopError: 'loop-error',
  // ── THE BADGE SURFACE (UI3-3) — read-only, every control disabled in its true position ──
  /** The badge surface container, revealed inside a roster entry's detail. */
  badgeSurface: 'badge-surface',
  /** Expiry as a STATE. Carries `data-pr-state` — live | expired | undisclosed. */
  badgeStatus: 'badge-status',
  /** The co-signature requirement: disabled checkboxes in their true (checked) position, or none/undisclosed. */
  badgeCoSign: 'badge-cosign',
  /** The declared (not-enforced) limits, or none/undisclosed. */
  badgeLimits: 'badge-limits',
  /** The policy version the badge was written against. */
  badgePolicy: 'badge-policy',
  /** The document hash — truncated for the screen, the full value copyable. */
  badgeHash: 'badge-hash',
} as const;

export type HookName = (typeof HOOK)[keyof typeof HOOK];

/** Spread onto an element: `<ul {...pr(HOOK.transcript)}>`. */
export function pr(name: HookName): { 'data-pr': HookName } {
  return { 'data-pr': name };
}
