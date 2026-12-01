import type {SplatRenderer as RadixRenderer, SplatView, SplatViewOptions} from './vendor/radix.module.js';

interface CpuSortFailure {
  readonly error: unknown;
  readonly attempts: number;
  /** Next eligible retry in performance.now() time. */
  readonly retryAt: number;
}

type CpuOrderView = SplatView & {readonly sortFailure?: CpuSortFailure};

export declare class SplatRenderer extends RadixRenderer {
  view?: CpuOrderView;
  viewFor(key: unknown, options?: SplatViewOptions): CpuOrderView;
}
