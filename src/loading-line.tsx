// Work that takes a moment and has no count to show (specs/state-audit.md): a turning ring and a sentence that
// says what is happening, never bare dots or an empty area. The ring turns slowly when the person asks for
// reduced motion. Used by the editor's status bar, Tour history, the Assets tab, the object inspector, the
// visitor viewer and the publishing panel (PublishLoading in src/publish-panel.tsx, at its own size).
import React from 'react';
import './loading-line.css';

/** The ring alone, for a line that already has its own words (the status bar, a count). */
export function LoadingRing({small=false}:{small?:boolean}){
 return <span className={'loading-ring'+(small?' small':'')} aria-hidden="true"/>;
}

/** A ring and a sentence on one line, announced politely. `children` go after the sentence (a Cancel button). */
export function LoadingLine({label,className='',children}:React.PropsWithChildren<{label:string;className?:string}>){
 return <p className={'loading-line '+className} role="status"><LoadingRing/><span>{label}</span>{children}</p>;
}
