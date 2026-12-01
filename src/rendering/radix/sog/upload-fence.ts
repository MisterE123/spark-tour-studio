/** At most one streamed XR upload is outstanding on the renderer's GPU queue. */
export class SogUploadFence {
  private pending?: {queue: GPUQueue};

  tryUpload(queue: GPUQueue, upload: () => boolean): boolean {
    if (this.pending?.queue === queue || !upload()) return false;
    const ticket = {queue};
    this.pending = ticket;
    const release = () => { if (this.pending === ticket) this.pending = undefined; };
    void queue.onSubmittedWorkDone().then(release, release);
    return true;
  }
}
