import { DEFAULT_ORIGIN, SITE_BRAND, getSeoMetaForPath, normalizeSeoPath } from '../data/seoCatalog.js';

function escapeHtmlAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function resolveRequestOrigin(req) {
  const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  const forwardedHost = String(req?.headers?.['x-forwarded-host'] || '')
    .split(',')[0]
    .trim();
  const host = forwardedHost || String(req?.headers?.host || '').trim();
  if (!host) return DEFAULT_ORIGIN;
  const proto = forwardedProto || (host.includes('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${proto}://${host}`;
}

function buildStructuredData(meta, canonicalUrl, absoluteImageUrl) {
  if (meta.ogType === 'article' && meta.slug) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: meta.ogTitle,
      description: meta.description,
      image: [absoluteImageUrl],
      datePublished: meta.publishedDate || '2026-12-18',
      author: {
        '@type': 'Person',
        name: meta.author || 'Dapo Amusun',
      },
      publisher: {
        '@type': 'Organization',
        name: SITE_BRAND,
      },
      mainEntityOfPage: canonicalUrl,
    };
  }

  if (meta.id) {
    return {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: meta.ogTitle,
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'Web',
      description: meta.description,
      url: canonicalUrl,
      image: absoluteImageUrl,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'NGN',
      },
    };
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_BRAND,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Web',
    description: meta.description,
    url: canonicalUrl,
    image: absoluteImageUrl,
    offers: {
      '@type': 'Offer',
      price: '5000',
      priceCurrency: 'NGN',
    },
  };
}

/**
 * Injects route-specific OpenGraph, Twitter/X, WhatsApp, canonical, and JSON-LD metadata
 * into index.html on the server so link previews work without client JS execution.
 */
export function injectSeoMetaIntoHtml(htmlTemplate, rawRoutePath, origin = DEFAULT_ORIGIN) {
  const cleanOrigin = String(origin || DEFAULT_ORIGIN).replace(/\/+$/, '');
  const normalizedPath = normalizeSeoPath(rawRoutePath);
  const meta = getSeoMetaForPath(normalizedPath);

  const canonicalUrl = `${cleanOrigin}${meta.path === '/' ? '/' : meta.path}`;
  const absoluteImageUrl = `${cleanOrigin}${meta.ogImage}`;
  const jsonLd = JSON.stringify(buildStructuredData(meta, canonicalUrl, absoluteImageUrl)).replace(
    /</g,
    '\\u003c'
  );

  const seoBlock = [
    `<title>${escapeHtmlText(meta.title)}</title>`,
    `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`,
    `<meta property="og:type" content="${escapeHtmlAttr(meta.ogType)}" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(SITE_BRAND)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(meta.ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(meta.description)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(absoluteImageUrl)}" />`,
    `<meta property="og:image:secure_url" content="${escapeHtmlAttr(absoluteImageUrl)}" />`,
    `<meta property="og:image:type" content="image/jpeg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(meta.ogImageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(meta.ogTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(meta.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(absoluteImageUrl)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtmlAttr(meta.ogImageAlt)}" />`,
    `<script type="application/ld+json">${jsonLd}</script>`,
  ].join('\n    ');

  let out = String(htmlTemplate);
  // Strip existing static SEO tags so there are never duplicate og:* or title tags
  out = out.replace(/<title>[\s\S]*?<\/title>/i, '');
  out = out.replace(/<link\s+rel=["']canonical["'][^>]*>/gi, '');
  out = out.replace(/<meta\s+name=["']description["'][^>]*>/gi, '');
  out = out.replace(/<meta\s+property=["']og:[^"']+["'][^>]*>/gi, '');
  out = out.replace(/<meta\s+name=["']twitter:[^"']+["'][^>]*>/gi, '');
  out = out.replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>/gi, '');

  if (out.includes('</head>')) {
    return out.replace('</head>', `    ${seoBlock}\n  </head>`);
  }
  return `${seoBlock}\n${out}`;
}
