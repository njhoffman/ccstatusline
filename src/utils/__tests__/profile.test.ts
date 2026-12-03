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

import {
    markPhase,
    startProfile,
    timeWidget,
    writeProfile
} from '../profile';

describe('render profile', () => {
    let dir: string;
    let file: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-profile-'));
        file = path.join(dir, 'profile.jsonl');
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('records phases and widget renders as one JSON line per render', () => {
        const env = { CCSTATUSLINE_PROFILE: file };
        for (let i = 0; i < 2; i++) {
            startProfile(env);
            markPhase('settings');
            expect(timeWidget({ type: 'model', id: 'a' }, () => 'Opus')).toBe('Opus');
            markPhase('widgets');
            writeProfile(env);
        }
        const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
        expect(lines).toHaveLength(2);
        const profile = JSON.parse(lines[0] ?? '{}') as { boot: number; phases: Record<string, number>; widgets: { type: string; id: string; ms: number }[]; total: number };
        expect(Object.keys(profile.phases)).toEqual(['settings', 'widgets']);
        expect(profile.widgets).toEqual([{ type: 'model', id: 'a', ms: expect.any(Number) as number }]);
        expect(profile.total).toBeGreaterThanOrEqual(profile.boot);
    });

    it('times nothing and writes nothing without the variable', () => {
        startProfile({});
        markPhase('settings');
        expect(timeWidget({ type: 'model', id: 'a' }, () => 1)).toBe(1);
        expect(writeProfile({ CCSTATUSLINE_PROFILE: file })).toBeNull();
        expect(fs.existsSync(file)).toBe(false);
    });

    it('keeps the render going when the file cannot be written', () => {
        const env = { CCSTATUSLINE_PROFILE: path.join(dir, 'missing', 'profile.jsonl') };
        startProfile(env);
        expect(writeProfile(env)).not.toBeNull();
    });

    it('still records a widget whose render throws', () => {
        const env = { CCSTATUSLINE_PROFILE: file };
        startProfile(env);
        expect(() => timeWidget({ type: 'custom-command', id: 'c' }, () => { throw new Error('boom'); })).toThrow('boom');
        expect(writeProfile(env)?.widgets.map(widget => widget.type)).toEqual(['custom-command']);
    });
});
