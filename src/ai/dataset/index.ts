import { TEMPLATE_ENTRIES } from './fromTemplates';
import { HANDMADE } from './handmade';
import { IMPORTED } from './imported';
import type { DatasetEntry } from './types';

export const DATASET: DatasetEntry[] = [...TEMPLATE_ENTRIES, ...HANDMADE, ...IMPORTED];
/** Entries the model may see as examples (holdout entries are kept for evaluation only). */
export const EXAMPLES = DATASET.filter((e) => !e.holdout);
export const EVAL_SET = DATASET.filter((e) => e.holdout);
export type { DatasetEntry } from './types';
