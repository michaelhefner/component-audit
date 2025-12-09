# Sitemap scraper

Small CLI tool that reads a sitemap URL (http/https), navigates each page with Puppeteer, finds elements matching a selector, and records direct child elements' classes and data-* attributes into a CSV.

Usage

Install dependencies:

```bash
npm install
```

Because this project uses `puppeteer-core` it does not download Chromium automatically. You can provide a Chrome/Chromium executable path via the `--exec` flag or the `PUPPETEER_EXECUTABLE_PATH` environment variable. The scraper will also try to auto-detect a browser on common paths if you don't provide one.

Exclude URLs

Use the `--exclude` (or `--excludes`) option to skip URLs that contain a substring or match a regular expression. You can provide the option multiple times, or pass a comma-separated list.

Examples:

- Exclude by substring:

```bash
node src/scraper.js --sitemap "https://example.com/sitemap.xml" --selector ".parent" --exclude "/blog/" --exec "/usr/bin/chromium"
```

- Exclude by regex (wrap pattern in slashes):

```bash
node src/scraper.js --sitemap "https://example.com/sitemap.xml" --selector ".parent" --exclude "/^https:\/\/example.com\/archive/" --exec "/usr/bin/chromium"
```


Run against a sitemap URL:

```bash
node src/scraper.js --sitemap "https://example.com/sitemap.xml" --selector ".parent" --out results.csv --limit 10 --exec "/usr/bin/chromium"
```

Or set the env var:

```bash
export PUPPETEER_EXECUTABLE_PATH="/usr/bin/chromium"
node src/scraper.js --sitemap "https://example.com/sitemap.xml" --selector ".parent"
```

CSV columns: page_url,parent_selector,parent_index,child_index,child_tag,classes,data_attrs_json

Using a .env file

You can place defaults in a `.env` file in the project root — the scraper will load it automatically. Example variables supported:

- SITEMAP — sitemap URL (required unless passed via --sitemap)
- SELECTOR — CSS selector for parent elements (required unless passed via --selector)
- EXEC or PUPPETEER_EXECUTABLE_PATH — path to Chrome/Chromium executable
- LIMIT — number of pages to scan
- OUT — output CSV file
- EXCLUDE or EXCLUDES — comma-separated exclude patterns or multiple --exclude entries

Copy `.env.sample` to `.env` and edit values, or pass values on the CLI to override environment values.
