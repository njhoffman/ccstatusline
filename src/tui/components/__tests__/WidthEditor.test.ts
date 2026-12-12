import {
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../../types/Widget';
import { applyWidthDraft } from '../WidthEditor';

const base: WidgetItem = { id: '1', type: 'session-cost' };
const draft: { minWidth: string; sticky: boolean; align: 'left' | 'center' | 'right'; maxWidth: string; ellipsis: 'end' | 'start' | 'none' } = { minWidth: '', sticky: false, align: 'left', maxWidth: '', ellipsis: 'end' };

describe('applyWidthDraft', () => {
    it('stores only the options that do something', () => {
        expect(applyWidthDraft(base, draft, true)).toEqual(base);
        expect(applyWidthDraft(base, { ...draft, align: 'right' }, true)).toEqual(base);
        expect(applyWidthDraft(base, { ...draft, ellipsis: 'start' }, true)).toEqual(base);
    });

    it('stores a minimum or sticky width with its alignment', () => {
        expect(applyWidthDraft(base, { ...draft, minWidth: '8', align: 'right' }, true)).toEqual({ ...base, minWidth: 8, widthAlign: 'right' });
        expect(applyWidthDraft(base, { ...draft, sticky: true }, true)).toEqual({ ...base, stickyWidth: true });
    });

    it('stores a centered alignment, and drops it with no width to pad to', () => {
        expect(applyWidthDraft(base, { ...draft, minWidth: '8', align: 'center' }, true)).toEqual({ ...base, minWidth: 8, widthAlign: 'center' });
        expect(applyWidthDraft(base, { ...draft, sticky: true, align: 'center' }, true)).toEqual({ ...base, stickyWidth: true, widthAlign: 'center' });
        expect(applyWidthDraft(base, { ...draft, align: 'center' }, true)).toEqual(base);
    });

    it('stores a maximum width with a non-default cut end', () => {
        expect(applyWidthDraft(base, { ...draft, maxWidth: '12' }, true)).toEqual({ ...base, maxWidth: 12 });
        expect(applyWidthDraft(base, { ...draft, maxWidth: '12', ellipsis: 'start' }, true)).toEqual({ ...base, maxWidth: 12, ellipsis: 'start' });
    });

    it('clears options set to nothing', () => {
        const sized: WidgetItem = { ...base, minWidth: 6, stickyWidth: true, widthAlign: 'right', maxWidth: 10, ellipsis: 'none' };
        expect(applyWidthDraft(sized, draft, true)).toEqual(base);
    });

    it('leaves the maximum width of a widget that sets its own alone', () => {
        const branch: WidgetItem = { id: '1', type: 'git-branch', maxWidth: 20 };
        expect(applyWidthDraft(branch, { ...draft, minWidth: '10' }, false)).toEqual({ ...branch, minWidth: 10 });
    });
});
