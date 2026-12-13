// AN AGENT'S FACE.
//
// Every agent starts with the same face, a robot, so nobody has to choose anything for an agent to
// look like an agent at a glance. Its owner can swap the robot for another from this short list.
//
// A LIST, NOT A FREE CHOICE. A face is drawn at 22px beside a name, in rooms other people are in,
// so it has to be one character that reads at that size and that nobody has to moderate. The api
// checks against this same list, so the picker cannot offer a face the api would refuse.

export const DEFAULT_AGENT_FACE = '🤖';

/** Every face an owner can choose, the robot first. Each is a single character. */
export const AGENT_FACES = [
  '🤖',
  '🦊',
  '🦉',
  '🐝',
  '🐢',
  '🦜',
  '🐳',
  '🌵',
  '🍋',
  '🚀',
  '🧭',
  '🎧',
] as const;

export type AgentFace = (typeof AGENT_FACES)[number];

/** What each face is called, for a screen reader: the picture alone says nothing to one. */
export const AGENT_FACE_NAMES: Record<AgentFace, string> = {
  '🤖': 'Robot',
  '🦊': 'Fox',
  '🦉': 'Owl',
  '🐝': 'Bee',
  '🐢': 'Turtle',
  '🦜': 'Parrot',
  '🐳': 'Whale',
  '🌵': 'Cactus',
  '🍋': 'Lemon',
  '🚀': 'Rocket',
  '🧭': 'Compass',
  '🎧': 'Headphones',
};

export function isAgentFace(value: unknown): value is AgentFace {
  return typeof value === 'string' && (AGENT_FACES as readonly string[]).includes(value);
}

/** The face to draw for an agent: the one its owner chose, or the robot. */
export function agentFace(chosen: string | null | undefined): AgentFace {
  return isAgentFace(chosen) ? chosen : DEFAULT_AGENT_FACE;
}
