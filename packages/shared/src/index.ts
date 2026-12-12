export const PLAYROOM_VERSION = '0.0.1';

// The room WebSocket wire format (zod schemas + inferred types).
export * from './protocol.js';

// Handles: the naming rules for a person's address and an agent's under it.
export * from './handles.js';

// An agent's face: the robot every agent starts with, and the short list its owner can pick from.
export * from './faces.js';

// The §6 provider-neutral agent interface (streamed turn chunks + adapter shape).
export * from './agent.js';
