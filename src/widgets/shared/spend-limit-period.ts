// The period of a Claude apps gateway spend limit, as rate_limits.spend_limit
// .period names it. Claude Code passes the gateway's word through, so the
// usual spellings of each period are accepted; any other value has no known
// suffix or length.
type SpendLimitPeriodUnit = 'day' | 'week' | 'month' | 'year';

const PERIOD_UNITS: Record<string, SpendLimitPeriodUnit> = {
    day: 'day',
    daily: 'day',
    week: 'week',
    weekly: 'week',
    month: 'month',
    monthly: 'month',
    year: 'year',
    yearly: 'year',
    annual: 'year',
    annually: 'year'
};

const PERIOD_SUFFIXES: Record<SpendLimitPeriodUnit, string> = {
    day: '/day',
    week: '/wk',
    month: '/mo',
    year: '/yr'
};

function getPeriodUnit(period: string | undefined): SpendLimitPeriodUnit | null {
    if (period === undefined) {
        return null;
    }
    return PERIOD_UNITS[period.trim().toLowerCase()] ?? null;
}

// The short suffix for an amount, e.g. '/mo' for 'monthly'; null for a period
// this version doesn't know
export function getSpendLimitPeriodSuffix(period: string | undefined): string | null {
    const unit = getPeriodUnit(period);
    return unit ? PERIOD_SUFFIXES[unit] : null;
}

/**
 * When the period that ends at resetAtMs began: one period earlier, by the
 * calendar for months and years (UTC, as the gateway's resets are). Null for
 * a period this version doesn't know.
 */
export function getSpendLimitPeriodStartMs(period: string | undefined, resetAtMs: number): number | null {
    const unit = getPeriodUnit(period);
    if (!unit || !Number.isFinite(resetAtMs)) {
        return null;
    }

    const start = new Date(resetAtMs);
    if (unit === 'day') {
        start.setUTCDate(start.getUTCDate() - 1);
        return start.getTime();
    }
    if (unit === 'week') {
        start.setUTCDate(start.getUTCDate() - 7);
        return start.getTime();
    }

    // A reset on the 31st follows a period that began on the last day of a
    // shorter month, not one that spills into the next
    const monthsBack = unit === 'month' ? 1 : 12;
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - monthsBack);
    const daysInMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(day, daysInMonth));
    return start.getTime();
}
