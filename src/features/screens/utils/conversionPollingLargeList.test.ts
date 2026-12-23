import { describe, it, expect } from 'vitest';
import type { LegacyScreen } from '../types/screen';
import {
  LARGE_LIST_POLL_INTERVAL_MS,
  LARGE_LIST_THRESHOLD,
  POLL_INTERVAL_MS,
  latestUpdatedAt,
  mergeChangedScreens,
  pollIntervalFor,
} from './conversionPolling';

const screen = (id: string, status: LegacyScreen['status'], updatedAt?: string): LegacyScreen => ({
  id,
  projectId: 'p1',
  name: `${id}.cbl`,
  sourceType: 'COBOL',
  status,
  framework: 'React',
  lastUpdated: updatedAt ?? '',
  updatedAt,
});

describe('polling a large program list', () => {
  it('refreshes a long list less often than a short one', () => {
    expect(pollIntervalFor(10)).toBe(POLL_INTERVAL_MS);
    expect(pollIntervalFor(LARGE_LIST_THRESHOLD)).toBe(POLL_INTERVAL_MS);
    expect(pollIntervalFor(LARGE_LIST_THRESHOLD + 1)).toBe(LARGE_LIST_POLL_INTERVAL_MS);
    expect(LARGE_LIST_POLL_INTERVAL_MS).toBeGreaterThan(POLL_INTERVAL_MS);
  });

  it('asks for changes since just before the newest update on the page', () => {
    const list = [
      screen('a', 'Queued', '2026-12-23T03:00:00.000Z'),
      screen('b', 'Processing', '2026-12-23T03:05:00.000Z'),
      screen('c', 'Ready'),
    ];
    expect(latestUpdatedAt(list)).toBe('2026-12-23T03:04:58.000Z');
    expect(latestUpdatedAt([screen('c', 'Ready')])).toBeUndefined();
    expect(latestUpdatedAt([])).toBeUndefined();
  });

  it('replaces changed screens in place, adds new ones first and keeps the rest', () => {
    const current = [screen('a', 'Queued'), screen('b', 'Queued'), screen('c', 'Queued')];
    const merged = mergeChangedScreens(current, [screen('b', 'Processing'), screen('z', 'Ready')]);
    expect(merged.map((s) => `${s.id}:${s.status}`)).toEqual([
      'z:Ready',
      'a:Queued',
      'b:Processing',
      'c:Queued',
    ]);
    expect(mergeChangedScreens(current, [])).toBe(current);
  });
});
