import { segment } from './segment.js';
self.onmessage = ({ data: { id, image, opts } }) => {
  try {
    const r = segment(image, opts);
    self.postMessage({ id, r }, [r.clean.buffer, ...r.pieces.map((p) => p.mask.buffer)]);
  } catch (e) { self.postMessage({ id, error: String(e) }); }
};
