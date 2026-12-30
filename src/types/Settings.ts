import { z } from 'zod';

import {
    BarAnimationSchema,
    BarSpeedSchema,
    BarStyleSchema
} from './BarStyle';
import { ColorLevelSchema } from './ColorLevel';
import { GlobalNumberFormatSchema } from './NumberFormat';
import { PowerlineConfigSchema } from './PowerlineConfig';
import { WidgetItemSchema } from './Widget';
import { WidgetStyleSchema } from './WidgetStyle';

// Current version - bump this when making breaking changes to the schema
export const CURRENT_VERSION = 4;

// This fork's own schema changes, numbered apart from upstream's version so the
// two never collide (see src/utils/fork-migrations.ts)
export const FORK_CURRENT_VERSION = 2;

// Which side(s) of a widget the default padding is applied to
export const DefaultPaddingSideSchema = z.enum(['both', 'left', 'right']);
export type DefaultPaddingSide = z.infer<typeof DefaultPaddingSideSchema>;

export const InstallationMetadataSchema = z.discriminatedUnion('method', [
    z.object({
        method: z.literal('auto-update'),
        packageManager: z.enum(['npm', 'bun'])
    }),
    z.object({
        method: z.literal('pinned'),
        installedVersion: z.string().optional()
    }),
    z.object({
        method: z.literal('self-managed'),
        packageManager: z.enum(['npm', 'bun', 'unknown']).default('unknown')
    }),
    z.object({
        method: z.literal('unknown'),
        packageManager: z.enum(['npm', 'bun', 'unknown']).default('unknown')
    })
]);

// Schema for v1 settings (before version field was added)
export const SettingsSchema_v1 = z.object({
    lines: z.array(z.array(WidgetItemSchema)).optional(),
    colorLevel: ColorLevelSchema.optional(),
    defaultSeparator: z.string().optional(),
    defaultPadding: z.string().optional(),
    inheritSeparatorColors: z.boolean().optional(),
    overrideBackgroundColor: z.string().optional(),
    overrideForegroundColor: z.string().optional(),
    globalBold: z.boolean().optional()
});

// Main settings schema with defaults. The type names the keys this version knows,
// and an import takes only those
export const KnownSettingsSchema = z.object({
    version: z.number().default(CURRENT_VERSION),
    forkVersion: z.number().default(FORK_CURRENT_VERSION),
    lines: z.array(z.array(WidgetItemSchema))
        .min(1)
        .default([
            [
                { id: '1', type: 'model', color: 'cyan' },
                { id: '2', type: 'separator' },
                { id: '3', type: 'context-length', color: 'brightBlack' },
                { id: '4', type: 'separator' },
                { id: '5', type: 'git-branch', color: 'magenta' },
                { id: '6', type: 'separator' },
                { id: '7', type: 'git-changes', color: 'yellow' }
            ],
            [],
            []
        ]), // Ensure max 3 lines
    colorLevel: ColorLevelSchema.default(2),
    defaultSeparator: z.string().optional(),
    defaultPadding: z.string().optional(),
    defaultPaddingSide: DefaultPaddingSideSchema.default('both'),
    inheritSeparatorColors: z.boolean().default(false),
    overrideBackgroundColor: z.string().optional(),
    overrideForegroundColor: z.string().optional(),
    globalBold: z.boolean().default(false),
    widgetStyle: WidgetStyleSchema.default('classic'),
    numberFormat: GlobalNumberFormatSchema.optional(),
    gitCacheTtlSeconds: z.number().min(0).max(60).default(5),
    // How long a "no TTY" result is reused for the same session, in seconds.
    // Detected widths are re-probed each render so terminal resizes take effect.
    // NOTE: 0 disables the cache (always probe). This deliberately differs from
    // gitCacheTtlSeconds above, where 0 disables age-based expiry: output is
    // reused until .git/HEAD or .git/index changes, and a failed command is
    // retried after 5 seconds.
    terminalWidthCacheTtlSeconds: z.number().min(0).max(300).default(5),
    // How long a sticky-width widget keeps its widest width before shrinking
    stickyWidthSeconds: z.number().int().min(0).max(3600).default(300),
    // The widest a status line gets, in columns, however wide the terminal:
    // flex separators fill up to it and a longer line is cut there. 0 is no
    // limit; CCSTATUSLINE_MAX_WIDTH overrides it
    maxLineWidth: z.number().int().min(0).max(9999).default(0),
    // Progress bars: glyphs, gradient (traffic, a preset name or a gradient
    // spec), its direction, the animation (true is shimmer), the color the
    // animation brightens toward and how fast it moves, for every bar whose
    // widget doesn't set its own
    barStyle: BarStyleSchema.optional(),
    barGradient: z.string().optional(),
    barAnimate: z.union([z.boolean(), BarAnimationSchema]).optional(),
    barReverse: z.boolean().optional(),
    barHighlight: z.string().optional(),
    barSpeed: BarSpeedSchema.optional(),
    // How often widgets render again, in seconds; a widget may set its own
    // (metadata.refreshSeconds). See utils/widget-refresh.ts
    refreshSeconds: z.number().int().min(1).max(3600).optional(),
    customCommandCacheTtlSeconds: z.number().min(0).max(60).default(0),
    minimalistMode: z.boolean().default(false),
    powerline: PowerlineConfigSchema.default({
        enabled: false,
        separators: ['\uE0B0'],
        separatorInvertBackground: [false],
        startCaps: [],
        endCaps: [],
        theme: undefined,
        autoAlign: false,
        continueThemeAcrossLines: false
    }),
    updatemessage: z.object({
        message: z.string().nullable().optional(),
        remaining: z.number().nullable().optional()
    }).optional(),
    installation: InstallationMetadataSchema.optional()
});

// Parsing keeps keys this version doesn't know (a newer release's, or a fork
// setting an upstream merge dropped), so saving from the TUI writes them back
// instead of deleting them
export const SettingsSchema = KnownSettingsSchema.loose();

// Settings that were removed (upstream's terminal width options, #765): a load
// leaves them out, so the next save drops them from the file
export const REMOVED_SETTING_KEYS: readonly string[] = ['flexMode', 'compactThreshold'];

// Inferred type from schema
export type Settings = z.infer<typeof KnownSettingsSchema>;
export type InstallationMetadata = z.infer<typeof InstallationMetadataSchema>;
export type ResolvedInstallationMetadata
    = | Exclude<InstallationMetadata, { method: 'pinned' }>
        | (Extract<InstallationMetadata, { method: 'pinned' }> & { packageManager: 'npm' | 'bun' | 'unknown' });

// Export a default settings constant for reference
export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});
