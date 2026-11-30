interface RefreshSession {
  readonly frameRate?: number | null;
  readonly supportedFrameRates?: Float32Array | null;
  updateTargetFrameRate?(rate: number): Promise<void>;
}

interface RefreshSample {
  time: number;
  frameMs: number;
  context: string | number;
  eligible: boolean;
  atFloor: boolean;
}

export declare class AdaptiveXRRefreshController {
  readonly reduced: boolean;
  configure(session: RefreshSession | null, enabled: boolean): void;
  interrupt(): void;
  sample(sample: RefreshSample): void;
}
