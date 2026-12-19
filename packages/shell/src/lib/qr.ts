/**
 * A local-network viewer link as a standalone SVG. Rendering happens here in
 * the browser; the link is never sent anywhere to make the code.
 */

import { renderSVG } from 'uqr';

export function viewerQrSvg(url: string): string {
  return renderSVG(url, {
    ecc: 'M',
    border: 3,
    pixelSize: 8,
    whiteColor: '#ffffff',
    blackColor: '#111111',
  }).replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
}
