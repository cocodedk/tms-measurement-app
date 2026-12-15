#!/usr/bin/env node
// Renders docs/index.html once per language into docs/<lang>/index.html, so every translation
// has its own crawlable address (/de/, /fa/, ...) with its own canonical, <title> and meta tags.
// The translations are the `translations` object in docs/index.html's own script; this does at
// build time what that script's setLanguage() does in the browser. English stays at /.
// Run by .github/workflows/pages.yml before the upload; the output is not committed.
// Usage: node scripts/build-lang-pages.mjs [docs-dir]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const SITE = "https://tms.cocode.dk/";
const DEFAULT_LANG = "en";
const TRANSLATIONS_START = "const translations = ";

const docs = process.argv[2] || "docs";
const source = readFileSync(join(docs, "index.html"), "utf8");

const readTranslations = (html) => {
  const start = html.indexOf(TRANSLATIONS_START);
  const end = html.indexOf("};", start);
  if (start < 0 || end < 0) {
    throw new Error("translations object not found in index.html");
  }
  const literal = html.slice(start + TRANSLATIONS_START.length, end + 1);
  return vm.runInNewContext(`(${literal})`);
};

const escapeHtml = (value) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Replaces exactly one match, so a changed index.html fails the build instead of shipping a
// half-translated page.
const replaceOnce = (html, pattern, replacement) => {
  const matches = html.match(new RegExp(pattern.source, "g")) || [];
  if (matches.length !== 1) {
    throw new Error(`expected one match for ${pattern}, found ${matches.length}`);
  }
  return html.replace(pattern, replacement);
};

const setMeta = (html, key, value) =>
  replaceOnce(
    html,
    new RegExp(`(<meta\\s+(?:name|property)="${key}"\\s+content=")[^"]*(")`),
    (_, open, close) => open + escapeHtml(value) + close,
  );

const renderHead = (html, copy, url) => {
  let out = replaceOnce(html, /<html lang="[^"]*">/, `<html lang="${copy.lang}" dir="${copy.dir}">`);
  out = replaceOnce(out, /<title>[^<]*<\/title>/, `<title>${escapeHtml(copy.page_title)}</title>`);
  out = replaceOnce(out, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`);
  out = setMeta(out, "description", copy.meta_description);
  out = setMeta(out, "og:title", copy.page_title);
  out = setMeta(out, "og:description", copy.meta_description);
  out = setMeta(out, "og:url", url);
  out = setMeta(out, "og:image:alt", copy.map_alt);
  out = setMeta(out, "twitter:title", copy.page_title);
  out = setMeta(out, "twitter:description", copy.meta_description);
  out = setMeta(out, "twitter:image:alt", copy.map_alt);
  return out;
};

// Every data-i18n element: its data-i18n-attr attribute, or else its plain-text content.
const renderBody = (html, copy) => {
  let done = 0;
  let out = html.replace(
    /<[a-z]+\b[^>]*\sdata-i18n="([^"]+)"\s+data-i18n-attr="([^"]+)"[^>]*>/g,
    (tag, key, attr) => {
      done += 1;
      const value = copy[key];
      return value ? replaceOnce(tag, new RegExp(`(\\s${attr}=")[^"]*(")`), `$1${escapeHtml(value)}$2`) : tag;
    },
  );
  out = out.replace(
    /(<([a-z0-9]+)\b[^>]*\sdata-i18n="([^"]+)"(?![^>]*data-i18n-attr)[^>]*>)([^<]*)(<\/\2>)/g,
    (whole, open, _name, key, _text, close) => {
      done += 1;
      const value = copy[key];
      return value ? open + escapeHtml(value) + close : whole;
    },
  );
  const expected = (html.match(/\sdata-i18n="/g) || []).length;
  if (done !== expected) {
    throw new Error(`translated ${done} of ${expected} data-i18n elements`);
  }
  return out;
};

const translations = readTranslations(source);
for (const [code, copy] of Object.entries(translations)) {
  if (code === DEFAULT_LANG) {
    continue;
  }
  const url = `${SITE}${code}/`;
  const page = renderBody(renderHead(source, copy, url), copy);
  mkdirSync(join(docs, code), { recursive: true });
  writeFileSync(join(docs, code, "index.html"), page);
  console.log(`wrote ${join(docs, code, "index.html")}`);
}
