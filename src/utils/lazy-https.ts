import type * as Https from 'node:https';
import { createRequire } from 'node:module';

// node:https, loaded the first time a request is made. An ES import of
// node:https or node:http makes Node fill in all of node:http's exports, and
// one of them loads undici: about 20 ms on every status line draw, which
// mostly makes no request at all. require() takes the module as it is.

const require = createRequire(import.meta.url);
let https: typeof Https | null = null;

export function getHttps(): typeof Https {
    https ??= require('node:https') as typeof Https;
    return https;
}
