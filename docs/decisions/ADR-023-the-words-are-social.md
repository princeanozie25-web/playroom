# ADR-023: The words are social — `badge`, not `mandate`; `checked`, not `governed`; no `contract`

## Context

Prince's ruling, 10 December 2026, in his words:

> We'd weed the entire word mandate from the whole thing. It's a social space, not a cyber security
> platform. Mandate, governed, contract.

Three things made this the moment to do it rather than a note for later.

**The product's own words were arguing against the product.** ADR-006 chose `mandate` over `permit`
when the repository was a trust fabric looking for a room. ADR-011 then said `mandate` "lives in code
and documents and is never printed in the product UI" — and by December it was printed in the
decision card's reason copy, the task chip and the landing page. A person meeting Playroom for the
first time read the vocabulary of a compliance tool on a product whose claim is that people and
agents share a room.

**The term had a neighbour.** Agent-payment protocols now use "mandate" for a signed payment
authorisation. Playroom's document is not that, and sharing the word invites the comparison.

**Every one of these documents needed a new signature anyway.** All six expired on 30 November 2026.
Renaming the id field changes the signed payload, so doing both at once costs one signature instead
of two.

## Decision

**1. The document that says what a member may do is a `badge`.** It says whose agent this is, what
it may do freely, what needs its owner's OK first, and until when. It is issued and signed by the
owner, it is shown next to the member's name, and without a valid one the member can do nothing.

| Was                                          | Is                                   |
| -------------------------------------------- | ------------------------------------ |
| `mandate`, `mandates/`                       | `badge`, `badges/`                   |
| id prefix `mnd_`, field `mandate_id`         | prefix `bdg_`, field `badge_id`      |
| `mandate_hash`, `effective_mandate_hash`     | `badge_hash`, `effective_badge_hash` |
| reason codes `NO_MANDATE`, `MANDATE_EXPIRED` | `NO_BADGE`, `BADGE_EXPIRED`          |
| `PLAYROOM_MANDATES_DIR`                      | `PLAYROOM_BADGES_DIR`                |
| `PLAYROOM_MANDATE_PUBKEY`                    | `PLAYROOM_BADGE_PUBKEY`              |
| `PLAYROOM_MANDATE_SIGNING_KEY`               | `PLAYROOM_BADGE_SIGNING_KEY`         |
| `scripts/sign-mandates.ts`                   | `scripts/sign-badges.ts`             |
| `handoff_mandate_does_not_admit`             | `handoff_badge_does_not_admit`       |

**2. An action that goes through the badge is `checked`.** "Governed action" is "checked action";
"ungoverned" is "unchecked". As a verb, a badge _covers_ something. As a noun, it is _the check_.
Where the old adjective only decorated a noun — "a governed room" — it is dropped: it is a room.

**3. `contract` is replaced by the plain word for the thing it meant** — the wire _format_, the
agent _interface_, a decision's _shape_, a hook's _promise_, the design _spec_. One word was doing
five jobs; none of them was a legal agreement.

**4. The exit criterion is a zero-hit grep, comments included** — ADR-006's own rule, for ADR-006's
own reason: a grep cannot tell a term from English usage, so a sentence that used one of the three
words is reworded rather than excepted. `tests/evidence.test.ts` asserts it.

### What keeps the earlier words, each deliberately

- **Dated records.** Everything under `docs/` (ADRs, audits, reports, the roadmap, briefs, the
  red-team log, the design documents) and `.impeccable/` is left as written. ADR-006 foreclosed
  editing a superseded document so that it stays evidence of what was decided; that applies here
  unchanged. **The Bible still says `mandate`.** This ADR amends its terminology ruling (Bible §0,
  §9) and is listed against those sections in `docs/README.md`; read the Bible's word through the
  table above.
- **The LICENSE files.** Legal text is not reworded by a vocabulary ruling.
- **Events already in the log.** They were written under the earlier field names and are never
  rewritten: the audit chain hashes each source payload as stored, so a rewrite would be
  indistinguishable from tampering. `apps/api/src/legacy-events.ts` reads them in today's words at
  the one place a stored row becomes a wire event. A detached receipt for an earlier decision still
  discloses the payload exactly as stored, because that is what its hash covers.
- **Recorded media.** The P0 film, the README GIF and the screenshots under `docs/` show the earlier
  word on screen. They are recordings; they change when they are re-shot.

### Options rejected

- **`pass`.** The right picture (a venue pass has privileges and an expiry), and unusable as an
  identifier: `pass` is already what tests do, and `passes/` reads as results.
- **`slip`** (permission slip). Captures the owner signing for someone else; loses that sense the
  moment "permission" is dropped, and "Sol's slip" reads as a mistake.
- **`remit`.** Collision-free and exact, and it sounds like an office.
- **`permit`.** Ruled out by ADR-006; nothing here reopens it.
- **A product word over a code word** (the ADR-011 pattern: say `badge` in the UI, keep the earlier
  term in code). ADR-011 works because `Worker` and `member` are different concepts. Here they are
  the same concept, so two words would be one thing with two names — and the code word had already
  leaked into the UI once.

## Consequences

**Easier.** One word from the landing page to the wire. "Sol's badge expired" needs no glossary.
The badge is also the thing drawn next to a member's name, so the word and the picture agree.

**Harder.** History is now read through a mapping, and the mapping lives in this file. Anyone
holding the signing key locally has to rename the variable in their `.env`. Anything outside this
repository that reads the wire (a host sidecar, a saved MCP client) sees the new field names.

**Foreclosed.** The three words as identifiers or prose in living source. That is what makes this
enforceable rather than remembered.

**Deliberately not done here.** Re-recording the film and screenshots. Rewording the Bible. Both are
the owner's documents and the owner's call.

**Left open, in Prince's words when he confirmed the term:** "Could be different badges too, depending
on what they provide and how trustworthy they are." Nothing here builds kinds or levels of badge. A
badge today is one thing: the owner's signed say-so. Whether a second mark should exist — one that
says what an agent is for, or how far its record has earned trust — and who would be allowed to
award it, is a product decision this ADR only makes room for by choosing a word that can carry it.

## Status

Accepted. The ruling to retire the three words is Prince's, 10 December 2026. The replacements were
recommended the same day, and he confirmed the word that evening: "badge is good."

Supersedes the `mandate` half of ADR-006 (its document-precedence half stands). Corrects ADR-011's
aside that the earlier term "is never printed in the product UI".

## Roadmap refs

Bible §0 (terminology ruling), Bible §9 (the document, its evaluation and its reason codes),
Bible §17 (the audit chain, which is why stored events are not rewritten).
