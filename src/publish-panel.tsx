import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Hosting, Project} from './model';
import type {
  FoundPublishedTour, PublishBridge, PublishConfirmation, PublishDestinationId, PublishMovePlan, PublishNameCheck, PublishProblem,
  PublishProgress, PublishRequest, PublishStatus, PublishedVersion, SceneReadinessLine,
  AttachChoice,
} from './publish-model';
import {Button, Field} from './ui';
import {Icon, IconButton} from './icons';
import * as text from './publish-panel-text';
import * as cfText from './cloudflare-panel-text';
import {CloudflareBody} from './cloudflare-panel';
import {SceneFilesLines} from './publish-scene-lines';
import './publish-panel.css';

// The publish panel of specs/publishing/README.md section 5. It talks only to a PublishBridge, so the stand-in or the real bridge
// can sit behind it, and every string comes from publish-panel-text.ts (which cuts them out of publish-wording.ts). It stores nothing.
export interface PublishPanelProps {
  bridge: PublishBridge;
  project: Project;
  hosting: Hosting;
  onClose: () => void;
  githubPages?: boolean;
  /** Destinations whose "Stop publishing" has a backend (the editor: Cloudflare only). Default: all. */
  forgetDestinations?: Destination[];
  /** Signs out of GitHub; without it Details shows no Sign out. */
  signOut?: () => Promise<void>;
  onSceneFiles?: () => void;
  onCopyDecision?: (decision:'new'|'keep') => Promise<void>;
  readStandings?: () => Promise<PublishStatus['destinations']>;
  chooseLocalFolder?: () => Promise<string|null>;
  /** Signs in to GitHub (the code flow); the bridge of task A has no call for it. */
  signIn?: () => Promise<void>;
  /** A line about what just happened elsewhere, e.g. where a downloaded tour was opened (issue #47). */
  notice?: string;
  openExternal?: (address: string) => void;
  copyText?: (value: string) => Promise<void>;
  /** Shows a scene named in the warnings before publishing (issue #44); without it the lines have no button. */
  onShowScene?: (sceneId: string) => void;
}
type Destination = PublishDestinationId;
interface Action {id: string; label: string; primary?: boolean; run: () => void | Promise<void>}
type Confirm =
  | {kind: 'put-back'; version: PublishedVersion}
  | {kind: 'replace-newer'; remoteHead?:string} | {kind: 'make-public'; then: 'web-page' | 'publish'} | {kind: 'web-on'} | {kind: 'web-off'} | {kind: 'forget'};
type Card = null | {kind: 'found'; folder: string; title: string; versions: number} | {kind: 'connect'; found?: FoundPublishedTour; address: string; error?: string; errorCode?: string; technical?: string} | {kind: 'move'; plan: PublishMovePlan};

const ids: Destination[] = ['local', 'github', 'cloudflare'];
const defaultOpen = (address: string) => { window.open(address, '_blank', 'noopener'); };
const defaultCopy = (value: string) => navigator.clipboard.writeText(value);
const slug = (title: string) => (title.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'tour').slice(0, 60);
const validName = (name: string) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(name);
const asDate = (status: PublishStatus) => status.last?.publishedAt;
const remoteDate = (status: PublishStatus) => status.updatedAt ?? status.last?.publishedAt ?? '';

export function PublishPanel({bridge: plainBridge, onShowScene, project, hosting, onClose, signIn, notice, githubPages = true, forgetDestinations = ids, signOut, onSceneFiles, onCopyDecision, readStandings, chooseLocalFolder, openExternal = defaultOpen, copyText = defaultCopy}: PublishPanelProps) {
  // H1 mounts the GitHub flow; the fixture and full panel keep every destination and action.
  // One panel for the editor and the harness: what shows depends on what the bridge can do, not on a preview mode.
  // Before every publish, for every destination: scenes whose card picture or Walk visitors will not get (issue #44).
  // A warning only: Publish anyway sends the same request, so every setting is kept; Back publishes nothing.
  const [readiness, setReadiness] = useState<{lines: SceneReadinessLine[]; decide: (go: boolean) => void} | null>(null);
  const statusRef = useRef<PublishStatus | null>(null);
  const bridge = useMemo<PublishBridge>(() => {
    const check = plainBridge.checkReadiness;
    if (!check) return plainBridge;
    return {...plainBridge, publishNow: async (p, h, request) => {
      const lines = await check.call(plainBridge, p, h).then(result => result.lines, () => []);
      if (lines.length) {
        const go = await new Promise<boolean>(decide => setReadiness({lines, decide}));
        setReadiness(null);
        if (!go) return statusRef.current ?? plainBridge.getPublishStatus(p, h, {online: false});
      }
      return plainBridge.publishNow(p, h, request);
    }};
  }, [plainBridge]);
  // A refusal of a folder Studio was asked to find or use, with the folder it is about (issue #46). It belongs to the
  // destination and the view it was given in: it goes when either changes, so it never stands over a folder it is not about.
  const [recovery,setRecovery]=useState<{text:string;folder?:string;destination?:string}|null>(null);
  const recoveryMessage=recovery?.text??'';
  const setRecoveryMessage=(text:string,folder?:string)=>setRecovery(text?{text,folder,destination:statusRef.current?.current??undefined}:null);
  const [movedFrom,setMovedFrom]=useState('');
  const [rewriteLocal,setRewriteLocal]=useState(false);
  const [status, setStatus] = useState<PublishStatus | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [copyError,setCopyError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<PublishProgress | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [card, setCard] = useState<Card>(null);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState('');
  const [versions, setVersions] = useState<PublishedVersion[] | null>(null);
  const [draft, setDraft] = useState({folder: '', includeHosted: false, name: slug(project.title ?? ''), private: true, privateTouched: false, webPage: false});
  const [check, setCheck] = useState<PublishNameCheck | {state: string; tracked?: string} | null>(null);
  const [keepCopy, setKeepCopy] = useState(false);
  const [versionsKey, setVersionsKey] = useState(0);
  const lastRequest = useRef<PublishRequest | null>(null);
  const headline = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  // Earlier versions are wired for every destination: the run controller answers one shape for local, GitHub and Cloudflare.
  const versionsWired = !!status?.current;
  statusRef.current = status;
  const stateKey = status ? status.current + ':' + status.state + ':' + (status.problem?.code ?? '') + ':' + (confirm?.kind ?? '') + ':' + (card?.kind ?? '') + ':' + choosing : '';

  const load = useCallback(async () => {
    if (busyRef.current) return;
    try { setStatus(await bridge.getPublishStatus(project, hosting, {online: true})); setDismissed(false); } catch { /* keeps the last known status */ }
  }, [bridge, project, hosting]);
  useEffect(() => { void load(); const onFocus = () => { void load(); }; window.addEventListener('focus', onFocus); return () => window.removeEventListener('focus', onFocus); }, [load]);
  useEffect(() => {
    if (!githubPages || status?.current!=='github' || status.webPage?.state!=='behind' || busy) return;
    const timer=window.setTimeout(()=>void load(),8000);
    return ()=>window.clearTimeout(timer);
  }, [githubPages,status,busy,load]);
  // Shown from Studio's record only (issue #48): ask the place what it has now, at once.
  useEffect(() => { if (status?.check === 'checking' && !busy) void load(); }, [status?.check, busy, load]);
  useEffect(() => bridge.onPublishProgress(setProgress), [bridge]);
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busyRef.current) onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);
  useEffect(() => { if (stateKey) headline.current?.focus(); }, [stateKey]);
  useEffect(() => { setRecovery(value => value && value.destination !== (status?.current ?? undefined) ? null : value); }, [status?.current]);
  // A folder chosen for the setup, or another view, replaces the refusal: the field then names the folder in question.
  useEffect(() => { setRecovery(null); }, [draft.folder, rewriteLocal, status?.state]);
  useEffect(() => { if (status?.current === 'local') setDraft(value => ({...value, folder: status.folder ?? '', includeHosted: status.includeHosted ?? false})); }, [status?.current, status?.folder, status?.includeHosted]);
  useEffect(() => {
    if (!versionsWired || !status?.current || status.state !== 'in-sync' && status.state !== 'changes' && status.state !== 'earlier-published') { setVersions(null); return; }
    let live = true;
    void bridge.listPublishedVersions().then(list => { if (live) setVersions(Array.isArray(list) ? list : null); }, () => { if (live) setVersions(null); });
    return () => { live = false; };
  }, [bridge, versionsWired, status?.current, status?.state, status?.last?.id, versionsKey]);
  useEffect(() => {
    if (!status?.current || status.state !== 'never' && !(rewriteLocal && status.current==='local')) return;
    const id = status.current;
    if (id === 'local' && !draft.folder || id === 'cloudflare') return;
    if (id !== 'local' && !validName(draft.name)) { setCheck(null); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      const values = id === 'local' ? {folder: draft.folder, includeHosted: draft.includeHosted} : id === 'github' ? {name: draft.name, private: draft.private, webPage: draft.webPage} : {name: draft.name};
      void (bridge.checkPublishSetup as (destination: Destination, values: unknown) => Promise<unknown>)(id, values).then(result => { if (live) setCheck(result as PublishNameCheck); }, () => undefined);
    }, id === 'local' ? 0 : 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [bridge, status?.current, status?.state, rewriteLocal, draft.folder, draft.includeHosted, draft.name, draft.private, draft.webPage]);

  // Issue #45: after a sign-in attempt ends, the panel checks again by itself (and not while it runs: a focus while
  // the browser is open must not show a half-finished answer), then `then` carries on, e.g. finds the tour again.
  const signInThenCheck = async (then?: () => Promise<void> | void) => {
    if (!signIn || busyRef.current) return;
    busyRef.current = true;
    try { await signIn(); } finally { busyRef.current = false; }
    await load();
    await then?.();
  };
  const run = async (task: () => Promise<PublishStatus | void>) => {
    busyRef.current = true; setBusy(true);
    try { const next = await task(); if (next) { setStatus(next); setDismissed(false); } } finally { busyRef.current = false; setBusy(false); setProgress(null); }
  };
  const request = (id: Destination, confirmations: PublishConfirmation[] = []): PublishRequest => id === 'local'
    ? {destination: 'local', setup: {folder: draft.folder, includeHosted: draft.includeHosted}, confirm: confirmations}
    : id === 'github' ? {destination: 'github', setup: {name: draft.name, private: draft.private, webPage: draft.webPage}, confirm: confirmations}
      : {destination: 'cloudflare', setup: {name: draft.name}, confirm: confirmations};
  const publish = (confirmations: PublishConfirmation[] = [], again = false, remoteHead?: string) => {
    const id = status?.current; if (!id) return;
    const prior=again&&lastRequest.current?.destination===id?lastRequest.current:null;
    const next = prior ? {...prior, confirm:[...new Set([...prior.confirm,...confirmations])],...(remoteHead?{remoteHead}:{})} as PublishRequest : {...request(id,confirmations),...(remoteHead?{remoteHead}:{})};
    lastRequest.current = next;
    return run(async () => { const result = await bridge.publishNow(project, hosting, next); if (result.state === 'in-sync') setRewriteLocal(false); return result; });
  };
  const choose = (id: Destination) => run(async () => { setChoosing(false); setCard(null); setCheck(null); setRewriteLocal(false); setRecovery(null); return bridge.showDestination(id); });
  // L19 and L22 "Use a different folder…": pick the folder, then the setup checks it and publishes there. Without a picker (the fixture) it finds one.
  const otherLocalFolder = async () => { if (!chooseLocalFolder) return findFolder(); const picked = await chooseLocalFolder(); if (picked) { setCheck(null); setDraft(value => ({...value, folder: picked})); setRewriteLocal(true); } };
  const copy = async (value: string) => { try { await copyText(value); setCopied(value); window.setTimeout(() => setCopied(current => current === value ? '' : current), 2000); } catch { /* nothing to confirm */ } };
  const findFolder = () => run(async () => {
    setRecoveryMessage('');
    try {const result = await bridge.findPublishFolder();
      if (result.ok) setCard({kind: 'found', folder: result.folder, title: result.title, versions: result.versions});
      // A folder on this computer that is empty, or holds this tour's unfinished publish, is the folder to publish to:
      // it goes into the folder field and the setup checks it there (issue #46).
      else if (statusRef.current?.current === 'local' && result.folder && (result.why === 'empty' || result.why === 'unfinished-this-tour')) { setCheck(null); setDraft(value => ({...value, folder: result.folder!})); setRewriteLocal(true); }
      else if(result.reason!=='cancelled')setRecoveryMessage(result.message||'Studio could not open that website folder.', result.folder);
    }catch{setRecoveryMessage('Studio could not open that website folder.');}
  });
  const planMove=()=>run(async()=>{
    setRecoveryMessage('');
    try{const plan=await bridge.planMovePublishFolder();if(plan)setCard({kind:'move',plan});}
    catch{setRecoveryMessage('Studio could not prepare that move.');}
  });
  const webAddress = status?.links.find(link => link.kind === 'web')?.address ?? status?.webPage?.address ?? '';
  const repoAddress = status?.links.find(link => link.kind === 'repository')?.address ?? '';

  const repoParts=repoAddress.replace(/^https:\/\/github\.com\//i,'').replace(/\.git$/i,'').split('/');
  const prospectiveWebAddress=webAddress || (repoParts.length===2?'https://'+repoParts[0]+'.github.io/'+repoParts[1]+'/':'');

  if (!status) return <PanelFrame onClose={onClose} busy={false}><PublishLoading label={text.checkingTour}/></PanelFrame>;
  const current = status.current;

  // ---- the chooser ----
  const showChoices=()=>{setRecovery(null);setChoosing(true);if(readStandings)void readStandings().then(destinations=>setStatus(value=>value?{...value,destinations}:value),()=>{});};
  const tiles = <Tiles status={status} onChoose={choose} />;
  const showTiles = choosing || !current;
  const place = current ? status.destinations[current] : null;
  const copyBanner = status.copyOf && !dismissed
    ? <div className="publish-note publish-copy"><p>{text.copyOf(status.copyOf.place).line}</p><div className="publish-actions"><Button disabled={busy} onClick={() => decideCopy('new')}>{text.copyChoices.publishElsewhere}</Button><Button disabled={busy} onClick={() => decideCopy('keep')}>{text.copyChoices.keepPublishing}</Button></div>{copyError&&<p role="alert">Studio could not save that choice. No publication was changed.</p>}</div> : null;
  const decideCopy=(choice:'new'|'keep')=>{
    if(!onCopyDecision){if(choice==='new')setChoosing(true);else setDismissed(true);return;}
    setCopyError(false);
    void run(async()=>{try{await onCopyDecision(choice);return bridge.getPublishStatus(project,hosting,{online:false});}catch{setCopyError(true);}});
  };

  const body = (() => {
    if (readiness) return <SceneReadiness lines={readiness.lines} headlineRef={headline} onDecide={readiness.decide}
      onShowScene={onShowScene ? id => { readiness.decide(false); onShowScene(id); } : undefined} />;
    if (busy && progress && current) return <Running destination={current} progress={progress} onStop={() => { void bridge.stopPublish(); }} note={current === 'github' && progress.step==='waiting-for-web-page'?'The files are already on GitHub. Stopping only stops waiting for the web page.':current === 'local' ? text.local.stopNote : current === 'github' ? text.github.stopNote : cfText.stopNote} headlineRef={headline} />;
    if (busy && current && !progress) return <Running destination={current} progress={null} onStop={() => { void bridge.stopPublish(); }} note="" headlineRef={headline} />;
    if (showTiles) return <>
      <h2 className="publish-headline" tabIndex={-1} ref={headline}>{text.chooser.title}</h2><p className="publish-muted">{text.chooser.intro}</p>{tiles}<p className="publish-muted">{text.chooser.eachOwnSetup}</p>
      {<ConnectLink onClick={() => setCard({kind: 'connect', address: ''})} />}{card && renderCard()}
    </>;
    return <>
      <div className="publish-folded"><span>{text.folded(place?.name ?? '').line}</span><button className="publish-link" disabled={!!onCopyDecision && !!copyBanner} onClick={showChoices}>{text.folded('').change}</button></div>
      {copyBanner}
      {recoveryMessage&&<div className="publish-recovery"><p className="publish-problem-line" role="alert">{recoveryMessage}</p>{recovery?.folder&&<p className="publish-muted publish-recovery-folder">{recovery.folder}</p>}</div>}
      {notice&&<p className="publish-muted" role="status">{notice}</p>}
      {movedFrom&&<p className="publish-muted" role="status">The original is still at {movedFrom}. <button className="publish-link" onClick={()=>void bridge.openPublishFolder('old')}>Show old folder</button></p>}
      {onCopyDecision && copyBanner ? null : current === 'cloudflare' ? <CloudflareBody bridge={bridge} status={status} project={project} hosting={hosting} busy={busy} versions={versions} reloadVersions={() => setVersionsKey(n => n + 1)}
        run={run} load={load} chooseElsewhere={showChoices} openExternal={openExternal} copy={copy} copied={copied} />
        : confirm ? renderConfirm() : card ? renderCard() : renderState()}
    </>;
  })();

  function renderCard() {
    if (!card) return null;
    if (card.kind === 'found') return <div className="publish-card"><h2 className="publish-headline" tabIndex={-1} ref={headline}>{text.found.headline}</h2><p>{text.found.sentence(card.title, status!.last?.publishedAt ?? '')}</p><p className="publish-muted">{card.folder} · {text.versions.heading(card.versions)}</p>
      <div className="publish-actions"><Button primary onClick={() => run(async () => { try{const next = await bridge.usePublishFolder(card.folder); setCard(null); return next;}catch(error){setRecoveryMessage(error instanceof Error?error.message:'Studio could not use that folder.');} })}>{text.found.buttons[0]}</Button><Button onClick={() => setCard(null)}>{text.found.buttons[1]}</Button></div></div>;
    if (card.kind === 'move') return <div className="publish-card"><h2 className="publish-headline" tabIndex={-1} ref={headline}>{text.moved.headline}</h2><p>{text.moved.sentence}</p>
      <p className="publish-muted">{card.plan.from} → {card.plan.to}</p><p className={card.plan.ok ? 'publish-muted' : 'publish-problem-line'}>{card.plan.ok ? text.moved.ok : card.plan.message||text.moved.notEmpty[0]}</p>
      {card.plan.ok&&<p className="publish-muted">Space needed: {Math.ceil(card.plan.neededBytes/1048576)} MB. Free space: {Math.floor(card.plan.freeBytes/1048576)} MB.</p>}
      <div className="publish-actions"><Button primary disabled={!card.plan.ok} onClick={() => run(async () => { try{const moved=await bridge.movePublishFolder(card.plan.to); setMovedFrom(moved.from);setCard(null);return bridge.getPublishStatus(project, hosting, {online: false});}catch(error){setRecoveryMessage(error instanceof Error?error.message:'Studio could not move that website.');} })}>{text.moved.buttons[0]}</Button><Button onClick={() => setCard(null)}>{text.moved.buttons[1]}</Button></div><p className="publish-muted">{text.moved.note}</p></div>;
    const c = card;
    // Issue #47: this tour, an empty project to put it in, or another tour (never connected without an explicit choice).
    const relation = c.found?.relation ?? (c.found?.sameTour ? 'same' : 'different');
    // Find it: a refusal keeps its code, so only a sign-in problem offers Sign in (issue #45); after signing in it finds again.
    const find = (value: typeof c) => run(async () => { try { const {found} = await bridge.attachPublished({address: value.address, folder: status!.folder ?? ''}); setCard({...value, found, error: undefined, errorCode: undefined, technical: undefined}); } catch (error) { const e = error as Error & {code?: string; technical?: string}; setCard({...value, found: undefined, error: e instanceof Error ? e.message : text.connect.notFound, errorCode: e?.code ?? '', technical: e?.technical ?? ''}); } });
    return <div className="publish-card"><h2 className="publish-headline" tabIndex={-1} ref={headline}>{text.connect.headline}</h2><p className="publish-muted">{text.connect.sentence}</p>
      <Field label={text.connect.find[0]}><input value={c.address} placeholder={text.connect.hint} onChange={event => setCard({...c, address: event.target.value, found: undefined, error: undefined})} /></Field>
      {c.error && <p className="publish-problem-line" role="alert">{c.error}</p>}
      {c.found && <p role="status">{text.connect.found(c.found.title)} {relation === 'same' ? text.connect.matches : relation === 'empty' ? text.connect.empty(c.found.title) : text.connect.different(c.found.projectTitle || project.title || '', c.found.title)}{c.found.publishedAt&&<> Last published {new Date(c.found.publishedAt).toLocaleDateString()}.</>}{c.found.bytes>0&&<> Download estimate: {Math.ceil(c.found.bytes/1048576)} MB.</>}</p>}
      <div className="publish-actions">{c.found
        ? <>{(relation === 'same' ? [['connect', text.connect.buttons[0]]] : relation === 'empty' ? [['open-here', text.connect.emptyButtons[0]]] : [['open-new', text.connect.differentButtons[0]], ['connect-anyway', text.connect.differentButtons[1]]] as [AttachChoice, string][]).map(([choice, label], index) =>
            <Button key={choice} primary={index === 0} onClick={() => run(async () => { try{const next = await bridge.attachPublished({address: c.address, folder: status!.folder ?? '', confirm: choice as AttachChoice}); setCard(null); return next;}catch(error){setCard({...c,found:undefined,error:error instanceof Error?error.message:text.connect.notFound});} })}>{label}</Button>)}
          <Button onClick={() => setCard(null)}>{relation === 'different' ? text.connect.differentButtons[2] : relation === 'empty' ? text.connect.emptyButtons[1] : text.connect.buttons[1]}</Button></>
        : <><Button primary disabled={!c.address} onClick={() => void find(c)}>{c.error && (c.errorCode === 'no-answer' || c.errorCode === 'sign-in-unreachable') ? text.problemText('no-answer', {}, 'github').buttons[0] : text.connect.find[1]}</Button>{c.error&&signIn&&signInFixes(c.errorCode)&&<Button onClick={()=>void signInThenCheck(()=>find(c))}>{text.github.signIn}</Button>}<Button onClick={() => setCard(null)}>{text.connect.buttons[1]}</Button></>}</div>
      {c.error && c.technical && <details className="publish-technical"><summary>{text.details.technical}</summary><pre>{c.technical}</pre></details>}</div>;
  }

  function renderConfirm() {
    if (!confirm) return null;
    const finish = (task: () => Promise<PublishStatus | void> | void) => { setConfirm(null); void run(async () => task()); };
    let view: {title: string; body: string; note?: string; yes: string; no: string; go: () => void};
    if (confirm.kind === 'put-back') { const version = confirm.version, v = text.versions.confirm(current!, version.publishedAt); view = {...v, go: () => finish(() => bridge.putBack(version.id))}; }
    else if (confirm.kind === 'replace-newer') { const c = text.ahead.confirm(remoteDate(status!)); const {remoteHead}=confirm; view = {title: c.title, body: c.body, yes: c.buttons[0], no: c.buttons[1], go: () => finish(() => publish(['replace-newer'],true,remoteHead))}; }
    else if (confirm.kind === 'make-public') { const c = text.makePublic(prospectiveWebAddress); const then = confirm.then; view = {...c, go: () => finish(() => then === 'publish' ? publish(['make-public']) : bridge.setWebPage(true, {confirm: ['make-public']}))}; }
    else if (confirm.kind === 'web-on') { const c = text.webOn(prospectiveWebAddress, status!.private !== false); view = {title: c.title, body: c.body, note: c.privateNote, yes: c.yes, no: c.no, go: () => finish(() => bridge.setWebPage(true, {confirm: []}))}; }
    else if (confirm.kind === 'web-off') { const c = text.webOff(webAddress); view = {...c, go: () => finish(() => bridge.setWebPage(false, {confirm: []}))}; }
    else { const c = text.stopPublishing(repoAddress.replace('https://github.com/', '').replace(/\.git$/, '')); view = {title: c.title, body: c.body, note: c.remove, yes: c.yes, no: c.no, go: () => finish(() => bridge.forgetPublishing(current!))}; }
    return <div className="publish-card publish-confirm" role="group" aria-label={view.title}><h2 className="publish-headline" tabIndex={-1} ref={headline}>{view.title}</h2><p>{view.body}</p>{view.note && <p className="publish-muted">{view.note}</p>}
      <div className="publish-actions"><Button primary onClick={view.go}>{view.yes}</Button><Button onClick={() => setConfirm(null)}>{view.no}</Button></div></div>;
  }

  function linkRows() {
    return <div className="publish-links">{status!.links.map(link => {
      const isFolder = link.kind === 'folder', isWeb = link.kind === 'web';
      const tab = isFolder ? text.local.openFolder : isWeb ? text.github.webRow.copy : text.github.addressRow.copy;
      return <div key={link.kind + link.address} className="publish-link-row"><div className="publish-address"><Icon name={isFolder ? 'folder_open' : 'link'} /><span>{link.address}</span>
        {isFolder ? <Button onClick={() => { void bridge.openPublishFolder('current'); }}>{tab}</Button>
          : <button className="publish-copy-button" onClick={() => { void copy(link.address); }}><Icon name={copied === link.address ? 'check_circle' : 'content_copy'} />{tab}</button>}</div>
        {!isFolder && !isWeb && <p className="publish-muted"><button className="publish-link" onClick={() => openExternal(link.address.replace(/\.git$/, ''))}>{text.github.openOnGithub}</button> · {text.github.visibility(status!.private !== false)}. {text.github.accessNote}</p>}
        {isWeb && <p className="publish-muted">{text.github.webRow.note}</p>}</div>;
    })}</div>;
  }

  function renderState(): React.ReactNode {
    const s = status!, id = current!, state = s.state, isLocal = id === 'local', name = s.destinations[id].name;
    const head = (headlineText: string, sentence?: string) => <><h2 className="publish-headline" tabIndex={-1} ref={headline}>{headlineText}</h2>{sentence && <p className="publish-sentence">{sentence}</p>}</>;
    const buttons = (actions: Action[]) => actions.length ? <div className="publish-actions">{actions.map(action => <Button key={action.id} primary={action.primary} disabled={busy} onClick={() => { void action.run(); }}>{action.label}</Button>)}</div> : null;
    if (state === 'never'||rewriteLocal&&isLocal&&state!=='problem') return setup(id);
    if (state === 'problem' && s.problem && !dismissed) return <>{problemView(s.problem, head, buttons)}{s.problem.code.startsWith('web-page-')&&linkRows()}</>;
    if (state === 'sign-in-needed') return <>{head(text.signInNeeded.headline, text.signInNeeded.sentence(asDate(s)))}{buttons([{id: 'sign-in', label: text.github.signIn, primary: true, run: () => signInThenCheck()}])}</>;
    if (state === 'folder-missing') {
      const gone = s.folder ?? '';
      if (isLocal) return <>{head(text.local.missingHeadline, text.local.missing(gone))}<p className="publish-muted">{text.local.lost}</p>{buttons([
        {id: 'again', label: text.local.missingButtons[0], primary: true, run: async () => {if(!chooseLocalFolder){await publish();return;}const picked=await chooseLocalFolder();if(picked){setCheck(null);setDraft(value=>({...value,folder:picked}));setRewriteLocal(true);}}}, {id: 'find', label: text.local.missingButtons[1], run: findFolder}, {id: 'other', label: text.local.missingButtons[2], run: otherLocalFolder}])}</>;
      return <>{head(text.missing.headline, text.missing.sentence(gone))}{buttons([
        {id: 'download', label: text.missing.buttons[0], primary: true, run: () => setCard({kind:'connect',address:repoAddress})}, {id: 'find', label: text.missing.buttons[1], run: findFolder}])}</>;
    }
    if (state === 'not-set-up-here') return <>{head(text.notHere.headline, text.notHere.sentence)}{buttons([
      {id: 'setup', label: text.notHere.buttons[0], primary: true, run: () => setCard({kind:'connect',address:repoAddress})}, {id: 'else', label: text.notHere.buttons[1], run: () => setChoosing(true)}])}</>;
    if (state === 'updated-elsewhere') return <>{s.outside ? head(text.outside.headline, text.outside.sentence(s.outside.files, s.outside.count || s.outside.files.length)) : head(text.ahead.headline, text.ahead.sentence(remoteDate(s)))}<p className="publish-muted">{text.ahead.note}</p>{buttons([
      {id: 'mine', label: text.ahead.buttons[0], primary: true, run: () => setConfirm({kind: 'replace-newer',remoteHead:s.remoteHead})}, {id: 'leave', label: text.ahead.buttons[1], run: () => setDismissed(true)}])}</>;
    if (state === 'earlier-published') return <>{head(text.versions.earlierHeadline(id), text.versions.earlier(asDate(s)))}<p className="publish-muted">{text.versions.restoreNote}</p>{buttons([{id: 'mine', label: text.versions.publishMine, primary: true, run: () => publish()}])}</>;
    if (state === 'changes' || dismissed) return <>{head(isLocal ? text.local.changesHeadline : id === 'github' ? text.github.changesHeadline : text.github.changesHeadline.replace('GitHub', name), isLocal ? text.local.changes(asDate(s)) : text.github.changes(asDate(s)).replace('GitHub', name))}{linkRows()}<SceneFilesLines status={s} everything={isLocal && !!s.includeHosted} />{buttons([{id: 'publish', label: text.github.publishChanges, primary: true, run: () => publish()}])}{extras()}</>;
    // in-sync: said only once GitHub's own newest version was read and is the one this project last sent (issue #48).
    if (!isLocal && s.check) return <>{head(text.unchecked.headline(asDate(s)), s.check === 'failed' ? text.unchecked.failed(name) : undefined)}{s.check === 'checking' && <PublishLoading label={text.unchecked.checking(name)}/>}{linkRows()}{buttons(s.check === 'failed' ? [{id: 'check', label: text.unchecked.again, primary: true, run: () => load()}] : [])}{extras()}</>;
    const pagesState = s.webPage?.state;
    if (id === 'github' && pagesState === 'behind') return <>{problemView({code: 'web-page-behind', values: {}}, head, buttons)}{linkRows()}{extras()}</>;
    if (id === 'github' && pagesState === 'refused') return <>{problemView({code: 'web-page-refused', values: {}}, head, buttons)}{extras()}</>;
    if (id === 'github' && pagesState === 'failed') return <>{problemView({code: 'web-page-failed', values: {date: asDate(s) ?? ''}}, head, buttons)}{extras()}</>;
    const synced = isLocal ? [text.local.syncedHeadline, text.local.synced(asDate(s))] : id === 'github' ? [text.github.syncedHeadline, text.github.synced(asDate(s))] : [text.cloudflare.synced[0], text.cloudflare.synced[1].replace('{when}', asDate(s) ?? '')];
    const openTour = id !== 'local' && webAddress ? [{id: 'open', label: text.github.openTour, primary: true, run: () => openExternal(webAddress)}] : [];
    return <><div className="publish-done"><Icon name="check_circle" size={28} /><div>{head(synced[0], synced[1])}</div></div>{linkRows()}{isLocal && <p className="publish-muted">{text.local.launch}</p>}{!isLocal && <p className="publish-muted">{text.github.webRow.note && webAddress ? '' : ''}</p>}{buttons(openTour)}{extras()}</>;
  }

  function problemView(problem: PublishProblem, head: (headlineText: string, sentence?: string) => React.ReactNode, buttons: (actions: Action[]) => React.ReactNode) {
    const p = text.problemText(problem.code, problem.values, current ?? 'github');
    const own: Record<string, () => void | Promise<void>> = {
      again: () => publish([], true), check: () => load(), dismiss: () => setDismissed(true), elsewhere: () => setChoosing(true), details: () => undefined,
      openFolder: () => bridge.openPublishFolder('current'), keepCopy: () => publish(['keep-hand-edits'], true), signInOther: () => signInThenCheck(),
      git: () => openExternal('https://git-scm.com/download/win'), webOff: () => status?.webPage?.state==='refused'||status?.webPage?.state==='off'?run(() => bridge.setWebPage(false, {confirm: []})):setConfirm({kind:'web-off'}), makePublic: () => setConfirm({kind: 'make-public', then: 'web-page'}),
      openTour: () => openExternal(webAddress), move: planMove, connect: () => setCard({kind: 'connect', address: ''}), host: () => setKeepCopy(true),
      storage: () => { void bridge.openCloudflareDashboard?.('r2'); },
    };
    const map: Partial<Record<string, string[]>> = {
      'upload-interrupted': ['again', 'dismiss'], 'upload-stopped': ['again', 'dismiss'], 'files-missing': ['check'], 'file-too-large': ['host', 'elsewhere'], 'web-page-behind': ['check', 'openTour'],
      'web-page-refused': ['webOff', 'makePublic'], 'web-page-failed': ['again', 'webOff'], 'no-permission': ['signInOther', 'elsewhere'], 'sign-in-needed': ['signInOther'], 'sign-in-permission': ['signInOther', 'elsewhere'], 'sign-in-other-host': ['signInOther'], 'sign-in-unreachable': ['check'], 'sign-in-check-failed': ['check', 'signInOther'], 'storage-off': ['storage', 'check'], 'storage-keys-refused': ['signInOther', 'elsewhere'], 'place-gone': ['connect', 'elsewhere'], 'published-missing': ['again', 'check'],
      'folder-changed': ['keepCopy', 'openFolder', 'dismiss'], 'file-in-the-way': ['openFolder', 'again'], 'folder-moved-during': ['again'], 'looks-private': ['check'], 'private-in-history': ['openFolder'],
      'no-space': ['move', 'again'], 'git-missing': ['git', 'check'], 'website-inside-git': ['again'], 'git-old': ['git', 'check'], 'no-answer': ['again'], 'took-too-long': ['again'], unexpected: ['again'],
    };
    const actions = (map[problem.code] ?? []).map((id, index): Action => ({id: id + index, label: p.buttons[index] ?? '', primary: index === 0, run: own[id]})).filter(action => action.label);
    return <div className="publish-problem">{head(p.headline || text.details.whatWent, p.sentence)}{problem.code==='folder-changed' && problem.values.files && <p>{problem.values.files}</p>}{problem.technical && <details className="publish-technical"><summary>{text.details.technical}</summary><pre>{problem.technical}</pre></details>}{buttons(actions)}</div>;
  }

  function sCanRetry(){ return !status?.copyOf && (githubPages || !status?.webPage || status.webPage.state === 'off'); }
  function extras() {
    const s = status!, id = current!;
    return <>{versions && versions.length > 0 && <VersionList destination={id} versions={versions} onPutBack={version => setConfirm({kind: 'put-back', version})} />}
      <DetailsBlock status={s} destination={id} open={keepCopy} canForget={forgetDestinations.includes(id)} canSignOut={!!signOut} onOpen={() => setKeepCopy(true)} actions={{
        openFolder: () => { void bridge.openPublishFolder('current'); }, otherFolder: () => { void otherLocalFolder(); }, elsewhere: () => setChoosing(true), move: planMove,
        webOn: () => setConfirm({kind: 'web-on'}), webOff: () => setConfirm({kind: 'web-off'}), forget: () => setConfirm({kind: 'forget'}), signOut: async () => { await signOut?.(); await load(); }, external: openExternal,
      }} />
    </>;
  }

  function setup(id: Destination): React.ReactNode {
    const s = status!, size = s.size?.bytes ?? 0;
    const head = (title: string) => <h2 className="publish-headline" tabIndex={-1} ref={headline}>{title}</h2>;
    const publishButton = (label: string, about: string, disabled = false) => <div className="publish-actions"><Button primary disabled={busy || disabled} onClick={() => { void publish(); }}>{label}</Button>{!!s.size && <span className="publish-muted">{about}</span>}</div>;
    if (id === 'local') {
      const result = check as {state: string; tracked?: string} | null;
      const error = text.folderError(result?.state);
      const trackedLine = result?.tracked === 'tracked' ? text.local.tracked : result?.tracked === 'inside-larger-repository' ? text.local.inside : result?.tracked === 'tracked-no-git' ? text.local.noGit : '';
      return <>{head(text.local.publish)}<div className="publish-folder-row"><Field label={text.local.folderLabel}><input value={draft.folder} readOnly aria-label={text.local.folderLabel} /></Field><Button onClick={chooseLocalFolder ? async () => { const folder=await chooseLocalFolder(); if(folder){setCheck(null);setDraft(value=>({...value,folder}));} } : findFolder}>{text.local.change}</Button></div>
        {error && <p className="publish-problem-line" role="alert">{error}</p>}{trackedLine && <p className="publish-muted">{trackedLine}</p>}
        {(s.size?.hostedFiles ?? 0) > 0 && <label className="publish-check"><input type="checkbox" checked={draft.includeHosted} onChange={event => setDraft({...draft, includeHosted: event.target.checked})} />{s.size!.hostedBytes?text.local.hosted(s.size!.hostedFiles,s.size!.hostedBytes):'Also download hosted scene files so the folder works offline'}</label>}
        <p className="publish-muted">{text.local.note}</p><SceneFilesLines status={s} everything={draft.includeHosted} />{publishButton(text.local.publish, text.local.about(size), !!error || !draft.folder || !!chooseLocalFolder && !result)}</>;
    }
    if (id === 'github' && !s.account) return <>{head(text.chooser.title)}<p className="publish-muted">{text.github.signInNote}</p><div className="publish-actions"><Button primary onClick={() => { void signInThenCheck(); }}>{text.github.signIn}</Button></div></>;
    const name = check as PublishNameCheck | null;
    const place = (s.account ?? '') + '/' + draft.name;
    const message = !validName(draft.name) ? text.github.nameRule : name?.state === 'free' ? text.github.free(place) : name?.state === 'holds-something-else' ? text.github.somethingElse(place) : name?.state === 'not-allowed' ? text.github.accountPage : '';
    const taken = name?.state === 'holds-this-tour' ? text.github.taken(place, name.title ?? '', name.date ?? '', name.private !== false) : null;
    const web = name?.webPage, webBlocked = web && !web.available, reasonIndex = web?.reason === 'size' ? 0 : web?.reason === 'permission' ? 1 : 2;
    if (id === 'cloudflare') return <>{head(text.chooser.title)}<p className="publish-muted">{text.cloudflare.signInNote}</p>
      <Field label={text.cloudflare.nameLabel}><input value={draft.name} onChange={event => setDraft({...draft, name: event.target.value})} /></Field><p className="publish-muted">{text.cloudflare.link(draft.name)}</p>
      <p className="publish-muted">{text.cloudflare.note(s.size?.hostedFiles ?? 0, s.size?.hostedBytes ?? 0, size)}</p><SceneFilesLines status={s} />{publishButton(text.local.publish, text.local.about(size))}</>;
    return <>{head(text.chooser.title)}<p className="publish-muted">{text.github.signedIn(s.account ?? '').split(' · ')[0]}</p>
      <Field label={text.github.nameLabel}><input value={draft.name} onChange={event => setDraft({...draft, name: event.target.value})} aria-invalid={!!message && !name?.state?.startsWith('free')} /></Field>
      {taken ? <div className="publish-note"><p role="status">{taken.sentence}</p>{<Button primary onClick={() => setCard({kind: 'connect', address: 'https://github.com/' + place + '.git'})}>{taken.connect}</Button>} <span className="publish-muted">{taken.other}</span></div> : message && <p className={name?.state === 'free' ? 'publish-muted' : 'publish-problem-line'} role="status">{message}</p>}
      <fieldset className="publish-choice"><legend>{text.github.whoLabel}</legend>
        <label><input type="radio" name="who" checked={!draft.private} onChange={() => setDraft({...draft, private: false, privateTouched: true})} /><span><strong>{text.github.anyone.label}</strong><small>{text.github.anyone.description}</small></span></label>
        <label><input type="radio" name="who" checked={draft.private} onChange={() => setDraft({...draft, private: true, privateTouched: true})} /><span><strong>{text.github.onlyYou.label}</strong></span></label></fieldset>
      {githubPages && <label className="publish-check"><input type="checkbox" checked={draft.webPage} disabled={!!webBlocked} onChange={event => setDraft({...draft, webPage: event.target.checked, private: event.target.checked && !draft.privateTouched ? false : draft.private})} /><span><strong>{text.github.webLabel}</strong><small>{text.github.webHint}</small></span></label>}
      {webBlocked && <p className="publish-muted">{web?.reason && !['size','permission','different-site'].includes(web.reason)?web.reason:text.github.webUnavailable[reasonIndex].replace('{size}', text.formatPublishSize(size)).replace('{place}', place)}</p>}
      {draft.webPage && !webBlocked && <p className="publish-muted">{text.github.visitors('https://' + (s.account ?? '') + '.github.io/' + draft.name + '/')}</p>}
      {draft.webPage && draft.private && <p className="publish-note">{text.github.privateWebNote}</p>}
      <SceneFilesLines status={s} />{publishButton(text.github.publish, text.github.about(size), !!(draft.webPage && webBlocked) || !validName(draft.name) || name?.state === 'holds-something-else' || name?.state === 'not-allowed' || !name || name.state === 'holds-this-tour')}<p className="publish-muted">{text.github.firstNote}</p></>;
  }

  return <PanelFrame onClose={onClose} busy={busy}>{body}{onSceneFiles && !busy && <p className="publish-muted"><button className="publish-link" onClick={onSceneFiles}>Scene files</button></p>}</PanelFrame>;
}

/** Work that takes a moment and has no count to show: a turning ring and a sentence, never bare dots. */
export function PublishLoading({label}: {label: string}) {
  return <p className="publish-loading" role="status"><span className="publish-spinner" aria-hidden="true"/>{label}</p>;
}

function PanelFrame({children, onClose, busy}: React.PropsWithChildren<{onClose: () => void; busy: boolean}>) {
  return <div className="modal-shade"><section className="dialog publish-panel" role="dialog" aria-modal="true" aria-label={text.chooser.title}>
    <header><div className="eyebrow">{text.wordingTitle}</div><IconButton icon="close" label={text.closeLabel} disabled={busy} onClick={onClose} /></header>
    <div className="publish-scroll">{children}</div></section></div>;
}
function SceneReadiness({lines, onDecide, onShowScene, headlineRef}: {lines: SceneReadinessLine[]; onDecide: (go: boolean) => void; onShowScene?: (sceneId: string) => void; headlineRef: React.RefObject<HTMLHeadingElement | null>}) {
  const r = text.readiness;
  useEffect(() => { headlineRef.current?.focus(); }, [headlineRef]);
  return <div className="publish-card publish-readiness" role="group" aria-label={r.headline}>
    <h2 className="publish-headline" tabIndex={-1} ref={headlineRef}>{r.headline}</h2><p className="publish-sentence">{r.sentence}</p>
    <ul className="publish-readiness-lines">{lines.map((line, index) => <li key={line.sceneId + line.topic + index}>
      <Icon name={line.topic === 'collision' ? 'directions_walk' : 'image_arrow_up'} size={18} />
      <span><strong>{line.sceneName}</strong> {r.line(line)}</span>
      {onShowScene && <button className="publish-link" aria-label={r.show + ' ' + line.sceneName} onClick={() => onShowScene(line.sceneId)}>{r.show}</button>}</li>)}</ul>
    <div className="publish-actions"><Button primary onClick={() => onDecide(true)}>{r.buttons[0]}</Button><Button onClick={() => onDecide(false)}>{r.buttons[1]}</Button></div></div>;
}
// The connect card's refusals that signing in can fix: signed out, a sign-in Studio cannot use, another account.
function signInFixes(code?: string) { return code === 'sign-in-needed' || code === 'sign-in-permission' || code === 'sign-in-other-host' || code === 'sign-in-check-failed' || code === 'no-permission'; }
function ConnectLink({onClick}: {onClick: () => void}) { return <p className="publish-muted"><button className="publish-link" onClick={onClick}>{text.chooser.connect}</button></p>; }
function Tiles({status, onChoose}: {status: PublishStatus; onChoose: (id: Destination) => void}) {
  return <div className="publish-tiles" role="list">{ids.map(id => {
    const d = status.destinations[id];
    return <button key={id} role="listitem" className={'publish-tile' + (d.available ? '' : ' publish-tile-off')} disabled={!d.available} onClick={() => onChoose(id)}>
      <strong>{d.name}</strong><span>{id === 'cloudflare' ? cfText.tile.sentence : d.sentence}</span>
      {!d.available ? <em>{text.chooser.comingLater}</em> : <>{id === 'cloudflare' && <em className="publish-tag">{cfText.tile.experimental}</em>}{d.standing ? <em>{text.standing(d.standing.state, id, d.standing.date, id === 'local' || d.standing.checked)}</em> : null}</>}</button>;
  })}</div>;
}
function Running({destination, progress, onStop, note, headlineRef}: {destination: Destination; progress: PublishProgress | null; onStop: () => void; note: string; headlineRef: React.RefObject<HTMLHeadingElement | null>}) {
  const label = progress ? destination === 'cloudflare' ? cfText.stepLabel(progress) : text.stepLabel(destination, progress.step, progress.sentBytes, progress.totalBytes, {done: progress.sentFiles, total: progress.totalFiles}) : '';
  // Before the first stage reports, say that work has begun; never a panel with only Stop in it.
  if (!progress) return <div className="publish-running"><h2 className="publish-headline" tabIndex={-1} ref={headlineRef} role="status">{text.gettingReady}</h2><PublishLoading label={text.gettingReadyNote}/><div className="publish-actions"><Button onClick={onStop}>{text.stopLabel}</Button></div></div>;
  return <div className="publish-running"><h2 className="publish-headline" tabIndex={-1} ref={headlineRef} role="status">{label}</h2>
    {progress && <progress max={progress.of} value={progress.index} aria-label={label} />}{destination === 'cloudflare' && progress?.waitSeconds ? <p className="publish-muted" role="status">{progress.waitReason === 'retry' ? cfText.retryWait(progress.waitSeconds) : progress.waitReason === 'storage' ? cfText.storageReady(progress.waitSeconds) : cfText.slowDown(progress.waitSeconds)}</p> : null}{note && <p className="publish-muted">{note}</p>}<div className="publish-actions"><Button disabled={progress?.canStop === false} onClick={onStop}>{text.stopLabel}</Button></div></div>;
}
function VersionList({destination, versions, onPutBack}: {destination: Destination; versions: PublishedVersion[]; onPutBack: (version: PublishedVersion) => void}) {
  return <details className="publish-fold"><summary>{text.versions.heading(versions.length)}</summary><p className="publish-muted">{text.versions.note}</p>
    <ul className="publish-versions">{versions.map(version => <li key={version.id}><div><strong>{text.formatPublishDate(version.publishedAt)}</strong><span className="publish-muted">{text.versions.source(version.source.kind === 'project-version' ? {kind: 'project-version', name: version.source.name} : version.source.kind === 'put-back' ? {kind: 'put-back', publishedAt: version.source.publishedAt} : {kind: version.source.kind})}</span></div>
      {version.newest ? <em>{text.versions.newest}</em> : <Button onClick={() => onPutBack(version)}>{text.versions.putBack}</Button>}</li>)}</ul><span hidden>{destination}</span></details>;
}
interface DetailActions {openFolder: () => void; otherFolder: () => void; elsewhere: () => void; move: () => void; webOn: () => void; webOff: () => void; forget: () => void; signOut: () => void; external: (address: string) => void}
function DetailsBlock({status, destination, actions, open, onOpen, canForget, canSignOut}: {status: PublishStatus; destination: Destination; actions: DetailActions; open: boolean; onOpen: () => void; canForget: boolean; canSignOut: boolean}) {
  const d = text.details, tracked = status.tracked === 'tracked';
  const row = (label: string, value: React.ReactNode, ...buttons: React.ReactNode[]) => <div className="publish-detail-row" key={label}><dt>{label}</dt><dd>{value}{buttons}</dd></div>;
  const link = (label: string, run: () => void) => <button className="publish-link" key={label} onClick={run}>{label}</button>;
  const size = status.size ? text.formatPublishSize(status.size.bytes) : '';
  return <details className="publish-fold" open={open || undefined} onToggle={event => { if ((event.currentTarget as HTMLDetailsElement).open) onOpen(); }}><summary>{d.title}</summary><dl className="publish-details">
    {destination === 'local' && <>{row(d.local.folder, status.folder ?? '', link(d.local.open, actions.openFolder), link(d.local.other, actions.otherFolder))}
      {tracked && row(d.local.versions, d.local.kept)}{size && row(d.local.size, size + ' · ' + d.local.launch)}</>}
    {destination === 'github' && <>{row(d.publishedWith, status.links.find(l => l.kind === 'repository')?.address.replace('https://github.com/', '').replace(/\.git$/, '') ?? '')}
      {status.account && row(d.github.account, status.account, ...(canSignOut ? [link(d.github.signOut, actions.signOut)] : []))}
      {typeof status.private === 'boolean' && row(d.github.who, status.private ? d.github.whoPrivate : d.github.whoPublic)}
      {row(d.github.web, status.webPage?.state === 'off' || !status.webPage ? d.github.webOff : d.github.servedAt(status.webPage.address ?? ''), status.webPage?.state === 'off' || !status.webPage ? link(d.github.haveServe, actions.webOn) : link(d.github.turnOff, actions.webOff))}
      {status.folder && row(d.github.folder, status.folder, link(d.github.open, actions.openFolder),link(d.github.move, actions.move))}{row(d.github.size, size)}</>}
    {destination === 'cloudflare' && row(d.publishedWith, status.destinations.cloudflare.name)}
    <div className="publish-detail-row"><dd>{link(d.elsewhere, actions.elsewhere)}{' '}{canForget && link(text.stopPublishing('').yes, actions.forget)}</dd></div></dl></details>;
}
