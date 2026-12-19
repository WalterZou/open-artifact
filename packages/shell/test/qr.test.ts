import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { viewerQrSvg } from '../src/lib/qr.ts';

describe('LAN viewer QR code', () => {
  const link = 'http://192.168.1.20:4800/s/abcdefghijklmnopqrstuv?part=%23artboard-main&open_artifacts_view=inline';

  it('renders a self-contained SVG that cannot run or fetch anything', () => {
    const svg = viewerQrSvg(link);
    assert.match(svg, /^<svg aria-hidden="true" focusable="false" /);
    assert.match(svg, /viewBox="/);
    assert.match(svg, /<(?:path|rect)\b/);
    assert.doesNotMatch(svg, /<script\b|<image\b|\bhref\s*=|\son\w+\s*=/i);
  });

  it('is deterministic for one address and changes with the address', () => {
    assert.equal(viewerQrSvg(link), viewerQrSvg(link));
    assert.notEqual(viewerQrSvg(link), viewerQrSvg(link.replace('artboard-main', 'artboard-other')));
  });
});
