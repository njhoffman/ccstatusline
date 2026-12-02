import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import { isBarActive } from '../bar-activity';

describe('isBarActive', () => {
    let dir: string;
    const check = (value: number, now: number, barId = 'b') => isBarActive({ sessionId: 's', barId, value, now, cacheDir: dir });

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-bar-activity-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('counts the first value as settled', () => {
        expect(check(40, 100_000)).toBe(false);
    });

    it('is active for 30 seconds after the value changes', () => {
        check(40, 100_000);
        expect(check(41, 200_000)).toBe(true);
        expect(check(41, 229_000)).toBe(true);
        expect(check(41, 231_000)).toBe(false);
    });

    it('ignores movement under a tenth of a percent, and keeps bars apart', () => {
        check(40, 100_000);
        expect(check(40.04, 200_000)).toBe(false);
        expect(check(10, 200_000, 'other')).toBe(false);
        expect(check(11, 201_000, 'other')).toBe(true);
        expect(check(40, 202_000)).toBe(false);
    });

    it('writes only when a value changes', () => {
        check(40, 100_000);
        const file = path.join(dir, 's.json');
        fs.utimesSync(file, 1, 1);
        check(40, 150_000);
        expect(fs.statSync(file).mtimeMs).toBe(1000);
    });
});
