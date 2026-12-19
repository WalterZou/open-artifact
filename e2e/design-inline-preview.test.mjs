// End-to-end checks of the Design single-artboard preview: the read-only view,
// prototype navigation, live files, embeds, LAN viewer links and the phone QR.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createTypeServer } from '../packages/type-server/src/server.ts';
import { viewerQrSvg } from '../packages/shell/src/lib/qr.ts';
import { launch } from './lib/browser.mjs';
import { buttonNamed, chromeSkip, clickOn, typeInto } from './lib/editor.mjs';
import { until } from './lib/http.mjs';
import { copyFixture, skipFor, tmpDir, typePath } from './lib/target.mjs';

const T = { timeout: 120000 };
const PREVIEW = 'open_artifacts_view=inline';

function boardHtml(title, body = '') {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${title}</title><script src="./support.js"></script></head>
<body><x-dc>
<helmet><style>body{margin:0}</style></helmet>
<div style="width:880px;height:560px;box-sizing:border-box;padding:64px;background:#fbfbf8;font-family:Georgia,serif">
<h1 style="margin:0 0 24px;font-size:56px;color:#333">${title}</h1>
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":880,"height":560}}'>class Component extends DCLogic {}</script>
</body></html>
`;
}

function makeProject(root) {
  copyFixture('design', root);
  const project = path.join(root, 'project');
  fs.writeFileSync(path.join(project, 'Main.dc.html'), boardHtml('Smoke canvas', `
<dc-import name="Badge" hint-size="100%,80px"></dc-import>
<a id="go-second" href="Second.dc.html" style="display:inline-block;margin-top:24px;font:24px system-ui">Open second screen</a>
`));
  fs.writeFileSync(path.join(project, 'Second.dc.html'), boardHtml('Second screen'));
  fs.writeFileSync(path.join(project, 'Badge.dc.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Badge</title><script src="./support.js"></script></head>
<body><x-dc><span id="badge" style="display:block;padding:12px;background:#dcebd8;font:24px system-ui">Badge v1</span></x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":880,"height":80}}'>class Component extends DCLogic {}</script>
</body></html>`);
  fs.writeFileSync(path.join(project, 'canvas.json'), JSON.stringify({
    v: 3,
    createdOnFiles: { v: 1, at: '2026-11-01T00:00:00Z' },
    title: 'Preview project',
    launch: { view: 'canvas' },
    pages: [{ id: 'first', name: 'First page' }, { id: 'second', name: 'Second page' }],
    boards: {
      'Main.dc.html': { x: 0, y: 0, w: 880, h: 560, page: 'first' },
      'Second.dc.html': { x: 0, y: 0, w: 880, h: 560, page: 'second' },
      'Badge.dc.html': { x: 0, y: 640, w: 880, h: 80, page: 'first', frameless: true },
    },
    order: ['Main.dc.html', 'Second.dc.html', 'Badge.dc.html'],
    notes: {},
    designSystems: [],
  }));
}

async function openProject(browser, options = {}) {
  const root = tmpDir('design-inline-preview');
  makeProject(root);
  const server = createTypeServer({
    assetsDir: path.join(typePath('design'), 'scripts'),
    secret: 'preview-test',
    idleMs: 0,
    lanAddresses: () => [],
    ...options,
  });
  await server.listen();
  const opened = await server.open({ root, type: 'design', title: 'Preview project' });
  return { root, server, opened, browser };
}

async function publishFiles(url, files) {
  const response = await fetch(new URL('_api/publish', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: new URL(url).origin },
    body: JSON.stringify({ client: 'e2e', files: Object.fromEntries(Object.entries(files).map(([file, content]) => [file, { content }])) }),
  });
  assert.equal(response.status, 200, await response.clone().text());
}

const selectedMain = `document.querySelector('[data-board-title="Main.dc.html"] .text-accent')`;
const inlineMain = `document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]')?.contentDocument?.body?.innerText.includes('Smoke canvas')`;

describe('Design single-artboard preview', { skip: skipFor('design') || chromeSkip() }, () => {
  let browser;

  before(async () => {
    browser = await launch({ width: 1280, height: 900, args: ['--lang=en-US', '--accept-lang=en-US'] });
  });

  after(async () => {
    await browser?.close();
  });

  it('keeps readable artboard links in the editor and opens the preview without editor chrome', T, async () => {
    const ctx = await openProject(browser);
    try {
      const editor = await browser.load(`${ctx.opened.url}#artboard-main`, { ready: selectedMain });
      try {
        assert.ok(await editor.waitFor(`${selectedMain} && document.querySelector('[data-canvas-surface]')`), 'the ordinary link opens the canvas');
        assert.ok(await editor.waitFor("location.hash === '#page=first'"), 'the ordinary link keeps its established page address');
        assert.equal(await editor.evaluate(`new URL(location.href).searchParams.has('open_artifacts_view')`), false);
        assert.equal(await editor.evaluate(`Boolean(document.querySelector('[data-open-artifacts-inline-view]'))`), false);
        assert.deepEqual(editor.problems, []);
      } finally {
        await editor.close();
      }

      const preview = await browser.load(`${ctx.opened.url}?${PREVIEW}#artboard-main`, { ready: inlineMain });
      try {
        assert.ok(await preview.waitFor(inlineMain), 'the preview runs the selected artboard');
        const layout = await preview.evaluate(`(() => {
          const frame = document.querySelector('iframe[name="open-artifacts-shell"]');
          const r = frame.getBoundingClientRect();
          return { top: r.top, height: r.height, viewport: innerHeight, header: Boolean(document.querySelector('header')) };
        })()`);
        assert.equal(layout.top, 0);
        assert.ok(Math.abs(layout.height - layout.viewport) <= 1, 'the preview uses the full viewport');
        assert.equal(layout.header, false, 'the Shell bar stays hidden');
        assert.equal(await preview.evaluate(`Boolean(document.querySelector('[data-open-artifacts-inline-view]'))`), false, 'the editor DOM is inside the page frame');
        const editorFrame = (await preview.evaluateAll(`(() => {
          const root = document.querySelector('[data-open-artifacts-inline-view]');
          if (!root) return undefined;
          return {
            canvas: Boolean(document.querySelector('[data-canvas-surface]')),
            header: Boolean(document.querySelector('header')),
            boardTitle: Boolean(document.querySelector('[data-board-title]')),
            board: Boolean(root.querySelector('iframe[data-board="Main.dc.html"]')),
          };
        })()`)).find(value => value !== undefined);
        assert.deepEqual(editorFrame, { canvas: false, header: false, boardTitle: false, board: true });
        assert.equal(await preview.evaluate(`location.hash`), '#artboard-main');
        assert.equal(await preview.evaluate(`new URL(location.href).searchParams.get('open_artifacts_view')`), 'inline');

        await preview.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        assert.ok(await preview.waitFor(`(() => {
          const frame = document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]');
          if (!frame) return false;
          const r = frame.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.width <= innerWidth && r.height <= innerHeight;
        })()`, 8000), 'the single artboard fits the phone viewport');
        const phone = (await preview.evaluateAll(`(() => {
          const root = document.querySelector('[data-open-artifacts-inline-view]');
          if (!root) return undefined;
          const r = root.querySelector('iframe[data-board="Main.dc.html"]').getBoundingClientRect();
          return { width: r.width, height: r.height, left: r.left, top: r.top, viewport: [innerWidth, innerHeight], canvas: Boolean(document.querySelector('[data-canvas-surface]')) };
        })()`)).find(value => value !== undefined);
        assert.equal(phone.canvas, false);
        assert.ok(phone.left >= -1 && phone.top >= -1 && phone.left + phone.width <= phone.viewport[0] + 1 && phone.top + phone.height <= phone.viewport[1] + 1);
        assert.ok(Math.abs(phone.width / phone.height - 880 / 560) < 0.02, 'the artboard keeps its aspect ratio');
        assert.deepEqual(preview.problems, []);
      } finally {
        await preview.close();
      }
    } finally {
      await ctx.server.stop();
    }
  });

  it('follows prototype navigation, reloads at that place and updates files and imports live', T, async () => {
    const ctx = await openProject(browser);
    try {
      const page = await browser.load(`${ctx.opened.url}?${PREVIEW}#artboard-main`, { ready: inlineMain });
      try {
        assert.ok(await page.waitFor(inlineMain));
        assert.ok(await page.waitFor(`document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]')?.contentDocument?.body?.innerText.includes('Badge v1')`, 12000), 'the imported component shows');
        assert.ok((await page.evaluateAll(`(() => {
          const frame = document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]');
          const link = frame?.contentDocument?.querySelector('#go-second');
          if (!link) return false;
          link.click();
          return true;
        })()`)).includes(true), 'the preview offers its prototype link');
        assert.ok(await page.waitFor(`document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Second.dc.html"]')?.contentDocument?.body?.innerText.includes('Second screen')`, 12000), 'the prototype link opens the next artboard');
        assert.equal(await page.evaluate(`location.hash`), '#play-second');
        assert.equal(await page.evaluate(`new URL(location.href).searchParams.get('open_artifacts_view')`), 'inline');

        await page.cdp('Page.reload', { ignoreCache: true });
        assert.ok(await page.waitFor(`document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Second.dc.html"]')?.contentDocument?.body?.innerText.includes('Second screen')`, 12000), 'a reload stays on the linked artboard');
        assert.equal(await page.evaluate(`location.hash`), '#play-second');

        const mainFile = path.join(ctx.root, 'project/Main.dc.html');
        await publishFiles(ctx.opened.url, { 'project/Main.dc.html': fs.readFileSync(mainFile, 'utf8').replaceAll('Smoke canvas', 'Live board') });
        await page.evaluate(`location.hash = '#artboard-main'`);
        assert.ok(await page.waitFor(`document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]')?.contentDocument?.body?.innerText.includes('Live board')`, 12000), 'a changed source reaches the running artboard');
        await publishFiles(ctx.opened.url, { 'project/Badge.dc.html': fs.readFileSync(path.join(ctx.root, 'project/Badge.dc.html'), 'utf8').replace('Badge v1', 'Badge v2') });
        assert.ok(await page.waitFor(`document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]')?.contentDocument?.body?.innerText.includes('Badge v2')`, 12000), 'a changed import reloads inside the preview');
        assert.equal(await page.evaluate(`Boolean(document.querySelector('[data-canvas-surface]'))`), false);
        assert.deepEqual(page.problems, []);
      } finally {
        await page.close();
      }
    } finally {
      await ctx.server.stop();
    }
  });

  it('shows deleted, empty-canvas and page-specific states without falling back to the editor', T, async () => {
    const ctx = await openProject(browser);
    try {
      const page = await browser.load(`${ctx.opened.url}?${PREVIEW}#artboard-main`, { ready: inlineMain });
      try {
        await publishFiles(ctx.opened.url, {
          'project/canvas.json': JSON.stringify({
            v: 3, createdOnFiles: { v: 1, at: '2026-11-01T00:00:00Z' }, title: 'Empty', launch: { view: 'canvas' },
            pages: [], boards: {}, order: [], notes: {}, designSystems: [],
          }),
        });
        assert.ok(await page.waitFor(`document.body.innerText.includes('This artboard is no longer on the canvas.')`, 12000), 'a removed artboard keeps an explicit link in its missing state');
        assert.equal(await page.evaluate(`Boolean(document.querySelector('[data-canvas-surface]'))`), false);
        await page.evaluate(`location.hash = '#view-inline'`);
        assert.ok(await page.waitFor(`document.body.innerText.includes('This canvas has no artboards.')`, 8000), 'an empty canvas says so');
        assert.equal(await page.evaluate(`Boolean(document.querySelector('[data-canvas-surface]'))`), false);
        assert.deepEqual(page.problems, []);
      } finally {
        await page.close();
      }
    } finally {
      await ctx.server.stop();
    }
  });

  it('opens the same preview in a read-only embed frame', T, async () => {
    const ctx = await openProject(browser);
    const host = createServer((_req, res) => {
      const src = `${ctx.opened.url}?toolbar=0&ask=0&open_artifacts_embed=1&open_artifacts_card=read#artboard-main`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><style>html,body{margin:0}iframe{display:block;width:900px;height:600px;border:0}</style><iframe src="${src}"></iframe>`);
    });
    await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
    try {
      const page = await browser.load(`http://127.0.0.1:${host.address().port}/`, {
        ready: `document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]')?.contentDocument?.body?.innerText.includes('Smoke canvas')`,
      });
      try {
        assert.ok(await page.waitFor(`document.querySelector('[data-open-artifacts-inline-view] iframe[data-board="Main.dc.html"]')?.contentDocument?.body?.innerText.includes('Smoke canvas')`, 12000));
        const state = (await page.evaluateAll(`(() => {
          const root = document.querySelector('[data-open-artifacts-inline-view]');
          if (!root) return undefined;
          return { canvas: Boolean(document.querySelector('[data-canvas-surface]')), board: Boolean(root.querySelector('iframe[data-board="Main.dc.html"]')) };
        })()`)).find(value => value !== undefined);
        assert.deepEqual(state, { canvas: false, board: true });
        const source = (await page.evaluateAll(`window !== window.top && window.parent === window.top ? document.querySelector('iframe')?.getAttribute('src') : undefined`)).find(value => value !== undefined);
        assert.match(source, /open_artifacts_view=inline/);
        assert.deepEqual(page.problems, []);
      } finally {
        await page.close();
      }
    } finally {
      await new Promise(resolve => host.close(resolve));
      await ctx.server.stop();
    }
  });

  it('carries the current artboard into the LAN viewer link and renders its QR code locally', T, async () => {
    const { startDaemon } = await import('../packages/daemon/src/daemon.ts');
    const workspace = tmpDir('design-inline-lan');
    const root = path.join(workspace, 'design');
    makeProject(root);
    const previousHome = process.env.OPEN_ARTIFACTS_HOME;
    process.env.OPEN_ARTIFACTS_HOME = path.join(workspace, 'daemon');
    const daemon = await startDaemon({ port: 0, quiet: true, builtinTypesDir: path.dirname(typePath('design')) });
    let page;
    try {
      const artifact = await daemon.tools.call('Artifact', {
        action: 'adopt',
        folder: root,
        type_url: 'open-artifacts://type/design',
      }, { harness: 'cli', session: null, workspace });
      page = await browser.load(`${artifact.view_url}#artboard-main`, { ready: selectedMain });
      try {
        await page.cdp('Browser.grantPermissions', { origin: new URL(artifact.view_url).origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
        assert.ok(await page.waitFor(buttonNamed('Share'), 12000), 'the Shell share control is ready');
        await clickOn(page, buttonNamed('Share'));
        assert.ok(await page.waitFor(`document.querySelector('[data-share-card-toggle=local]')`));
        await clickOn(page, `document.querySelector('[data-share-card-toggle=local]')`);
        assert.ok(await page.waitFor(`document.querySelector('[data-share-link=viewer]')`));
        assert.equal(await page.evaluate(`Boolean(document.querySelector('[data-share-qr-toggle]'))`), false, 'no QR while the artifact is not shared on the network');
        const viewerUrl = await page.evaluate(`document.querySelector('[data-share-link=viewer]').title`);
        await clickOn(page, `[...document.querySelectorAll('[data-share-link=viewer] button')].find(b => b.textContent.trim() === 'Share on LAN and copy')`);
        assert.ok(await page.waitFor(`document.querySelector('[data-share-qr-toggle]')`, 12000), 'the viewer link offers a QR once LAN sharing is on');
        const copied = new URL(await page.evaluate('navigator.clipboard.readText()'));
        assert.equal(copied.searchParams.get('part'), '#artboard-main');
        assert.equal(copied.searchParams.get('open_artifacts_view'), 'inline');
        assert.equal(copied.pathname, new URL(viewerUrl).pathname, 'the copied invitation keeps the viewer token');
        await clickOn(page, `document.querySelector('[data-share-qr-toggle]')`);
        assert.ok(await page.waitFor(`document.querySelector('[data-share-qr] svg')`), 'the QR is rendered in the panel');
        const rendered = await page.evaluate(`document.querySelector('[data-share-qr] svg').outerHTML`);
        const paths = value => [...value.matchAll(/<path[^>]*\bd="([^"]+)"/g)].map(match => match[1]);
        const expected = new URL(await page.evaluate(`document.querySelector('[data-share-link=viewer]').title`));
        expected.searchParams.set('part', '#artboard-main');
        expected.searchParams.set('open_artifacts_view', 'inline');
        assert.deepEqual(paths(rendered), paths(viewerQrSvg(expected.href)), 'the QR encodes the current viewer preview link');
        assert.equal(await page.evaluate(`document.querySelectorAll('[data-share-qr]').length`), 1);
        assert.doesNotMatch(rendered, /<script|<image|\bhref\s*=|\son\w+\s*=/i);
        assert.deepEqual(page.problems, []);
      } finally {
        await page.close();
      }
    } finally {
      daemon.close();
      if (previousHome === undefined) delete process.env.OPEN_ARTIFACTS_HOME;
      else process.env.OPEN_ARTIFACTS_HOME = previousHome;
    }
  });

  it('joins a LAN viewer into the preview while an editor invitation still opens the canvas', T, async () => {
    const ctx = await openProject(browser, { isLocal: req => req.headers['x-test-owner'] === 'yes' });
    try {
      const shared = await fetch(new URL('/__open-artifacts/share', ctx.opened.url), {
        method: 'POST',
        headers: { authorization: 'Bearer preview-test', 'content-type': 'application/json', 'x-test-owner': 'yes' },
        body: JSON.stringify({ id: ctx.opened.id, lan: true }),
      });
      assert.equal(shared.status, 200, await shared.clone().text());
      const { links } = await shared.json();
      const viewerLink = new URL(links.viewer.url);
      viewerLink.searchParams.set('part', '#artboard-main');
      viewerLink.searchParams.set('open_artifacts_view', 'inline');

      const viewer = await browser.load(viewerLink.href, { ready: `document.querySelector('input[name=name]')` });
      try {
        await typeInto(viewer, `document.querySelector('input[name=name]')`, 'Phone viewer');
        await viewer.press('Enter');
        assert.ok(await viewer.waitFor(inlineMain, 15000), 'the LAN viewer lands in the preview');
        assert.ok(await viewer.waitFor("location.hash === '#artboard-main'"));
        assert.equal(await viewer.evaluate(`new URL(location.href).searchParams.get('open_artifacts_view')`), 'inline');
        assert.equal(await viewer.evaluate(`Boolean(document.querySelector('[data-canvas-surface]'))`), false);
        assert.deepEqual(viewer.problems, []);
      } finally {
        await viewer.close();
      }

      const editorLink = new URL(links.editor.url);
      editorLink.searchParams.set('part', '#artboard-main');
      const editor = await browser.load(editorLink.href, { ready: `document.querySelector('input[name=name]')` });
      try {
        await typeInto(editor, `document.querySelector('input[name=name]')`, 'Canvas editor');
        await editor.press('Enter');
        assert.ok(await editor.waitFor(`${selectedMain} && document.querySelector('[data-canvas-surface]')`, 15000), 'the editor invitation still opens the canvas');
        assert.ok(await editor.waitFor("location.hash === '#page=first'"));
        assert.equal(await editor.evaluate(`new URL(location.href).searchParams.has('open_artifacts_view')`), false);
        assert.deepEqual(editor.problems, []);
      } finally {
        await editor.close();
      }
    } finally {
      await ctx.server.stop();
    }
  });
});
