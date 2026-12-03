'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
    const full = path.resolve(root, file);
    if (!full.startsWith(root + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('mobile shop and checkout work at narrow phone widths', async (t) => {
  const server = await startStaticServer();
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;
  const chromePath = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((candidate) => fs.existsSync(candidate));
  assert.ok(chromePath, 'A Chrome/Chromium browser must be installed on the CI runner.');
  const browser = await chromium.launch({ headless: true, executablePath: chromePath, args: ['--no-sandbox'] });
  t.after(async () => {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 700 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const pageErrors = [];
    let submittedOrder = null;
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.pathname === '/api/auth/me') {
        return route.fulfill({ json: { user: { id: 11, email: 'buyer@example.test', role: 'buyer', name: 'Test Buyer', roblox: 'TestRoblox', contact: 'test-contact', avatar: '' } } });
      }
      if (url.pathname === '/api/listings') {
        return route.fulfill({ json: { listings: [{ id: 7, sellerId: 22, name: 'Cozy Cottage', price: 123, type: 'Family House', theme: 'Coquette', desc: 'A lovely test house.', images: ['data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4MCIgaGVpZ2h0PSI2MCI+PHJlY3QgZmlsbD0iI2Y3ZGVlOCIg width="80" height="60"/></svg>', 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4MCIgaGVpZ2h0PSI2MCI+PHJlY3QgZmlsbD0iI2Y3ZGVlOCIg width="80" height="60"/></svg>', 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4MCIgaGVpZ2h0PSI2MCI+PHJlY3QgZmlsbD0iI2Y3ZGVlOCIg width="80" height="60"/></svg>'], featured: true }] } });
      }
      if (url.pathname === '/api/wishlist') return route.fulfill({ json: { listingIds: [] } });
      if (url.pathname === '/api/orders' && method === 'GET') return route.fulfill({ json: { orders: [] } });
      if (url.pathname === '/api/notifications') return route.fulfill({ json: { items: [], unread: 0 } });
      if (url.pathname === '/api/orders' && method === 'POST') {
        submittedOrder = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: { order: { id: 'PP-TEST-ORDER' } } });
      }
      return route.fulfill({ json: { ok: true } });
    });

    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Cozy Cottage' }).waitFor();
    const width = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(width.document <= width.viewport + 2, `horizontal overflow at ${viewport.width}px: ${JSON.stringify(width)}`);

    await page.locator('.house .cover').click();
    await page.locator('#overlay .detail-photo-button').first().waitFor();
    assert.equal(await page.locator('#overlay .detail-photo-button').count(), 3);
    await page.locator('#overlay .detail-photo-button').first().click();
    await page.locator('#overlay .photo-viewer').waitFor();
    assert.match(await page.locator('#overlay .photo-viewer-head').innerText(), /1 \/ 3/);
    await page.keyboard.press('ArrowRight');
    assert.match(await page.locator('#overlay .photo-viewer-head').innerText(), /2 \/ 3/);
    await page.locator('#overlay .photo-viewer-image').click();
    assert.ok(await page.locator('#overlay .photo-viewer-image').evaluate((img) => img.classList.contains('zoomed')));
    await page.keyboard.press('Escape');
    await page.locator('#overlay .photo-viewer').waitFor({ state: 'detached' });

    await page.locator('.house').getByRole('button', { name: 'Add to cart ♡' }).click();
    await page.locator('button[onclick="openCart()"]').click();
    await page.getByRole('button', { name: 'Request checkout ♡' }).click();
    const dialog = page.locator('#overlay .gallery');
    await dialog.waitFor();
    const dialogBox = await dialog.boundingBox();
    assert.ok(dialogBox && dialogBox.width <= viewport.width, `checkout dialog exceeds ${viewport.width}px viewport`);
    await page.getByRole('button', { name: 'Submit order request' }).click();
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('Order request submitted'));
    assert.deepEqual(submittedOrder?.items, [{ listingId: 7, quantity: 1 }]);
    assert.equal(submittedOrder?.roblox, 'TestRoblox');
    assert.equal(pageErrors.length, 0, `browser errors: ${pageErrors.join('; ')}`);
    await context.close();
  }
});
