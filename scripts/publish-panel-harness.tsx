// Test harness only: mounts the panel on the in-memory stand-in bridge. Nothing in src/ imports the stand-in.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {createPublishStandIn} from '../src/publish-bridge-standin';
import {PublishPanel} from '../src/publish-panel';
import {EditorSceneHosting} from '../src/editor-scene-hosting';
import {cloudflareProblems, publishProblems} from '../src/publish-wording';
import {blankProject} from '../shared/project.mjs';

const options = JSON.parse(new URLSearchParams(location.search).get('options') ?? '{}');
const bridge = createPublishStandIn(options);
// options.readiness: the warnings before publishing (issue #44) the desktop would answer.
if (options.readiness) bridge.checkReadiness = async () => { bridge.calls.push({call: 'checkReadiness', args: []} as never); return {lines: options.readiness}; };
(window as unknown as {harness: unknown}).harness = {calls: bridge.calls, release: () => bridge.releasePublish(), problemCodes: Object.keys(publishProblems), placeholders: [...new Set([...JSON.stringify([publishProblems, cloudflareProblems]).matchAll(/\{(\w+)\}/g)].map(match => match[1]))], closed: 0, copied: [] as string[], opened: [] as string[], signedIn: 0, signedOut: 0};
const state = (window as unknown as {harness: {closed: number; copied: string[]; opened: string[]; signedIn: number; signedOut: number}}).harness;
const project = {...(blankProject() as object), title: 'Harbour tour'} as never;
// options.editor mounts the panel as src/editor-publishing.tsx does, with a folder picker that answers options.picked.
const editor = options.editor ? {githubPages: true, forgetDestinations: ['cloudflare'], onSceneFiles: () => undefined, chooseLocalFolder: async () => options.picked ?? null} : {};
// options.sceneCheck mounts the Scene files screen (src/editor-scene-hosting.tsx) instead, with a check that answers it.
if (options.sceneCheck) {
  (window as unknown as {studio: unknown}).studio = {checkPublishSceneFiles: async () => options.sceneCheck};
  const hosted = {...(blankProject() as object), title: 'Harbour tour', scenes: [{id: 'a', name: 'Harbour'}, {id: 'b', name: 'Lighthouse'}, {id: 'c', name: 'Market'}]} as never;
  createRoot(document.getElementById('root')!).render(<EditorSceneHosting project={hosted} hosting={{assetBaseUrl: 'https://files.example.com/tour/', sceneUrls: {}}}
    onApply={value => { (state as unknown as {applied: unknown}).applied = value; }} onClose={() => { state.closed++; }} />);
} else createRoot(document.getElementById('root')!).render(<PublishPanel bridge={bridge} project={project} hosting={{assetBaseUrl: './', sceneUrls: {}}} {...editor}
  onShowScene={options.readiness ? (id: string) => { (state as unknown as {shown: string[]}).shown = [...((state as unknown as {shown?: string[]}).shown ?? []), id]; } : undefined}
  onClose={() => { state.closed++; }} signIn={async () => { state.signedIn++; (bridge as unknown as {signedIn(): void}).signedIn(); }} signOut={async () => { state.signedOut++; }} openExternal={address => { state.opened.push(address); }} copyText={async value => { state.copied.push(value); }} />);