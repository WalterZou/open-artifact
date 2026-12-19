import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gotoCommand, lanLink, placeOf, sharedPlace } from '../src/shell/place.ts';

describe('the place the host is told about', () => {
  it('takes the place a page reports for its own type', () => {
    assert.equal(placeOf('slides', { openArtifacts: 'current_slide', hash: '#slide-~7' }), '#slide-~7');
    assert.equal(placeOf('slides', { openArtifacts: 'current_slide', hash: '#slide-~7.only.2.5' }), '#slide-~7.only.2.5');
    assert.equal(placeOf('docs', { openArtifacts: 'doc_place', hash: '#0123abcd-4567' }), '#0123abcd-4567');
    assert.equal(placeOf('sheets', { openArtifacts: 'sheet_page', page: 'Budget 2' }), '#page=Budget+2');
    assert.equal(placeOf('design', { openArtifacts: 'design_place', hash: '#artboard-Main' }), '#artboard-Main');
    assert.equal(placeOf('design', { openArtifacts: 'design_place', hash: '#page=review' }), '#page=review');
    assert.equal(placeOf('design', { openArtifacts: 'design_place', hash: '#view-inline' }), '#view-inline');
    assert.equal(placeOf('design', { openArtifacts: 'design_place', hash: '' }), '');
    assert.equal(placeOf('page', { openArtifacts: 'page_anchor', hash: '#pricing' }), '#pricing');
    assert.equal(placeOf('page', { openArtifacts: 'page_anchor', hash: '' }), null);
  });

  it('keeps a page\'s own views apart from the names the Shell keeps', () => {
    assert.equal(placeOf('page', { openArtifacts: 'page_anchor', hash: '#comment-c1' }), null);
    assert.equal(placeOf('page', { openArtifacts: 'page_anchor', hash: '#settings' }), null);
    assert.equal(placeOf('page', { openArtifacts: 'page_anchor', hash: '#a b' }), null);
    assert.equal(placeOf('design', { openArtifacts: 'page_anchor', hash: '#pricing' }), null);
    assert.deepEqual(gotoCommand('page', '#step-2'), { cmd: 'goto_anchor', hash: '#step-2' });
    assert.equal(gotoCommand('page', '#downloads'), null);
    assert.equal(gotoCommand('page', '#' + 'a'.repeat(129)), null);
  });

  it('ignores places of another type, malformed ones and other messages', () => {
    assert.equal(placeOf('design', { openArtifacts: 'current_slide', hash: '#slide-~7' }), null);
    assert.equal(placeOf('design', { openArtifacts: 'design_place', hash: '#comment-c1' }), null);
    assert.equal(placeOf('slides', { openArtifacts: 'design_place', hash: '#artboard-Main' }), null);
    assert.equal(placeOf('slides', { openArtifacts: 'current_slide', hash: '#slide-~7.only.2' }), null);
    assert.equal(placeOf('sheets', { openArtifacts: 'sheet_page', page: null }), null);
    assert.equal(placeOf('slides', { openArtifacts: 'files_changed_ok' }), null);
  });

  it('turns a place the host sends into the command that shows it', () => {
    assert.deepEqual(gotoCommand('slides', '#slide-~7.only'), { cmd: 'goto_slide', hash: '#slide-~7.only' });
    assert.deepEqual(gotoCommand('slides', '#slide-3'), { cmd: 'goto_slide', hash: '#slide-3' });
    assert.deepEqual(gotoCommand('docs', '#0123abcd-4567.intro'), { cmd: 'goto_doc', hash: '#0123abcd-4567.intro' });
    assert.deepEqual(gotoCommand('sheets', '#page=Budget'), { cmd: 'goto_sheet', page: 'Budget' });
    assert.deepEqual(gotoCommand('sheets', '#sheet-s2'), { cmd: 'goto_sheet', page: 's2' });
    assert.deepEqual(gotoCommand('whiteboard', '#element=e12'), { cmd: 'goto_element', id: 'e12' });
    assert.deepEqual(gotoCommand('whiteboard', '#page-p3'), { cmd: 'goto_board_page', page: 'p3' });
    assert.deepEqual(gotoCommand('whiteboard', '#group=g1'), { cmd: 'goto_group', group: 'g1' });
    assert.equal(gotoCommand('whiteboard', '#group=..'), null);
    assert.equal(gotoCommand('whiteboard', '#page-P3'), null);
    assert.deepEqual(gotoCommand('motion', '#t12.5'), { cmd: 'goto_moment', hash: '#t12.5' });
    assert.deepEqual(gotoCommand('motion', '#watch-t3'), { cmd: 'goto_moment', hash: '#watch-t3' });
    assert.deepEqual(gotoCommand('motion', '#watch'), { cmd: 'goto_moment', hash: '#watch' });
    assert.deepEqual(gotoCommand('design', '#page=review'), { cmd: 'goto_design', hash: '#page=review' });
    assert.deepEqual(gotoCommand('design', '#page-review'), { cmd: 'goto_design', hash: '#page-review' });
    assert.deepEqual(gotoCommand('design', '#artboard-Main'), { cmd: 'goto_design', hash: '#artboard-Main' });
    assert.deepEqual(gotoCommand('design', '#play-main'), { cmd: 'goto_design', hash: '#play-main' });
    assert.deepEqual(gotoCommand('design', '#view-inline'), { cmd: 'goto_design', hash: '#view-inline' });
    assert.equal(gotoCommand('motion', '#watching'), null);
    assert.equal(gotoCommand('motion', '#t1.2345'), null);
    assert.equal(gotoCommand('slides', '#t3'), null);
  });

  it('keeps Motion links on their page or cut and clears a stale cut when returning to the original', () => {
    for (const hash of ['#page-first', '#page-dawn-t2', '#version-b', '#version-b-watch-t0.125']) {
      assert.deepEqual(gotoCommand('motion', hash), { cmd: 'goto_moment', hash });
      assert.equal(sharedPlace('motion', hash), hash);
      assert.equal(placeOf('motion', { openArtifacts: 'film_place', hash }), hash);
      assert.equal(placeOf('page', { openArtifacts: 'film_place', hash }), null);
    }
    assert.equal(placeOf('motion', { openArtifacts: 'film_place', hash: '' }), '');
    for (const hash of ['#version-B', '#version-', '#page-a&play', '#version-b-watch-t2.0764', '#render']) {
      assert.equal(gotoCommand('motion', hash), null);
      assert.equal(placeOf('motion', { openArtifacts: 'film_place', hash }), null);
    }
  });

  it('turns down a place that is not one of this type', () => {
    assert.equal(gotoCommand('slides', '#view-inline'), null);
    assert.equal(gotoCommand('slides', 7), null);
    assert.equal(gotoCommand('docs', '#slide-~7'), null);
    assert.equal(gotoCommand('design', '#page=a&b'), null);
    assert.equal(gotoCommand('design', '#artboard-a=b'), null);
    assert.equal(gotoCommand('whiteboard', '#element=..'), null);
    assert.equal(gotoCommand('whiteboard', '#element=a b'), null);
    assert.equal(gotoCommand('slides', '#element=e1'), null);
    assert.equal(gotoCommand('slides', '#slide-~' + 'a'.repeat(2000)), null);
  });
});

describe('a LAN link for a Design', () => {
  const link = 'http://192.168.1.20:4800/s/abcdefghijklmnopqrstuv';
  it('carries the artboard through the join form in a query parameter', () => {
    const viewer = new URL(lanLink(link, 'design', '#artboard-Main', true));
    assert.equal(viewer.pathname, '/s/abcdefghijklmnopqrstuv');
    assert.equal(viewer.searchParams.get('part'), '#artboard-Main');
    assert.equal(viewer.searchParams.get('open_artifacts_view'), 'inline');
    assert.equal(viewer.hash, '');
    const editor = new URL(lanLink(link, 'design', '#artboard-Main', false));
    assert.equal(editor.searchParams.get('part'), '#artboard-Main');
    assert.equal(editor.searchParams.has('open_artifacts_view'), false);
  });

  it('asks for the preview even without a current place, and keeps ordinary design links unchanged', () => {
    const viewer = new URL(lanLink(link, 'design', '', true));
    assert.equal(viewer.searchParams.get('part'), '#view-inline');
    assert.equal(viewer.searchParams.get('open_artifacts_view'), 'inline');
    assert.equal(lanLink(link, 'design', '', false), link);
    assert.equal(lanLink('https://site.test/d/art_1', 'design', '#artboard-Main', true), 'https://site.test/d/art_1#artboard-Main');
    assert.equal(lanLink(link, 'slides', '#slide-~7', true), link + '#slide-~7');
  });

  it('keeps a page or inline fragment through the join form, URL-encoded', () => {
    const page = new URL(lanLink(link, 'design', '#page=Review+page', false));
    assert.equal(page.searchParams.get('part'), '#page=Review+page');
    assert.equal(page.searchParams.has('open_artifacts_view'), false);
    const inline = new URL(lanLink(link, 'design', '#view-inline', true));
    assert.equal(inline.searchParams.get('part'), '#view-inline');
    assert.equal(inline.searchParams.get('open_artifacts_view'), 'inline');
    assert.equal(inline.hash, '');
  });
});

describe('the place a copied link carries', () => {
  it('keeps the place each type opens at', () => {
    assert.equal(sharedPlace('slides', '#slide-~7'), '#slide-~7');
    assert.equal(sharedPlace('docs', '#0123abcd-4567'), '#0123abcd-4567');
    assert.equal(sharedPlace('whiteboard', '#element=e12'), '#element=e12');
    assert.equal(sharedPlace('whiteboard', '#group=g1'), '#group=g1');
    assert.equal(sharedPlace('whiteboard', '#page-p2'), '#page-p2');
    assert.equal(sharedPlace('motion', '#t12.5'), '#t12.5');
    assert.equal(sharedPlace('motion', '#watch-t3'), '#watch-t3');
    assert.equal(sharedPlace('page', '#pricing'), '#pricing');
    assert.equal(sharedPlace('design', '#artboard-Main'), '#artboard-Main');
    assert.equal(sharedPlace('sheets', '#page=Budget+2'), '#page=Budget+2');
  });

  it('drops what is no place of the type', () => {
    assert.equal(sharedPlace('whiteboard', '#slide-~7'), '');
    assert.equal(sharedPlace('whiteboard', '#element=a b'), '');
    assert.equal(sharedPlace('motion', '#t1.2345'), '');
    assert.equal(sharedPlace('slides', '#element=e12'), '');
    assert.equal(sharedPlace('page', '#comment-c1'), '');
    assert.equal(sharedPlace(undefined, '#slide-~7'), '');
  });
});

it('shares only ordinary content fragments from a dashboard', () => {
  for (const hash of ['#cost-2', '#section.1', '#a~b', '#' + 'a'.repeat(128)]) {
    assert.equal(placeOf('data', { openArtifacts: 'page_anchor', hash }), hash);
    assert.deepEqual(gotoCommand('data', hash), { cmd: 'goto_anchor', hash });
    assert.equal(sharedPlace('data', hash), hash);
  }
  for (const hash of ['#downloads', '#settings', '#comment-9', '#view-inline', '#view-pieces', '#' + 'a'.repeat(129)]) {
    assert.equal(placeOf('data', { openArtifacts: 'page_anchor', hash }), null);
    assert.equal(sharedPlace('data', hash), '');
  }
});
