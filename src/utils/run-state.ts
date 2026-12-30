import { resetBarTicksThisRun } from '../widgets/shared/styled-bar';

import { resetResolvedExecutables } from './executable-path';
import { resetGitRunState } from './git';
import { resetRenderBudget } from './render-budget';
import { resetTerminalWidthCache } from './terminal';
import { resetUsageMemoryCache } from './usage-fetch';

// State a process keeps in memory for the one status line it renders. The
// render server renders many, for different sessions, terminals and logins,
// so it calls this before each: a render then starts as a new process's
// would. Module state that stays across renders is listed, with why it is
// safe to share, in src/utils/__tests__/run-state.test.ts.

export function resetRunState(): void {
    resetBarTicksThisRun();
    resetGitRunState();
    resetRenderBudget();
    resetResolvedExecutables();
    resetTerminalWidthCache();
    resetUsageMemoryCache();
}
