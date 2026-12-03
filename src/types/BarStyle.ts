import { z } from 'zod';

export const BAR_STYLES = [
    'block',
    'half',
    'thin',
    'line',
    'shaded',
    'smooth',
    'dots',
    'squares',
    'braille',
    'ascii'
] as const;

export const BarStyleSchema = z.enum(BAR_STYLES);
export type BarStyle = z.infer<typeof BarStyleSchema>;

// How a moving bar animates; see src/utils/bar-style.ts
export const BAR_ANIMATIONS = ['shimmer', 'bounce', 'pulse', 'flow', 'edge'] as const;
export const BarAnimationSchema = z.enum(BAR_ANIMATIONS);
export type BarAnimation = z.infer<typeof BarAnimationSchema>;

// How many animation frames a bar moves each time the status line is drawn
export const BAR_SPEEDS = ['slow', 'normal', 'fast'] as const;
export const BarSpeedSchema = z.enum(BAR_SPEEDS);
export type BarSpeed = z.infer<typeof BarSpeedSchema>;
