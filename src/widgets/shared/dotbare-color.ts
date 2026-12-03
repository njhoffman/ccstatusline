import { getColorLevelString } from '../../types/ColorLevel';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';

import {
    getPartColorCode,
    type ColorPart
} from './part-colors';

// Git widgets in a directory dotbare tracks draw their text in this part's
// color, so the dotfiles repository is told apart from a project's own repo.
// Git Root Dir stored it as metadata.dotbareColor before part colors, and that
// key is still read when the part's color is unset.
export const DOTBARE_PART: ColorPart = { key: 'dotbare', label: 'dotbare', defaultColor: 'brightYellow' };
const LEGACY_DOTBARE_COLOR_KEY = 'dotbareColor';

/** The item with a legacy metadata.dotbareColor read as the dotbare part's color. */
export function withLegacyDotbareColor(item: WidgetItem): WidgetItem {
    const legacy = item.metadata?.[LEGACY_DOTBARE_COLOR_KEY];
    const partKey = `color.${DOTBARE_PART.key}`;
    if (!legacy || item.metadata?.[partKey] !== undefined) {
        return item;
    }
    return { ...item, metadata: { ...item.metadata, [partKey]: legacy } };
}

/**
 * Text in the dotbare part's color, ending with the default-foreground code.
 * Plain at No Color, with part colors off, and under a global foreground
 * override, which wins over it.
 */
export function paintDotbare(text: string, item: WidgetItem, settings: Settings): string {
    if (settings.overrideForegroundColor) {
        return text;
    }
    const code = getPartColorCode(withLegacyDotbareColor(item), DOTBARE_PART, {
        colorLevel: getColorLevelString(settings.colorLevel),
        colorsDisabled: settings.colorLevel === 0
    });
    return code && text ? `${code}${text}\x1b[39m` : text;
}
