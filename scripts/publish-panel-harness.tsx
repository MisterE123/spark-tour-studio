// Test harness only: mounts the panel on the in-memory stand-in bridge. Nothing in src/ imports the stand-in.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {createPublishStandIn} from '../src/publish-bridge-standin';
import {PublishPanel} from '../src/publish-panel';
import {cloudflareProblems, publishProblems} from '../src/publish-wording';
import {blankProject} from '../shared/project.mjs';

const options = JSON.parse(new URLSearchParams(location.search).get('options') ?? '{}');
const bridge = createPublishStandIn(options);
(window as unknown as {harness: unknown}).harness = {calls: bridge.calls, release: () => bridge.releasePublish(), problemCodes: Object.keys(publishProblems), placeholders: [...new Set([...JSON.stringify([publishProblems, cloudflareProblems]).matchAll(/\{(\w+)\}/g)].map(match => match[1]))], closed: 0, copied: [] as string[], opened: [] as string[], signedIn: 0};
const state = (window as unknown as {harness: {closed: number; copied: string[]; opened: string[]; signedIn: number}}).harness;
const project = {...(blankProject() as object), title: 'Harbour tour'} as never;
createRoot(document.getElementById('root')!).render(<PublishPanel bridge={bridge} project={project} hosting={{assetBaseUrl: './', sceneUrls: {}}}
  onClose={() => { state.closed++; }} signIn={async () => { state.signedIn++; }} openExternal={address => { state.opened.push(address); }} copyText={async value => { state.copied.push(value); }} />);