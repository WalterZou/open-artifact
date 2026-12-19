/**
 * The Design single-artboard preview framed by a Page, an embed, a card or a
 * LAN viewer link. It loads read-only, reuses the board runtime and follows
 * changes without starting the editor, presence, history or saving.
 */

import { uiText } from '../i18n/locale.ts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Loader2, Palette, TriangleAlert } from 'lucide-react';
import { EmptyState } from '@openartifactsai/ui';
import { isArtifactError, type ArtifactCapability, type ShellConnection } from '@openartifactsai/runtime';
import { artifactPath, connectHost, projectPath } from '@openartifactsai/editor-kit';
import { emptyCanvas, parseCanvas, type Canvas } from '@openartifactsai/design-core';
import type { BoardBoot, BoardError, BoardEvent } from '@openartifactsai/dc';
import { frameDocument } from '../lib/frame.ts';
import { artboardFragment } from '../lib/place-link.ts';
import {
  previewRequestFromHash,
  previewTarget,
  type PreviewRequest,
  type PreviewTarget,
} from '../lib/inline-view.ts';

interface PreviewState {
  status: 'loading' | 'ready' | 'error';
  error: string;
  title: string;
  canvas: Canvas;
  target: PreviewTarget | null;
  source: string | null;
}

const LOADING: PreviewState = {
  status: 'loading',
  error: '',
  title: '',
  canvas: emptyCanvas(),
  target: null,
  source: null,
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** An artboard runtime in Play mode, following source changes for the same path. */
function InlineBoard({
  path,
  source,
  width,
  height,
  frameless,
  loadFile,
  onNavigate,
  onErrors,
  frameRef,
}: {
  path: string;
  source: string;
  width: number;
  height: number;
  frameless: boolean;
  loadFile: (path: string) => Promise<string | null>;
  onNavigate: (path: string) => void;
  onErrors: (errors: BoardError[]) => void;
  frameRef: RefObject<HTMLIFrameElement | null>;
}): ReactNode {
  const sent = useRef(source);
  const latest = useRef(source);
  const booted = useRef(false);
  const load = useRef(loadFile);
  const navigate = useRef(onNavigate);
  const errors = useRef(onErrors);
  latest.current = source;
  load.current = loadFile;
  navigate.current = onNavigate;
  errors.current = onErrors;

  useLayoutEffect(() => {
    const iframe = frameRef.current;
    if (!iframe) return;
    const report = (event: BoardEvent): void => {
      if (event.type === 'booted') {
        booted.current = true;
        try {
          iframe.contentWindow?.__dc?.setMode('play');
        } catch {
          // The frame navigated away or the runtime did not boot.
        }
        if (latest.current !== sent.current) {
          try {
            iframe.contentWindow?.__dc?.setSource(latest.current);
            sent.current = latest.current;
          } catch {
            // A later update can still bring the frame up to date.
          }
        }
      } else if (event.type === 'errors') {
        errors.current(event.errors);
      } else if (event.type === 'navigate') {
        navigate.current(event.path);
      }
    };
    const boot: BoardBoot = {
      path,
      source,
      mode: 'play',
      props: {},
      load: (target) => load.current(target),
      report,
    };
    iframe.__dcBoot = boot;
    iframe.srcdoc = frameDocument(path, source, {
      runtime: new URL('support.js', location.href).toString(),
      project: new URL('project/', location.href).toString(),
    });
    return () => {
      booted.current = false;
      delete iframe.__dcBoot;
    };
    // Boot once per path; later edits go to the running runtime through setSource.
  }, [path, frameRef]);

  useEffect(() => {
    if (source === sent.current || !booted.current) return;
    try {
      const runtime = frameRef.current?.contentWindow?.__dc;
      if (!runtime) return;
      runtime.setSource(source);
      sent.current = source;
    } catch {
      // A later boot catches up from the latest source.
    }
  }, [frameRef, source]);

  return (
    <iframe
      ref={frameRef}
      title={path}
      data-board={path}
      sandbox="allow-scripts allow-same-origin allow-popups"
      className={frameless ? 'block border-0 bg-transparent' : 'block border-0 bg-white'}
      style={{ width, height, pointerEvents: 'auto' }}
    />
  );
}

function Problem({ title }: { title: string }): ReactNode {
  return (
    <div className="grid size-full place-items-center bg-canvas px-4">
      <EmptyState icon={<Palette className="size-6" />} title={title} />
    </div>
  );
}

export function InlineView(): ReactNode {
  const [state, setState] = useState<PreviewState>(LOADING);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [errors, setErrors] = useState<BoardError[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const navigateRef = useRef<(path: string) => void>(() => {});
  const fileCache = useRef(new Map<string, string>());
  const loadFile = useRef<(path: string) => Promise<string | null>>(async () => null);

  useLayoutEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const measure = (): void => setBox({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let stopped = false;
    let artifact: ArtifactCapability | null = null;
    let shell: ShellConnection | null = null;
    let stopChanges: (() => void) | null = null;
    let stopCommands: (() => void) | null = null;
    let stopFiles: (() => void) | null = null;
    let canvas = emptyCanvas();
    let canvasTitle = '';
    let hostTitle = '';
    let current: { path: string; play: boolean } | null = null;
    let request: PreviewRequest = previewRequestFromHash(location.hash);
    let sequence = 0;
    let draining = false;
    let resync = false;
    const pending = new Set<string>();
    const cache = fileCache.current;
    cache.clear();

    const projectFile = (path: string): string | null => {
      if (!path.startsWith('project/') || path.includes('\\') || path.split('/').includes('..')) return null;
      return projectPath(path);
    };

    const readSource = async (path: string, force = false): Promise<string> => {
      const file = artifactPath(path);
      const held = force ? undefined : cache.get(file);
      if (held !== undefined) return held;
      if (!artifact) throw new Error(uiText('This design could not be opened'));
      const text = await artifact.readText(file);
      cache.set(file, text);
      return text;
    };

    loadFile.current = async (target: string): Promise<string | null> => {
      const rel = target.startsWith('project/') ? projectFile(target) : projectFile(`project/${target}`);
      if (!rel || !rel.endsWith('.dc.html')) return null;
      try {
        return await readSource(rel);
      } catch {
        return null;
      }
    };

    const publishPlace = (path: string, play: boolean): void => {
      const hash = artboardFragment(path, canvas, play ? 'play' : 'artboard');
      if (shell) {
        shell.currentDesignPlace(hash);
        return;
      }
      try {
        history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`);
      } catch {
        // A sandboxed preview still shows the board when its address cannot change.
      }
    };

    const showBoard = async (path: string, play: boolean, publish: boolean, keepOnError = false): Promise<void> => {
      const seq = ++sequence;
      current = { path, play };
      setErrors([]);
      let source: string;
      try {
        source = await readSource(path);
      } catch (error) {
        if (stopped || seq !== sequence) return;
        if (keepOnError) return;
        current = null;
        setState({
          status: 'error',
          error: errorText(error),
          title: canvas.title || canvasTitle || hostTitle,
          canvas,
          target: null,
          source: null,
        });
        return;
      }
      if (stopped || seq !== sequence) return;
      const target: PreviewTarget = { kind: 'board', path, page: canvas.boards[path]?.page ?? null, play };
      setState({
        status: 'ready',
        error: '',
        title: canvas.title || canvasTitle || hostTitle,
        canvas,
        target,
        source,
      });
      document.title = canvas.title || canvasTitle || hostTitle || uiText('Design');
      if (publish) publishPlace(path, play);
    };

    const showRequest = async (next: PreviewRequest, publish = true): Promise<void> => {
      request = next;
      const target = previewTarget(canvas, request);
      if (target.kind === 'board') {
        await showBoard(target.path, target.play, publish);
        return;
      }
      if (stopped) return;
      sequence++;
      current = null;
      setErrors([]);
      setState({
        status: 'ready',
        error: '',
        title: canvas.title || canvasTitle || hostTitle,
        canvas,
        target,
        source: null,
      });
    };

    navigateRef.current = (target: string): void => {
      if (!canvas.boards[target]) return;
      request = { kind: 'board', path: target, play: true };
      void showBoard(target, true, true);
    };

    const reloadCanvas = async (): Promise<void> => {
      if (!artifact) return;
      let text: string | null = null;
      try {
        text = await artifact.readText('project/canvas.json');
      } catch (error) {
        if (!isArtifactError(error, 'not_found')) throw error;
      }
      if (stopped) return;
      const parsed = text === null ? { canvas: emptyCanvas(), error: null } : parseCanvas(text);
      if (parsed.error) throw new Error(parsed.error);
      canvas = parsed.canvas;
      canvasTitle = parsed.canvas.title ?? '';
      hostTitle = await artifact.title().catch(() => hostTitle);
      if (stopped) return;
      if (current && canvas.boards[current.path]) await showBoard(current.path, current.play, false);
      else await showRequest(request, false);
    };

    const invalidate = (paths: readonly string[]): void => {
      if (!paths.length) return;
      try {
        frameRef.current?.contentWindow?.__dc?.invalidate(paths);
      } catch {
        // The runtime boots later with the fresh files from the cache and artifact.
      }
    };

    const drain = async (): Promise<void> => {
      if (draining) return;
      draining = true;
      try {
        while (!stopped && (resync || pending.size > 0)) {
          const doResync = resync;
          resync = false;
          const changed = [...pending];
          pending.clear();
          if (doResync) cache.clear();

          if (doResync || changed.includes('project/canvas.json')) {
            try {
              await reloadCanvas();
            } catch (error) {
              if (!stopped) {
                setState({
                  status: 'error',
                  error: errorText(error),
                  title: canvas.title || canvasTitle || hostTitle,
                  canvas,
                  target: null,
                  source: null,
                });
              }
            }
          }

          const boards = [...new Set(
            (doResync ? Object.keys(canvas.boards).map(artifactPath) : changed)
              .map(projectFile)
              .filter((path): path is string => path !== null && path.endsWith('.dc.html')),
          )];
          for (const path of boards) cache.delete(artifactPath(path));

          if (!stopped && current && boards.includes(current.path)) {
            try {
              await showBoard(current.path, current.play, false, true);
            } catch {
              // A transient read failure keeps the last shown board; the next event retries.
            }
          } else if (!stopped && !current && boards.length) {
            await showRequest(request, false);
          }
          if (!stopped && doResync) invalidate(Object.keys(canvas.boards));
          else if (!stopped && boards.length) invalidate(boards);
        }
      } finally {
        draining = false;
      }
    };

    const onChange = (event: { changes: Record<string, string | null>; resync?: boolean }): void => {
      if (stopped) return;
      if (event.resync) resync = true;
      for (const path of Object.keys(event.changes)) {
        if (path === 'project/canvas.json' || (path.startsWith('project/') && path.endsWith('.dc.html'))) pending.add(path);
      }
      if (resync || pending.size) void drain();
    };

    const applyRequest = (next: PreviewRequest, publish: boolean): void => {
      request = next;
      sequence++;
      void showRequest(request, publish);
    };

    const onHash = (): void => applyRequest(previewRequestFromHash(location.hash), true);

    void (async () => {
      try {
        const connected = await connectHost(['artifact']);
        if (stopped) {
          connected.shell?.dispose();
          return;
        }
        artifact = connected.caps.artifact;
        shell = connected.shell;
        if (!artifact) throw new Error(uiText('This design could not be opened'));
        stopChanges = artifact.onChange(onChange);
        stopCommands = shell?.onCommand((command) => {
          if (command.cmd !== 'goto_design') return;
          applyRequest(previewRequestFromHash(command.hash), false);
        }) ?? null;
        stopFiles = shell?.onFilesChanged(() => true) ?? null;
        window.addEventListener('hashchange', onHash);
        await reloadCanvas();
        if (stopped) return;
        const target = previewTarget(canvas, request);
        if (target.kind === 'board') {
          await showBoard(target.path, target.play, true);
        } else {
          await showRequest(request, false);
        }
      } catch (error) {
        if (stopped) return;
        setState({
          status: 'error',
          error: errorText(error),
          title: canvas.title || canvasTitle || hostTitle,
          canvas,
          target: null,
          source: null,
        });
      }
    })();

    return () => {
      stopped = true;
      sequence++;
      window.removeEventListener('hashchange', onHash);
      stopChanges?.();
      stopCommands?.();
      stopFiles?.();
      shell?.dispose();
      navigateRef.current = () => {};
      cache.clear();
    };
  }, [boxRef, frameRef]);

  const navigate = (target: string): void => {
    if (state.status !== 'ready' || state.target?.kind !== 'board' || !state.canvas.boards[target]) return;
    navigateRef.current(target);
  };

  const target = state.target;
  const entry = target?.kind === 'board' ? state.canvas.boards[target.path] : undefined;
  const fill = entry?.expand === 'fill';
  const scale = !fill && entry && box.width > 0 && box.height > 0
    ? Math.min(1, box.width / entry.w, box.height / entry.h)
    : 0;

  return (
    <div ref={boxRef} data-open-artifacts-inline-view="" className="relative size-full overflow-hidden bg-stage">
      {state.status === 'loading' ? (
        <div className="flex size-full items-center justify-center bg-canvas">
          <Loader2 className="size-5 animate-spin text-fg-subtle" aria-label={uiText('Loading')} />
        </div>
      ) : state.status === 'error' ? (
        <div className="grid size-full place-items-center bg-canvas px-4">
          <EmptyState icon={<TriangleAlert className="size-6" />} title={uiText('This design could not be opened')}>
            <p role="alert">{state.error}</p>
          </EmptyState>
        </div>
      ) : target?.kind === 'missing-artboard' ? (
        <Problem title={uiText('This artboard is no longer on the canvas.')} />
      ) : target?.kind === 'empty-page' ? (
        <Problem title={uiText('This page has no artboards.')} />
      ) : target?.kind === 'empty-canvas' ? (
        <Problem title={uiText('This canvas has no artboards.')} />
      ) : entry && target?.kind === 'board' && state.source !== null ? (
        fill ? (
          box.width > 0 && box.height > 0 ? (
            <InlineBoard
              key={target.path}
              path={target.path}
              source={state.source}
              width={box.width}
              height={box.height}
              frameless={!!entry.frameless}
              loadFile={loadFile.current}
              onNavigate={navigate}
              onErrors={setErrors}
              frameRef={frameRef}
            />
          ) : null
        ) : scale > 0 ? (
          <div className="flex size-full items-center justify-center overflow-hidden">
            <div className="overflow-hidden" style={{ width: entry.w * scale, height: entry.h * scale }}>
              <div style={{ width: entry.w, height: entry.h, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                <InlineBoard
                  key={target.path}
                  path={target.path}
                  source={state.source}
                  width={entry.w}
                  height={entry.h}
                  frameless={!!entry.frameless}
                  loadFile={loadFile.current}
                  onNavigate={navigate}
                  onErrors={setErrors}
                  frameRef={frameRef}
                />
              </div>
            </div>
          </div>
        ) : null
      ) : null}
      {errors[0] ? (
        <div role="status" className="pointer-events-none absolute inset-x-3 bottom-3 rounded-lg bg-danger px-3 py-2 text-xs text-white shadow">
          {errors[0].message}
        </div>
      ) : null}
    </div>
  );
}
