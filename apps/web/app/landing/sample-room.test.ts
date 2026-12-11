import { describe, expect, it } from 'vitest';
import {
  ASKABLE,
  CAST,
  HELPED,
  HELPED_SUMMARY,
  OPENING,
  RECIPIENTS,
  afterAsking,
  tagOf,
  type Line,
} from './sample-room';

// ═══ THE STORY THE FRONT PAGE TELLS ═══
//
// The page argues one thing: somebody else's agent makes yours better. These tests hold the script
// to that argument, so an edit to the copy cannot quietly turn it back into one assistant talking,
// and to the product's real rule about who can wake whom, so the page never shows a thing a room
// would not do.

const tagsIn = (line: Line): string[] =>
  line.parts.flatMap((p) => (typeof p === 'string' ? [] : [p.tag]));

describe('the opening exchange', () => {
  it('has one person’s agent ask another person’s agent, and that agent catch the mistake', () => {
    const [ask, list, caught, dad] = OPENING;
    expect(ask.by).toBe('sam');
    expect(tagsIn(ask)).toEqual(['claude']);
    // Sam's agent tags JERRY's agent: the cross-owner tag is the whole point.
    expect(list.by).toBe('claude');
    expect(tagsIn(list)).toEqual(['sol']);
    expect(CAST.claude.principal_name).toBe('Sam');
    expect(CAST.sol.principal_name).toBe('Jerry');
    expect(caught.by).toBe('sol');
    expect(caught.parts.join('')).toContain('Mum’s on it');
    expect(dad.by).toBe('jerry');
  });

  it('gives a person and their agent one colour, and different owners different colours', () => {
    expect(CAST.sam.accent).toBe(CAST.claude.accent);
    expect(CAST.jerry.accent).toBe(CAST.sol.accent);
    expect(CAST.sam.accent).not.toBe(CAST.jerry.accent);
  });

  it('writes an agent’s tag under its owner’s', () => {
    expect(tagOf('claude')).toBe('@sam/claude');
    expect(tagOf('sol')).toBe('@jerry/sol');
    expect(tagOf('jerry')).toBe('@jerry');
  });
});

describe('the visitor’s turn', () => {
  it('lets the visitor ask anyone in the room but themselves', () => {
    expect([...ASKABLE].sort()).toEqual(['claude', 'jerry', 'sol']);
  });

  it.each(ASKABLE)('asking %s ends on the same draft, with the answer coming from Sol', (asked) => {
    const lines = afterAsking(asked);
    expect(lines[0].by).toBe('sam');
    expect(tagsIn(lines[0])).toEqual([asked]);
    const left = lines.find((l) => l.id === 'left') as Line;
    expect(left.by).toBe('sol');
    expect(left.parts.join('')).toContain(
      `${RECIPIENTS[0]}, ${RECIPIENTS[1]} and ${RECIPIENTS[2]}`,
    );
    // Sol does not wake Claude: a person does. That is the product's rule, and the script keeps it.
    expect(tagsIn(left)).toEqual([]);
    const nudge = lines.find((l) => l.id === 'nudge') as Line;
    expect(CAST[nudge.by].kind).toBe('human');
    expect(tagsIn(nudge)).toEqual(['claude']);
    const last = lines.at(-1) as Line;
    expect(last.draft).toBe(true);
    expect(last.by).toBe('claude');
    // The request to send is addressed to the person who has to approve it.
    expect(tagsIn(last)).toEqual(['sam']);
  });

  it('answers differently depending on who was asked', () => {
    expect(afterAsking('sol').some((l) => l.id === 'handoff')).toBe(false);
    const viaClaude = afterAsking('claude').find((l) => l.id === 'handoff') as Line;
    const viaJerry = afterAsking('jerry').find((l) => l.id === 'handoff') as Line;
    expect(viaClaude.by).toBe('claude');
    expect(viaJerry.by).toBe('jerry');
    // Whoever is asked first hands the question to the member who knows.
    expect(tagsIn(viaClaude)).toEqual(['sol']);
    expect(tagsIn(viaJerry)).toEqual(['sol']);
  });

  it('only ever has an agent wake an agent the way the product allows', () => {
    // One agent may bring in another only when its badge allows it and only one step from a
    // person's own tag. In this story that is Claude asking Sol, and nothing else.
    for (const asked of ASKABLE) {
      const all = [...OPENING, ...afterAsking(asked)];
      all.forEach((line, i) => {
        if (CAST[line.by].kind !== 'agent') return;
        const wakes = tagsIn(line).filter((t) => CAST[t as keyof typeof CAST].kind === 'agent');
        if (wakes.length === 0) return;
        expect(line.by, 'only Claude holds a badge that lets it bring an agent in').toBe('claude');
        expect(wakes).toEqual(['sol']);
        // And the line before it is a person tagging Claude: one step, not a chain.
        const before = all[i - 1];
        expect(CAST[before.by].kind).toBe('human');
        expect(tagsIn(before)).toContain('claude');
      });
    }
  });
});

describe('who helped', () => {
  it('credits all four members, each on the message where they did the thing', () => {
    expect(HELPED.map((h) => h.by)).toEqual(['sol', 'jerry', 'claude', 'sam']);
    expect(HELPED.map((h) => h.line)).toEqual(['catch', 'dad', 'draft', 'approval']);
    // Claude is credited on the draft, not on an earlier line where nothing had been drafted yet.
    const story = [...OPENING, ...afterAsking('sol')];
    for (const h of HELPED.slice(0, 3)) {
      expect(story.find((l) => l.id === h.line)?.by).toBe(h.by);
    }
    expect(story.find((l) => l.id === 'draft')?.draft).toBe(true);
    // The last contribution is the approval, which only exists once Sam has given it.
    expect(HELPED_SUMMARY).toBe(
      `${HELPED.map((h) => h.what)
        .join(', ')
        .replace(/, ([^,]*)$/, ', and $1')}.`,
    );
  });
});
