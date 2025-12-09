#!/usr/bin/env node
// Puppeteer-based sitemap scraper
// Load .env first so process.env values are available as fallbacks for CLI options
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { XMLParser } = require('fast-xml-parser');
const fetch = globalThis.fetch || require('node-fetch');
const puppeteer = require('puppeteer-core');
const argv = require('minimist')(process.argv.slice(2));
const { execSync } = require('child_process');

// dotenv loads .env at startup; CLI flags override these values

function usageAndExit(msg) {
  if (msg) console.error(msg);
  console.log(`Usage: node src/scraper.js --sitemap <sitemap URL> --selector "<css selector>" [--limit N] [--out file.csv] [--exec /path/to/chrome] [--exclude pattern]`);
  process.exit(msg ? 1 : 0);
}

async function readSitemapText(sitemapUrl) {
  if (!/^https?:\/\//i.test(sitemapUrl)) throw new Error('sitemap must be an http(s) URL');
  const res = await fetch(sitemapUrl);
  if (!res.ok) throw new Error(`Failed to fetch sitemap: ${res.status}`);
  const text = await res.text();
  return { text, baseUrl: sitemapUrl };
}

function parseSitemapXml(xmlText, baseUrl) {
  const parser = new XMLParser({ ignoreAttributes: false });
  const j = parser.parse(xmlText);
  const urls = [];
  if (j.urlset && j.urlset.url) {
    const u = j.urlset.url;
    const addLoc = (loc) => {
      if (!loc) return;
      try {
        const resolved = new URL(loc, baseUrl).href;
        urls.push(resolved);
      } catch (e) {
        urls.push(String(loc));
      }
    };
    if (Array.isArray(u)) {
      for (const entry of u) if (entry.loc) addLoc(entry.loc);
  // puppeteer-core requires a Chromium/Chrome executable path. Try --exec, env var (EXEC or PUPPETEER_EXECUTABLE_PATH), or auto-detect common locations.
      if (u.loc) addLoc(u.loc);
    }
  }
  return urls;
}

function toCsv(rows) {
  const head = ['page_url', 'parent_selector', 'parent_index', 'child_index', 'child_tag', 'classes', 'data_attrs_json'];
  const escape = (s) => {
    if (s === null || s === undefined) return '';
    const str = String(s);
    if (/[",\n]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
    return str;
  };
  const lines = [head.join(',')];
  for (const r of rows) {
    lines.push([
      escape(r.page_url),
      escape(r.parent_selector),
      escape(r.parent_index),
      escape(r.child_index),
      escape(r.child_tag),
      escape((r.classes || []).join(' ')),
      escape(JSON.stringify(r.data_attrs || {}))
    ].join(','));
  }
  return lines.join('\n');
}

async function run() {
  const sitemap = argv.sitemap || process.env.SITEMAP;
  const selector = argv.selector || process.env.SELECTOR;
  const limit = argv.limit ? Number(argv.limit) : (process.env.LIMIT ? Number(process.env.LIMIT) : 10);
  const out = argv.out || process.env.OUT || 'output.csv';

  if (!sitemap || !selector) usageAndExit('Missing required --sitemap or --selector');

  console.log(`Fetching sitemap: ${sitemap}`);
  const { text: xml, baseUrl } = await readSitemapText(sitemap);
  const urls = parseSitemapXml(xml, baseUrl);
  if (!urls.length) console.warn('No URLs found in sitemap.');
  // handle excludes (substring or /regex/). --exclude can be provided multiple times or as a comma-separated string.
  const rawExcludes = argv.exclude || argv.excludes || process.env.EXCLUDE || process.env.EXCLUDES || [];
  const excludeArgs = Array.isArray(rawExcludes) ? rawExcludes : String(rawExcludes).split(',').map(s => s.trim()).filter(Boolean);
  const excludePatterns = excludeArgs.map(e => {
    if (!e) return null;
    if (/^\/.+\/$/.test(e)) {
      try { return { type: 'regex', re: new RegExp(e.slice(1, -1)) }; } catch (err) { return { type: 'substr', v: e }; }
    }
    return { type: 'substr', v: e };
  }).filter(Boolean);

  const filtered = urls.filter(u => {
    if (!excludePatterns.length) return true;
    for (const p of excludePatterns) {
      if (p.type === 'regex' && p.re.test(u)) return false;
      if (p.type === 'substr' && u.includes(p.v)) return false;
    }
    return true;
  });
  const targets = filtered.slice(0, limit);
  console.log(`Found ${urls.length} urls; scanning first ${targets.length}`);

  const results = [];
  // puppeteer-core requires a Chromium/Chrome executable path. Try --exec, env var, or auto-detect common locations.
  let execPath = argv.exec || process.env.EXEC || process.env.PUPPETEER_EXECUTABLE_PATH;
  function tryCmd(cmd) {
    try {
      const p = execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (p) return p.split('\n')[0];
    } catch (e) {
      return null;
    }
    return null;
  }

  function findChromeExecutable() {
    // Try explicit platform 'which'/'where' first
    if (process.platform === 'win32') {
      const where = tryCmd('where chrome || where "Google Chrome"');
      if (where) return where;
      // common Program Files paths
      const candidates = [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        'C:/Program Files/Chromium/Application/chrome.exe'
      ];
      for (const c of candidates) if (fs.existsSync(c)) return c;
    } else {
      // unix-like: try which for chrome/chromium
      const whichChrome = tryCmd('which google-chrome || which google-chrome-stable || which chromium-browser || which chromium || which chrome');
      if (whichChrome) return whichChrome;
      const candidates = [
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium-browser',
        '/usr/bin/chromium',
        '/snap/bin/chromium',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium'
      ];
      for (const c of candidates) if (fs.existsSync(c)) return c;
    }
    return null;
  }

  if (!execPath) {
    execPath = findChromeExecutable();
    if (execPath) console.log(`Auto-detected Chrome/Chromium at: ${execPath}`);
  }
  if (!execPath) {
    console.error('Error: No Chrome/Chromium executable found. Provide --exec "/path/to/chrome" or set PUPPETEER_EXECUTABLE_PATH.');
    console.error('Common install commands (Ubuntu/Debian): sudo apt install chromium chromium-browser or sudo snap install chromium');
    process.exit(2);
  }
  const launchOpts = { executablePath: execPath, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] };
  const browser = await puppeteer.launch(launchOpts);
  try {
    for (let i = 0; i < targets.length; i++) {
      const url = targets[i];
      console.log(`Navigating (${i+1}/${targets.length}): ${url}`);
      const page = await browser.newPage();
      try {
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
        // evaluate on page: gather direct child elements for each parent matching selector
        const pageResults = await page.evaluate((sel) => {
          const out = [];
          const parents = Array.from(document.querySelectorAll(sel));
          parents.forEach((p, pIdx) => {
            const children = Array.from(p.children || []);
            children.forEach((c, cIdx) => {
              const classes = Array.from(c.classList || []);
              const dataAttrs = {};
              Array.from(c.attributes || []).forEach(attr => {
                if (attr.name && attr.name.startsWith('data-')) dataAttrs[attr.name] = attr.value;
              });
              out.push({ parent_index: pIdx, child_index: cIdx, child_tag: c.tagName, classes, data_attrs: dataAttrs });
            });
          });
          return out;
        }, selector);

        for (const r of pageResults) {
          results.push(Object.assign({ page_url: url, parent_selector: selector }, r));
        }
      } catch (err) {
        console.error(`Error navigating ${url}: ${err.message}`);
      } finally {
        try { await page.close(); } catch (e) {}
      }
    }
  } finally {
    await browser.close();
  }

  const csv = toCsv(results);
  const outPath = path.isAbsolute(out) ? out : path.join(process.cwd(), out);
  await fs.promises.writeFile(outPath, csv, 'utf8');
  console.log(`Wrote ${results.length} rows to ${outPath}`);
}

if (require.main === module) {
  run().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

