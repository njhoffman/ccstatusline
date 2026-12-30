import {
    describe,
    expect,
    it
} from 'vitest';

import {
    getUsageErrorMessage,
    rollOverResetWindows
} from '../usage-windows';

describe('getUsageErrorMessage', () => {
    it('returns the rate-limited label', () => {
        expect(getUsageErrorMessage('rate-limited')).toBe('[Rate limited]');
    });
});

describe('rollOverResetWindows', () => {
    const now = Date.parse('2026-12-29T12:00:00Z');
    const past = '2026-12-29T11:50:00Z';
    const future = '2026-12-29T14:00:00Z';

    it('reads a window whose reset has passed as 0%, keeping its reset time', () => {
        expect(rollOverResetWindows({ sessionUsage: 80, sessionResetAt: past, apiSessionUsage: 79, weeklyUsage: 40, weeklyResetAt: future }, now)).toEqual({
            sessionUsage: 0,
            sessionResetAt: past,
            apiSessionUsage: 0,
            weeklyUsage: 40,
            weeklyResetAt: future
        });
    });

    it('rolls a per-model weekly window over with its own reset, else the weekly one', () => {
        expect(rollOverResetWindows({ weeklyUsage: 40, weeklyResetAt: past, weeklySonnetUsage: 30, weeklyOpusUsage: 20, weeklyOpusResetAt: future }, now)).toEqual({
            weeklyUsage: 0,
            weeklyResetAt: past,
            weeklySonnetUsage: 0,
            weeklyOpusUsage: 20,
            weeklyOpusResetAt: future
        });
        expect(rollOverResetWindows({ weeklyResetAt: future, fableUsage: 10, fableResetAt: past }, now)?.fableUsage).toBe(0);
    });

    it('rolls the spend limit over with its reset: nothing spent, the limit kept', () => {
        const spend = { spendLimitUsage: 63, spendLimitUsedUsd: 314.12, spendLimitLimitUsd: 500, spendLimitPeriod: 'monthly' };
        expect(rollOverResetWindows({ ...spend, spendLimitResetAt: past }, now)).toEqual({
            spendLimitUsage: 0,
            spendLimitUsedUsd: 0,
            spendLimitLimitUsd: 500,
            spendLimitPeriod: 'monthly',
            spendLimitResetAt: past
        });
        expect(rollOverResetWindows({ ...spend, spendLimitResetAt: future }, now)).toEqual({ ...spend, spendLimitResetAt: future });
        expect(rollOverResetWindows({ spendLimitLimitUsd: 500, spendLimitResetAt: past }, now)).toEqual({ spendLimitLimitUsd: 500, spendLimitResetAt: past });
    });

    it('adds no usage a window did not have, and leaves no data, errors and bad times alone', () => {
        expect(rollOverResetWindows({ sessionResetAt: past }, now)).toEqual({ sessionResetAt: past });
        expect(rollOverResetWindows({ error: 'timeout' }, now)).toEqual({ error: 'timeout' });
        expect(rollOverResetWindows({ sessionUsage: 5, sessionResetAt: 'soon' }, now)).toEqual({ sessionUsage: 5, sessionResetAt: 'soon' });
        expect(rollOverResetWindows(null, now)).toBeNull();
    });
});
