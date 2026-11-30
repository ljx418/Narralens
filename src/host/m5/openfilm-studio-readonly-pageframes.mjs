/** Owned Studio read profile. The pinned GET-project handler calls warmFilmPoster
 * after ten seconds, which would create unproved film-duration/pageframe caches.
 * No implicit drawing is allowed during an observation. This affects only the
 * isolated owned child; vendor bytes, explicit frame readers and legacy stay intact.
 * Explicit cache-producing HTTP routes remain refused by the controlled Gateway.
 */
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const vendor=process.env.NARRALENS_OPENFILM_ROOT;
if(!vendor)throw new Error('PINNED_STUDIO_ROOT_MISSING');
const upstream=await import(pathToFileURL(resolve(vendor,'packages/openfilm/studio/server/pageframes.mjs')).href+'?narralens-pageframes-original');
export const {PageFrameError,FILM_PAGE,pageFrame,filmPoster,FILM_DURATION,closePageFrames,pageFacts}=upstream;
/** Deliberately does not schedule work, open a browser, or touch the source. */
export function warmFilmPoster(_root,_base){}
