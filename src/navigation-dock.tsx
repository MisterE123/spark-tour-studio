import React, {useLayoutEffect, useRef} from 'react';
import {listedViewpoints} from '../shared/viewpoints.mjs';
import type {Mode, TourScene, Viewpoint} from './model';
import {Icon} from './icons';
import {modeIcon, modeName, orderedModes, tourThumbnailUrl} from './tour-navigation';
import './navigation-dock.css';

export type PendingMode = {mode: Mode; fraction: number};
interface DockProps {
 scene: TourScene;
 view?: Viewpoint;
 mode: Mode;
 pending: PendingMode | null;
 base: string;
 compact: boolean;
 down: boolean;
 guide: boolean;
 onToggle: () => void;
 reel: boolean;
 onReel: (open: boolean) => void;
 onMode: (mode: Mode) => void;
 onView: (id: string) => void;
}

export function ModeProgress({fraction}: {fraction: number}) {
 return <span className="mode-progress" aria-hidden="true"><span style={{width: Math.round(fraction * 100) + '%'}}/></span>;
}

export function NavigationDock({scene, view, mode, pending, base, compact, down, guide, onToggle, reel, onReel, onMode, onView}: DockProps) {
 const views = scene.modes.includes('jumps') ? listedViewpoints(scene) as Viewpoint[] : [];
 const modes = orderedModes(scene.modes);
 const index = views.findIndex(item => item.id === view?.id);
 const current = views[index];
 const picture = tourThumbnailUrl(current?.thumbnail, base);
 const toggle = useRef<HTMLButtonElement>(null);
 const strip = useRef<HTMLDivElement>(null);
 useLayoutEffect(() => {
  if (!reel) return;
  strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'center'});
  const close = (event: KeyboardEvent) => {
   if (event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault(); onReel(false); toggle.current?.focus({preventScroll:true});
   }
  };
  window.addEventListener('keydown', close);
  return () => window.removeEventListener('keydown', close);
 }, [reel, index, onReel]);
 const step = (delta: number) => {
  const next = index < 0 ? (delta > 0 ? 0 : views.length - 1) : (index + delta + views.length) % views.length;
  onView(views[next].id);
 };
 const viewLabel = (current ? 'View ' + (index + 1) + ' of ' + views.length + ': ' + current.name + '. ' : '') +
  (reel ? 'Hide all views' : 'Show all views');
 return <div className={'navigation-bottom'+(down?' row-down':'')}>
  {!down && !(compact && guide) && view && (view.description || compact) && <div className="view-caption">
   {compact && <strong>{view.name}</strong>}{compact && view.description && ' '}{view.description}
  </div>}
  {!down && reel && views.length > 0 && <div className="view-reel" ref={strip} role="group" aria-label="All views">
   {views.map(item => {
    const thumbnail = tourThumbnailUrl(item.thumbnail, base);
    return <button key={item.id} className="reel-card" aria-label={'Go to view: ' + item.name}
     aria-pressed={item.id === current?.id} onClick={() => onView(item.id)}>
     {thumbnail ? <img src={thumbnail} alt="" loading="lazy" decoding="async"/> : <Icon name="photo"/>}
     <span><strong>{item.name}</strong></span>
    </button>;
   })}
  </div>}
  <div className="dock-line">
   <nav className="navigation-dock" id="movement-and-views" inert={down} aria-label="Movement and views">
    <div className="mode-tabs" role="group" aria-label="Movement mode" data-guide="modes">
     {modes.map(item => modes.length === 1
      ? <span key={item} className="mode-only"><Icon name={modeIcon[item]}/>{modeName[item]}</span>
      : <button key={item} aria-label={modeName[item]} title={modeName[item]}
        aria-pressed={item === mode} aria-busy={pending?.mode === item || undefined}
        className={pending?.mode === item ? 'pending' : undefined}
        onClick={() => onMode(pending?.mode === item ? mode : item)}>
        <Icon name={modeIcon[item]}/><span>{modeName[item]}</span>
        {pending?.mode === item && <ModeProgress fraction={pending.fraction}/>}
       </button>)}
    </div>
    {views.length > 0 && <><span className="dock-rule" aria-hidden="true"/><div className="view-stepper" role="group" aria-label="Views">
     {views.length > 1 && <button className="view-arrow" aria-label="Previous view" onClick={() => step(-1)}><Icon name="chevron_left"/></button>}
     <button ref={toggle} className="view-choice" aria-label={viewLabel} aria-expanded={reel} onClick={() => onReel(!reel)}>
      <span className="view-thumb">{picture ? <img src={picture} alt=""/> : <Icon name="photo"/>}</span>
      <span className="view-name">{current?.name || 'Views'}</span>
      <small>{current ? (index + 1) + ' / ' : ''}{views.length}</small>
      <span className="phone-view-label">Views</span><Icon name="expand_more" size={16}/>
     </button>
     {views.length > 1 && <button className="view-arrow" aria-label="Next view" onClick={() => step(1)}><Icon name="chevron_right"/></button>}
    </div></>}
   </nav>
   {compact && <>
    <button className="dock-handle" aria-label="Movement and views" title="Movement and views"
     aria-controls="movement-and-views" aria-expanded={!down} aria-describedby="dock-description"
     aria-disabled={guide || undefined} aria-busy={down && !!pending || undefined} onClick={onToggle}>
     <Icon name={down ? 'expand_less' : 'expand_more'} size={down ? 16 : 20}/>
     {down && <Icon className={pending ? 'waiting-icon' : ''} name={modeIcon[pending?.mode || mode]} size={18}/>}
     {down && pending && <ModeProgress fraction={pending.fraction}/>}
    </button>
    <span className="dock-description" id="dock-description">{pending ? 'Getting '+modeName[pending.mode]+' ready' : 'Now: '+modeName[mode]}</span>
   </>}
  </div>
 </div>;
}
