import type { RenderContext } from '../../types/RenderContext';
import {
    findSessionPane,
    getLayoutChangedPath,
    type SessionPane,
    type TmuxRunner
} from '../../utils/test-progress';
import { makeCachedTmuxQuery } from '../../utils/tmux-cache';

/** The tmux pane of the session being drawn, or why it can't be told; null outside tmux. */
export function findContextPane(context: RenderContext, env: NodeJS.ProcessEnv, tmux: TmuxRunner): SessionPane | null {
    const workspace = context.data?.workspace;
    const dirs = [workspace?.project_dir, context.data?.cwd, workspace?.current_dir].filter((dir): dir is string => typeof dir === 'string');
    return findSessionPane(env, tmux, dirs);
}

/** tmux with its answers kept a few seconds; setting a layout or the notification status drops them. */
export function makePaneTmux(env: NodeJS.ProcessEnv): TmuxRunner {
    return makeCachedTmuxQuery({ env, changedFile: getLayoutChangedPath(env) });
}
