/**
 * The Design single-artboard preview: how its address asks for the preview,
 * and which artboard it shows for a readable place, a page or no place.
 */

import { DESIGN_PREVIEW_PARAM, DESIGN_PREVIEW_VALUE, INLINE_VIEW_FRAGMENT } from '@openartifactsai/protocol';
import { boardsOnPage, pageOf, type Canvas } from '@openartifactsai/design-core';
import { pageFromHash } from '@openartifactsai/editor-kit';
import { placeFromHash } from './place-link.ts';
import { readingOrder } from './prototype-screens.ts';

/** Whether a Design page address asks for its read-only single-artboard preview. */
export function isDesignPreviewAddress(href: string): boolean {
  const url = new URL(href);
  return url.searchParams.get(DESIGN_PREVIEW_PARAM) === DESIGN_PREVIEW_VALUE
    || url.hash === INLINE_VIEW_FRAGMENT
    || url.searchParams.get('open_artifacts_card') === 'read'
    || url.searchParams.get('open_artifacts_embed') === '1';
}

/** Whether this window is the Design preview. */
export function isDesignInlineView(win: Pick<Window, 'location'> = window): boolean {
  return isDesignPreviewAddress(win.location.href);
}

export type PreviewRequest =
  | { kind: 'auto' }
  | { kind: 'hash'; hash: string }
  | { kind: 'board'; path: string; play: boolean }
  | { kind: 'page'; page: string };

export type PreviewTarget =
  | { kind: 'board'; path: string; page: string | null; play: boolean }
  | { kind: 'missing-artboard' }
  | { kind: 'empty-page'; page: string }
  | { kind: 'empty-canvas' };

/** The preview request an address fragment names. Unrelated or unknown fragments use the launch board. */
export function previewRequestFromHash(hash: string): PreviewRequest {
  if (!hash || hash === INLINE_VIEW_FRAGMENT) return { kind: 'auto' };
  if (/^#(?:artboard|play|page)-/.test(hash) || hash.startsWith('#page=')) return { kind: 'hash', hash };
  return { kind: 'auto' };
}

/** The first framed artboard on a page in reading order (or its only frameless artboard). */
function firstBoardOnPage(canvas: Canvas, page: string | null): string | null {
  const paths = boardsOnPage(canvas, page);
  const framed = paths.filter((path) => !canvas.boards[path]?.frameless);
  return readingOrder(canvas, framed.length ? framed : paths)[0] ?? null;
}

function boardTarget(canvas: Canvas, path: string, play: boolean): PreviewTarget {
  const entry = canvas.boards[path];
  if (!entry) return { kind: 'missing-artboard' };
  return { kind: 'board', path, page: pageOf(canvas, entry), play };
}

/** The board the launch view would start on, skipping empty pages when no page was named. */
function launchTarget(canvas: Canvas): PreviewTarget {
  const launch = canvas.launch;
  if (launch?.view === 'focused' && canvas.boards[launch.file]) return boardTarget(canvas, launch.file, false);
  const pages: (string | null)[] = canvas.pages.length ? canvas.pages.map((page) => page.id) : [null];
  const preferred = launch?.view === 'canvas' && launch.page && pages.includes(launch.page) ? launch.page : null;
  const ordered = preferred ? [preferred, ...pages.filter((page) => page !== preferred)] : pages;
  for (const page of ordered) {
    const path = firstBoardOnPage(canvas, page);
    if (path) return boardTarget(canvas, path, false);
  }
  return { kind: 'empty-canvas' };
}

function pageTarget(canvas: Canvas, page: string): PreviewTarget {
  if (!canvas.pages.some((entry) => entry.id === page)) return launchTarget(canvas);
  const path = firstBoardOnPage(canvas, page);
  return path ? boardTarget(canvas, path, false) : { kind: 'empty-page', page };
}

/** Resolves a preview request against the canvas, including a deleted artboard or an empty page. */
export function previewTarget(canvas: Canvas, request: PreviewRequest): PreviewTarget {
  if (request.kind === 'board') return boardTarget(canvas, request.path, request.play);
  if (request.kind === 'page') return pageTarget(canvas, request.page);
  if (request.kind === 'auto') return launchTarget(canvas);

  const { hash } = request;
  if (/^#(?:artboard|play)-/.test(hash)) {
    const place = placeFromHash(hash, canvas);
    return place && place.kind !== 'page'
      ? boardTarget(canvas, place.path, place.kind === 'play')
      : { kind: 'missing-artboard' };
  }

  const place = placeFromHash(hash, canvas);
  if (place?.kind === 'page') return pageTarget(canvas, place.page);
  if (place) return boardTarget(canvas, place.path, place.kind === 'play');
  const page = hash.startsWith('#page=') ? pageFromHash(hash) : null;
  return page ? pageTarget(canvas, page) : launchTarget(canvas);
}
