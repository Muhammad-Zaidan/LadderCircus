import { TEMPLATE_ENTRIES } from './fromTemplates';
import { HANDMADE } from './handmade';
import { IMPORTED } from './imported';
import { synthetic } from './synth';
import { strengthen } from './strengthen';
import type { DatasetEntry } from './types';

export const DATASET: DatasetEntry[] = [...[...TEMPLATE_ENTRIES, ...HANDMADE, ...IMPORTED].map(strengthen), ...synthetic()];
/** Hand-checked entries (templates, handmade, imported): small enough to test exhaustively on every run. */
export const CURATED = DATASET.filter((e) => e.source !== 'synthetic');
export const SYNTHETIC = DATASET.filter((e) => e.source === 'synthetic');
/** Entries the model may see as examples (holdout entries are kept for evaluation only). */
export const EXAMPLES = DATASET.filter((e) => !e.holdout);
export const EVAL_SET = DATASET.filter((e) => e.holdout);
export type { DatasetEntry } from './types';
