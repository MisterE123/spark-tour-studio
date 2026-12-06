import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Hosting, Project} from './model';
import type {
  CloudflareLeftover, CloudflareOwnAddressResult,
  CloudflareConnectionState, CloudflareDashboardPage, CloudflareTokenHelp, CloudflareTour, CloudflareTours, PublishBridge, PublishConfirmation,
  PublishNameCheck, PublishStatus, PublishedVersion,
} from './publish-model';
import {Button} from './ui';
import {Icon} from './icons';
import * as cf from './cloudflare-panel-text';
import * as text from './publish-panel-text';
import {cloudflareProblemKey, cloudflareSignUp} from './publish-wording';
import {estimate, recommend, type Answers, type CardKind} from './cloudflare-recommend';
import {SceneFilesLines} from './publish-scene-lines';
import {LoadingLine} from './loading-line';

// The Cloudflare destination inside the publish panel (specs/publishing/cloudflare/README.md 5.2 to 5.7; plan CF9 and CF10).
// It talks only to the PublishBridge's Cloudflare calls. The pasted token is read from the field once, at the moment of
// Connect, the field is emptied at once, and the value goes to connectCloudflare as an argument: it is never put in
// React state, a ref that outlives the call, the page, or a log.

type View = 'state' | 'connect' | 'notice' | 'tours' | 'tours-pay';
type Confirm = {kind: 'remove-own'; hostname: string} | {kind: 'put-back'; version: PublishedVersion} | {kind: 'delete-versions'} | {kind: 'disconnect'} | {kind: 'forget'} | {kind: 'replace-newer'};
export interface CloudflareBodyProps {
  bridge: PublishBridge; status: PublishStatus; project: Project; hosting: Hosting; busy: boolean;
  versions: PublishedVersion[] | null; reloadVersions: () => void;
  run: (task: () => Promise<PublishStatus | void>) => Promise<void>;
  load: () => Promise<void>;
  chooseElsewhere: () => void;
  openExternal: (address: string) => void;
  copy: (value: string) => Promise<void>;
  copied: string;
}

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const nameFrom = (title: string) => (title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '')) || 'tour';
const nameOfAddress = (address: string) => /^https:\/\/([a-z0-9-]+)\./.exec(address)?.[1] ?? '';

export function CloudflareBody(props: CloudflareBodyProps) {
  const {bridge, status, project, hosting, busy, versions, run, load, chooseElsewhere, openExternal, copy, copied} = props;
  const [conn, setConn] = useState<CloudflareConnectionState | null>(null);
  const [answer, setAnswer] = useState<CloudflareConnectionState | null>(null);
  const [chosenAccount, setChosenAccount] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [help, setHelp] = useState<CloudflareTokenHelp | null>(null);
  const [view, setView] = useState<View>('state');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [tours, setTours] = useState<CloudflareTours | null>(null);
  const [guideDone, setGuideDone] = useState(false);
  const [otherSitesOk, setOtherSitesOk] = useState(false);
  const [answers, setAnswers] = useState<Answers>({where: 'cloudflare', plan: 'paid'});
  const [forced, setForced] = useState<CardKind | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [name, setName] = useState(() => nameOfAddress(status.links.find(link => link.kind === 'web')?.address ?? '') || nameFrom(project.title ?? ''));
  const [accountAddress, setAccountAddress] = useState('');
  const [check, setCheck] = useState<PublishNameCheck | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [shapeCopied, setShapeCopied] = useState(false);
  const [deleted, setDeleted] = useState<{text: string; failed: boolean} | null>(null);
  // Own address (CF12): the dialog (K28), what is being waited for (K59), the dialog's answer, and K58 after a change.
  const [ownDialog, setOwnDialog] = useState<{replace?: string} | null>(null);
  const [ownTyped, setOwnTyped] = useState('');
  const [ownWait, setOwnWait] = useState('');
  const [ownAnswer, setOwnAnswer] = useState<CloudflareOwnAddressResult | null>(null);
  const [ownNote, setOwnNote] = useState('');
  const [ownFailed, setOwnFailed] = useState(false);
  // A new name (issue #51; K63 to K68): the dialog, its name field and check, and the old site's wait and outcome.
  const [renameOpen, setRenameOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCheck, setNewCheck] = useState<(PublishNameCheck & {checked: string}) | null>(null);
  const [oldWait, setOldWait] = useState('');
  const [oldNote, setOldNote] = useState<{text: string; failed: boolean} | null>(null);
  const [dropped, setDropped] = useState<string[]>([]);
  const tokenRef = useRef<HTMLInputElement>(null);
  const headline = useRef<HTMLHeadingElement>(null);

  const has = !!bridge.getCloudflareConnection;
  const reloadConnection = useCallback(async () => {
    if (!bridge.getCloudflareConnection) { setConn({state: 'connect', reason: 'no-token', canStore: true}); return; }
    try { setConn(await bridge.getCloudflareConnection()); } catch { setConn({state: 'connect', reason: 'unreadable', canStore: true}); }
  }, [bridge]);
  useEffect(() => { void reloadConnection(); }, [reloadConnection]);
  useEffect(() => { if (bridge.getCloudflareTokenHelp) void bridge.getCloudflareTokenHelp().then(setHelp, () => undefined); }, [bridge]);
  const connected = conn?.state === 'connected' ? conn : null;
  const loadTours = useCallback(async () => {
    if (!bridge.listCloudflareTours) return;
    try { const result = await bridge.listCloudflareTours(); setTours(result.state === 'tours' ? result : null); } catch { setTours(null); }
  }, [bridge]);
  useEffect(() => { if (connected && status.state === 'never') void loadTours(); }, [!!connected, status.state, loadTours]);
  // K53's size: what the earlier versions alone keep in storage, from the list of tours.
  useEffect(() => { if (connected && confirm?.kind === 'delete-versions' && !tours) void loadTours(); }, [!!connected, confirm?.kind, tours, loadTours]);
  // Empties the paste field if the panel closes with something in it.
  useEffect(() => () => { if (tokenRef.current) tokenRef.current.value = ''; }, []);

  // K15, K16: what the name holds, checked as typed.
  useEffect(() => {
    if (!connected || status.state !== 'never') return;
    if (!NAME.test(name)) { setCheck(null); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      void bridge.checkPublishSetup('cloudflare', {name}).then(result => { if (live) setCheck(result); }, () => undefined);
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [bridge, !!connected, status.state, name]);

  // K15 for the new name, checked as typed, as in first setup.
  useEffect(() => {
    if (!renameOpen || !NAME.test(newName)) { setNewCheck(null); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      void bridge.checkPublishSetup('cloudflare', {name: newName}).then(result => { if (live) setNewCheck({...result, checked: newName}); }, () => undefined);
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [bridge, renameOpen, newName]);

  const webAddress = status.links.find(link => link.kind === 'web')?.address ?? '';
  // The tour's workers.dev address: its name part names the Worker. With an own address, the link is the own address.
  const workersAddress = status.workersAddress || webAddress;
  const owned = status.ownAddresses ?? [];
  const facts = {bytes: status.size?.bytes ?? 0, files: status.size?.files, largeFiles: status.size?.largeFiles, largeBytes: status.size?.largeBytes};
  const rec = recommend(facts, answers);
  const card = forced ?? rec.card;
  const otherSites = tours ? Math.max(0, tours.workers.count - tours.workers.mine) : 0;
  const otherDestination = (['local', 'github'] as const).some(id => status.destinations[id]?.standing);
  const dashboard = (page: CloudflareDashboardPage, worker?: string) => { void bridge.openCloudflareDashboard?.(page, worker ? {worker} : undefined); };

  const publishWith = (confirm: PublishConfirmation[] = []) => {
    const setupName = status.state === 'never' ? name : nameOfAddress(workersAddress) || name;
    setDismissed(false);
    return run(() => bridge.publishNow(project, hosting, {destination: 'cloudflare', setup: {name: setupName, ...(accountAddress ? {accountAddress} : {})}, confirm}));
  };

  // Which view is showing, for focus and for the checks (data-cf-view).
  const showConnect = view === 'connect' || (status.state === 'never' && conn !== null && !connected);
  const showNotice = view === 'notice' || (status.state === 'never' && !!connected && !connected.noticeAcknowledged);
  const key = [view, !!ownDialog, renameOpen, confirm?.kind, showConnect, showNotice, status.state, status.problem?.code, guideDone, answer?.state].join(':');
  useEffect(() => { if (view !== 'tours' && !ownDialog && !renameOpen) headline.current?.focus(); }, [key]);

  if (!conn && has) return <LoadingLine className="publish-loading" label={text.checkingConnection}/>;
  const head = (title: string, sentence?: string) => <><h2 className="publish-headline" tabIndex={-1} ref={headline}>{title}</h2>{sentence && <p className="publish-sentence">{sentence}</p>}</>;
  const actions = (list: {label: string; run: () => void | Promise<void>; primary?: boolean; disabled?: boolean}[]) =>
    <div className="publish-actions">{list.map(item => <Button key={item.label} primary={item.primary} disabled={busy || item.disabled} onClick={() => { void item.run(); }}>{item.label}</Button>)}</div>;
  const noExpiry = connected?.expiry === 'none' ? <p className="publish-note cf-warn" role="note">{cf.connect.noExpiry}</p> : null;

  // ---- Your tours on Cloudflare (CF10) ----
  if (view === 'tours' || view === 'tours-pay') return <CloudflareTours bridge={bridge} page={view} setPage={setView} thisAddress={workersAddress} openExternal={openExternal} copy={copy} copied={copied}
    onBack={() => { setView('state'); void load(); }} onConnect={() => setView('connect')} dashboard={dashboard} unfinished={status.unfinished ?? []} />;

  // ---- Connect (K1, K7 to K14 and the connect.cjs states) ----
  if (showConnect) {
    const submit = async (event: React.FormEvent) => {
      event.preventDefault();
      const field = tokenRef.current;
      if (!field || !bridge.connectCloudflare) return;
      const pasted = field.value;
      field.value = '';
      if (!pasted.trim()) return;
      setConnecting(true);
      try {
        const result = await bridge.connectCloudflare(pasted, chosenAccount ? {accountId: chosenAccount} : undefined);
        if (result.state === 'connected') { setConn(result); setAnswer(null); setChosenAccount(''); setView(result.noticeAcknowledged ? 'state' : 'notice'); }
        else { setAnswer(result); if (result.state !== 'choose-account') setChosenAccount(''); }
      } catch { setAnswer({state: 'unexpected', technical: ''}); } finally { setConnecting(false); }
    };
    const a = answer;
    const line = !a ? null : a.state === 'refused' ? cf.connect.refused
      : a.state === 'lacks' ? cf.connect.lacks(a.lacks.map(p => p.allows)) : a.state === 'wrong-account' ? cf.connect.wrongAccount(a.account?.name ?? a.expectedAccountId)
        : a.state === 'encryption-unavailable' ? cf.connect.encryption : a.state === 'rate-limited' ? cf.connect.wait
          : a.state === 'no-answer' ? cf.noAnswer.headline + '. ' + cf.noAnswer.sentence : a.state === 'unexpected' ? cf.unexpected.headline + '. ' + cf.unexpected.sentence : null;
    const choosing = a?.state === 'choose-account';
    return <div className="cf-view" data-cf-view="connect" data-cf-answer={a?.state ?? ''}>
      {head(text.chooser.title)}
      <div className="publish-card">
        <p className="publish-muted">{cf.connect.intro}</p>
        <p className="publish-muted">{cf.connect.reach}</p>
        <div className="publish-actions"><Button onClick={() => { void bridge.openCloudflareTokenPage?.('account'); }}>{cf.connect.openPage}</Button></div>
        {help && help.instructions.length > 0 && <ul className="cf-instructions">{help.instructions.map(item => <li key={item}>{item}</li>)}</ul>}
        {choosing && <fieldset className="publish-choice"><legend>{cf.connect.whichAccount}</legend>{a.accounts.map(account =>
          <label key={account.id}><input type="radio" name="cf-account" checked={chosenAccount === account.id} onChange={() => setChosenAccount(account.id)} /><span><strong>{account.name ?? account.id}</strong></span></label>)}</fieldset>}
        {choosing && chosenAccount && <p className="publish-muted" role="status">{cf.connect.pasteAgain}</p>}
        {(!choosing || chosenAccount) && <form className="cf-paste" onSubmit={event => { void submit(event); }}>
          <label className="field"><span>{cf.connect.field}</span><input ref={tokenRef} type="password" autoComplete="off" spellCheck={false} disabled={connecting} /></label>
          <button className="primary" type="submit" disabled={connecting}>{cf.connect.button}</button>
        </form>}
        {line && <p className="publish-problem-line" role="alert">{line}</p>}
        {a?.state === 'lacks' && <p className="publish-muted">{cf.connect.missing(a.lacks)}</p>}
        <p className="publish-muted">{cf.connect.noAccount} <button className="publish-link" onClick={() => openExternal(cloudflareSignUp)}>{cf.connect.createFree}</button>, {cf.connect.afterCreate}</p>
      </div>
      {view === 'connect' && status.state !== 'never' && <div className="publish-actions"><Button onClick={() => { setAnswer(null); setView('state'); }}>{cf.notice.cancel}</Button></div>}
    </div>;
  }

  // ---- The notice (K50), once per account, and again from Details ----
  if (showNotice) {
    const acknowledge = async () => {
      if (!connected?.noticeAcknowledged) await bridge.acknowledgeCloudflareNotice?.();
      await reloadConnection(); setView('state');
    };
    return <div className="cf-view" data-cf-view="notice"><div className="publish-card cf-notice" role="group" aria-label={cf.notice.title}>
      {head(cf.notice.title)}<p>{cf.notice.body} <button className="publish-link" onClick={() => { void bridge.openLicence?.(); }}>{cf.notice.licence}</button></p>
      <div className="publish-actions"><Button primary onClick={() => { void acknowledge(); }}>{cf.notice.accept}</Button><Button onClick={() => { if (status.state === 'never') chooseElsewhere(); else setView('state'); }}>{cf.notice.cancel}</Button></div>
    </div></div>;
  }

  // ---- Own address (CF12; README 5.3, K28 with K26, K27, K12, K62 under the field) ----
  if (renameOpen) {
    const n = cf.newName, current = nameOfAddress(workersAddress), nameOk = NAME.test(newName), state = newCheck?.checked === newName ? newCheck.state : undefined;
    const address = newCheck?.address || (nameOk ? 'https://' + newName + '.…workers.dev/' : '');
    // As in first setup (K15); a name that already holds this tour is an earlier attempt under that name, continued.
    const line = !newName ? '' : !nameOk || state === 'not-allowed' ? cf.setup.rule : state === 'holds-something-else' ? cf.setup.somethingElse : '';
    const ok = nameOk && newName !== current && (state === 'free' || state === 'holds-this-tour');
    const ownNow = owned.map(o => o.hostname);
    const storageBytes = status.size?.storageBytes ?? 0;
    const go = () => { setRenameOpen(false); setOldNote(null); void run(() => bridge.publishNow(project, hosting, {destination: 'cloudflare', setup: {name: newName}, confirm: ['new-name']})); };
    return <div className="cf-view" data-cf-view="new-name" data-cf-name-state={state ?? ''}><div className="publish-card" role="group" aria-label={n.title}>
      {head(n.title, n.sentence)}
      <p>{n.oldLink(workersAddress)}</p>
      <p className="publish-muted">{ownNow.length ? n.ownMoves(ownNow) : n.onlyOwn}</p>
      {status.previousSite && <p className="publish-muted" data-cf-old-stays="">{n.oldStays(status.previousSite.address)}</p>}
      {storageBytes > 0 && <p className="publish-muted" data-cf-sent-again="">{n.sentAgain(storageBytes)}</p>}
      <form onSubmit={event => { event.preventDefault(); if (ok && !busy) go(); }}>
        <label className="field"><span>{cf.setup.nameLabel}</span><input value={newName} autoFocus spellCheck={false} autoComplete="off" aria-invalid={!!line} onChange={event => setNewName(event.target.value.toLowerCase())} /></label>
        {nameOk && address && newName !== current && <p className="publish-muted">{cf.setup.link(address)}</p>}
        {line ? <p className="publish-problem-line" role="alert">{line}</p> : state === 'free' ? <p className="publish-muted" role="status">{cf.setup.free(address)}</p> : null}
        <div className="publish-actions"><button className="primary" type="submit" disabled={busy || !ok}>{n.yes}</button><Button onClick={() => setRenameOpen(false)}>{n.no}</Button></div>
      </form>
    </div></div>;
  }

  if (ownDialog) {
    const o = cf.ownAddress, a = ownAnswer;
    const close = () => { setOwnDialog(null); setOwnTyped(''); setOwnAnswer(null); setOwnFailed(false); };
    const submit = async (event: React.FormEvent) => {
      event.preventDefault();
      if (!bridge.setCloudflareOwnAddress || ownWait || !ownTyped.trim()) return;
      setOwnAnswer(null); setOwnFailed(false); setOwnWait(o.adding(ownTyped.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '')));
      try {
        const result = await bridge.setCloudflareOwnAddress({address: ownTyped, ...(ownDialog.replace ? {replace: ownDialog.replace} : {})});
        if (result.state === 'attached') { close(); setOwnNote(result.notRemoved ? o.notRemoved(result.hostname, result.notRemoved) : ''); await load(); }
        else if (result.state === 'sign-in-needed') { close(); setView('connect'); }
        else setOwnAnswer(result);
      } catch { setOwnFailed(true); } finally { setOwnWait(''); }
    };
    const line = !a ? null : a.state === 'not-valid' ? <p className="publish-problem-line" role="alert">{o.notValid}</p>
      : a.state === 'in-use' ? <p className="publish-problem-line" role="alert">{o.inUse(a.hostname)}</p>
        : a.state === 'not-in-account' ? <p className="publish-problem-line" role="alert">{o.notInAccount(a.domain)} <button className="publish-link" onClick={() => dashboard('add-domain')}>{o.notInAccountAdd}</button>{o.notInAccountOr}</p>
          : a.state === 'not-allowed' ? <div className="publish-note" data-cf-own-lacks=""><div className="publish-actions"><Button onClick={() => { void bridge.openCloudflareTokenPage?.('account'); }}>{o.openTokenPage}</Button></div>
            <p className="publish-problem-line" role="alert">{o.notAllowed}</p>
            {a.technical && <details className="publish-technical"><summary>{text.details.technical}</summary><pre>{a.technical}</pre></details>}
            <div className="publish-actions"><Button onClick={() => { close(); setView('connect'); }}>{o.connectAgain}</Button></div></div>
            : a.state === 'no-answer' ? <p className="publish-problem-line" role="alert">{cf.noAnswer.headline}. {cf.noAnswer.sentence}</p>
              : a.state === 'unexpected' ? <><p className="publish-problem-line" role="alert">{cf.unexpected.headline}. {cf.unexpected.sentence}</p>
                {a.technical && <details className="publish-technical"><summary>{text.details.technical}</summary><pre>{a.technical}</pre></details>}</> : null;
    return <div className="cf-view" data-cf-view="own-address" data-cf-answer={a?.state ?? ''}><div className="publish-card" role="group" aria-label={o.title}>
      {head(o.title, o.sentence)}
      <form className="cf-own" onSubmit={event => { void submit(event); }}>
        <label className="field"><span>{o.field}</span><input value={ownTyped} autoFocus spellCheck={false} autoComplete="off" disabled={!!ownWait} aria-invalid={!!a} onChange={event => { setOwnTyped(event.target.value); setOwnAnswer(null); }} /></label>
        <div className="publish-actions"><button className="primary" type="submit" disabled={!!ownWait || !ownTyped.trim()}>{o.yes}</button><Button disabled={!!ownWait} onClick={close}>{o.no}</Button></div>
      </form>
      {ownWait && <LoadingLine className="publish-loading" label={ownWait}/>}
      {line}
      {ownFailed && <p className="publish-problem-line" role="alert">{cf.noAnswer.headline}. {cf.noAnswer.sentence}</p>}
    </div></div>;
  }

  // ---- Confirmations (K22, K53, K38, K30, M36 to M38, K57) ----
  if (confirm) {
    const done = (task: () => Promise<PublishStatus | void>) => { setConfirm(null); void run(task); };
    let c: {title: string; body: string; note?: React.ReactNode; yes: string; no: string; danger?: boolean; go: () => void};
    if (confirm.kind === 'remove-own') {
      const hostname = confirm.hostname, p = cf.ownAddress.confirmRemove(hostname, workersAddress);
      c = {title: p.title, body: p.body, note: p.certificate, yes: p.yes, no: p.no, danger: true, go: () => { setConfirm(null); void (async () => {
        setOwnWait(cf.ownAddress.removing(hostname)); setOwnNote('');
        try {
          const result = await bridge.removeCloudflareOwnAddress?.({address: hostname});
          if (result?.state === 'sign-in-needed') setView('connect');
          else if (result?.state === 'no-answer') setOwnNote(cf.noAnswer.headline + '. ' + cf.noAnswer.sentence);
          else if (result?.state === 'not-allowed') setOwnNote(cf.ownAddress.notAllowed);
          else if (result?.state !== 'removed') setOwnNote(cf.unexpected.headline + '. ' + cf.unexpected.sentence);
        } catch { setOwnNote(cf.noAnswer.headline + '. ' + cf.noAnswer.sentence); }
        await load(); setOwnWait('');
      })(); }};
    } else if (confirm.kind === 'put-back') { const v = confirm.version, p = cf.putBack(v.publishedAt); c = {...p, go: () => done(() => bridge.putBack(v.id))}; }
    else if (confirm.kind === 'delete-versions') {
      // K53 names what it frees in storage when the list of tours knows it (earlier versions' own large files).
      // Every version but the one online is deleted: when an earlier one was put back, the newer ones go too.
      const freed = tours?.tours.find(tour => tour.address === workersAddress || tour.name === nameOfAddress(workersAddress))?.earlierStorageBytes;
      const online = versions?.findIndex(v => v.live) ?? -1;
      const p = cf.deleteVersions(online >= 0 ? versions!.length - 1 : Math.max(0, (versions?.length ?? 1) - 1), project.title ?? '', freed, Math.max(0, online));
      // Not through run(): the panel's busy view would replace this one and lose the outcome line (R2).
      c = {...p, danger: true, go: () => { setConfirm(null); void (async () => {
        setDeleted({text: cf.tours.loading, failed: false});
        try {
          const result = await bridge.deleteEarlierVersions?.() as {deleted?: unknown[]; skipped?: unknown[]} | undefined;
          setDeleted({text: cf.deleteOutcome(result?.deleted?.length ?? 0, result?.skipped?.length ?? 0), failed: !(result?.deleted?.length)});
        } catch { setDeleted({text: cf.deleteOutcome(0, 0) + ' ' + cf.tours.notDone, failed: true}); }
        props.reloadVersions(); void loadTours();
      })(); }};
    } else if (confirm.kind === 'disconnect') {
      const p = cf.disconnect;
      c = {title: p.title, body: p.body, yes: p.yes, no: p.no, note: <button className="publish-link" onClick={() => dashboard('api-tokens')}>{p.deleteNote}</button>,
        go: () => done(async () => { if (bridge.disconnectCloudflare) setConn(await bridge.disconnectCloudflare()); return bridge.getPublishStatus(project, hosting, {online: true}); })};
    } else if (confirm.kind === 'forget') {
      const p = cf.stopPublishing; c = {title: p.title, body: p.body, yes: p.yes, no: p.no, note: p.remove, go: () => done(() => bridge.forgetPublishing('cloudflare'))};
    } else {
      const p = cf.elsewhere.confirm(status.last?.publishedAt ?? ''); c = {title: p.title, body: p.body, yes: p.buttons[0], no: p.buttons[1], go: () => done(() => publishWith(['replace-newer']))};
    }
    return <div className="cf-view" data-cf-view="confirm"><div className="publish-card publish-confirm" role="group" aria-label={c.title}>
      {head(c.title)}<p>{c.body}</p>{c.note && <p className="publish-muted">{c.note}</p>}
      <div className="publish-actions"><button className={'primary' + (c.danger ? ' danger' : '')} disabled={busy} onClick={c.go}>{c.yes}</button><Button onClick={() => setConfirm(null)}>{c.no}</Button></div>
    </div></div>;
  }

  const ownActions = connected && bridge.setCloudflareOwnAddress && status.last ? {
    use: () => { setOwnTyped(''); setOwnAnswer(null); setOwnDialog({}); },
    change: (hostname: string) => { setOwnTyped(''); setOwnAnswer(null); setOwnDialog({replace: hostname}); },
    remove: (hostname: string) => setConfirm({kind: 'remove-own', hostname}),
  } : undefined;
  const details = <CloudflareDetails status={status} conn={connected} name={nameOfAddress(workersAddress) || name} address={webAddress} owned={owned} own={ownActions} workers={workersAddress}
    rename={connected && status.last && status.state !== 'problem' ? () => { setNewName(''); setNewCheck(null); setRenameOpen(true); } : undefined} onDisconnect={() => setConfirm({kind: 'disconnect'})}
    onAbout={() => setView('notice')} onTours={() => setView('tours')} onElsewhere={chooseElsewhere} onForget={() => setConfirm({kind: 'forget'})} dashboard={dashboard}
    shape={bridge.getCloudflareVersionShape && connected ? async () => { try { await copy(await bridge.getCloudflareVersionShape!()); setShapeCopied(true); } catch { setShapeCopied(false); } } : undefined} shapeCopied={shapeCopied} />;
  const shownOwn = owned[0];
  const previous = status.previousSite;
  const oldSite = async (how: 'move' | 'keep' | 'remove') => {
    if (!bridge.changeCloudflareOldSite) return;
    const n = cf.newName;
    setOldNote(null); setOldWait(how === 'remove' ? n.removing : how === 'move' ? n.moving : n.keeping);
    try {
      const result = await bridge.changeCloudflareOldSite(how);
      if (result.state === 'sign-in-needed') setView('connect');
      else if (result.state === 'removed') setOldNote({text: n.removed, failed: false});
      else if (result.state === 'refused') setOldNote({text: n.refused(result.address), failed: true});
      else if (result.state === 'not-removed') setOldNote({text: n.notRemoved(previous?.address ?? ''), failed: true});
    } catch { setOldNote({text: n.notRemoved(previous?.address ?? ''), failed: true}); }
    await load(); setOldWait('');
  };
  // After a new name (K65 to K68): what is left of the old site, and what to do with it. Asked only once the new site shows the tour.
  const oldBox = <>{oldWait && <LoadingLine className="publish-loading" label={oldWait}/>}
    {oldNote && <p className={oldNote.failed ? 'publish-problem-line' : 'publish-note'} role={oldNote.failed ? 'alert' : 'status'} data-cf-old-note="">{oldNote.text}
      {oldNote.failed && previous && <>{' '}<button className="publish-link" onClick={() => { void oldSite('remove'); }}>{cf.newName.tryAgain}</button></>}</p>}
    {!oldWait && previous && (previous.ownAddresses.length ? <div className="publish-note" data-cf-old-left="">{previous.ownAddresses.map(hostname => <p key={hostname}>{cf.newName.left(hostname, previous.address)}</p>)}
      <div className="publish-actions"><Button disabled={busy} onClick={() => { void oldSite('move'); }}>{cf.newName.moveNow}</Button></div></div>
      : <div className="publish-note" data-cf-old-site=""><p><strong>{cf.newName.oldHeadline}</strong></p><p className="publish-muted">{cf.newName.oldSentence(previous.address)}</p>
        <ul className="cf-instructions"><li>{cf.newName.removeMeans}</li><li>{cf.newName.keepMeans}</li></ul>
        <div className="publish-actions"><button className="danger" disabled={busy} onClick={() => { void oldSite('remove'); }}>{cf.newName.remove}</button><Button disabled={busy} onClick={() => { void oldSite('keep'); }}>{cf.newName.keep}</Button></div></div>)}</>;
  const ownBox = <>{oldBox}{ownWait && <LoadingLine className="publish-loading" label={ownWait}/>}
    {ownNote && <p className="publish-note" role="status" data-cf-own-note="">{ownNote}</p>}
    {!ownWait && shownOwn?.ready === false && <div className="publish-note" data-cf-own-pending=""><p><strong>{cf.ownAddress.pendingHeadline}</strong></p><p className="publish-muted">{cf.ownAddress.pending(shownOwn.hostname, workersAddress)}</p>
      <div className="publish-actions"><Button disabled={busy} onClick={() => { void (async () => { setOwnWait(cf.ownAddress.checking(shownOwn.hostname)); try { await load(); } finally { setOwnWait(''); } })(); }}>{cf.ownAddress.checkAgain}</Button></div></div>}</>;
  const linkRow = webAddress ? <>{ownBox}<div className="publish-links"><div className="publish-link-row"><div className="publish-address"><Icon name="link" /><span>{webAddress}</span>
    <button className="publish-copy-button" onClick={() => { void copy(webAddress); }}><Icon name={copied === webAddress ? 'check_circle' : 'content_copy'} />{cf.synced.copy}</button></div></div></div></> : null;
  const versionList = versions && versions.length > 0 ? <CloudflareVersions versions={versions} onPutBack={version => setConfirm({kind: 'put-back', version})} onDelete={() => setConfirm({kind: 'delete-versions'})} busy={busy} /> : null;
  const leftoverBox = connected && status.unfinished?.length ? <CloudflareLeftovers bridge={bridge} notes={status.unfinished} name={name} load={load} dashboard={dashboard} /> : null;
  const deleteLine = deleted ? <p className={deleted.failed ? 'publish-problem-line' : 'publish-muted'} role={deleted.failed ? 'alert' : 'status'} data-cf-delete-outcome="">{deleted.text}</p> : null;
  const extras = <>{deleteLine}{leftoverBox}{versionList}{details}</>;
  const s = status;

  // ---- Problems (README 5.4; cloudflareProblems and K31) ----
  const problemKey = s.problem ? cloudflareProblemKey(s.problem.code, s.problem.values) : '';
  const nameProblem = s.state === 'problem' && s.problem && ['account-address-needed', 'holds-something-else', 'not-allowed', 'storage-holds-something-else'].includes(problemKey);
  if (s.state === 'problem' && s.problem && !dismissed && !nameProblem) {
    const code = problemKey, values = s.problem.values;
    const p = cf.problem(code, values);
    const own: Record<string, () => void | Promise<void>> = {
      again: () => publishWith(), check: () => publishWith(), connect: () => setView('connect'), elsewhere: chooseElsewhere, dismiss: () => setDismissed(true),
      plans: () => dashboard('workers-plans'), r2: () => dashboard('r2'), tokens: () => dashboard('api-tokens'), worker: () => dashboard('worker', String(values.name ?? '')), tours: () => setView('tours'), openTour: () => openExternal(webAddress),
      asNew: () => publishWith(['publish-as-new']), replace: () => publishWith(['different-tour']), rename: () => setDismissed(true),
      checkLive: () => run(async () => {
        const result = await bridge.checkPublishedAgain?.();
        if (result?.state === 'sign-in-needed') setView('connect');
        return bridge.getPublishStatus(project, hosting, {online: true});
      }),
    };
    const map: Record<string, (string | null)[]> = {
      'sign-in-needed': ['connect'], 'different-tour': ['rename', 'replace'], 'different-tour-storage': ['rename', 'replace'], 'holds-something-else-replaced': ['worker', 'rename'], 'no-permission': ['connect', 'elsewhere'],
      'too-many-files': values.plan === 'any' ? ['elsewhere'] : ['plans', 'check', 'elsewhere'], 'too-many-files-any-plan': ['elsewhere'], 'too-many-workers': ['tours', 'plans', 'elsewhere'],
      'rate-limited': ['again', 'dismiss'], 'place-gone': ['asNew', 'elsewhere'], 'not-showing': ['checkLive', 'openTour'], 'file-too-large': [null, 'elsewhere'],
      'no-answer': ['again'], 'storage-off': ['r2', 'check'], 'storage-keys-refused': ['connect', 'elsewhere'], 'upload-interrupted': ['again', 'dismiss'], 'upload-stopped': ['again', 'dismiss'],
      'files-missing': ['check'], 'looks-private': ['check'], 'took-too-long': ['again'], unexpected: ['again'],
    };
    const list = (map[code] ?? []).map((id, index) => id ? {label: p.buttons[index] ?? '', run: own[id], primary: index === (map[code]![0] ? 0 : 1)} : null)
      .filter((item): item is {label: string; run: () => void | Promise<void>; primary: boolean} => !!item && !!item.label);
    return <div className="cf-view publish-problem" data-cf-view="problem">{head(p.headline || text.details.whatWent, p.sentence)}
      {code === 'too-many-files' && values.plan !== 'any' && <p className="publish-muted">{cf.guide.paidPath}</p>}
      {Array.isArray((values as Record<string, unknown>).files) && <ul className="cf-instructions">{((values as Record<string, unknown>).files as {path?: string; bytes?: number}[]).slice(0, 20).map(file =>
        <li key={String(file.path)}>{String(file.path)}{typeof file.bytes === 'number' ? ' · ' + cf.formatPublishSize(file.bytes) : ''}</li>)}</ul>}
      {s.problem.technical && <details className="publish-technical"><summary>{text.details.technical}</summary><pre>{s.problem.technical}</pre></details>}
      {actions(list)}
      {code === 'storage-keys-refused' && <p className="publish-muted"><button className="publish-link" onClick={() => dashboard('api-tokens')}>{cf.dashboardLabel('api-tokens')}</button></p>}
      {code === 'storage-off' && <p className="publish-muted"><button className="publish-link" onClick={chooseElsewhere}>{cf.details.elsewhere}</button></p>}
      {linkRow}{extras}</div>;
  }

  // ---- Not published yet: the guided setup, then the name (README 5.5, 5.2 step 5) ----
  // "Choose another name" after a failed first publish goes back to the name.
  if (s.state === 'never' || nameProblem || dismissed && s.state === 'problem' && !s.last) {
    const firstTour = !tours || tours.workers.mine === 0;
    if (!guideDone && firstTour && !nameProblem && !dismissed) {
      const c = card === 'free' ? cf.cards.free : card === 'storage' ? cf.cards.storage : card === 'paid' ? cf.cards.paid : null;
      const todo = card === 'paid' ? 'paid' : card === 'storage' ? 'storage' : 'nothing';
      const setup = c ? c.setup + (rec.ownAddress ? cf.cards.own.suffix : '') : '';
      const where = cf.guide.whereAnswers, paid = cf.guide.paidAnswers;
      const example = check?.address || 'https://' + (NAME.test(name) ? name : 'tour') + '.…workers.dev/';
      const choice = (on: boolean, label: string, note: string, pick: () => void) => <button key={label} type="button" role="radio" aria-checked={on} className="cf-choice" onClick={pick}>
        <span className="cf-radio" aria-hidden="true" /><span><strong>{label}</strong>{note && <small>{note}</small>}</span></button>;
      const rowsShown = forced ? rec.compareRows : rec.compareRows;
      return <div className="cf-view" data-cf-view="guide">{head(text.chooser.title)}{noExpiry}
        <p className="publish-muted">{cf.guide.facts(facts.bytes, facts.files)} {(facts.largeFiles ?? 0) > 0 ? cf.guide.large(facts.largeFiles!, facts.largeBytes ?? 0) : cf.guide.noneLarge}</p>
        {otherSites > 0 && !otherSitesOk && <div className="publish-note"><p>{cf.guide.separate(otherSites)}</p><div className="publish-actions"><Button onClick={() => setOtherSitesOk(true)}>{cf.guide.anyway}</Button></div></div>}
        <div className="cf-question" role="radiogroup" aria-label={cf.guide.where}><h3>{cf.guide.where}</h3>
          {choice(answers.where === 'cloudflare', where[0].label, where[0].note.replace('{example}', example), () => { setAnswers({...answers, where: 'cloudflare'}); setForced(null); })}
          {choice(answers.where === 'own-on-cloudflare', where[1].label, where[1].note, () => { setAnswers({...answers, where: 'own-on-cloudflare'}); setForced(null); })}
          {choice(answers.where === 'elsewhere', where[2].label, where[2].note, () => { setAnswers({...answers, where: 'elsewhere'}); setForced(null); })}</div>
        {answers.where === 'elsewhere' && <p className="publish-muted">{cf.guide.elsewhere}</p>}
        {rec.askPlan && <div className="cf-question" role="radiogroup" aria-label={cf.guide.paidTitle}><h3>{cf.guide.paidTitle}</h3><p className="publish-muted">{cf.guide.paidSentence(facts.files ?? 0)}</p>
          {choice(answers.plan === 'paid', paid[0].label, paid[0].note, () => { setAnswers({...answers, plan: 'paid'}); setForced(null); })}
          {choice(answers.plan === 'free', paid[1].label, '', () => { setAnswers({...answers, plan: 'free'}); setForced(null); })}</div>}
        {card === 'keep-free-impossible' && <p className="publish-note">{cf.guide.keepFree}</p>}
        {card === 'too-many' && <p className="publish-note">{cf.problem('too-many-files', {count: (facts.files ?? 0).toLocaleString('en-GB'), plan: 'any'}).sentence}</p>}
        {c && <div className="cf-card" role="group" aria-label={cf.guide.recommended(setup)}>
          <p><strong>{cf.guide.recommended(setup)}</strong></p>
          <p className="publish-muted">{c.why}{rec.ownAddress ? '. ' + cf.cards.own.why : '.'}</p>
          <p>{cf.guide.cost(c.cost)}</p>
          <p className="publish-muted">{cf.guide.todo(todo)}</p>
          {todo === 'paid' && <p className="publish-muted">{cf.guide.paidPath} <button className="publish-link" onClick={() => dashboard('workers-plans')}>{cf.dashboardLabel('workers-plans')}</button></p>}
          {todo === 'storage' && <p className="publish-muted"><button className="publish-link" onClick={() => dashboard('r2')}>{cf.dashboardLabel('r2')}</button></p>}
        </div>}
        {actions([{label: cf.guide.use, primary: true, disabled: !c, run: () => setGuideDone(true)}, {label: cf.guide.compare, run: () => setCompareOpen(!compareOpen)}])}
        {compareOpen && <div className="cf-compare-wrap"><h3>{cf.compare.title}</h3><table className="cf-compare"><thead><tr>{cf.compare.columns.map(column => <th key={column} scope="col">{column}</th>)}<th><span className="cf-hidden">{cf.compare.choose}</span></th></tr></thead><tbody>
          {rowsShown.map(id => { const r = cf.compare.rows[id]; const speed = id === 'paid' ? cf.compare.notFaster : id === 'elsewhere' ? '—' : id === 'storage' ? cf.compare.fast + ' ' + cf.compare.region : cf.compare.fast;
            const pick = id === 'elsewhere' ? null : () => { if (id === 'own') { setAnswers({...answers, where: 'own-on-cloudflare'}); setForced(null); } else { setForced(id === 'paid' ? 'paid' : id === 'storage' ? 'storage' : 'free'); } };
            return <tr key={id} className={(id === 'own' ? rec.ownAddress : card === id) ? 'on' : ''}><td>{r.where}</td><td>{speed}</td><td>{r.month}</td><td>{r.todo}</td><td>{pick && <button onClick={pick}>{cf.compare.choose}</button>}</td></tr>; })}
        </tbody></table>
          <button className="publish-link" aria-expanded={whyOpen} onClick={() => setWhyOpen(!whyOpen)}>{cf.compare.whyNot}</button>{whyOpen && <p className="publish-muted">{cf.compare.whyNotAnswer}</p>}</div>}
        {otherDestination && <p className="publish-muted">{cf.guide.staysWhereItIs}</p>}
      </div>;
    }
    const nameOk = NAME.test(name), state = check?.state;
    const address = check?.address || (nameOk ? 'https://' + name + '.…workers.dev/' : '');
    const problemCode: string = nameProblem ? s.problem!.code : '';
    const line = !nameOk ? cf.setup.rule : state === 'not-allowed' ? cf.setup.rule : state === 'holds-something-else' ? cf.setup.somethingElse
      : problemCode === 'storage-holds-something-else' ? (name === s.problem!.values.name ? cf.problem(problemCode, s.problem!.values).sentence : '')
        : problemCode && problemCode !== 'account-address-needed' && !state ? cf.problem(problemCode, s.problem!.values).sentence : '';
    const needsAccount = !!check?.needsAccountAddress || problemCode === 'account-address-needed';
    const accountOk = !needsAccount || NAME.test(accountAddress);
    const large = facts.largeFiles ?? 0;
    return <div className="cf-view" data-cf-view="setup">{head(text.chooser.title)}{noExpiry}
      {connected && <p className="publish-muted cf-connected"><Icon name="check_circle" size={16} /> {cf.connect.connected(connected.account.name ?? connected.account.id)} · <button className="publish-link" onClick={() => setConfirm({kind: 'disconnect'})}>{cf.connect.otherAccount}</button></p>}
      {leftoverBox}
      <label className="field"><span>{cf.setup.nameLabel}</span><input value={name} aria-invalid={!!line} spellCheck={false} onChange={event => setName(event.target.value.toLowerCase())} /></label>
      {nameOk && address && <p className="publish-muted">{cf.setup.link(address)}</p>}
      {line ? <p className="publish-problem-line" role="alert">{line}{problemCode === 'storage-holds-something-else' && <> <button className="publish-link" onClick={() => dashboard('r2')}>{cf.openStorage}</button></>}</p>
        : state === 'free' ? <p className="publish-muted" role="status">{cf.setup.free(address)}</p>
          : state === 'holds-this-tour' ? <div className="publish-note"><p role="status">{cf.setup.holdsThis(address, check?.title ?? '', check?.date ?? '')}</p><div className="publish-actions"><Button onClick={() => { void run(() => bridge.attachPublished({address, folder: '', confirm: 'connect'})); }}>{cf.setup.connectThat}</Button><span className="publish-muted">{cf.setup.orOther}</span></div></div> : null}
      {needsAccount && <><label className="field"><span>{cf.setup.accountLabel}</span><input value={accountAddress} spellCheck={false} onChange={event => setAccountAddress(event.target.value.toLowerCase())} /></label>
        <p className="publish-muted">{cf.setup.accountNote.replace('{this name}', accountAddress || '…')}</p>{accountAddress && !NAME.test(accountAddress) && <p className="publish-problem-line" role="alert">{cf.setup.rule}</p>}</>}
      <p className="publish-muted">{large > 0 ? cf.setup.someLarge(large, facts.largeBytes ?? 0) : cf.setup.allWeb}</p>
      <p className="publish-muted">{cf.setup.public}</p>
      <SceneFilesLines status={s} />
      <div className="publish-actions"><Button primary disabled={busy || !nameOk || !accountOk || state === 'not-allowed' || state === 'holds-something-else' || problemCode === 'storage-holds-something-else' && name === s.problem!.values.name} onClick={() => { void publishWith(); }}>{text.github.publish}</Button><span className="publish-muted">{text.github.about(facts.bytes)}</span></div>
      <p className="publish-muted">{text.github.firstNote}</p>
      {otherDestination && <p className="publish-muted">{cf.guide.staysWhereItIs}</p>}
    </div>;
  }

  // ---- Afterwards (README 5.3) ----
  const date = s.last?.publishedAt;
  if (s.state === 'sign-in-needed') return <div className="cf-view" data-cf-view="sign-in-needed">{head(cf.signIn.headline, cf.signIn.sentence(date))}{actions([{label: cf.signIn.connect, primary: true, run: () => setView('connect')}])}</div>;
  if (s.state === 'not-set-up-here') return <div className="cf-view" data-cf-view="not-set-up-here">{head(cf.notHere.headline, cf.notHere.sentence)}{actions([{label: cf.notHere.connect, primary: true, run: () => setView('connect')}, {label: cf.notHere.elsewhere, run: chooseElsewhere}])}</div>;
  // A new name noted and not finished (K69): never "up to date" while the record still points at the old site.
  if (s.renaming) {
    const n = cf.newName, r = s.renaming;
    const drop = () => run(async () => {
      const result = await bridge.removeCloudflareLeftovers?.({name: nameOfAddress(workersAddress)});
      setDropped(result?.items.filter(item => item.state !== 'removed' && item.state !== 'gone').map(item => cf.leftovers.line(item)) ?? []);
      return bridge.getPublishStatus(project, hosting, {online: true});
    });
    return <div className="cf-view" data-cf-view="name-unfinished">{head(n.unfinishedHeadline, n.unfinished(r.address, workersAddress))}
      {dropped.map(line => <p className="publish-note" role="status" key={line}>{line}</p>)}
      {actions([{label: n.finish, primary: true, run: () => { setOldNote(null); return run(() => bridge.publishNow(project, hosting, {destination: 'cloudflare', setup: {name: r.name}, confirm: ['new-name']})); }},
        {label: n.checkAgain, run: () => run(async () => {
          const result = await bridge.checkPublishedAgain?.();
          if (result?.state === 'sign-in-needed') setView('connect');
          return bridge.getPublishStatus(project, hosting, {online: true});
        })},
        ...(bridge.removeCloudflareLeftovers ? [{label: n.drop, run: drop}] : [])])}
      {linkRow}{extras}</div>;
  }
  if (s.state === 'updated-elsewhere' && !dismissed) return <div className="cf-view" data-cf-view="updated-elsewhere">{head(cf.elsewhere.headline, cf.elsewhere.sentence(date ?? ''))}<p className="publish-muted">{cf.elsewhere.note}</p>
    {actions([{label: cf.elsewhere.buttons[0], primary: true, run: () => setConfirm({kind: 'replace-newer'})}, {label: cf.elsewhere.buttons[1], run: () => setDismissed(true)}])}{linkRow}{extras}</div>;
  // Up to date, or an earlier version online, only once Cloudflare's live version was read and is the one this computer
  // last put online (issue #48). Read with nothing to compare (W11): its own sentence and Publish.
  if (s.check && (s.state === 'in-sync' || s.state === 'earlier-published')) return <div className="cf-view" data-cf-view={s.check === 'checking' ? 'checking' : 'unchecked'}>{head(s.state === 'earlier-published' ? text.unchecked.putBack(date) : text.unchecked.headline(date), s.check === 'failed' ? text.unchecked.failed(text.placeName.cloudflare) : s.check === 'checking' ? undefined : text.unchecked.nothing(s.check, text.placeName.cloudflare))}
    {s.check === 'checking' && <LoadingLine className="publish-loading" label={text.unchecked.checking(text.placeName.cloudflare)}/>}{linkRow}
    {actions(s.check === 'failed' ? [{label: text.unchecked.again, primary: true, run: () => load()}] : s.check === 'checking' ? [] : [{label: text.unchecked.publish, primary: true, run: () => publishWith()}])}{extras}</div>;
  if (s.state === 'earlier-published') return <div className="cf-view" data-cf-view="earlier">{head(cf.versions.earlierHeadline, cf.earlier.sentence(date))}<p className="publish-muted">{cf.earlier.restoreNote}</p>
    {actions([{label: cf.earlier.publishMine, primary: true, run: () => publishWith()}])}{linkRow}{extras}</div>;
  if (s.state === 'changes' || dismissed || s.state === 'folder-missing' || s.state === 'problem') return <div className="cf-view" data-cf-view="changes">{head(cf.changes.headline, cf.changes.sentence(date))}{noExpiry}{linkRow}
    <SceneFilesLines status={s} />{actions([{label: cf.changes.publish, primary: true, run: () => publishWith()}])}{extras}</div>;
  return <div className="cf-view" data-cf-view="synced"><div className="publish-done"><Icon name="check_circle" size={28} /><div>{head(cf.synced.headline, cf.synced.sentence(date))}</div></div>{noExpiry}{linkRow}
    {actions(webAddress ? [{label: cf.synced.open, primary: true, run: () => openExternal(webAddress)}] : [])}{extras}</div>;
}

function CloudflareVersions({versions, onPutBack, onDelete, busy}: {versions: PublishedVersion[]; onPutBack: (version: PublishedVersion) => void; onDelete: () => void; busy: boolean}) {
  return <details className="publish-fold"><summary>{text.versions.heading(versions.length)}</summary><p className="publish-muted">{cf.versions.note}</p>
    <ul className="publish-versions">{versions.map(version => <li key={version.id}><div><strong>{text.formatPublishDate(version.publishedAt)}</strong><span className="publish-muted">{text.versions.source(version.source.kind === 'project-version' ? {kind: 'project-version', name: version.source.name} : version.source.kind === 'put-back' ? {kind: 'put-back', publishedAt: version.source.publishedAt} : {kind: version.source.kind})}</span></div>
      {version.newest ? <em>{text.versions.newest}</em> : <Button disabled={busy} onClick={() => onPutBack(version)}>{text.versions.putBack}</Button>}</li>)}</ul>
    {versions.length > 1 && <div className="publish-actions cf-versions-delete"><Button disabled={busy} onClick={onDelete}>{cf.tours.deleteVersions}</Button></div>}</details>;
}

function CloudflareDetails({status, conn, name, address, workers = '', rename, owned = [], own, onDisconnect, onAbout, onTours, onElsewhere, onForget, dashboard, shape, shapeCopied}: {
  status: PublishStatus; conn: Extract<CloudflareConnectionState, {state: 'connected'}> | null; name: string; address: string;
  workers?: string; rename?: () => void;
  owned?: {hostname: string; ready?: boolean}[]; own?: {use: () => void; change: (hostname: string) => void; remove: (hostname: string) => void};
  onDisconnect: () => void; onAbout: () => void; onTours: () => void; onElsewhere: () => void; onForget: () => void; dashboard: (page: CloudflareDashboardPage, worker?: string) => void;
  shape?: () => Promise<void>; shapeCopied?: boolean;
}) {
  const d = cf.details;
  const row = (label: string, value: React.ReactNode) => <div className="publish-detail-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>;
  const link = (label: string, go: () => void) => <button className="publish-link" onClick={go}>{label}</button>;
  return <details className="publish-fold"><summary>{text.details.title}</summary><dl className="publish-details">
    {row(d.publishedWith, <>{cf.tile.name} · {link(name + ' ↗', () => dashboard('worker', name))}</>)}
    {conn && row(d.account, <>{conn.account.name ?? conn.account.id} {link(d.disconnect, onDisconnect)}</>)}
    {/* K6: the address, then Use your own address…; or each own address with Change… and Remove… (CF12). */}
    {owned.length ? owned.map((o, index) => <div className="publish-detail-row" key={'own-' + o.hostname} data-cf-own-row={o.hostname}><dt>{index === 0 ? d.address : ''}</dt><dd>{o.hostname}
      {own && <>{index === 0 && <>{' '}{link(cf.ownAddress.change, () => own.change(o.hostname))}</>}{' '}{link(cf.ownAddress.remove, () => own.remove(o.hostname))}</>}</dd></div>)
      : address && row(d.address, <span data-cf-workers-row="">{address}{own && <>{' '}{link(cf.ownAddress.use, own.use)}</>}{rename && <>{' '}{link(cf.newName.open, rename)}</>}</span>)}
    {/* Issue #51: with an own address, the Cloudflare address keeps its own row, where its name can be changed (K63). */}
    {owned.length > 0 && workers && <div className="publish-detail-row" data-cf-workers-row=""><dt></dt><dd>{workers}{rename && <>{' '}{link(cf.newName.open, rename)}</>}</dd></div>}
    {status.size && row(d.size, d.sizeLine(status.size.bytes, status.size.files, 20_000))}
    {row(d.about, link(d.about, onAbout))}
    <div className="publish-detail-row"><dd>{link(d.tours, onTours)}{' '}{link(d.elsewhere, onElsewhere)}{' '}{link(d.stop, onForget)}</dd></div></dl>
    <details className="publish-fold cf-technical"><summary>{d.technical}</summary><dl className="publish-details">
      {row(d.worker(name).split(': ')[0], <code>{name}</code>)}
      {conn && row(d.accountId, <code>{conn.account.id}</code>)}
      {status.last?.id && row(d.versionId, <code>{status.last.id}</code>)}
      {shape && <div className="publish-detail-row"><dd><button className="publish-link" data-cf-version-shape="" onClick={() => { void shape(); }}>{shapeCopied ? cf.versionShape.copied : cf.versionShape.copy}</button></dd></div>}
      <div className="publish-detail-row"><dd>{link(d.openInCloudflare, () => dashboard('worker', name))}</dd></div></dl></details></details>;
}

// ---- Leftovers of an unfinished publish from this project (desktop/cloudflare/leftovers.cjs) ----
// The names come from the project's record only. Studio removes one only on all of its evidence; the rest stay,
// named, with a dashboard link. Each row can be forgotten.
function CloudflareLeftovers({bridge, notes, name, load, dashboard}: {
  bridge: PublishBridge; notes: {name: string; bucket?: string}[]; name: string; load: () => Promise<void>; dashboard: (page: CloudflareDashboardPage, worker?: string) => void;
}) {
  const [items, setItems] = useState<CloudflareLeftover[] | null>(null);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const l = cf.leftovers;
  if (!bridge.checkCloudflareLeftovers) return null;
  const go = async (how: 'check' | 'remove') => {
    setWorking(true); setFailed(false);
    try {
      const result = how === 'check' ? await bridge.checkCloudflareLeftovers!({name}) : await bridge.removeCloudflareLeftovers!({name});
      setItems(result.items);
      if (how === 'remove') await load();
    } catch { setFailed(true); } finally { setWorking(false); }
  };
  const forget = async (item: CloudflareLeftover) => {
    setWorking(true); setFailed(false);
    try { await bridge.dismissCloudflareLeftover?.(item.name); setItems(items?.filter(i => i !== item) ?? null); await load(); } catch { setFailed(true); } finally { setWorking(false); }
  };
  const names = notes.flatMap(u => [u.name, ...(u.bucket ? [u.bucket] : [])]);
  return <div className="publish-note cf-leftovers" data-cf-leftovers="">
    <p>{l.note(names)}</p>
    {items && <ul className="cf-leftover-list">{items.map(item => <li key={item.kind + item.name} data-cf-leftover-state={item.state}>{l.line(item)}
      {item.state === 'kept' && <> <button className="publish-link" onClick={() => item.kind === 'bucket' ? dashboard('r2') : dashboard('worker', item.name)}>{item.kind === 'bucket' ? cf.openStorage : cf.dashboardLabel('worker')}</button>
        {' '}<button className="publish-link" disabled={working} onClick={() => { void forget(item); }}>{l.dismiss}</button></>}</li>)}</ul>}
    {failed && <p className="publish-problem-line" role="alert">{l.notDone}</p>}
    <div className="publish-actions">
      {!items && <Button disabled={working} onClick={() => { void go('check'); }}>{working ? l.checking : l.check}</Button>}
      {items?.some(item => item.state === 'removable') && <button className="danger" disabled={working} onClick={() => { void go('remove'); }}>{l.remove}</button>}
    </div></div>;
}

// ---- Your tours on Cloudflare (CF10; README 5.6, K49 and K51 to K56) ----
type TourConfirm = null | {kind: 'take-down' | 'delete-versions' | 'delete'; tour: CloudflareTour};
function CloudflareTours({bridge, page, setPage, thisAddress, openExternal, copy, copied, onBack, onConnect, dashboard, unfinished = []}: {
  bridge: PublishBridge; page: 'tours' | 'tours-pay'; setPage: (page: View) => void; thisAddress: string; openExternal: (address: string) => void;
  copy: (value: string) => Promise<void>; copied: string; onBack: () => void; onConnect: () => void; dashboard: (page: CloudflareDashboardPage, worker?: string) => void;
  unfinished?: {name: string; bucket?: string}[];
}) {
  const [list, setList] = useState<CloudflareTours | CloudflareConnectionState | null>(null);
  const [confirm, setConfirm] = useState<TourConfirm>(null);
  const [typed, setTyped] = useState('');
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  // K61: own addresses Put it back online could not attach again.
  const [notBack, setNotBack] = useState<string[]>([]);
  const headline = useRef<HTMLHeadingElement>(null);
  const reload = useCallback(async () => {
    if (!bridge.listCloudflareTours) { setList({state: 'unexpected', technical: ''}); return; }
    try { setList(await bridge.listCloudflareTours()); } catch { setList({state: 'unexpected', technical: ''}); }
  }, [bridge]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { headline.current?.focus(); }, [page]);
  const t = cf.tours;
  const costs = useMemo(() => list?.state === 'tours' ? estimate(list.tours.map(tour => ({name: tour.name, files: tour.files, storageBytes: tour.storageBytes})), list.workers) : null, [list]);
  const head = (title: string) => <h2 className="publish-headline" tabIndex={-1} ref={headline}>{title}</h2>;
  const back = <div className="publish-actions"><Button onClick={onBack}>{'← ' + t.back}</Button></div>;

  if (page === 'tours-pay') {
    const y = cf.onlyYou;
    return <div className="cf-view" data-cf-view="tours-pay">{back}{head(y.title)}
      <p className="publish-muted">{t.stopsCosting}</p>
      <ul className="cf-instructions"><li>{y.plan}</li><li>{y.domains}</li><li>{y.storage}</li></ul>
      <div className="publish-actions"><Button primary onClick={() => dashboard('subscriptions')}>{y.billing}</Button><Button onClick={() => setPage('tours')}>{y.done}</Button></div></div>;
  }
  if (!list) return <div className="cf-view" data-cf-view="tours">{back}{head(t.title)}<p className="publish-muted" role="status">{t.loading}</p></div>;
  if (list.state !== 'tours') return <div className="cf-view" data-cf-view="tours">{back}{head(t.title)}
    {list.state === 'connect' ? <><p className="publish-sentence">{cf.signIn.sentence('').split('. ').slice(1).join('. ')}</p><div className="publish-actions"><Button primary onClick={onConnect}>{cf.signIn.connect}</Button></div></>
      : <><p className="publish-problem-line" role="alert">{cf.noAnswer.headline}. {cf.noAnswer.sentence}</p><div className="publish-actions"><Button onClick={() => { void reload(); }}>{cf.noAnswer.buttons[0]}</Button></div></>}</div>;

  const act = async (tour: CloudflareTour, how: 'take-down' | 'online' | 'delete-versions' | 'delete') => {
    if (!bridge.changeCloudflareTour) return;
    setWorking(true); setFailed(false); setNotBack([]);
    try {
      const result = await bridge.changeCloudflareTour(tour.name, how, how === 'delete' ? {confirmName: typed} : undefined);
      if ('done' in result && result.done) { setConfirm(null); setTyped(''); setNotBack(result.notAttached?.map(hostname => cf.ownAddress.notAttached(tour.address, hostname)) ?? []); await reload(); }
      else if ('state' in result && result.state === 'connect') onConnect();
      else setFailed(true);
    } catch { setFailed(true); } finally { setWorking(false); }
  };
  const rows = t.rows;
  return <div className="cf-view" data-cf-view="tours">{back}{head(t.title)}
    <div className="publish-card cf-account"><dl className="publish-details">
      <div className="publish-detail-row"><dt>{rows[0]}</dt><dd>{list.account.name ?? list.account.id}</dd></div>
      <div className="publish-detail-row"><dt>{rows[1]}</dt><dd>{t.workers(list.workers.count, list.workers.limit, list.workers.mine)}</dd></div>
      {list.storage && (() => {
        // Never a smaller account figure than the tours' own storage beside it (R5): Cloudflare's metric lags.
        const tourBytes = list.tours.reduce((sum, tour) => sum + (tour.storageBytes ?? 0), 0);
        const lags = list.storage.bytes < tourBytes;
        return <div className="publish-detail-row"><dt>{rows[2]}</dt><dd>{t.storageUsed(Math.max(list.storage.bytes, tourBytes))}{lags && <span className="publish-muted" data-cf-storage-lags=""><br />{t.storageLags(list.storage.bytes)}</span>}</dd></div>;
      })()}
      <div className="publish-detail-row"><dt>{rows[3]}</dt><dd>{t.paid(costs!.needsPaid.length)}</dd></div>
      </dl><p><strong>{t.estimated(costs!.total)}</strong></p>
      <p className="publish-muted">{t.assumptions}</p>
      <div className="publish-actions"><Button onClick={() => dashboard('billable-usage')}>{t.charges}</Button><Button onClick={() => setPage('tours-pay')}>{t.stopPaying}</Button></div></div>
    {failed && <p className="publish-problem-line" role="alert">{t.notDone}</p>}
    {notBack.map(line => <p className="publish-note" role="status" key={line} data-cf-not-back="">{line}</p>)}
    {unfinished.flatMap(u => [u.name, ...(u.bucket ? [u.bucket] : [])]).filter(n => !list.tours.some(tour => tour.name === n)).map(n => <div className="cf-tour cf-leftover" key={'left-' + n}>
      <div className="cf-tour-head"><strong>{n}</strong><span className="cf-tag" data-cf-leftover={n}>{cf.leftovers.tag}</span></div></div>)}
    {list.tours.map(tour => {
      const open = confirm?.tour.name === tour.name ? confirm : null;
      const cost = costs!.perTour[tour.name] ?? 0;
      let box: React.ReactNode = null;
      // CF12: an own address is the tour's link here too; taking down or deleting stops both addresses.
      const own = tour.ownAddresses ?? [], link = own.length ? 'https://' + own[0] + '/' : tour.address;
      if (open) {
        const c = open.kind === 'take-down' ? {...cf.takeDown(tour.title, tour.address, own.join(', ')), type: ''} : open.kind === 'delete-versions' ? {...cf.deleteVersions(tour.earlierVersions, tour.title, tour.earlierStorageBytes, tour.newerVersions ?? 0), type: ''} : cf.deleteTour(tour.title, tour.address, tour.earlierVersions, tour.name, tour.storageBytes);
        const needsName = open.kind === 'delete';
        box = <div className="cf-confirm" role="group" aria-label={c.title}><h3>{c.title}</h3><p className="publish-muted">{c.body}</p>
          {open.kind === 'delete' && own.map(hostname => <p className="publish-muted" key={hostname} data-cf-certificate={hostname}>{cf.ownAddress.certificateStays(hostname)}</p>)}
          {needsName && <label className="field"><span>{c.type}</span><input autoFocus value={typed} spellCheck={false} onChange={event => setTyped(event.target.value)} /></label>}
          {needsName && typed && typed !== tour.name && <p className="publish-muted">{'mismatch' in c ? c.mismatch : ''}</p>}
          <div className="publish-actions"><button className={'primary' + (open.kind === 'take-down' ? '' : ' danger')} disabled={working || (needsName && typed !== tour.name)} onClick={() => { void act(tour, open.kind); }}>{c.yes}</button>
            <Button onClick={() => { setConfirm(null); setTyped(''); }}>{c.no}</Button></div></div>;
      }
      return <div className="cf-tour" key={tour.name}>
        <div className="cf-tour-head"><strong>{tour.title}</strong>{(tour.address === thisAddress || tour.name === nameOfAddress(thisAddress)) && <span className="cf-tag">{t.thisProject}</span>}{unfinished.some(u => u.name === tour.name) && <span className="cf-tag" data-cf-leftover={tour.name}>{cf.leftovers.tag}</span>}{!tour.online && <span className="cf-tag">{t.takenDown}</span>}<span className="cf-cost">{t.cost(cost)}</span></div>
        <div className="publish-address cf-tour-address"><Icon name="link" size={16} /><span>{link}</span>
          <button className="publish-copy-button" onClick={() => { void copy(link); }}><Icon name={copied === link ? 'check_circle' : 'content_copy'} size={15} />{t.copy}</button>
          <button className="publish-copy-button" disabled={!tour.online} onClick={() => openExternal(link)}>{t.open}</button></div>
        <p className="publish-muted">{[tour.files !== undefined ? t.size(tour.files, tour.bytes) : '', tour.storageBytes ? t.inStorage(tour.storageBytes) : '', t.versions(tour.earlierVersions, tour.publishedAt)].filter(Boolean).join(' · ')}</p>
        {!open && <div className="publish-actions">{tour.online ? <Button disabled={working} onClick={() => setConfirm({kind: 'take-down', tour})}>{t.takeDown}</Button> : <Button disabled={working} onClick={() => { void act(tour, 'online'); }}>{t.online}</Button>}
          <Button disabled={working || tour.earlierVersions === 0} onClick={() => setConfirm({kind: 'delete-versions', tour})}>{t.deleteVersions}</Button>
          <button className="danger" disabled={working} onClick={() => { setTyped(''); setConfirm({kind: 'delete', tour}); }}>{t.deleteAll}</button></div>}
        {box}</div>;
    })}</div>;
}
