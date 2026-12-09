/**
 * usePageMeta — updates <title>, meta description, og:*, twitter:* and favicon
 * dynamically for a given page. Restores the original index.html values on unmount.
 *
 * Usage:
 *   usePageMeta({ title, description, image, url })
 *
 * Pass only the fields you want to override; omit the rest to leave them unchanged.
 */


function getMeta(attr, value) {
  return document.querySelector(`meta[${attr}="${value}"]`);
}

function setMeta(attr, key, content) {
  let el = getMeta(attr, key);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  const prev = el.getAttribute('content');
  el.setAttribute('content', content);
  return prev; // returns previous value so we can restore
}

function removeMeta(attr, key) {
  const el = getMeta(attr, key);
  if (el) el.remove();
}

const ICON_SELECTOR = 'link[rel~="icon"], link[rel="apple-touch-icon"]';

/**
 * Point EVERY favicon link (icon, shortcut icon, apple-touch-icon, all sizes)
 * at `href`, so no stale icon can win the browser's selection.
 * Returns a function that restores the original hrefs.
 */
function swapAllFavicons(href) {
  const links = [...document.querySelectorAll(ICON_SELECTOR)];
  if (!links.length) {
    const el = document.createElement('link');
    el.rel = 'icon';
    document.head.appendChild(el);
    links.push(el);
  }
  const prev = links.map((el) => [el, el.getAttribute('href'), el.getAttribute('type')]);
  links.forEach((el) => {
    el.setAttribute('href', href);
    el.removeAttribute('type'); // let the browser sniff (shop logos may be jpg/webp)
  });
  return () => prev.forEach(([el, h, t]) => {
    if (h !== null) el.setAttribute('href', h); else el.removeAttribute('href');
    if (t !== null) el.setAttribute('type', t);
  });
}

/**
 * Load an image via canvas to get a same-origin data: URL.
 * Browsers block cross-origin URLs set directly on <link rel="icon">,
 * but a canvas-drawn data: URL works regardless of the image's origin.
 */
function toFaviconDataUrl(src, size = 64) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        canvas.getContext('2d').drawImage(img, 0, 0, size, size);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(src); // fallback to raw URL if canvas tainted
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

import { useEffect } from 'react';

export function usePageMeta({ title, description, image, url } = {}) {
  useEffect(() => {
    const restores = [];

    // --- title ---
    const prevTitle = document.title;
    if (title) document.title = title;

    // --- description ---
    if (description) {
      const prev = setMeta('name', 'description', description);
      restores.push(() => prev !== null ? setMeta('name', 'description', prev) : removeMeta('name', 'description'));
    }

    // --- og:title ---
    if (title) {
      const prev = setMeta('property', 'og:title', title);
      restores.push(() => prev !== null ? setMeta('property', 'og:title', prev) : removeMeta('property', 'og:title'));
    }

    // --- og:description ---
    if (description) {
      const prev = setMeta('property', 'og:description', description);
      restores.push(() => prev !== null ? setMeta('property', 'og:description', prev) : removeMeta('property', 'og:description'));
    }

    // --- og:url ---
    if (url) {
      const prev = setMeta('property', 'og:url', url);
      restores.push(() => prev !== null ? setMeta('property', 'og:url', prev) : removeMeta('property', 'og:url'));
    }

    // --- og:image / twitter:image ---
    if (image) {
      const prevOg = setMeta('property', 'og:image', image);
      restores.push(() => prevOg !== null ? setMeta('property', 'og:image', prevOg) : removeMeta('property', 'og:image'));

      const prevTw = setMeta('name', 'twitter:image', image);
      restores.push(() => prevTw !== null ? setMeta('name', 'twitter:image', prevTw) : removeMeta('name', 'twitter:image'));
    }

    // --- twitter:title ---
    if (title) {
      const prev = setMeta('name', 'twitter:title', title);
      restores.push(() => prev !== null ? setMeta('name', 'twitter:title', prev) : removeMeta('name', 'twitter:title'));
    }

    // --- twitter:description ---
    if (description) {
      const prev = setMeta('name', 'twitter:description', description);
      restores.push(() => prev !== null ? setMeta('name', 'twitter:description', prev) : removeMeta('name', 'twitter:description'));
    }

    // --- favicons — every icon link → shop logo, upgraded to a canvas data: URL
    //     once loaded (bypasses cross-origin restrictions on <link rel="icon">) ---
    if (image) {
      let cancelled = false;
      const restoreIcons = swapAllFavicons(image);
      restores.push(() => { cancelled = true; restoreIcons(); });
      toFaviconDataUrl(image, 64).then((dataUrl) => {
        if (!cancelled) swapAllFavicons(dataUrl);
      });
    }

    return () => {
      // Restore title
      document.title = prevTitle;
      // Restore all metas and favicons
      restores.forEach((fn) => fn());
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, description, image, url]);
}
