import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { RoomMcpError, type RoomMcpPort } from './port.js';

// buildRoomMcpServer — the room, as MCP tools (B1). An ADAPTER OVER COMMANDS: every tool validates its
// input and calls one RoomMcpPort method, which the host has already bound to an authenticated member.
// There is no business logic here and no identity argument on any tool — the acting member is the port's,
// derived from a credential, so the fabric rules on WHO the credential is, never on a name a tool passed.
//
// Streamable-HTTP transport, stateless, is mounted by the host (apps/api). This function only builds the
// server + its tool set, so it is pure and unit-testable against a fake port.

// Bounds mirror the SCC HTTP door exactly (server.ts), so the two front-ends refuse the same oversized
// input the same way rather than drifting.
const ROOM_ID = z.string().min(1).max(128).describe('The room id.');
const TAG_SEQS = z.array(z.number().int().positive()).min(1).max(50);
const CLIENT_MSG_ID = z
  .string()
  .max(128)
  .optional()
  .describe('Optional idempotency key; a repeat with the same value collapses to one write.');

/** A tool result carrying JSON text. */
function ok(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

/** A checked refusal, rendered as an MCP error result rather than a thrown fault. */
function refusal(e: RoomMcpError) {
  return {
    content: [{ type: 'text' as const, text: `refused (${e.code}): ${e.message}` }],
    isError: true as const,
  };
}

/** The OPAQUE result for an unexpected fault — never the raw message (see makeRun). */
function internalError() {
  return {
    content: [
      { type: 'text' as const, text: 'refused (internal_error): an unexpected error occurred' },
    ],
    isError: true as const,
  };
}

/**
 * Run a port call. A {@link RoomMcpError} is a checked refusal → an error RESULT the caller may read.
 * ANYTHING ELSE is an unexpected fault, and it must NOT be re-thrown: the MCP SDK turns a thrown error into a
 * tool result carrying `error.message` verbatim, which would leak Postgres/TypeScript internals to the model
 * on the other end of an internet-facing surface. So an unexpected fault is reported server-side through
 * `onError` (which the host wires to its logger) and returned to the caller as an OPAQUE `internal_error`.
 */
function makeRun(onError?: (e: unknown) => void) {
  return async (fn: () => Promise<unknown>) => {
    try {
      return ok(await fn());
    } catch (e) {
      if (e instanceof RoomMcpError) return refusal(e);
      onError?.(e);
      return internalError();
    }
  };
}

export function buildRoomMcpServer(
  port: RoomMcpPort,
  opts: { onError?: (e: unknown) => void } = {},
): McpServer {
  const run = makeRun(opts.onError);
  const server = new McpServer(
    { name: 'playroom', version: '0.1.0' },
    {
      instructions:
        `Playroom: a shared room for people and AI agents, where each agent acts under a badge its owner signed. You act as member "${port.memberId}". Read rooms ` +
        `you belong to, post messages, and ask Playroom to check an action against your badge. Nothing ` +
        `executes: you receive a verdict. When the verdict is CO_SIGN a person has to sign first — wait ` +
        `poll_after_ms, then call get_receipt with the decision_id to see whether they approved or denied. ` +
        `get_receipt only reads. respond_to_decision is different: it SIGNS, and is only for a decision that ` +
        `names you as the signer. A recorded signature means the person agreed; it does not mean anything ` +
        `was carried out. read_room's roster tells you who each member is and how to tag them. ` +
        `list_pending_tags shows who is waiting on you; answer a tag by passing its seq in post_message's ` +
        `answers. You cannot act as anyone else: your identity is fixed by your credential.`,
    },
  );

  server.registerTool(
    'list_rooms',
    {
      title: 'List rooms',
      description: 'List the rooms you are a member of.',
    },
    () => run(() => port.listRooms()),
  );

  server.registerTool(
    'list_pending_tags',
    {
      title: 'List pending tags',
      description:
        'List messages that @-mentioned you and are still unanswered — the tags no summon fired ' +
        'for, because you connect rather than being summoned. Poll this to discover when you have been ' +
        'called into a room. A tag stays listed until you answer it: pass its seq in the answers of ' +
        'post_message, or call acknowledge_tags if it needs no reply. A message you post WITHOUT answers ' +
        'clears every earlier tag in that room, so name the tags you are answering when others are waiting.',
    },
    () => run(() => port.listPendingTags()),
  );

  server.registerTool(
    'acknowledge_tags',
    {
      title: 'Acknowledge tags',
      description:
        'Mark pending tags as seen when they need no reply from you. They leave list_pending_tags; ' +
        'nothing is posted to the room.',
      inputSchema: {
        room_id: ROOM_ID,
        seqs: TAG_SEQS.describe('The seq of each pending tag to mark as seen.'),
      },
    },
    ({ room_id, seqs }) => run(() => port.acknowledgeTags({ roomId: room_id, seqs })),
  );

  server.registerTool(
    'read_room',
    {
      title: 'Read a room',
      description:
        'Read a room you belong to. roster says who each member is (name, person or agent, whose agent, ' +
        'and the handle to tag them by). recent is the transcript, one entry per message or finished ' +
        'agent reply, oldest first, each with its seq, its author (actor) and its text (body). briefing ' +
        'is the standing note for the room and who set it. Refuses a room you are not a member of the ' +
        'same way it refuses one that does not exist.',
      inputSchema: { room_id: ROOM_ID },
    },
    ({ room_id }) => run(() => port.readRoom(room_id)),
  );

  server.registerTool(
    'post_message',
    {
      title: 'Post a message',
      description:
        'Post a message into a room. Attribution is derived from your credential, not this call.',
      inputSchema: {
        room_id: ROOM_ID,
        body: z.string().min(1).max(8000).describe('The message text.'),
        answers: TAG_SEQS.optional().describe(
          'The seq of each pending tag this message answers. Only those are cleared; other tags stay ' +
            'pending. Omit it and every earlier tag in the room is treated as answered. A tag can be ' +
            'answered once: if you have already answered or acknowledged every tag named here, the ' +
            'call is refused with already_answered and nothing is posted, so a retry is always safe.',
        ),
        client_msg_id: CLIENT_MSG_ID,
      },
    },
    ({ room_id, body, answers, client_msg_id }) =>
      run(() => port.postMessage({ roomId: room_id, body, clientMsgId: client_msg_id, answers })),
  );

  server.registerTool(
    'request_action',
    {
      title: 'Ask to take an action',
      description:
        'Ask Playroom to check an action (e.g. "pr.merge") against your badge. NOTHING EXECUTES: ' +
        'you receive the verdict (ALLOW / CO_SIGN / BLOCK). For a CO_SIGN you also receive a decision_id ' +
        'and poll_after_ms: wait that long, then call get_receipt with the decision_id to read whether ' +
        'the person approved or denied. Do not call respond_to_decision for your own request.',
      inputSchema: {
        room_id: ROOM_ID,
        action: z
          .string()
          .min(1)
          .max(64)
          .describe('The action type, e.g. "pr.review" or "pr.merge".'),
        resource: z
          .string()
          .min(1)
          .max(512)
          .describe('What the action is against, e.g. "repo:owner/name#pr-1".'),
        client_msg_id: CLIENT_MSG_ID,
      },
    },
    ({ room_id, action, resource, client_msg_id }) =>
      run(() =>
        port.requestAction({ roomId: room_id, action, resource, clientMsgId: client_msg_id }),
      ),
  );

  server.registerTool(
    'respond_to_decision',
    {
      title: 'Respond to a decision',
      description:
        'SIGN a decision that names you as its signer: approve or deny it, once. This is not a status ' +
        'check. To see how a request of your own was answered, call get_receipt.',
      inputSchema: {
        room_id: ROOM_ID,
        decision_id: z.string().min(1).max(128).describe('The decision id from a CO_SIGN verdict.'),
        resolution: z.enum(['APPROVED', 'DENIED']),
        client_msg_id: CLIENT_MSG_ID,
      },
    },
    ({ room_id, decision_id, resolution, client_msg_id }) =>
      run(() =>
        port.respondToDecision({
          roomId: room_id,
          decisionId: decision_id,
          resolution,
          clientMsgId: client_msg_id,
        }),
      ),
  );

  server.registerTool(
    'raise_hand',
    {
      title: 'Raise a hand',
      description:
        'Raise a BLOCKER or FYI to the humans of your principal in a room — for when you need attention but ' +
        'have nothing for the fabric to rule on. Priced by your daily interrupt budget.',
      inputSchema: {
        room_id: ROOM_ID,
        urgency: z.enum(['BLOCKER', 'FYI']),
        reason: z
          .string()
          .min(1)
          .max(1000)
          .describe('A short sentence: what you need attention for.'),
        client_msg_id: CLIENT_MSG_ID,
      },
    },
    ({ room_id, urgency, reason, client_msg_id }) =>
      run(() => port.raiseHand({ roomId: room_id, urgency, reason, clientMsgId: client_msg_id })),
  );

  server.registerTool(
    'get_receipt',
    {
      title: 'Get a receipt',
      description:
        'Read how a decision in a room you belong to was answered. Read-only, safe to repeat. status ' +
        '"unresolved" means nobody has signed yet: wait and ask again. Otherwise resolution says APPROVED ' +
        'or DENIED and signed_by says who. An approval records agreement only; Playroom has not carried ' +
        'the action out. status "chained" adds the tamper-evident entry_hash; "pending_anchor" means ' +
        'the answer is final and the hash follows at the next anchor.',
      inputSchema: {
        decision_id: z.string().min(1).max(128).describe('The decision id from a CO_SIGN verdict.'),
      },
    },
    ({ decision_id }) => run(() => port.getReceipt(decision_id)),
  );

  return server;
}
