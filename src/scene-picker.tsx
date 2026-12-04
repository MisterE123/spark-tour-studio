import React, {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {resolveBranding} from '../shared/branding.mjs';
import {scenePreview} from '../shared/viewpoints.mjs';
import {Icon} from './icons';
import type {Project, TourScene} from './model';
import {brandUrl} from './tour-branding';
import {tourThumbnailUrl} from './tour-navigation';
import './scene-picker.css';

interface PickerProps {
 project: Project;
 scene: TourScene;
 base: string;
 compact: boolean;
 open: boolean;
 onOpenChange: (open: boolean) => void;
 onScene: (id: string) => void;
}

export function ScenePicker({project, scene, base, compact, open, onOpenChange, onScene}: PickerProps) {
 const trigger = useRef<HTMLButtonElement>(null);
 const dialog = useRef<HTMLDialogElement>(null);
 const grid = useRef<HTMLUListElement>(null);
 const id = useId();
 const [query, setQuery] = useState('');
 const scenes = project.scenes;
 const number = scenes.findIndex(item => item.id === scene.id) + 1;
 const brand = resolveBranding(project);
 const logo = brandUrl(brand.logo, base);
 const title = brand.name ? brand.name + ' · ' + project.title : project.title;
 const matches = scenes.map((item, index) => ({item, number: index + 1}))
  .filter(({item}) => item.name.toLowerCase().includes(query.toLowerCase()));
 useLayoutEffect(() => {
  const panel = dialog.current;
  if (!open || !panel) return;
  if (compact) panel.showModal();
  else panel.show();
  const card = panel.querySelector<HTMLElement>('[aria-current=true]');
  card?.focus({preventScroll: true});
  card?.scrollIntoView({block: 'center', inline: 'nearest'});
  const opener = trigger.current;
  return () => { panel.close(); setQuery(''); opener?.focus({preventScroll: true}); };
 }, [open, compact]);

 useEffect(() => {
  if (!open || compact) return;
  const close = (event: KeyboardEvent) => {
   if (event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault(); onOpenChange(false);
   }
  };
  // The panel is not modal: a press on a control elsewhere closes it and still acts. A press on the scene
  // only closes it, so the same press does not also look around or walk (README 4.2).
  const outside = (event: PointerEvent) => {
   const target = event.target as Element | null;
   if (!target || dialog.current?.contains(target) || trigger.current?.contains(target)) return;
   if (target instanceof HTMLCanvasElement && target.closest('.stage')) { event.preventDefault(); event.stopPropagation(); }
   onOpenChange(false);
  };
  window.addEventListener('keydown', close);
  window.addEventListener('pointerdown', outside, true);
  return () => { window.removeEventListener('keydown', close); window.removeEventListener('pointerdown', outside, true); };
 }, [open, compact, onOpenChange]);

 function keyboard(event: React.KeyboardEvent<HTMLDialogElement>) {
  if (event.key === 'Escape') {
   event.preventDefault(); event.stopPropagation(); onOpenChange(false); return;
  }
  const panel = event.currentTarget;
  if (compact && event.key === 'Tab') {
   const items = panel.querySelectorAll<HTMLElement>('input,button');
   const first = items[0], last = items[items.length - 1];
   if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
   if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
   return;
  }
  const list = grid.current;
  if (!list || !list.contains(event.target as Node)) return;
  const buttons = Array.from(list.querySelectorAll('button'));
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  const columns = getComputedStyle(list).gridTemplateColumns.split(' ').length;
  const next: Record<string, number> = {ArrowLeft:index-1, ArrowRight:index+1,
   ArrowUp:index-columns, ArrowDown:index+columns, Home:0, End:buttons.length-1};
  if (event.key in next) {
   event.preventDefault(); event.stopPropagation();
   buttons[Math.max(0, Math.min(buttons.length - 1, next[event.key]))]?.focus();
  }
 }
 const label = <>{logo ? <img className="scene-brand" src={logo} alt=""/> : <Icon name="image_arrow_up"/>}
  <span className="scene-identity">{!compact && <small>{brand.name || project.title}</small>}<strong>{scene.name}</strong></span></>;
 if (scenes.length < 2) return <div className="scene-trigger" data-guide="scenes">{label}</div>;
 return <>
  <button ref={trigger} className="scene-trigger" data-guide="scenes"
   aria-label={'Scenes. You are in ' + scene.name + ', ' + number + ' of ' + scenes.length}
   aria-haspopup="dialog" aria-controls={open ? id : undefined} aria-expanded={open}
   onClick={() => onOpenChange(!open)}>{label}<Icon name="expand_more" size={16}/></button>
  {open && <>
   <dialog ref={dialog} id={id} className={'scene-panel ' + (compact ? 'scene-sheet' : 'scene-popover')}
    aria-label="Scenes" aria-modal={compact || undefined} onKeyDown={keyboard}
    onCancel={event => {event.preventDefault(); onOpenChange(false);}}
    onClick={event => {if (event.target === dialog.current) {
     const rect = event.currentTarget.getBoundingClientRect();
     if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onOpenChange(false);
    }}} style={{'--scene-columns': Math.min(3, scenes.length)} as React.CSSProperties}>
    <header><div><small>{title}</small><h2>Scenes <span aria-live="polite">{query ? matches.length + ' of ' : ''}{scenes.length}</span></h2></div>
     {scenes.length > 12 && <label className="scene-filter"><Icon name="search" size={16}/><input type="search" aria-label="Find a scene" placeholder="Find a scene" value={query} onChange={event => setQuery(event.target.value)}/></label>}
     <button className="scene-close" aria-label="Close scenes" onClick={() => onOpenChange(false)}><Icon name="close"/></button>
    </header>
    <ul ref={grid} className="scene-cards">
     {matches.map(({item, number}) => {
      const here = item.id === scene.id;
      const image = tourThumbnailUrl(scenePreview(item), base);
      return <li key={item.id}><button className="scene-card" aria-current={here || undefined}
       aria-label={item.name + ', scene ' + number + ' of ' + scenes.length + (here ? ', you are here' : '')}
       onClick={() => {onOpenChange(false); if (!here) onScene(item.id);}}>
       <span className="scene-picture">{image ? <img src={image} alt="" loading="lazy" decoding="async"/> : <Icon name="image_arrow_up" size={34}/>}</span>
       <span className="scene-number">{number}</span>{here && <span className="scene-current">You are here</span>}
       <span className="scene-scrim"><strong>{item.name}</strong></span>
      </button></li>;
     })}
     {!matches.length && <li className="scene-empty">No scene has that name.</li>}
    </ul>
   </dialog>
  </>}
 </>;
}
