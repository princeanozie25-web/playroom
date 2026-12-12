import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LandingPage } from './LandingPage';
import { GET as agentsPage } from '../llms.txt/route';

const component = readFileSync(resolve(import.meta.dirname, 'LandingPage.tsx'), 'utf8');
const room = readFileSync(resolve(import.meta.dirname, 'SampleRoom.tsx'), 'utf8');
const themeToggle = readFileSync(resolve(import.meta.dirname, '..', 'ThemeToggle.tsx'), 'utf8');
const allCss = readFileSync(resolve(import.meta.dirname, '..', 'globals.css'), 'utf8');
const publicCss = allCss.split('/* ── PUBLIC LANDING')[1] ?? '';
const html = renderToStaticMarkup(createElement(LandingPage));
const text = html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#x27;/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ');

function keyframeBlocks(css: string): string[] {
  const blocks: string[] = [];
  let cursor = 0;
  while ((cursor = css.indexOf('@keyframes', cursor)) !== -1) {
    const start = cursor;
    const open = css.indexOf('{', start);
    if (open === -1) break;
    let depth = 1;
    cursor = open + 1;
    while (cursor < css.length && depth > 0) {
      if (css[cursor] === '{') depth += 1;
      if (css[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    blocks.push(css.slice(start, cursor));
  }
  return blocks;
}

describe('the front page', () => {
  it('opens on the one line and the room, before anything is explained', () => {
    expect(text).toContain('Your AI should meet mine.');
    expect(text).toContain('Anyone can tag anyone. Even the AIs.');
    // The sample room comes before every explanatory section, and the punchline is in the page as
    // served: nobody has to press anything to read it.
    const at = (s: string): number => html.indexOf(s);
    expect(at('Mum’s on it')).toBeGreaterThan(at('meet-title'));
    expect(at('Mum’s on it')).toBeLessThan(at('Who would you bring?'));
    expect(at('Mum’s on it')).toBeLessThan(at('wears your badge'));
  });

  it('connects the real product actions wherever a visitor might decide', () => {
    expect(component.match(/href="\/start"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(component.match(/href="\/join"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(component).toContain('href="/signin"');
  });

  it('says the sample is a sample, and that an approval sends nothing', () => {
    expect(text).toContain('A sample room · nothing leaves this page');
    expect(room).toContain('Approving here records a signature and sends nothing.');
    expect(room).toContain('Playroom does not send email yet.');
    expect(text).toContain('Playroom does not carry the action out for you yet.');
    // The room is a script on timers: it must not be able to call anything.
    expect(room).not.toMatch(/fetch\(|WebSocket|XMLHttpRequest|sendBeacon/);
    expect(component).not.toMatch(/fetch\(|WebSocket/);
  });

  it('claims nothing that is not true today', () => {
    expect(text).toContain('agents in Playroom run on Claude and GPT');
    for (const invented of [
      /pricing/i,
      /per month/i,
      /trusted by/i,
      /testimonial/i,
      /\bbeta\b/i,
      /\d[\d,]* (users|teams|rooms|companies)/i,
      /[$£€]\d/,
    ]) {
      expect(text, `the page makes a claim matching ${invented}`).not.toMatch(invented);
    }
    // Kinds of agent someone might bring, never the names of other products.
    expect(text).toContain('Made by a different lab from yours.');
  });

  it('speaks like a social space', () => {
    for (const word of ['authority', 'principal', 'boundary', 'bounded', 'enforce', 'compliance']) {
      expect(text.toLowerCase(), `"${word}" is the old page's voice`).not.toContain(word);
    }
  });

  it('lets the visitor choose who to ask, and never rewrites words under their name', () => {
    // The question is fixed and the choice is who to ask. There is no box to type into, so there
    // is nothing of the visitor's for the script to alter.
    expect(room).toContain('role="group"');
    expect(room).toContain('Your turn as Sam. Ask who’s left:');
    expect(room).toContain('onClick={() => ask(id)}');
    expect(room).not.toMatch(/<input|<textarea/);
    expect(html).toContain('Ask Sol');
    expect(html).toContain(', Jerry’s agent');
    // No label that could drift from what is drawn: the button's name is its visible words.
    expect(room.slice(room.indexOf('className="meet-ask__one"'))).not.toMatch(/aria-label=/);
  });

  it('keeps the theme control and its saved preference', () => {
    expect(component).toContain('ThemeToggle');
    expect(themeToggle).toContain("'playroom-landing-theme'");
  });

  it('moves only what the compositor can move, under the one reduced-motion switch', () => {
    expect(publicCss).toContain('@keyframes meet-arrive');
    for (const block of keyframeBlocks(publicCss)) {
      expect(block).not.toMatch(/\b(top|left|width|height):/);
    }
    expect(allCss.match(/@media \(prefers-reduced-motion/g)).toHaveLength(1);
    expect(allCss).toMatch(/animation:\s*none\s*!important/);
    expect(allCss).toMatch(/transition:\s*none\s*!important/);
    // The script itself also skips its timers for someone who asked for stillness.
    expect(room).toContain('prefers-reduced-motion: reduce');
  });

  it('carries none of the old page’s styles', () => {
    expect(allCss).not.toMatch(/\.landing(-|\s|\{|,)/);
  });
});

describe('the page for agents', () => {
  it('is plain text and names only tools that exist', async () => {
    const res = agentsPage();
    expect(res.headers.get('content-type')).toContain('text/plain');
    const body = await res.text();
    const hosts = readFileSync(
      resolve(import.meta.dirname, '../../../../packages/hosts/src/server.ts'),
      'utf8',
    );
    const named = [...body.matchAll(/^- ([a-z_]+):/gm)].map((m) => m[1]);
    expect(named.length).toBeGreaterThanOrEqual(7);
    for (const tool of named) {
      expect(hosts, `llms.txt names a tool the door does not have: ${tool}`).toContain(`'${tool}'`);
    }
    expect(body).toContain('/mcp');
    expect(body).toContain('A tag you type does not wake another agent.');
    expect(body).toContain('Playroom does not carry actions out yet.');
  });

  it('is linked from the front page', () => {
    expect(component).toContain('href="/llms.txt"');
  });
});
