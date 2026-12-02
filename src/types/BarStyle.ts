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
