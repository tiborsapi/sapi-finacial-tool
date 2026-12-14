// Performance test of the multi-language feature. Switching the language
// happens entirely in the browser, so it is measured in a real browser: the
// time from choosing a language until the translated page has been painted.
const { chromium } = require('playwright');

const BASE_URL = process.env.BASE_URL || 'http://localhost:8081';
const SWITCHES = 30;
const LIMIT_MS = 500;
const PREFIX = 'perf-language';
const HEADINGS = { en: 'Income', hu: 'Bevételek' };

const percentile = (values, share) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * share) - 1];

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const created = [];
  try {
    // A full first page (8 rows), so there is real content to translate.
    for (let index = 0; index < 8; index += 1) {
      const response = await page.request.post(`${BASE_URL}/api/incomes`, {
        data: {
          amount_cents: 123450,
          source: `${PREFIX}-${index}`,
          category: 'Salary',
          description: null,
          received_on: '2026-01-15',
        },
      });
      if (response.status() !== 201) throw new Error(`Seeding failed: ${response.status()}`);
      created.push((await response.json()).id);
    }

    await page.goto(BASE_URL);
    await page.getByLabel('Search income').fill(PREFIX);
    await page.waitForFunction(() => document.querySelectorAll('tbody .amount-cell').length === 8);
    await page.waitForLoadState('networkidle');

    let apiRequests = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests += 1;
    });

    const durations = [];
    for (let index = 0; index < SWITCHES; index += 1) {
      const language = index % 2 === 0 ? 'hu' : 'en';
      durations.push(
        await page.evaluate(
          async ({ language, heading }) => {
            const select = document.querySelector('select[aria-label="Language"], select[aria-label="Nyelv"]');
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            const start = performance.now();
            select.value = language;
            select.dispatchEvent(new Event('change', { bubbles: true }));
            while (!document.querySelector('h1').textContent.startsWith(heading)) {
              if (performance.now() - start > 5000) throw new Error('The page was not translated');
              await frame();
            }
            await frame();
            return performance.now() - start;
          },
          { language, heading: HEADINGS[language] },
        ),
      );
    }

    const p95 = percentile(durations, 0.95);
    console.log(`Language switches: ${durations.length}`);
    console.log(`first:  ${durations[0].toFixed(1)} ms`);
    console.log(`median: ${percentile(durations, 0.5).toFixed(1)} ms`);
    console.log(`p95:    ${p95.toFixed(1)} ms (limit ${LIMIT_MS} ms)`);
    console.log(`max:    ${Math.max(...durations).toFixed(1)} ms`);
    console.log(`API requests while switching: ${apiRequests} (expected 0)`);

    if (p95 >= LIMIT_MS || apiRequests !== 0) {
      console.error('FAILED');
      process.exitCode = 1;
    } else {
      console.log('PASSED');
    }
  } finally {
    for (const id of created) await page.request.delete(`${BASE_URL}/api/incomes/${id}`);
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
