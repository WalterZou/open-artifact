import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyCanvas, type BoardEntry, type Canvas } from '@openartifactsai/design-core';
import {
  isDesignInlineView,
  isDesignPreviewAddress,
  previewRequestFromHash,
  previewTarget,
} from '../src/lib/inline-view.ts';

const board = (page: string | undefined, x = 0, extra: Partial<BoardEntry> = {}): BoardEntry => ({
  x,
  y: 0,
  w: 375,
  h: 812,
  ...(page ? { page } : {}),
  ...extra,
});

function sampleCanvas(overrides: Partial<Canvas> = {}): Canvas {
  return {
    ...emptyCanvas('Sample'),
    pages: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }, { id: 'empty', name: 'Empty' }],
    boards: {
      'A-first.dc.html': board('one', 200),
      'B-first.dc.html': board('one', 0),
      'C-two.dc.html': board('two', 0),
      'Free.dc.html': board('two', 100, { frameless: true }),
    },
    order: ['A-first.dc.html', 'B-first.dc.html', 'C-two.dc.html', 'Free.dc.html'],
    launch: { view: 'canvas', page: 'one' },
    ...overrides,
  };
}

describe('Design single-artboard preview addresses', () => {
  it('recognizes the preview query, inline fragment, read card and embed', () => {
    assert.equal(isDesignPreviewAddress('http://localhost:4800/a/art_1?open_artifacts_view=inline'), true);
    assert.equal(isDesignPreviewAddress('http://localhost:4800/a/art_1?open_artifacts_view=inline#artboard-main'), true);
    assert.equal(isDesignPreviewAddress('http://localhost:4800/a/art_1#view-inline'), true);
    assert.equal(isDesignPreviewAddress('http://localhost:4800/a/art_1?open_artifacts_card=read'), true);
    assert.equal(isDesignPreviewAddress('http://localhost:4800/a/art_1?open_artifacts_embed=1'), true);
    assert.equal(isDesignPreviewAddress('http://localhost:4800/a/art_1?open_artifacts_view=canvas'), false);
    assert.equal(isDesignPreviewAddress('http://localhost:4800/a/art_1#artboard-main'), false);
  });

  it('checks the current window address', () => {
    assert.equal(isDesignInlineView({ location: { href: 'http://localhost:4800/a/art_1?open_artifacts_view=inline' } } as Window), true);
    assert.equal(isDesignInlineView({ location: { href: 'http://localhost:4800/a/art_1#artboard-main' } } as Window), false);
  });

  it('turns readable places and the legacy page query into a preview request', () => {
    assert.deepEqual(previewRequestFromHash(''), { kind: 'auto' });
    assert.deepEqual(previewRequestFromHash('#view-inline'), { kind: 'auto' });
    assert.deepEqual(previewRequestFromHash('#artboard-main'), { kind: 'hash', hash: '#artboard-main' });
    assert.deepEqual(previewRequestFromHash('#play-main'), { kind: 'hash', hash: '#play-main' });
    assert.deepEqual(previewRequestFromHash('#page-review'), { kind: 'hash', hash: '#page-review' });
    assert.deepEqual(previewRequestFromHash('#page=review'), { kind: 'hash', hash: '#page=review' });
    assert.deepEqual(previewRequestFromHash('#comment-thread-1'), { kind: 'auto' });
  });
});

describe('Design preview target resolution', () => {
  it('opens the launch page’s first framed artboard in reading order', () => {
    assert.deepEqual(previewTarget(sampleCanvas(), { kind: 'auto' }), {
      kind: 'board',
      path: 'B-first.dc.html',
      page: 'one',
      play: false,
    });
  });

  it('honors a focused launch board and a named launch page', () => {
    assert.deepEqual(
      previewTarget(sampleCanvas({ launch: { view: 'focused', file: 'A-first.dc.html' } }), { kind: 'auto' }),
      { kind: 'board', path: 'A-first.dc.html', page: 'one', play: false },
    );
    assert.deepEqual(
      previewTarget(sampleCanvas({ launch: { view: 'canvas', page: 'two' } }), { kind: 'auto' }),
      { kind: 'board', path: 'C-two.dc.html', page: 'two', play: false },
    );
  });

  it('resolves artboards, play links and pages explicitly', () => {
    const canvas = sampleCanvas();
    assert.deepEqual(previewTarget(canvas, { kind: 'hash', hash: '#artboard-a-first' }), {
      kind: 'board',
      path: 'A-first.dc.html',
      page: 'one',
      play: false,
    });
    assert.deepEqual(previewTarget(canvas, { kind: 'hash', hash: '#play-b-first' }), {
      kind: 'board',
      path: 'B-first.dc.html',
      page: 'one',
      play: true,
    });
    assert.deepEqual(previewTarget(canvas, { kind: 'hash', hash: '#page-two' }), {
      kind: 'board',
      path: 'C-two.dc.html',
      page: 'two',
      play: false,
    });
    assert.deepEqual(previewTarget(canvas, { kind: 'hash', hash: '#page=two' }), {
      kind: 'board',
      path: 'C-two.dc.html',
      page: 'two',
      play: false,
    });
    assert.deepEqual(previewTarget(canvas, { kind: 'page', page: 'one' }), {
      kind: 'board',
      path: 'B-first.dc.html',
      page: 'one',
      play: false,
    });
  });

  it('reports missing, ambiguous, empty-page and empty-canvas states', () => {
    const canvas = sampleCanvas();
    assert.deepEqual(previewTarget(canvas, { kind: 'hash', hash: '#artboard-gone' }), { kind: 'missing-artboard' });
    assert.deepEqual(previewTarget(canvas, { kind: 'hash', hash: '#play-gone' }), { kind: 'missing-artboard' });
    assert.deepEqual(previewTarget(canvas, { kind: 'hash', hash: '#page-empty' }), { kind: 'empty-page', page: 'empty' });
    assert.deepEqual(previewTarget(canvas, { kind: 'page', page: 'empty' }), { kind: 'empty-page', page: 'empty' });
    assert.deepEqual(previewTarget(emptyCanvas('Empty'), { kind: 'auto' }), { kind: 'empty-canvas' });

    const ambiguous = sampleCanvas();
    ambiguous.boards['x/Card.dc.html'] = board('one', 400);
    ambiguous.boards['y/Card.dc.html'] = board('one', 600);
    ambiguous.order.push('x/Card.dc.html', 'y/Card.dc.html');
    assert.deepEqual(previewTarget(ambiguous, { kind: 'hash', hash: '#artboard-card' }), { kind: 'missing-artboard' });
  });

  it('uses the only frameless artboard when a page has no framed ones', () => {
    const canvas = emptyCanvas('Fragments');
    canvas.boards['Fragment.dc.html'] = { x: 0, y: 0, w: 320, h: 180, frameless: true };
    canvas.order = ['Fragment.dc.html'];
    assert.deepEqual(previewTarget(canvas, { kind: 'auto' }), {
      kind: 'board',
      path: 'Fragment.dc.html',
      page: null,
      play: false,
    });
  });

  it('skips an empty launch page only when no page was explicitly named', () => {
    const canvas = sampleCanvas({
      pages: [{ id: 'empty', name: 'Empty' }, { id: 'one', name: 'One' }],
      boards: {
        'B-first.dc.html': board('one', 0),
      },
      order: ['B-first.dc.html'],
      launch: { view: 'canvas', page: 'empty' },
    });
    assert.deepEqual(previewTarget(canvas, { kind: 'auto' }), {
      kind: 'board',
      path: 'B-first.dc.html',
      page: 'one',
      play: false,
    });
    assert.deepEqual(previewTarget(canvas, { kind: 'page', page: 'empty' }), { kind: 'empty-page', page: 'empty' });
  });
});
