// A design on the Node site, in Chrome: the owner's Share panel offers a viewer's preview QR at the site address,
// not at this computer's network address. The QR carries the artboard being played as `#preview-<name>`; commenters
// and editors do not get it. A phone opening that link for the first time joins, keeps the preview fragment, and sees
// the artboard alone, edge to edge. The same 440×956 viewport checks the installed-site metadata and the regular Shell
// bar's safe-area inset.
//
// Screenshots go to `OA_E2E_SHOTS` when it is set.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { findChrome, launch, screenshots } from './lib/browser.mjs';
import { clickOn } from './lib/host-page.mjs';
import { until } from './lib/http.mjs';
import { browserOff, removeTmp, repoRoot, tmpDir } from './lib/target.mjs';

const T = { timeout: 180000 };
const MAIN = path.join(repoRoot, 'packages', 'host', 'src', 'node', 'main.ts');
const FIXTURE = path.join(repoRoot, 'e2e', 'fixtures', 'design-phone');
const IGNORE = [/favicon\.ico/];
const shots = screenshots();
const J = JSON.stringify;
const q = selector => `document.querySelector(${J(selector)})`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function skip() {
  if (browserOff || !findChrome()) return 'no browser (E2E_BROWSER=0 or no Chrome)';
  const built = ['dist/daemon/shell/index.html', 'dist/daemon/home/index.html', 'dist/server/editors/design/index.html'];
  const missing = built.filter(file => !fs.existsSync(path.join(repoRoot, file)));
  return missing.length ? `not built (npm run build): no ${missing.join(', ')}` : false;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

describe('a design on the site: preview QR and a phone that fills the screen', { skip: skip() }, () => {
  const ctx = {};
  const items = page => page.evaluate(`[...document.querySelectorAll('[data-share-menu] [data-share-item]')].map(item => item.dataset.shareItem)`);

  async function openCopyMenu(page) {
    await clickOn(page, q('[data-share-copy-more]'), 'More');
    assert.ok(await page.waitFor(`!!${q('[data-share-menu]')}`, 5000), 'the link menu did not open');
  }

  async function pickRole(page, role) {
    await clickOn(page, q('[data-share-role]'), 'the role picker');
    assert.ok(await page.waitFor(`!!${q('[data-share-menu]')}`, 5000), 'the role menu did not open');
    await clickOn(page, q(`[data-share-menu] [data-share-item="${role}"]`), role);
    assert.ok(await page.waitFor(`${q('[data-share-role]')}?.dataset.shareRole === ${J(role)}`, 5000), `the role did not switch to ${role}`);
  }

  before(async () => {
    ctx.tmp = tmpDir('host-design-preview');
    const data = path.join(ctx.tmp, 'data');
    const port = await freePort();
    ctx.app = `http://localhost:${port}`;
    ctx.env = {
      ...process.env,
      OA_DATA_DIR: data,
      OA_PORT: String(port),
      OA_BIND: '127.0.0.1',
      OA_APP_ORIGIN: ctx.app,
      OA_CONTENT_ORIGIN: `http://{id}.content.localhost:${port}`,
      OA_UI_DIR: path.join(repoRoot, 'dist', 'daemon'),
    };
    for (const name of ['OA_OWNER_KEY', 'OA_SIGNING_KEYS', 'OA_CONTENT_SAME_SITE', 'OA_GUESTS', 'OA_PUBLIC_ACCESS']) delete ctx.env[name];
    const imported = spawnSync(process.execPath, [MAIN, 'import', FIXTURE], { env: ctx.env, encoding: 'utf8', timeout: 60000 });
    assert.equal(imported.status, 0, `import failed: ${imported.stderr}`);
    ctx.id = /as (art_[0-9a-z]+)/.exec(imported.stdout)?.[1];
    assert.ok(ctx.id, imported.stdout);
    ctx.log = '';
    ctx.host = spawn(process.execPath, [MAIN, 'serve'], { env: ctx.env, stdio: ['ignore', 'pipe', 'pipe'] });
    ctx.host.stdout.on('data', chunk => (ctx.log += chunk));
    ctx.host.stderr.on('data', chunk => (ctx.log += chunk));
    ctx.stopHost = () => ctx.host.exitCode === null && ctx.host.kill('SIGKILL');
    process.on('exit', ctx.stopHost);
    const signIn = () => /(http:\/\/\S+\/auth\/sign-in#key=\S+)/.exec(ctx.log)?.[1];
    await until(signIn, 30000);
    assert.ok(signIn(), `the host printed no sign-in address:\n${ctx.log}`);
    ctx.browser = await launch({ width: 1280, height: 1000 });
    ctx.home = await ctx.browser.load(signIn(), { ready: "document.getElementById('key')?.value.length > 0", ignore: IGNORE });
    await clickOn(ctx.home, "document.querySelector('form[action=\"/auth/owner-key\"] button[type=submit]')", 'Sign in');
    assert.ok(await ctx.home.waitFor(`location.href === ${J(`${ctx.app}/`)}`, 20000), 'did not land on the home page');
    ctx.shared = await ctx.home.evaluate(`(async () => {
      const response = await fetch('/api/open-artifacts.artifact.share', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(${J({ id: ctx.id, access: 'link', links: { viewer: true, commenter: true, editor: true } })}),
      });
      return response.json();
    })()`);
    assert.ok(ctx.shared.links?.viewer?.url, JSON.stringify(ctx.shared));
    assert.ok(ctx.shared.links?.commenter?.url, JSON.stringify(ctx.shared));
    assert.ok(ctx.shared.links?.editor?.url, JSON.stringify(ctx.shared));
    ctx.previewUrl = `${ctx.shared.links.viewer.url}#preview-main`;
  });

  after(async () => {
    await ctx.browser?.close();
    if (ctx.host) {
      const exited = new Promise(resolve => (ctx.host.exitCode !== null ? resolve() : ctx.host.once('exit', resolve)));
      ctx.host.kill('SIGTERM');
      await Promise.race([exited, sleep(5000)]);
      ctx.stopHost();
      process.off('exit', ctx.stopHost);
    }
    removeTmp(ctx.tmp);
  });

  it('the owner gets a viewer preview QR at the site address, and no preview for commenters or editors', T, async () => {
    const page = await ctx.browser.load(`${ctx.app}/a/${ctx.id}#play-main`, {
      ready: `!!${q('header button[aria-label="Share"]')}`,
      ignore: IGNORE,
    });
    try {
      await clickOn(page, q('header button[aria-label="Share"]'), 'Share');
      assert.ok(await page.waitFor(`${q('[data-share-role]')}?.dataset.shareRole === 'viewer'`, 15000), await page.evaluate('document.body.innerText'));
      await page.evaluate(`navigator.clipboard.writeText = async value => { window.__copied = value }`);

      await openCopyMenu(page);
      assert.deepEqual(await items(page), ['qr', 'preview', 'address', 'off', 'reset']);
      await page.press('Escape');
      assert.ok(await page.waitFor(`!${q('[data-share-menu]')}`, 3000));

      await openCopyMenu(page);
      await clickOn(page, q('[data-share-menu] [data-share-item="preview"]'), 'Copy preview link');
      assert.ok(await page.waitFor(`window.__copied === ${J(ctx.previewUrl)}`, 5000), 'Copy preview link did not copy the site preview');
      assert.equal(await page.evaluate(`new URL(window.__copied).origin === ${J(ctx.app)}`), true);

      await openCopyMenu(page);
      await clickOn(page, q('[data-share-menu] [data-share-item="qr"]'), 'Show QR');
      assert.ok(
        await page.waitFor(`${q('[data-share-qr="viewer"] [data-share-qr-code]')}?.dataset.shareQrCode === ${J(ctx.previewUrl)}`, 5000),
        'the QR code does not open the site preview',
      );
      assert.equal(await page.evaluate(`new URL(${q('[data-share-qr="viewer"] [data-share-qr-code]')}.dataset.shareQrCode).pathname.startsWith('/s/')`), true);
      assert.doesNotMatch(ctx.previewUrl, /127\.0\.0\.1|content\.localhost|\/a\//);
      if (shots.dir) {
        await page.evaluate(`${q('[data-share-qr="viewer"]')}.scrollIntoView({ block: 'end' })`);
        await sleep(300);
        await shots(page, 'host-site-preview-qr.png');
      }

      for (const role of ['commenter', 'editor']) {
        await pickRole(page, role);
        assert.equal(await page.evaluate(`!!${q('[data-share-qr="viewer"]')}`), false, `${role}: the viewer QR stays visible`);
        await openCopyMenu(page);
        const list = await items(page);
        assert.equal(list.includes('preview'), false, `${role}: preview link offered`);
        assert.equal(list.includes('qr'), false, `${role}: QR offered`);
        await page.press('Escape');
        assert.ok(await page.waitFor(`!${q('[data-share-menu]')}`, 3000));
      }
      assert.deepEqual(page.problems, []);
    } finally {
      await page.close();
    }
  });

  it('a phone joins the QR link, stays in preview at 440×956 with no chrome, and keeps safe areas in the regular Shell', T, async () => {
    // Chrome's mobile emulation divides a cross-origin iframe's layout viewport by the device scale factor. The site
    // deliberately puts the artifact on its own origin, so keep the frame in this test renderer to measure its CSS at
    // the same 440×956 CSS viewport a phone gets (DPR stays 3).
    const browser = await launch({ width: 440, height: 956, args: ['--disable-site-isolation-trials'] });
    const page = await browser.load('about:blank', { ignore: IGNORE });
    try {
      await page.cdp('Emulation.setDeviceMetricsOverride', { width: 440, height: 956, deviceScaleFactor: 3, mobile: true });
      await page.cdp('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
      await page.cdp('Page.navigate', { url: ctx.previewUrl });
      assert.ok(await page.waitFor(`!!${q('input[name="name"]')}`, 30000), `the join page did not show:\n${ctx.log}`);
      assert.match(await page.evaluate(`${q('meta[name="viewport"]')}?.content ?? ''`), /viewport-fit=cover/);
      assert.equal(await page.evaluate(`${q('meta[name="apple-mobile-web-app-capable"]')}?.content ?? ''`), 'yes');
      assert.equal(await page.evaluate(`${q('meta[name="apple-mobile-web-app-status-bar-style"]')}?.content ?? ''`), 'black-translucent');
      await clickOn(page, q('input[name="name"]'), 'the name field');
      await page.type('Phone viewer');
      await clickOn(page, q('form button[type="submit"]'), 'Open it');
      assert.ok(
        await page.waitFor(`location.pathname === ${J(`/a/${ctx.id}`)} && location.hash === '#preview-main'`, 30000),
        `joining lost the preview place: ${await page.evaluate('location.href')}`,
      );
      assert.ok(
        await page.waitFor(`document.querySelector('[data-design-part="Main.dc.html"][data-design-part-play="true"]')`, 30000),
        'the phone did not reach the preview',
      );

      const box = `(() => {
        const part = document.querySelector('[data-design-part="Main.dc.html"][data-design-part-play="true"]');
        const frame = part?.firstElementChild;
        const r = frame?.getBoundingClientRect();
        if (!r) return undefined;
        const style = getComputedStyle(frame);
        return [
          Math.round(r.left),
          Math.round(r.top),
          Math.round(r.width),
          Math.round(r.height),
          style.borderTopLeftRadius,
          style.boxShadow,
        ];
      })()`;
      let phoneBoxes = [];
      assert.ok(
        await until(async () => {
          phoneBoxes = (await page.evaluateAll(box)).filter(Boolean);
          return phoneBoxes.some(value => value.join() === '0,0,440,956,0px,none');
        }, 15000),
        `the artboard does not fill the phone: ${J(phoneBoxes)}; frames ${J(
          await page.evaluateAll(`({
            href: location.href,
            inner: [innerWidth, innerHeight],
            client: [document.documentElement.clientWidth, document.documentElement.clientHeight],
            dpr: devicePixelRatio,
            viewport: document.querySelector('meta[name="viewport"]')?.content ?? null,
            part: document.querySelector('[data-design-part]')?.getBoundingClientRect().toJSON() ?? null,
          })`),
        )}`,
      );
      const top = await page.evaluate(`(() => {
        const frame = ${q('iframe[name="open-artifacts-shell"]')}?.getBoundingClientRect();
        return {
          inner: [innerWidth, innerHeight],
          client: [document.documentElement.clientWidth, document.documentElement.clientHeight],
          scroll: [document.body.scrollWidth, document.body.scrollHeight],
          frame: frame ? [Math.round(frame.left), Math.round(frame.top), Math.round(frame.width), Math.round(frame.height)] : null,
          header: !!document.querySelector('header'),
          hash: location.hash,
          dpr: devicePixelRatio,
          viewport: ${q('meta[name="viewport"]')}?.content ?? '',
          apple: ${q('meta[name="apple-mobile-web-app-capable"]')}?.content ?? '',
          status: ${q('meta[name="apple-mobile-web-app-status-bar-style"]')}?.content ?? '',
        };
      })()`);
      assert.deepEqual(top, {
        inner: [440, 956],
        client: [440, 956],
        scroll: [440, 956],
        frame: [0, 0, 440, 956],
        header: false,
        hash: '#preview-main',
        dpr: 3,
        viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
        apple: 'yes',
        status: 'black-translucent',
      });
      assert.deepEqual((await page.evaluateAll("document.querySelectorAll('[role=toolbar]').length")).filter(Boolean), [], 'no editor toolbar');
      const safeTop = await page.evaluate(`(() => {
        const probe = document.createElement('div');
        probe.style.paddingTop = 'env(safe-area-inset-top)';
        document.documentElement.append(probe);
        const value = getComputedStyle(probe).paddingTop;
        probe.remove();
        return value;
      })()`);
      assert.equal(safeTop, '59px', 'the Home Screen viewport covers the status bar');
      await shots(page, 'host-site-preview-440x956.png');

      await page.cdp('Page.navigate', { url: `${ctx.app}/a/${ctx.id}` });
      assert.ok(await page.waitFor(`!!${q('header')}`, 30000), 'the regular Shell did not show its bar');
      assert.ok(await until(async () => (await page.evaluate(`(() => {
        const header = document.querySelector('header');
        const r = header?.getBoundingClientRect();
        return r ? [Math.round(r.top), Math.round(r.height)] : undefined;
      })()`))?.join() === '0,107', 10000), 'the regular Shell bar does not include the status-bar inset');
      const regular = await page.evaluate(`(() => {
        const header = document.querySelector('header');
        const style = header ? getComputedStyle(header) : null;
        return {
          inner: [innerWidth, innerHeight],
          scrollWidth: document.body.scrollWidth,
          paddingTop: style?.paddingTop,
          height: style?.height,
        };
      })()`);
      assert.deepEqual(regular, { inner: [440, 956], scrollWidth: 440, paddingTop: '59px', height: '107px' });
      await shots(page, 'host-site-shell-440x956.png');
      assert.deepEqual(page.problems, []);
    } finally {
      await page.close();
      await browser.close();
    }
  });
});
