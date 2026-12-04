// How the editor shows and logs a GitHub sign-in Studio cannot use (issue #45): one problem per real situation, the
// connect card's words for a refusal, and the editor log's line, with no token (publish-log scrub) and no e-mail address.
import {fill,publishLogLines,publishProblems} from './publish-wording';
import * as panelText from './publish-panel-text';
import {scrub} from './publish-log';
import type {PublishProblem} from './publish-model';
import type {GithubState} from './git-model';

// Issue #45: a sign-in Studio cannot use is its own problem, never a silent "Sign in". `finished` is the result of a
// sign-in that just completed: if Studio still finds no usable sign-in, that is a failed check, with the tool's words.
const signInCodes={'signed-out':'sign-in-needed','missing-scope':'sign-in-permission','other-host':'sign-in-other-host',unreachable:'sign-in-unreachable','check-failed':'sign-in-check-failed','tool-missing':'no-github-support'} as const;
export function signInProblem(account:GithubState|null|undefined,finished?:GithubState|null):PublishProblem|null{
 if(!account||account.authenticated)return null;
 const state=account.state??(account.available===false?'tool-missing':'signed-out');
 if(state==='signed-in')return null;
 if(state==='signed-out'&&!finished?.signInFinished)return null;
 const code=state==='signed-out'?'sign-in-check-failed':signInCodes[state];
 const values:Record<string,string>=state==='missing-scope'?{account:account.login,permission:account.missing||'repo'}:state==='other-host'?{host:account.host||''}:{};
 const technical=[account.technical,state==='signed-out'?finished?.technical:''].filter(Boolean).join('\n');
 return {code,values,...(technical?{technical}:{})};
}
// The connect card's line for a refusal, by its code (issue #45): signed out asks to sign in; anything else says what it is.
export function attachError(r:{code?:string;message?:string;technical?:string;values?:Record<string,string>;unreachable?:boolean}){
 const code=r.code??'';let words=r.message||'Studio could not connect that website.';
 // Issue #48: GitHub could not be reached (offline, a proxy, a timeout): say so, with Try again (Find it), never Sign in.
 if(r.unreachable||code==='sign-in-unreachable'||code==='no-answer'){const t=panelText.problemText('no-answer',{},'github');return Object.assign(Error([t.headline,t.sentence].filter(Boolean).join('. ')),{code:'no-answer',technical:r.technical||r.message||''});}
 if(code==='not-a-tour')words=r.values?.place?panelText.connect.somethingElse(r.values.place):panelText.connect.notFound;
 else if(code==='nothing-published')words=panelText.connect.nothingYet(r.values?.place||'');
 else if(Object.hasOwn(publishProblems,code)&&(code.startsWith('sign-in-')||code==='no-permission'||code==='published-by-earlier'||code==='no-github-support')){const t=panelText.problemText(code as PublishProblem['code'],r.values??{},'github');words=code==='published-by-earlier'||code==='no-permission'?t.sentence:[t.headline,t.sentence].filter(Boolean).join('. ');}
 return Object.assign(Error(words),{code,technical:r.technical??''});
}
export const noEmail=(text:string)=>text.replace(/[^\s@<>()"':]+@[^\s@<>()"':]+\.[A-Za-z]{2,}/g,m=>/^git@/i.test(m)?m:'[e-mail]').replace(/\s*\n\s*/g,' · ');
export const signInLine=(problem:PublishProblem)=>{const words=panelText.problemText(problem.code,problem.values,'github');return scrub(fill(publishLogLines.signIn,{headline:words.headline||words.sentence,technical:noEmail(problem.technical??'')}).trim());};
