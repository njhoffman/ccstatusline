import {
    describe,
    expect,
    it
} from 'vitest';

import {
    END_CAP_PRESETS,
    SEPARATOR_PRESETS,
    START_CAP_PRESETS,
    getPowerlinePresets,
    type PresetMode
} from '../powerline-presets';

const MODES: [PresetMode, readonly { char: string; name: string; hex: string }[]][] = [
    ['separator', SEPARATOR_PRESETS],
    ['startCap', START_CAP_PRESETS],
    ['endCap', END_CAP_PRESETS]
];

describe('Powerline presets', () => {
    it.each(MODES)('%s lists each glyph once', (_mode, presets) => {
        const hexes = presets.map(preset => preset.hex);

        expect(new Set(hexes).size).toBe(hexes.length);
    });

    it.each(MODES)('%s names each glyph once', (_mode, presets) => {
        const names = presets.map(preset => preset.name);

        expect(new Set(names).size).toBe(names.length);
    });

    it.each(MODES)('%s gives every glyph a name and its code point', (_mode, presets) => {
        for (const preset of presets) {
            expect(preset.name).not.toBe(preset.char);
            expect(String.fromCodePoint(Number.parseInt(preset.hex, 16))).toBe(preset.char);
        }
    });

    it('names a glyph the same in every list', () => {
        const names = new Map<string, string>();
        for (const [, presets] of MODES) {
            for (const preset of presets) {
                expect(names.get(preset.char) ?? preset.name).toBe(preset.name);
                names.set(preset.char, preset.name);
            }
        }

        expect(names.get('')).toBe('Backward Slant Right');
        expect(names.get('')).toBe('Forward Slant Right');
    });

    it('offers every cap as a separator too', () => {
        const separators = new Set(SEPARATOR_PRESETS.map(preset => preset.char));

        for (const preset of [...START_CAP_PRESETS, ...END_CAP_PRESETS]) {
            expect(separators.has(preset.char)).toBe(true);
        }
    });

    it('picks the list by editor mode', () => {
        expect(getPowerlinePresets('separator')).toBe(SEPARATOR_PRESETS);
        expect(getPowerlinePresets('startCap')).toBe(START_CAP_PRESETS);
        expect(getPowerlinePresets('endCap')).toBe(END_CAP_PRESETS);
    });
});
