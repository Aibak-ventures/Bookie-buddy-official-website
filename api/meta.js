/**
 * Vercel Serverless Function — /api/meta
 *
 * ALL /shop/* requests are rewritten here (vercel.json).
 *
 * - Bots (search, social, AI/LLM crawlers) → fetch shop info, patch index.html
 *   with shop title/OG tags, canonical, LocalBusiness JSON-LD and crawlable
 *   shop content, return it
 * - Real browsers → serve index.html (React Router handles the route)
 *
 * Home-only blocks in index.html (canonical → "/", home JSON-LD, home static
 * content) are wrapped in <!-- bb:home-only:start --> … <!-- bb:home-only:end -->
 * and stripped here so shop pages never canonicalise to the homepage.
 *
 * Reads dist/index.html from the filesystem to avoid HTTP fetch loops.
 */

import fs   from 'fs';
import path from 'path';

const API_BASE  = 'https://flutter.bookiebuddy.in';
const SITE_URL  = 'https://bookiebuddy.in';

const BOT_PATTERNS = [
  // Social / link previews
  'facebookexternalhit', 'facebot', 'twitterbot', 'whatsapp',
  'telegrambot', 'slackbot', 'linkedinbot', 'discordbot',
  'pinterest', 'vkshare', 'embedly', 'iframely', 'preview', 'socialflow',
  // Search engines
  'googlebot', 'google-inspectiontool', 'bingbot', 'applebot', 'duckduckbot',
  'yandexbot', 'baiduspider', 'developers.google.com', 'w3c_validator',
  // SEO tools
  'rogerbot', 'semrushbot', 'ahrefsbot',
  // AI / LLM crawlers and answer engines
  'gptbot', 'oai-searchbot', 'chatgpt-user', 'claudebot', 'claude-searchbot',
  'claude-user', 'anthropic-ai', 'perplexitybot', 'perplexity-user',
  'google-extended', 'meta-externalagent', 'meta-externalfetcher',
  'amazonbot', 'duckassistbot', 'youbot', 'cohere-ai', 'ccbot', 'mistralai-user',
];

function isBot(ua = '') {
  const lower = ua.toLowerCase();
  return BOT_PATTERNS.some((p) => lower.includes(p));
}

function escHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** JSON for embedding inside <script> — prevents </script> breakout. */
function jsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

const HOME_ONLY_RE = /<!--\s*bb:home-only:start[\s\S]*?bb:home-only:end\s*-->/g;

function stripHomeOnly(html) {
  return html.replace(HOME_ONLY_RE, '');
}

function withCanonical(html, url) {
  return html.replace('</head>', `  <link rel="canonical" href="${escHtml(url)}" />\n</head>`);
}

function patchHtml(html, { title, description, image, imageAlt, url, canonical, schema, bodyHtml }) {
  let out = html;

  const setTag = (attr, key, val) => {
    // Match content="…" or content='…' with the same quote on both ends, so
    // apostrophes inside a double-quoted value don't truncate the match.
    const re = new RegExp(`(<meta\\s+${attr}=["']${key}["']\\s+content=)(["'])[\\s\\S]*?\\2`, 'i');
    if (re.test(out)) {
      out = out.replace(re, (_m, pre) => `${pre}"${escHtml(val)}"`);
    } else {
      out = out.replace('</head>', `  <meta ${attr}="${key}" content="${escHtml(val)}" />\n</head>`);
    }
  };

  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${escHtml(title)}</title>`);

  setTag('property', 'og:title',            title);
  setTag('property', 'og:description',      description);
  setTag('property', 'og:url',              url);
  setTag('property', 'og:type',             'website');
  setTag('name',     'description',         description);
  setTag('name',     'twitter:card',        'summary_large_image');
  setTag('name',     'twitter:title',       title);
  setTag('name',     'twitter:description', description);

  if (image) {
    setTag('property', 'og:image',      image);
    setTag('name',     'twitter:image', image);
    if (imageAlt) setTag('property', 'og:image:alt', imageAlt);
  }

  if (canonical) out = withCanonical(out, canonical);

  if (schema) {
    out = out.replace(
      '</head>',
      `  <script type="application/ld+json">${jsonLd(schema)}</script>\n</head>`,
    );
  }

  if (bodyHtml) {
    out = out.replace(/<div id="root">\s*<\/div>/, `<div id="root">${bodyHtml}</div>`);
  }

  return out;
}

/** Build LocalBusiness + Breadcrumb JSON-LD from the shop API payload. */
function buildShopSchema(shop, services, shopUrl) {
  const address = {
    '@type':          'PostalAddress',
    streetAddress:    [shop.address, shop.place].filter(Boolean).join(', ') || undefined,
    addressLocality:  shop.city    || undefined,
    addressRegion:    shop.state   || undefined,
    postalCode:       shop.pincode ? String(shop.pincode) : undefined,
    addressCountry:   'IN',
  };

  const business = {
    '@type':     'LocalBusiness',
    '@id':       `${shopUrl}#business`,
    name:        shop.name,
    url:         shopUrl,
    image:       shop.img || undefined,
    logo:        shop.img || undefined,
    telephone:   shop.phone || undefined,
    email:       shop.email || undefined,
    address,
    description: `${shop.name} is a rental business${shop.city ? ` in ${shop.city}` : ''}. Check availability and book online via BookieBuddy.`,
    potentialAction: {
      '@type': 'ReserveAction',
      target:  shopUrl,
      name:    `Book at ${shop.name}`,
    },
  };

  if (services.length) {
    business.makesOffer = services.slice(0, 30).map((s) => ({
      '@type':      'Offer',
      itemOffered:  { '@type': 'Service', name: s.service_name, description: s.description || undefined },
    }));
  }

  return {
    '@context': 'https://schema.org',
    '@graph': [
      business,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'BookieBuddy', item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: shop.name,     item: shopUrl },
        ],
      },
    ],
  };
}

/** Plain semantic HTML for crawlers that don't execute JS. React replaces it on mount. */
function buildShopBody(shop, services, shopUrl) {
  const addr = [shop.address, shop.place, shop.city, shop.state, shop.pincode]
    .filter(Boolean).map(escHtml).join(', ');
  const serviceItems = services
    .slice(0, 30)
    .map((s) => `<li>${escHtml(s.service_name)}${s.description ? ` — ${escHtml(s.description)}` : ''}</li>`)
    .join('');

  return `
    <main>
      <h1>${escHtml(shop.name)}${shop.city ? ` — Rentals in ${escHtml(shop.city)}` : ''}</h1>
      <p>Check availability and book rentals from ${escHtml(shop.name)} online. Pick your dates, browse available items and book instantly.</p>
      ${addr ? `<p>Address: ${addr}</p>` : ''}
      ${shop.phone ? `<p>Phone: ${escHtml(shop.phone)}</p>` : ''}
      ${serviceItems ? `<h2>Services</h2><ul>${serviceItems}</ul>` : ''}
      <p><a href="${escHtml(shopUrl)}">Book at ${escHtml(shop.name)}</a></p>
      <p>Online booking powered by <a href="${SITE_URL}/">BookieBuddy — rental management software</a>.</p>
    </main>`;
}

// Read dist/index.html once at cold start — Vercel serves from dist/
const INDEX_PATH = path.join(process.cwd(), 'dist', 'index.html');
let baseHtml = '';
try {
  baseHtml = fs.readFileSync(INDEX_PATH, 'utf-8');
} catch {
  baseHtml = '<!doctype html><html><head><title>BookieBuddy</title></head><body><div id="root"></div></body></html>';
}
const shopBaseHtml = stripHomeOnly(baseHtml);

export default async function handler(req, res) {
  const ua                              = req.headers['user-agent'] || '';
  const { token, results, path: origPath } = req.query;

  if (!token) {
    res.status(400).send('Missing token');
    return;
  }

  const isResults = results === '1';
  const pageUrl   = `${SITE_URL}${origPath || '/'}`;
  // Results pages are filter views of the shop page — canonicalise to the shop page.
  const shopUrl   = isResults ? pageUrl.replace(/\/results\/?$/, '') : pageUrl;

  // Real browser — serve index.html, React Router handles the route
  if (!isBot(ua)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(withCanonical(shopBaseHtml, shopUrl));
    return;
  }

  // Bot — fetch shop data from API
  let shop = null;
  let services = [];
  let isOrganization = false;
  let notFound = false;
  try {
    const apiRes = await fetch(
      `${API_BASE}/api/v3/public/shops/${encodeURIComponent(token)}/info/`,
      { headers: { Accept: 'application/json' }, redirect: 'follow' },
    );
    const json = await apiRes.json();
    console.log('[meta] shop API status:', apiRes.status, 'token:', token, 'shop:', json?.data?.shop?.name ?? 'null');
    notFound = apiRes.status === 404;
    if (apiRes.ok) {
      shop     = json?.data?.shop ?? null;
      const rawServices = json?.data?.services ?? [];
      // Same detection as shopSlice: org (associated-shops) tokens return grouped services
      isOrganization = Array.isArray(rawServices[0]?.service_ids);
      services = rawServices.filter((s) => s?.service_name);
    }
  } catch (e) { console.error('[meta] shop API error:', e.message); }

  if (!shop) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    // Only a definite "shop not found" is a 404; transient API errors stay 200
    // so a temporary outage never gets real shop pages de-indexed.
    if (notFound) res.setHeader('X-Robots-Tag', 'noindex');
    res.status(notFound ? 404 : 200).send(shopBaseHtml);
    return;
  }

  // Organization / associated-shops URLs: keep the original title, description
  // and image exactly as before — no SEO title rewrite, schema or injected body.
  if (isOrganization) {
    const orgMeta = {
      title: isResults
        ? `${shop.name} — Check Available Items`
        : `${shop.name}`,
      description: isResults
        ? `See what's available to rent at ${shop.name}. Filter by date and book instantly on BookieBuddy.`
        : `Browse and book from ${shop.name} on BookieBuddy`,
      image:     shop.img || null,
      url:       pageUrl,
      canonical: shopUrl,
    };
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(patchHtml(shopBaseHtml, orgMeta));
    return;
  }

  const where = shop.city ? ` in ${shop.city}` : '';
  const meta = {
    title: isResults
      ? `${shop.name} — Check Available Items`
      : `${shop.name}${where} — Book Rentals Online | BookieBuddy`,
    description: isResults
      ? `See what's available to rent at ${shop.name}${where}. Filter by date and book instantly on BookieBuddy.`
      : `Rent from ${shop.name}${where}. Check availability for your dates and book online instantly on BookieBuddy.`,
    image:     shop.img || null,
    imageAlt:  shop.name,
    url:       pageUrl,
    canonical: shopUrl,
    schema:    buildShopSchema(shop, services, shopUrl),
    bodyHtml:  buildShopBody(shop, services, shopUrl),
  };

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(patchHtml(shopBaseHtml, meta));
}
