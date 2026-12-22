import type { CardAction, PageArtifact } from '@openartifactsai/library-page';
import { SHELL_PARAMS, shellPath } from '@openartifactsai/protocol';

/** A monitor: the card's menu opens a live artifact's local working copy instead of its site. */
const LOCAL_COPY_ICON = 'M2.5 3.25h11a.75.75 0 0 1 .75.75v6.5a.75.75 0 0 1-.75.75h-11a.75.75 0 0 1-.75-.75V4a.75.75 0 0 1 .75-.75ZM5.25 13.25h5.5M8 11.25v2';

/** The address that opens a published artifact from this computer's working copy. */
export function localWorkingCopyHref(id: string): string {
  return `${shellPath(id)}?${SHELL_PARAMS.local}=1`;
}

/** Whether an artifact is shared live to a site, so its ordinary local address redirects there. */
export function hasLiveWebShare(artifact: Pick<PageArtifact, 'shares'>): boolean {
  return artifact.shares?.some((share) => share.site !== 'local' && share.sync === 'live') ?? false;
}

/** The library card's action for opening a live artifact's working copy here instead of on its site. */
export function localWorkingCopyAction(label: string): CardAction {
  return {
    id: 'open-local-working-copy',
    label,
    icon: LOCAL_COPY_ICON,
    when: hasLiveWebShare,
    run: (artifact) => location.assign(localWorkingCopyHref(artifact.id)),
  };
}
