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
    planGlobalRefresh,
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

    it('saves the global interval at once, without the other unsaved edits', () => {
        const saved = { ...DEFAULT_SETTINGS, lines: [[plain]] };
        const edited = { ...DEFAULT_SETTINGS, lines: [[plain, fast]], gitCacheTtlSeconds: 30 };
        const plan = planGlobalRefresh(edited, saved, 5);

        expect(plan.edited).toEqual({ ...edited, refreshSeconds: 5 });
        expect(plan.saved).toEqual({ ...saved, refreshSeconds: 5 });
        // Claude Code follows the saved widgets; saving the fast one updates it
        expect(plan.claudeInterval).toBe(5);
    });

    it('leaves a settings file it can\'t write to the next explicit save', () => {
        const edited = { ...DEFAULT_SETTINGS, lines: [[plain, fast]] };
        const plan = planGlobalRefresh(edited, null, 5);

        expect(plan.saved).toBeNull();
        expect(plan.edited.refreshSeconds).toBe(5);
        expect(plan.claudeInterval).toBe(1);
    });

    it('removes the interval from both, and from Claude Code without widget intervals', () => {
        const saved = { ...DEFAULT_SETTINGS, lines: [[plain]], refreshSeconds: 5 };
        const plan = planGlobalRefresh(saved, saved, null);

        expect(plan.saved?.refreshSeconds).toBeUndefined();
        expect(plan.claudeInterval).toBeNull();
    });
});
