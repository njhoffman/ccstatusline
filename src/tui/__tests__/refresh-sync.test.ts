import {
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../types/Settings';
import {
    DEFAULT_REFRESH_SECONDS,
    applyGlobalRefresh,
    getClaudeRefreshUpdate,
    withRefreshBase
} from '../refresh-sync';

const fast = { id: 'c', type: 'session-clock', metadata: { refreshSeconds: '1' } };
const plain = { id: 'g', type: 'git-branch' };

describe('refresh sync', () => {
    it('gives the other widgets Claude Code\'s interval to follow once one has its own', () => {
        expect(withRefreshBase({ ...DEFAULT_SETTINGS, lines: [[plain, fast]] }, 5).refreshSeconds).toBe(5);
        expect(withRefreshBase({ ...DEFAULT_SETTINGS, lines: [[plain, fast]] }, null).refreshSeconds).toBe(DEFAULT_REFRESH_SECONDS);
        expect(withRefreshBase({ ...DEFAULT_SETTINGS, lines: [[plain, fast]], refreshSeconds: 7 }, 5).refreshSeconds).toBe(7);
        expect(withRefreshBase({ ...DEFAULT_SETTINGS, lines: [[plain]] }, 5).refreshSeconds).toBeUndefined();
    });

    it('asks Claude Code for the shortest interval, and only when it changes', () => {
        expect(getClaudeRefreshUpdate({ lines: [[plain, fast]], refreshSeconds: 5 }, 5)).toBe(1);
        expect(getClaudeRefreshUpdate({ lines: [[plain, fast]], refreshSeconds: 5 }, 1)).toBeUndefined();
        expect(getClaudeRefreshUpdate({ lines: [[plain]] }, 5)).toBeUndefined();
    });

    it('sets or removes the global interval, keeping a faster widget\'s pace for Claude Code', () => {
        expect(applyGlobalRefresh({ lines: [[plain]] }, 5)).toEqual({ settings: { lines: [[plain]], refreshSeconds: 5 }, claudeInterval: 5 });
        expect(applyGlobalRefresh({ lines: [[plain, fast]], refreshSeconds: 5 }, 10).claudeInterval).toBe(1);
        expect(applyGlobalRefresh({ lines: [[plain]], refreshSeconds: 5 }, null)).toEqual({ settings: { lines: [[plain]] }, claudeInterval: null });
    });
});
