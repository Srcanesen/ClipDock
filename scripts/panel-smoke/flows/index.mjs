import baseline from '../scenario.mjs';
import a from './a-search.mjs';
import b from './b-chapters.mjs';
import c from './c-manual-range.mjs';
import d from './d-download-only.mjs';
import e from './e-add-to-timeline.mjs';
import f from './f-same-source.mjs';
import g from './g-stop-retry.mjs';
import h from './h-m3u8-fallback.mjs';
import i from './i-history.mjs';
import j from './j-restart.mjs';
import k from './k-profiles.mjs';
import l from './l-narrow-width.mjs';
import m from './m-sources.mjs';
import realDownload from './real-download.mjs';
import errorState from './error-state.mjs';

export const SCENARIOS = [baseline, a, b, c, d, e, f, g, h, i, j, k, l, m, realDownload, errorState];
