import assert from 'node:assert/strict';
import { it } from 'node:test';
import { localWorkingCopyAction, localWorkingCopyHref } from '../src/home/library/local-copy.ts';

const artifact = (shares: Array<{ site: string; sync: 'snapshot' | 'live'; url: string | null; shared?: boolean | null }>) => ({ shares }) as never;

it('offers the local working copy only for live shares on a site', () => {
  const action = localWorkingCopyAction('Open local working copy');
  assert.equal(action.when?.(artifact([{ site: 'lan208', sync: 'live', url: 'http://208/a/1' }])), true);
  assert.equal(action.when?.(artifact([{ site: 'lan208', sync: 'live', url: 'http://208/a/1', shared: false }])), true, 'restricted access is still a live share');
  assert.equal(action.when?.(artifact([{ site: 'lan208', sync: 'snapshot', url: 'http://208/a/1' }])), false);
  assert.equal(action.when?.(artifact([{ site: 'local', sync: 'live', url: 'http://127.0.0.1/a/1' }])), false);
  assert.equal(action.when?.({ shares: undefined } as never), false);
  assert.equal(localWorkingCopyHref('art_1'), '/a/art_1?open_artifacts_local=1');
});
