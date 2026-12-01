import {Quaternion, Vector3} from 'three';
import {SplatCollection, SplatRenderer as RadixRenderer, SplatView as RadixView} from './vendor/radix.module.js';

const FIRST_RETRY_MS = 100;
const MAX_RETRY_MS = 2000;

// Keep the upstream projection, GPU readback and worker sort. The view owns
// when their result can be displayed and when a rejected request runs again.
class CpuOrderView extends RadixView {
  orderEpoch = 0;
  sortFailure;
  retryTimer;

  get collection() {
    return super.collection;
  }

  set collection(collection) {
    this.collectionChanged(collection ?? this.splats.collection);
    super.collection = collection;
  }

  collectionChanged(collection) {
    if (collection.count === 0) {
      const requested = this.sortRequested;
      this.dropOrders();
      this.sortRequested = requested;
    } else if (this.sortFailure && this.sortFailure.collection !== collection) {
      this.clearSortFailure();
    }
  }

  dropOrders() {
    this.orderEpoch++;
    if (this.orderArrays) {
      this.splats.unbindOrder(this.orderArrays);
      this.orderArrays.dispose();
      this.orderArrays = undefined;
    }
    super.dropOrders();
    this.sortedFrom = undefined;
    this.clearSortFailure();
  }

  dispose() {
    if (this.disposed) return;
    this.dropOrders();
    super.dispose();
  }

  autoSortStep(camera) {
    if (this.autoSorting) return;
    const settings = this.splats.settingsOf(this);
    const {collection, sortBits, autoSort} = settings;
    if (collection.count === 0) return;
    if (this.sortFailure && this.sortFailure.bits !== sortBits) this.clearSortFailure();
    if (this.sortFailure) {
      if (performance.now() < this.sortFailure.retryAt) return;
    } else if (!(this.sortRequested || autoSort && this.needsSort(camera, settings, autoSort))) {
      return;
    }

    this.sortRequested = false;
    camera.updateMatrixWorld();
    const position = new Vector3();
    const quaternion = new Quaternion();
    camera.matrixWorld.decompose(position, quaternion, new Vector3());
    const eye = camera.isArrayCamera && camera.cameras.length > 0 ? camera.cameras[0] : camera;
    const from = {
      collection,
      bits: sortBits,
      position,
      quaternion,
      projection: [...eye.projectionMatrix.elements],
      matrices: collection.objects.map(({object}) => [...SplatCollection.matrixWorldOf(object).elements]),
    };
    this.autoSorting = true;
    void this.finishAutoSort(camera, from, this.orderEpoch);
  }

  async finishAutoSort(camera, from, epoch) {
    let order;
    try {
      order = await this.sort(camera);
      if (epoch === this.orderEpoch && this.apply(order)) {
        this.sortedFrom = from;
        this.clearSortFailure();
      }
    } catch (error) {
      if (order && this.pending.delete(order.version)) {
        if (this.landed === order.version) this.landed = 0;
        this.splats.updateLive();
      }
      const {collection, sortBits} = this.splats.settingsOf(this);
      if (epoch === this.orderEpoch && collection === from.collection && sortBits === from.bits) {
        this.scheduleRetry(from, error);
        return;
      }
    } finally {
      this.autoSorting = false;
    }
    if (!this.disposed && this.splats.sortMode === 'cpu' && this.splats.settingsOf(this).collection.count > 0) {
      this.splats.onInvalidate?.(this);
    }
  }

  scheduleRetry({collection, bits}, error) {
    const attempts = (this.sortFailure?.attempts ?? 0) + 1;
    this.clearSortFailure();
    const delay = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (attempts - 1));
    const failure = this.sortFailure = {collection, bits, error, attempts, retryAt: performance.now() + delay};
    console.error('SplatView autoSort:', error);
    if (!this.splats.onInvalidate) return;
    const invalidate = () => {
      if (this.sortFailure !== failure) return;
      const remaining = failure.retryAt - performance.now();
      if (remaining > 0) {
        this.retryTimer = setTimeout(invalidate, Math.ceil(remaining));
      } else {
        this.retryTimer = undefined;
        this.splats.onInvalidate?.(this);
      }
    };
    this.retryTimer = setTimeout(invalidate, delay);
  }

  clearSortFailure() {
    this.sortFailure = undefined;
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
  }
}

// Radix 0.0.1 exposes these methods and fields at runtime even where its
// declarations mark them private. Check the view lifecycle when upgrading.
export class SplatRenderer extends RadixRenderer {
  get collection() {
    return super.collection;
  }

  set collection(collection) {
    for (const view of this.views.values()) {
      if (view.collection === undefined) view.collectionChanged(collection);
    }
    super.collection = collection;
  }

  get sortMode() {
    return super.sortMode;
  }

  set sortMode(mode) {
    if (mode === super.sortMode) return;
    this.preparedAt = -1;
    super.sortMode = mode;
  }

  viewFor(key, options) {
    if (!this.disposed && !this.views.has(key)) this.views.set(key, new CpuOrderView(this, key));
    return super.viewFor(key, options);
  }

  unbindOrder(arrays) {
    if (this.orderReader.channels.index.node.value !== arrays.bundle('indices').channels.index.texture) return;
    this.orderReader.bind();
    this.orderCount.value = 0;
    this.geometry.instanceCount = 0;
    this.preparedAt = -1;
  }

  update(camera) {
    super.update(camera);
    if (this.geometry.instanceCount === 0) this.geometry.setIndirect(null);
  }
}
