/**
 * The look cell-ui's canvases draw in on this page: `ink` on the light theme,
 * whose notes are laid on the ground as ink is (multiplied), and `flat` on the
 * dark, whose notes light it (screened). It follows the theme chosen
 * (`data-theme` on the root) and, where none is, the device's preference.
 */

import { createSubscriber } from 'svelte/reactivity';

const DARK = '(prefers-color-scheme: dark)';

const subscribe = createSubscriber((update) => {
  const media = matchMedia(DARK);
  media.addEventListener('change', update);
  const watch = new MutationObserver(update);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    media.removeEventListener('change', update);
    watch.disconnect();
  };
});

/** `ink` on a light page, `flat` on a dark one. */
export function plotLook(): 'ink' | 'flat' {
  subscribe();
  const chosen = document.documentElement.dataset.theme;
  const dark = chosen ? chosen === 'dark' : matchMedia(DARK).matches;
  return dark ? 'flat' : 'ink';
}
