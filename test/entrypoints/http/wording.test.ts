import { describe, expect, it } from 'vitest';
import type { ChangeKind, ChangeNote, ChangeOutcome } from '../../../src/domain/card-service.js';
import { openChangeMessage, outcomeMessage, staleNotice } from '../../../src/entrypoints/http/wording.js';

type Change = ChangeOutcome['change'];

const KINDS: ChangeKind[] = ['lock', 'unlock', 'controls'];
const STATES: Change['state'][] = ['applied', 'pending', 'delayed', 'unknown'];
const NOTES: (ChangeNote | null)[] = [null, 'already_in_effect', 'already_in_progress', 'unlock_canceled'];

function everyOutcome(): { change: Change; locked: boolean; message: string }[] {
  return KINDS.flatMap((kind) =>
    STATES.flatMap((state) =>
      NOTES.flatMap((note) =>
        [false, true].map((locked) => {
          const change = { kind, state, note };
          return { change, locked, message: outcomeMessage(change, locked) };
        }),
      ),
    ),
  );
}

describe('outcomeMessage', () => {
  it('says a pending lock was accepted, takes about a minute, and does not block new transactions yet', () => {
    expect(outcomeMessage({ kind: 'lock', state: 'pending', note: null }, false)).toBe(
      'Your lock request was accepted and usually takes effect within about a minute. New transactions are not blocked until then.',
    );
  });

  it('says an applied lock blocks new transactions', () => {
    expect(outcomeMessage({ kind: 'lock', state: 'applied', note: null }, false)).toBe(
      'Your card is locked. New transactions are blocked.',
    );
  });

  it('says a delayed lock is taking longer than usual and is not in effect', () => {
    const message = outcomeMessage({ kind: 'lock', state: 'delayed', note: null }, false);
    expect(message).toContain('taking longer than usual');
    expect(message).toContain('not in effect yet');
  });

  it.each(KINDS)('describes an unknown %s as not yet confirmed, never as failed', (kind) => {
    const message = outcomeMessage({ kind, state: 'unknown', note: null }, false);
    expect(message).toMatch(
      /^We could not confirm your .+ yet\. It may still take effect; check the card again shortly\./,
    );
    expect(message.toLowerCase()).not.toContain('fail');
  });

  it('says the unlock request was canceled when a lock canceled it', () => {
    expect(outcomeMessage({ kind: 'lock', state: 'applied', note: 'unlock_canceled' }, false)).toBe(
      'Your card is locked and your unlock request was canceled. New transactions are blocked.',
    );
  });

  it.each([
    ['lock', 'Your card is already locked. New transactions are blocked.'],
    ['unlock', 'Your card is already unlocked.'],
  ] as const)('words an already-in-effect %s for its kind', (kind, message) => {
    expect(outcomeMessage({ kind, state: 'applied', note: 'already_in_effect' }, false)).toBe(message);
  });

  it.each([
    ['lock', 'pending', 'Your lock request is already being applied.'],
    ['lock', 'delayed', 'Your lock request is already being applied but is taking longer than usual.'],
    ['unlock', 'pending', 'Your unlock request is already being applied.'],
    ['unlock', 'delayed', 'Your unlock request is already being applied but is taking longer than usual.'],
  ] as const)('words an already-in-progress %s that is %s for its kind', (kind, state, start) => {
    expect(outcomeMessage({ kind, state, note: 'already_in_progress' }, false)).toMatch(new RegExp(`^${start}`));
  });

  it('describes controls applied on a locked card as saved and active once the card is unlocked', () => {
    expect(outcomeMessage({ kind: 'controls', state: 'applied', note: null }, true)).toBe(
      'Your spending controls are saved and active once the card is unlocked.',
    );
    expect(outcomeMessage({ kind: 'controls', state: 'applied', note: null }, false)).toBe(
      'Your spending controls are saved and active.',
    );
  });

  it('has no message for controls that are already in effect', () => {
    const messages = everyOutcome().map((outcome) => outcome.message);
    expect(messages.some((message) => message.includes('already have these settings'))).toBe(false);
  });

  it('never says all charges stop, and every lock message says whether new transactions are blocked', () => {
    for (const { change, message } of everyOutcome()) {
      expect(message.toLowerCase()).not.toContain('all charges');
      if (change.kind === 'lock') expect(message).toMatch(/new transactions (are|may) (not )?(be )?blocked/i);
    }
  });

  it('never says new transactions are blocked for a lock that is not applied', () => {
    for (const { change, message } of everyOutcome()) {
      if (change.kind !== 'lock' || change.state === 'applied') continue;
      expect(message).not.toMatch(/new transactions are blocked/i);
    }
    for (const state of ['pending', 'delayed', 'unknown'] as const) {
      expect(openChangeMessage('lock', state)).not.toMatch(/new transactions are blocked/i);
    }
  });

  it('never says a change that is not applied is in effect', () => {
    for (const { change, message } of everyOutcome()) {
      if (change.state === 'applied') continue;
      expect(message).not.toMatch(/^Your card is (already )?(locked|unlocked)/);
      expect(message).not.toContain('saved and active');
    }
  });
});

describe('openChangeMessage', () => {
  it('uses the accepted wording for a pending lock in the card view', () => {
    expect(openChangeMessage('lock', 'pending')).toBe(
      'Your lock request was accepted and usually takes effect within about a minute. New transactions are not blocked until then.',
    );
  });

  it.each(KINDS)('names the %s change and gives a message for every open state', (kind) => {
    const label = kind === 'controls' ? 'spending controls' : kind;
    for (const state of ['pending', 'delayed', 'unknown'] as const) {
      expect(openChangeMessage(kind, state)).toContain(label);
    }
  });
});

describe('staleNotice', () => {
  it('says the card system could not be reached, when values were last confirmed, and that changes are as last known', () => {
    expect(staleNotice(new Date('2026-12-28T09:05:30.000Z'))).toBe(
      'We could not reach the card system just now. The values shown were last confirmed on 2026-12-28 at 17:05 Philippine time. Any changes shown are as last known.',
    );
  });

  it('moves to the next Philippine day when the confirmation was late in the UTC day', () => {
    expect(staleNotice(new Date('2026-12-28T18:30:00.000Z'))).toContain(
      'last confirmed on 2026-12-29 at 02:30 Philippine time.',
    );
  });

  it('says nothing has been confirmed yet when there has been no successful read', () => {
    expect(staleNotice(null)).toBe(
      'We could not reach the card system just now. Nothing has been confirmed for this card yet. Any changes shown are as last known.',
    );
  });
});
