const MIN_RATE = 72;
const WINDOW_MS = 1000;
const MAX_FRAME_GAP_MS = 250;
const OVERLOAD_RATIO = 0.95;

export class AdaptiveXRRefreshController {
  #state;
  #lastTime;
  #sampleRate;
  #elapsed = 0;
  #frames = 0;
  #previousCadence;

  get reduced() {
    const state = this.#state;
    return !!state?.owned && state.session.frameRate === state.owned.rate;
  }

  configure(session, enabled) {
    if (session !== (this.#state?.session ?? null)) {
      this.#state = session ? { session, failed: new Set() } : undefined;
      this.interrupt();
    }

    const state = this.#state;
    if (!state || state.enabled === enabled) return;
    state.enabled = enabled;
    this.interrupt();
    if (!enabled) {
      state.release = true;
      this.#restore(state);
    }
  }

  interrupt() {
    this.#lastTime = undefined;
    this.#sampleRate = undefined;
    this.#elapsed = 0;
    this.#frames = 0;
    this.#previousCadence = undefined;
  }

  sample({ time, frameMs, context, eligible, atFloor }) {
    const state = this.#state;
    if (!state?.enabled || !eligible) {
      this.interrupt();
      return;
    }

    if (state.context !== context) {
      const sceneChanged = state.context !== undefined;
      state.context = context;
      this.interrupt();
      if (sceneChanged) {
        state.release = true;
        this.#restore(state);
      }
    }

    const { session, owned } = state;
    const nominal = session.frameRate;
    if (state.pending || state.release || !Number.isFinite(nominal) || nominal === state.restoringFrom) {
      this.interrupt();
      return;
    }
    state.restoringFrom = undefined;
    if (owned && nominal === owned.rate) owned.applied = true;
    else if (owned && !owned.applied && nominal === owned.from) return;
    else state.owned = undefined;

    if (!atFloor || nominal <= MIN_RATE ||
        typeof session.updateTargetFrameRate !== 'function' || !Number.isFinite(time) ||
        !(frameMs > 0 && frameMs <= MAX_FRAME_GAP_MS)) {
      this.interrupt();
      return;
    }

    const gap = time - this.#lastTime;
    if (nominal !== this.#sampleRate || !(gap > 0 && gap <= MAX_FRAME_GAP_MS)) {
      this.interrupt();
      this.#lastTime = time;
      this.#sampleRate = nominal;
      return;
    }
    this.#lastTime = time;
    this.#frames++;
    this.#elapsed += frameMs;

    if (this.#elapsed < WINDOW_MS) return;
    const cadence = 1000 * this.#frames / this.#elapsed;
    this.#frames = 0;
    this.#elapsed = 0;
    const previousCadence = this.#previousCadence;
    this.#previousCadence = cadence;

    // Both windows must show a material shortfall at the current rate and
    // sustain the candidate. Counting frames over time includes missed frames.
    if (previousCadence === undefined || Math.max(cadence, previousCadence) >= nominal * OVERLOAD_RATIO) return;
    const rates = session.supportedFrameRates;
    const original = state.owned?.original ?? nominal;
    if (!rates?.includes(original) || state.failed.has(original)) return;
    const sustainable = Math.min(cadence, previousCadence);
    let target = 0;
    for (const rate of rates) {
      if (rate >= MIN_RATE && rate <= sustainable + 0.01 && rate < nominal && rate > target && !state.failed.has(rate)) target = rate;
    }
    if (target) void this.#request(state, target, nominal);
  }

  #restore(state) {
    if (state.pending) return;
    state.release = false;
    const { owned, session } = state;
    if (!owned) return;

    const nominal = session.frameRate;
    if (nominal !== owned.rate && (owned.applied || nominal !== owned.from)) {
      state.owned = undefined;
      return;
    }
    if (!state.failed.has(owned.original)) void this.#request(state, owned.original, nominal, true);
  }

  async #request(state, target, from, restore = false) {
    state.pending = true;
    this.interrupt();
    try {
      await state.session.updateTargetFrameRate(target);
      if (this.#state !== state) return;
      // WebXR may resolve before changing frameRate. Wait for the compositor
      // to leave the old nominal rate before collecting evidence after a restore.
      state.restoringFrom = restore && target !== from && state.session.frameRate === from ? from : undefined;
      state.owned = restore ? undefined : {
        original: state.owned?.original ?? from,
        rate: target,
        from,
        applied: state.session.frameRate === target,
      };
    } catch {
      state.failed.add(target);
    } finally {
      state.pending = false;
      if (this.#state === state && state.release) this.#restore(state);
    }
  }
}
