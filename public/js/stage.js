// Registry for everything placed on the stage during a plating run (piece holders, fractured
// chunks…). One clear() call removes AND disposes every registered object, so nothing can be left
// behind to overlap the next cake. Works with THREE.Object3D-like objects (has removeFromParent /
// traverse / userData) or any plain object with a dispose() method — which keeps it testable in
// plain Node.

function disposeItem(item) {
  if (!item) return;
  if (typeof item.dispose === 'function') {
    try { item.dispose(); } catch (_) {}
    return;
  }
  if (typeof item.removeFromParent === 'function') {
    try { item.removeFromParent(); } catch (_) {}
  }
  if (typeof item.traverse === 'function') {
    item.traverse((o) => {
      if (o && o.isMesh && o.geometry && o.userData && o.userData.cakeGeo && typeof o.geometry.dispose === 'function') {
        try { o.geometry.dispose(); } catch (_) {}
      }
    });
  }
}

export class StageRegistry {
  constructor() { this.items = new Set(); }
  get size() { return this.items.size; }
  has(item) { return this.items.has(item); }
  add(item) { if (item) this.items.add(item); return item; }
  remove(item) {
    if (!item) return false;
    const had = this.items.delete(item);
    if (had) disposeItem(item);
    return had;
  }
  // Removes and disposes every registered object; returns how many were cleaned up.
  clear() {
    let n = 0;
    for (const item of [...this.items]) { disposeItem(item); n++; }
    this.items.clear();
    return n;
  }
}
