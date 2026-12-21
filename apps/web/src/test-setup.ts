// Loaded once for every component test: `@testing-library/jest-dom`'s matchers.
import '@testing-library/jest-dom/vitest';

// jsdom has no layout, so nothing resizes: a stand-in for what `bind:clientWidth` observes with.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom sees nothing on screen: a stand-in for what cell-ui's plots pause off screen with.
globalThis.IntersectionObserver ??= class {
  readonly root = null;
  readonly rootMargin = '';
  readonly thresholds = [];
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;

// jsdom draws nothing, and says so on every canvas: a test that looks at the drawing spies on this.
if (typeof HTMLCanvasElement !== 'undefined') HTMLCanvasElement.prototype.getContext = () => null;

// jsdom has no media queries: every one unmatched (cell-ui's keys ask whether the pointer is coarse).
if (typeof window !== 'undefined')
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;

// jsdom lays nothing out, so nothing is under a point: cell-ui's keys and pads find the one a finger is on by
// `elementFromPoint`, here the element the latest pointer event was sent to.
if (typeof document !== 'undefined') {
  let pointed: Element | null = null;
  document.addEventListener('pointerdown', (e) => (pointed = e.target as Element), true);
  document.addEventListener('pointermove', (e) => (pointed = e.target as Element), true);
  document.elementFromPoint ??= () => pointed;
}
