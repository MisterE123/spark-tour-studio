const {spawn}=require('node:child_process'),fs=require('node:fs/promises'),path=require('node:path');
const {StringDecoder}=require('node:string_decoder');
const redact=value=>String(value).replace(/\b(?:gh[opusr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,'[redacted]').replace(/(https?:\/\/)[^\s/@]+@/g,'$1[redacted]@');
function githubRepository(value){if(typeof value!=='string')throw Error('Enter a GitHub repository as owner/name.');let name=value.trim();if(/^https:\/\/github\.com\//i.test(name)){const url=new URL(name);if(url.username||url.password||url.search||url.hash)throw Error('Use a repository URL without credentials or query parameters.');name=url.pathname.slice(1).replace(/\/$/,'');}else if(/^git@github\.com:/i.test(name))name=name.slice(name.indexOf(':')+1);name=name.replace(/\.git$/,'');if(!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(name)||name.split('/').some(p=>p==='.'||p==='..'))throw Error('Enter a GitHub repository as owner/name.');return name;}
function runGh(executable,args,{input,allowFailure=false,timeout=30000,onText,signal,prefix=[]}={}){prefix=prefix||[];return new Promise((resolve,reject)=>{
 const env={...process.env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GH_NO_EXTENSION_UPDATE_NOTIFIER:'1',NO_COLOR:'1',CLICOLOR:'0'};
 // Use the signed-in desktop account, not an inherited automation token or host.
 for(const key of ['GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GH_HOST','GH_REPO','GH_DEBUG'])delete env[key];
 const child=spawn(executable,[...prefix,...args],{windowsHide:true,shell:false,env,stdio:['pipe','pipe','pipe']});const outDecoder=new StringDecoder('utf8'),errDecoder=new StringDecoder('utf8');let output='',error='',bytes=0,expired=false;
 const abort=()=>child.kill(),timer=setTimeout(()=>{expired=true;child.kill();},timeout);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 const collect=(decoder,which)=>chunk=>{bytes+=chunk.length;if(bytes>2097152){expired=true;child.kill();return;}const text=decoder.write(chunk);if(which==='out')output+=text;else error+=text;onText?.(redact(text));};
 child.stdout.on('data',collect(outDecoder,'out'));child.stderr.on('data',collect(errDecoder,'err'));child.stdin.on('error',()=>{});child.stdin.end(input);
 const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};child.once('error',cause=>{cleanup();reject(cause);});child.once('close',code=>{cleanup();output+=outDecoder.end();error+=errDecoder.end();if(signal?.aborted)return reject(Object.assign(Error(signal.reason?.name==='TimeoutError'?'GitHub did not respond in time. Try again.':'GitHub sign-in cancelled.'),{code:signal.reason?.name==='TimeoutError'?'ETIMEDOUT':'ABORT_ERR'}));if(expired)return reject(Object.assign(Error('GitHub did not respond in time. Try again.'),{code:'ETIMEDOUT'}));if(code!==0&&!allowFailure){const cause=Error(redact(error||output||'GitHub operation failed.').trim().slice(-3000));cause.exitCode=code;cause.status=Number((error+output).match(/HTTP (\d{3})/)?.[1]||0);return reject(cause);}resolve({code,output,error});});
});}
async function findGh(executable){try{await fs.access(executable);const result=await runGh(executable,['--version']);return {executable,version:result.output.split('\n')[0].trim()};}catch{return null;}}
// Is Studio signed in to GitHub, and can it use that sign-in? (issue #45) One answer per real situation, so a
// failed check is never shown as "signed out". Decided by GitHub's own answer to `gh api user` with the bundled
// tool, the same copy that ran the sign-in; `gh auth status` is read only to explain a "no". Never reads or
// keeps the token: `gh auth status` masks it, and every text kept is redacted and has no e-mail addresses.
const NEEDED_SCOPES=['repo'];
const plain=value=>redact(String(value||'')).replace(/[^\s@<>()"']+@[^\s@<>()"']+\.[A-Za-z]{2,}/g,'[e-mail]').replace(/\r/g,'').trim();
// The response of `gh api --include`: status line, headers, blank line, body. Without --include (an older fake or
// tool) the whole text is the body.
function parseIncluded(text){
 const value=String(text||'');
 if(!/^HTTP\/[\d.]+ \d{3}/.test(value))return {status:0,headers:{},body:value};
 const split=value.search(/\r?\n\r?\n/),head=split<0?value:value.slice(0,split),body=split<0?'':value.slice(split).replace(/^\r?\n\r?\n/,'');
 const lines=head.split(/\r?\n/),headers={};
 for(const line of lines.slice(1)){const at=line.indexOf(':');if(at>0)headers[line.slice(0,at).trim().toLowerCase()]=line.slice(at+1).trim();}
 return {status:Number(lines[0].split(' ')[1])||0,headers,body};
}
// `gh auth status` as people see it, old and new shapes:
//  2.40 and later: "github.com\n  ✓ Logged in to github.com account octocat (keyring)\n  - Active account: true"
//                  "  X Failed to log in to github.com account octocat (keyring)\n  - The token in keyring is invalid."
//  before 2.40:    "github.com\n  ✓ Logged in to github.com as octocat (C:\\...\\hosts.yml)"
//                  "  X github.com: authentication failed"
function parseAuthStatus(text){
 const accounts=[];let host='';
 for(const raw of String(text||'').split(/\r?\n/)){
  const line=raw.trim();if(!line)continue;
  let m;
  if(/^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(line)){host=line.toLowerCase();continue;}
  if((m=line.match(/Logged in to (\S+) (?:account|as) (\S+?)(?: \(([^)]*)\))?$/))){accounts.push({host:m[1].toLowerCase(),login:m[2],ok:true,active:true,store:m[3]||''});continue;}
  if((m=line.match(/Failed to log in to (\S+) (?:account|as) (\S+?)(?: \(([^)]*)\))?$/))){accounts.push({host:m[1].toLowerCase(),login:m[2],ok:false,active:true,store:m[3]||''});continue;}
  if((m=line.match(/^(?:X\s+)?(\S+): authentication failed/i))){accounts.push({host:m[1].toLowerCase(),login:'',ok:false,active:true,store:''});continue;}
  if((m=line.match(/Active account: (true|false)/i))&&accounts.length){accounts[accounts.length-1].active=m[1].toLowerCase()==='true';continue;}
 }
 // A host line followed by nothing it could parse still names the host.
 if(!accounts.length&&host)accounts.push({host,login:'',ok:false,active:true,store:''});
 return accounts;
}
const SIGNED_OUT=/HTTP 401|Bad credentials|gh auth login|not logged in|no oauth token|GH_TOKEN environment variable|authentication required|requires authentication|token .* (?:is )?(?:invalid|expired|no longer valid)/i;
// Issue #48: what the tool prints when it cannot reach GitHub, as seen on Windows too. Offline, gh prints only
// "error connecting to api.github.com / check your internet connection…"; a refused proxy, a reset, a certificate the
// proxy swaps or a timeout print Go's network errors (connectex, wsarecv, x509, Client.Timeout, deadline exceeded).
const UNREACHABLE=/error connecting to|check your internet connection|could not resolve|no such host|dial tcp|proxyconnect|connectex|wsarecv|wsasend|actively refused|forcibly closed|did not properly respond|connection (?:refused|reset|timed out|was refused)|network is unreachable|host is unreachable|i\/o timeout|tls handshake|x509:|certificate (?:signed by unknown|is not valid|has expired)|Client\.Timeout|deadline exceeded|timeout awaiting|unexpected EOF|did not respond in time|unable to access|Failed to connect|Could not resolve host|Proxy CONNECT aborted|Received HTTP code 40[37] from proxy|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|HTTP 50[234]/i;
const unreachable=text=>UNREACHABLE.test(String(text||''));
async function signInState(gh,{run=runGh,signal,env=process.env}={}){
 if(!gh)return {available:false,authenticated:false,login:'',state:'tool-missing',technical:'The GitHub sign-in tool (gh.exe) was not found.'};
 const base={available:true,authenticated:false,login:'',version:gh.version,executable:gh.executable};
 const answer=(state,extra={})=>{const technical=plain(extra.technical||'');return {...base,...extra,state,...(technical?{technical,error:technical}:{})};};
 let result,failure;
 try{result=await run(gh.executable,['api','--hostname','github.com','--include','-H','Accept: application/vnd.github+json','-H','X-GitHub-Api-Version: 2026-03-10','user'],{signal,allowFailure:true,timeout:20000,prefix:gh.prefix});}
 catch(error){failure=error;}
 if(failure){
  if(failure.code==='ENOENT'||failure.code==='EACCES'||failure.code==='EPERM'||failure.code==='UNKNOWN')return {...answer('tool-missing',{technical:'The GitHub sign-in tool could not start: '+failure.message}),available:false};
  if(failure.code==='ABORT_ERR')throw failure;
  return answer(UNREACHABLE.test(String(failure.message))||failure.code==='ETIMEDOUT'?'unreachable':'check-failed',{technical:failure.message});
 }
 const response=parseIncluded(result.output),said=(result.error||'')+'\n'+(response.status&&response.status!==200?response.body:'');
 let user=null;if(result.code===0)try{user=JSON.parse(response.body);}catch{}
 if(result.code===0&&typeof user?.login==='string'&&user.login){
  // Classic OAuth tokens list their scopes; fine-grained tokens and GitHub Apps do not, and are judged by GitHub later.
  const scopes=response.headers['x-oauth-scopes'];
  if(typeof scopes==='string'){
   const have=scopes.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean),missing=NEEDED_SCOPES.filter(s=>!have.includes(s));
   if(missing.length)return answer('missing-scope',{login:user.login,missing:missing.join(', '),technical:'Signed in as '+user.login+'; the sign-in allows: '+(have.join(', ')||'nothing')+'. Studio needs: '+NEEDED_SCOPES.join(', ')+'.'});
  }
  return {...base,authenticated:true,login:user.login,state:'signed-in'};
 }
 const status=response.status||Number(said.match(/HTTP (\d{3})/)?.[1]||0);
 const own=plain(said.trim()||result.output||('gh exited with code '+result.code)).slice(-1500);
 if(UNREACHABLE.test(said))return answer('unreachable',{technical:own});
 if(status===401||SIGNED_OUT.test(said)||result.code===4){
  // Why not: read `gh auth status` (all hosts) to tell "signed in elsewhere" and "token no longer valid" apart.
  let accounts=[],statusText='';
  try{const check=await run(gh.executable,['auth','status'],{signal,allowFailure:true,timeout:15000,prefix:gh.prefix});statusText=plain((check.output||'')+'\n'+(check.error||''));accounts=parseAuthStatus(statusText);}catch(error){if(error.code==='ABORT_ERR')throw error;}
  const tokenVars=['GH_TOKEN','GITHUB_TOKEN','GH_HOST','GH_ENTERPRISE_TOKEN'].filter(key=>env[key]);
  const notes=[own,statusText?'gh auth status:\n'+statusText.split('\n').slice(0,12).join('\n'):'',tokenVars.length?'Set on this computer and not used by Studio: '+tokenVars.join(', ')+'.':''].filter(Boolean).join('\n');
  const here=accounts.filter(a=>a.host==='github.com'),elsewhere=accounts.filter(a=>a.host!=='github.com'&&a.ok);
  if(!here.some(a=>a.ok)&&elsewhere.length)return answer('other-host',{host:elsewhere[0].host,login:elsewhere[0].login,technical:notes});
  return answer('signed-out',{technical:notes});
 }
 return answer('check-failed',{technical:own});
}
// The refusal for a sign-in Studio cannot use, with its problem code, the values its words need and the tool's own
// message as Technical details. `signedIn` is what every GitHub task asks before it starts.
const SIGN_IN_CODES={'signed-out':'sign-in-needed','missing-scope':'sign-in-permission','other-host':'sign-in-other-host',unreachable:'sign-in-unreachable','check-failed':'sign-in-check-failed','tool-missing':'no-github-support'};
const SIGN_IN_WORDS={'signed-out':'Sign in to GitHub first.','missing-scope':'The GitHub sign-in does not allow Studio to change repositories. Sign in again.','other-host':'Signed in to another GitHub server, not github.com. Sign in to github.com.',unreachable:'Studio could not reach GitHub to check the sign-in.','check-failed':'Studio could not check the GitHub sign-in.','tool-missing':'This copy of Studio cannot sign in to GitHub.'};
function signInRefusal(auth={}){
 const state=SIGN_IN_CODES[auth.state]?auth.state:auth.available===false?'tool-missing':'signed-out';
 const values=state==='missing-scope'?{account:auth.login||'',permission:auth.missing||NEEDED_SCOPES.join(', ')}:state==='other-host'?{host:auth.host||''}:{};
 return Object.assign(Error(SIGN_IN_WORDS[state]),{publishCode:SIGN_IN_CODES[state],signIn:state,values,...(auth.technical?{technical:auth.technical}:{})});
}
async function signedIn(client,{signal}={}){if(!client)throw signInRefusal({available:false});const auth=await client.authState({signal});if(auth.authenticated===true)return auth;throw signInRefusal(auth);}
function pagesRefusal(error){
 const message=redact(String(error.message||error).trim());
 const status=error.status||0;
 const text=message.toLowerCase();
 const privatePlan=status!==404&&/page/.test(text)&&(/private/.test(text)||/plan|upgrade|github pro|not (?:be )?enabled|cannot enable|does not (?:offer|support)|must be public/.test(text));
 if(privatePlan)return Object.assign(Error(message),{publishCode:'web-page-refused',githubMessage:message,status});
 if(/already publishes pages from a different source|different source/.test(text))return Object.assign(Error(message),{publishCode:'file-in-the-way',status});
 return Object.assign(Error(message),{publishCode:'service-says',githubMessage:message,status});
}
function client(gh,{run=runGh}={}){
 if(!gh)throw Error('GitHub support is missing from this build.');
 const api=async(endpoint,{method='GET',body,signal}={})=>{const args=['api','--hostname','github.com','--method',method,'-H','Accept: application/vnd.github+json','-H','X-GitHub-Api-Version: 2026-03-10',endpoint];if(body!==undefined)args.push('--input','-');const result=await run(gh.executable,args,{input:body===undefined?undefined:JSON.stringify(body),signal,prefix:gh.prefix});return result.output.trim()?JSON.parse(result.output):null;};
 const authState=({signal}={})=>signInState(gh,{run,signal});
 const repository=async(value,{signal}={})=>{const name=githubRepository(value),info=await api('repos/'+name,{signal});return {name:info.full_name,url:info.html_url,cloneUrl:info.clone_url,private:info.private,canPush:info.permissions?.push===true,canManagePages:info.permissions?.admin===true||info.permissions?.maintain===true,defaultBranch:info.default_branch};};
 const pages=async value=>{try{return await api('repos/'+githubRepository(value)+'/pages');}catch(error){if(error.status===404)return null;throw error;}};
 return {api,authState,repository,pages,
  createRepository:async({owner,name,visibility})=>{const auth=await authState();if(!auth.authenticated)throw signInRefusal(auth);const full=githubRepository(owner+'/'+name);if(!['public','private'].includes(visibility))throw Error('Choose public or private visibility.');const endpoint=owner.toLowerCase()===auth.login.toLowerCase()?'user/repos':'orgs/'+full.split('/')[0]+'/repos';const info=await api(endpoint,{method:'POST',body:{name:full.split('/')[1],private:visibility==='private',auto_init:false,description:'A Gaussian splat virtual tour',has_issues:false,has_wiki:false}});return repository(info.full_name);},
  enablePages:async(value,branch,{signal}={})=>{const name=githubRepository(value);let existing;try{existing=await pages(name);}catch(error){throw pagesRefusal(error);}if(existing&&(existing.build_type==='workflow'||existing.source?.branch!==branch||existing.source?.path!=='/'))throw pagesRefusal(Error('This repository already publishes Pages from a different source. Choose another repository or change its Pages source in GitHub settings.'));try{if(!existing)await api('repos/'+name+'/pages',{method:'POST',body:{build_type:'legacy',source:{branch,path:'/'}},signal});}catch(error){throw pagesRefusal(error);}return await pages(name);},
  disablePages:async(value,{signal}={})=>{const name=githubRepository(value);try{await api('repos/'+name+'/pages',{method:'DELETE',signal});}catch(error){if(error.status!==404)throw pagesRefusal(error);}return {enabled:false};},
  setVisibility:async(value,visibility,{signal}={})=>{const name=githubRepository(value);if(!['public','private'].includes(visibility))throw Error('Choose public or private visibility.');await api('repos/'+name,{method:'PATCH',body:{private:visibility==='private'},signal});return repository(name,{signal});},
  publicationStatus:async value=>{const name=githubRepository(value),site=await pages(name);if(!site)return {status:'not-enabled',url:''};let build;try{build=await api('repos/'+name+'/pages/builds/latest');}catch(error){if(error.status!==404)throw error;}return {status:build?.status||site.status||'queued',url:site.html_url,commit:build?.commit,error:redact(build?.error?.message||'')};},
 };
}
function login(gh,{onDevice=()=>{},openExternal=()=>{},run=runGh}={}){
 if(!gh)throw Error('GitHub support is missing from this build.');const controller=new AbortController();let transcript='',sent=false;
 const promise=run(gh.executable,['auth','login','--hostname','github.com','--git-protocol','https','--web'],{timeout:900000,signal:controller.signal,prefix:gh.prefix,onText:text=>{transcript=(transcript+text).slice(-12000);const code=transcript.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)?.[0];if(code&&!sent){sent=true;const url='https://github.com/login/device';onDevice({code,url});Promise.resolve(openExternal(url)).catch(()=>{});}}}).then(async()=>{const state=await client(gh,{run}).authState();
  // The sign-in finished but Studio cannot use it: keep what the tool said (no code, no token) for Technical details.
  if(state.authenticated)return state;const said=plain(transcript.replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g,'[code]')).split('\n').filter(Boolean).slice(-6).join('\n');
  return {...state,signInFinished:true,technical:[state.technical,said?'Sign-in said:\n'+said:''].filter(Boolean).join('\n')};});
 return {promise,cancel:()=>controller.abort()};
}
// Per-command credential helper: never change a user's global Git configuration.
function credentialArgs(gh){const executable=gh.executable.replaceAll('\\','/').replaceAll("'","'\\''");return ['-c','credential.https://github.com.helper=','-c',"credential.https://github.com.helper=!'"+executable+"' auth git-credential"];}
module.exports={runGh,findGh,client,login,githubRepository,credentialArgs,redact,pagesRefusal,signInState,parseAuthStatus,parseIncluded,signInRefusal,signedIn,NEEDED_SCOPES,unreachable};
