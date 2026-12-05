// Debris estimate: hauled so far against the planning figure from your debris
// plan or your contractor. (The USACE hurricane estimating formula is not built
// in: its factors could not be checked against a source here.)
import { esc } from './store.js';
const n = (v) => Math.max(0, +v || 0);
export const ESTIMATE = {
  form: (e) => `<div class="row"><label>Planning estimate (CY)<input type="number" min="0" step="1000" data-e="cy" value="${esc(e.cy || '')}" placeholder="From your debris plan or contractor"></label><label>Where it came from<input data-e="src" value="${esc(e.src || '')}" placeholder="Debris plan, Cat 2 scenario"></label></div>`,
  text: (e, hauled = 0) => n(e.cy) ? `${Math.round(hauled).toLocaleString('en-US')} of ${n(e.cy).toLocaleString('en-US')} CY hauled (${Math.round(hauled / n(e.cy) * 100)}%)${e.src ? `. Estimate: ${e.src}` : ''}.` : 'Enter the planning estimate from your debris plan or contractor to track progress against it.',
};
