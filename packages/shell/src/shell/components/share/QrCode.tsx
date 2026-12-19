/** The QR code for a read-only viewer link on the local network. */

import { useMemo, type ReactNode } from 'react';
import { t } from '../../../lib/i18n.ts';
import { viewerQrSvg } from '../../../lib/qr.ts';

export function ViewerQr({ url }: { url: string }): ReactNode {
  const svg = useMemo(() => viewerQrSvg(url), [url]);
  return (
    <div data-share-qr="" className="mx-0 mb-3 rounded-xl border border-line bg-surface-2 p-3">
      <div
        role="img"
        aria-label={t('qrViewerAlt')}
        className="mx-auto size-40 rounded-lg bg-white p-2 [&_svg]:block [&_svg]:size-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className="mb-0 mt-2 text-center text-xs text-fg-muted">{t('qrViewerHint')}</p>
    </div>
  );
}
