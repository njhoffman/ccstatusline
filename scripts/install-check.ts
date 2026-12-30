// just install-check: exit 1, naming the first problem, when the local
// install isn't current (src/utils/install-check.ts, which ccstatusline
// doctor asks as well). The bin directory comes from the justfile.

import {
    checkInstall,
    findCheckoutRoot
} from '../src/utils/install-check';

const [binDir] = process.argv.slice(2);
const root = findCheckoutRoot(process.cwd());
if (root === null) {
    console.error('install-check: not in a ccstatusline checkout');
    process.exit(1);
}
const [problem] = checkInstall(root, { binDir });
if (problem) {
    console.error(`install-check: ${problem.message}`);
    process.exit(1);
}
