import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inlineView, pageAddress } from '../src/shell/model.ts';

describe('inline view', () => {
  const boot = { id: 'deck', page: 'http://localhost:8000/', type: 'slides' };
  const address = 'http://localhost:8100/a/deck';

  const dashboard = { id: 'sales', page: 'http://localhost:8001/', type: 'data' };
  const dashboardAddress = 'http://localhost:8100/a/sales';

  it('is the inline view for a framed deck or dashboard, or a Design preview address', () => {
    assert.equal(inlineView(boot, address + '#view-inline', true), true);
    assert.equal(inlineView(dashboard, dashboardAddress + '#view-inline', true), true);
    assert.equal(inlineView(dashboard, dashboardAddress + '#view-inline', false), false);
    assert.equal(inlineView(dashboard, dashboardAddress, true), false);
    assert.equal(inlineView({ type: 'whiteboard' }, address + '#view-inline', true), false);
    assert.equal(inlineView(boot, address + '#view-inline', false), false);
    assert.equal(inlineView(boot, address + '#slide-~7', true), false);
    const design = { type: 'design' };
    assert.equal(inlineView(design, address + '?open_artifacts_view=inline#artboard-main', false), true);
    assert.equal(inlineView(design, address + '#view-inline', false), true);
    assert.equal(inlineView(design, address + '?open_artifacts_card=read#artboard-main', true), true);
    assert.equal(inlineView(design, address + '?open_artifacts_card=read#artboard-main', false), false);
    assert.equal(inlineView(design, address + '?open_artifacts_embed=1#artboard-main', true), true);
    assert.equal(inlineView(design, address + '?open_artifacts_embed=1#artboard-main', false), false);
    assert.equal(inlineView(design, address + '#artboard-main', true), false);
  });

  it('hands the inline fragment to the page only when the Shell is framed, including the Design preview query', () => {
    assert.equal(new URL(pageAddress(boot, address + '#view-inline', true)!).hash, '#view-inline');
    assert.equal(new URL(pageAddress(boot, address + '#view-inline')!).hash, '');
    assert.equal(new URL(pageAddress(boot, address + '#slide-~7', true)!).hash, '#slide-~7');
    assert.equal(new URL(pageAddress(dashboard, dashboardAddress + '#view-inline', true)!).hash, '#view-inline');
    assert.equal(new URL(pageAddress(dashboard, dashboardAddress + '#view-inline')!).hash, '');
    // This is also a valid card id, but a slide's view parameters are not.
    assert.equal(new URL(pageAddress(dashboard, dashboardAddress + '#slide-~7', true)!).hash, '#slide-~7');
    assert.equal(new URL(pageAddress(dashboard, dashboardAddress + '#page=7', true)!).hash, '');
    const design = { ...boot, type: 'design' };
    const fromHash = new URL(pageAddress(design, address + '#view-inline')!);
    assert.equal(fromHash.hash, '#view-inline');
    assert.equal(fromHash.searchParams.get('open_artifacts_view'), 'inline');
    const direct = new URL(pageAddress(design, address + '?open_artifacts_view=inline#artboard-main')!);
    assert.equal(direct.hash, '#artboard-main');
    assert.equal(direct.searchParams.get('open_artifacts_view'), 'inline');
    const normal = new URL(pageAddress(design, address + '#artboard-main')!);
    assert.equal(normal.hash, '#artboard-main');
    assert.equal(normal.searchParams.has('open_artifacts_view'), false);
    const card = new URL(pageAddress(design, address + '?open_artifacts_card=read#artboard-main', true)!);
    assert.equal(card.hash, '#artboard-main');
    assert.equal(card.searchParams.get('open_artifacts_card'), 'read');
    assert.equal(card.searchParams.get('open_artifacts_view'), 'inline');
    const directCard = new URL(pageAddress(design, address + '?open_artifacts_card=read#artboard-main')!);
    assert.equal(directCard.searchParams.has('open_artifacts_card'), false);
    assert.equal(directCard.searchParams.has('open_artifacts_view'), false);
    const invalid = new URL(pageAddress(design, address + '?open_artifacts_view=inline#comment-1')!);
    assert.equal(invalid.searchParams.get('open_artifacts_view'), 'inline');
    assert.equal(invalid.hash, '');
  });
});

it('opens a dashboard card in a full editor or a read-only embedded view, in the requested language', () => {
  const boot = { type: 'data', id: 'h', page: 'http://localhost:8100/h' };
  const link = 'https://host.test/a/h?lang=zh-CN#profit';
  const editor = new URL(pageAddress(boot, link)!);
  assert.equal(editor.hash, '#profit');
  assert.equal(editor.searchParams.get('lang'), 'zh-CN');
  assert.equal(editor.searchParams.has('dashboard_view'), false);
  const embed = new URL(pageAddress(boot, link, true)!);
  assert.equal(embed.hash, '#profit');
  assert.equal(embed.searchParams.get('dashboard_view'), 'part');
  assert.equal(inlineView(boot, link, true), true);
  assert.equal(inlineView(boot, link, false), false);
  for (const hash of ['#settings', '#comment-hello', '#upgrade', '#sidebar', '#bad?bad']) {
    assert.equal(new URL(pageAddress(boot, 'https://host.test/' + hash, true)!).hash, '');
  }
});
