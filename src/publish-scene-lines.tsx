import React from 'react';
import type {PublishStatus} from './publish-model';
import {sceneFiles} from './publish-panel-text';

// README 5.16: before a publish, what happens to scenes hosted somewhere else (D16, D17). With every file downloaded
// into the folder (L6), nothing is left out, so D16 is not shown.
export function SceneFilesLines({status, everything = false}: {status: PublishStatus; everything?: boolean}) {
  const f = status.sceneFiles;
  if (!f || !f.total) return null;
  return <>{!everything && f.fromAddress > 0 && <p className="publish-muted publish-scene-files">{sceneFiles.fromAddress(f.fromAddress, f.total)}</p>}
    {f.notFound > 0 && <p className="publish-note publish-scene-files">{sceneFiles.stillSent(f.notFound, f.total)}</p>}</>;
}
