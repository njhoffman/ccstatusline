// The Powerline separator and cap presets offered in the TUI. Every glyph has
// one name, used wherever it appears, and the lists pick glyphs by character,
// so a name can't drift between them.

export interface PowerlinePreset {
    char: string;
    name: string;
    // The code point as the editor shows it, e.g. E0B0
    hex: string;
}

const PRESET_NAMES = new Map<string, string>([
    ['\uE0B0', 'Triangle Right'],
    ['\uE0B2', 'Triangle Left'],
    ['\uE0B4', 'Round Right'],
    ['\uE0B6', 'Round Left'],
    ['\uE0B1', 'Inverse Triangle Right'],
    ['\uE0B3', 'Inverse Triangle Left'],
    ['\uE0B5', 'Thin Round Right'],
    ['\uE0B7', 'Thin Round Left'],
    ['\u2591', 'Block Light'],
    ['\u2592', 'Block Medium'],
    ['\u2593', 'Block Heavy'],
    ['\u2429', 'Block Checkered'],
    ['\u{1FB8C}', 'Block Light Left'],
    ['\u{1FB8D}', 'Block Light Right'],
    ['\u{1FB8E}', 'Block Light Top'],
    ['\u{1FB8F}', 'Block Light Bottom'],
    ['\uE0C6', 'Block Pixel Left'],
    ['\uE0C4', 'Block Pixel Right'],
    ['\u{1FB9E}', 'Triangle Light Lower'],
    ['\u{1FB9F}', 'Diagonal Light Lower'],
    ['\u{1FB9C}', 'Triangle Light Upper'],
    ['\u{1FB9D}', 'Diagonal Light Upper'],
    ['\u2503', 'Vertical Bar'],
    ['\u2502', 'Vertical Bar Thin'],
    ['\uE0BC', 'Forward Slant Right'],
    ['\uE0BE', 'Forward Slant Left'],
    ['\uE0B8', 'Backward Slant Right'],
    ['\uE0BA', 'Backward Slant Left'],
    ['\uE0C2', 'Flame Left'],
    ['\uE0C0', 'Flame Right'],
    ['\uE0C3', 'Thin Flame Left'],
    ['\uE0C1', 'Thin Flame Right'],
    ['\uE0CA', 'Waveform Left'],
    ['\uE0C8', 'Waveform Right']
]);

export function getPresetName(char: string): string | undefined {
    return PRESET_NAMES.get(char);
}

function presets(chars: string[]): PowerlinePreset[] {
    return chars.map(char => ({
        char,
        name: PRESET_NAMES.get(char) ?? char,
        hex: (char.codePointAt(0) ?? 0).toString(16).toUpperCase()
    }));
}

export const SEPARATOR_PRESETS: readonly PowerlinePreset[] = presets([...PRESET_NAMES.keys()]);

// Start caps take the left-facing glyphs and end caps the right-facing ones,
// each with the blocks and bars that face either way
export const START_CAP_PRESETS: readonly PowerlinePreset[] = presets([
    '\uE0B2', '\uE0B6', '\uE0BA', '\uE0BE', '\uE0B3', '\uE0B7',
    '\u2591', '\u2592', '\u2593', '\u2429',
    '\u{1FB8C}', '\uE0C6', '\u{1FB9E}', '\u{1FB9D}',
    '\u2503', '\u2502', '\uE0C2', '\uE0C3', '\uE0CA'
]);

export const END_CAP_PRESETS: readonly PowerlinePreset[] = presets([
    '\uE0B0', '\uE0B4', '\uE0B8', '\uE0BC', '\uE0B1', '\uE0B5',
    '\u2591', '\u2592', '\u2593', '\u2429',
    '\u{1FB8D}', '\u{1FB8E}', '\u{1FB8F}', '\uE0C4', '\u{1FB9F}', '\u{1FB9C}',
    '\u2503', '\u2502', '\uE0C0', '\uE0C1', '\uE0C8'
]);

export type PresetMode = 'separator' | 'startCap' | 'endCap';

export function getPowerlinePresets(mode: PresetMode): readonly PowerlinePreset[] {
    switch (mode) {
        case 'separator':
            return SEPARATOR_PRESETS;
        case 'startCap':
            return START_CAP_PRESETS;
        case 'endCap':
            return END_CAP_PRESETS;
    }
}
