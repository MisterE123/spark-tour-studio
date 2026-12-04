// Downloads that survive a slow or unreliable link (issue #26).
//
// A request limiter shares the link among a scene's downloads: at most
// MAX_IN_FLIGHT requests are open at once. A request that fails or stalls
// halves the cap (once per round of requests, never below one); a run of
// successes raises it again one step at a time. A failed or stalled download
// is fetched again after an exponential, jittered pause, and reported only
// when every attempt has failed. A body that stops arriving counts as a
// failure. A cancelled download (its signal aborted) is never retried.

/** The most requests open at once, and the cap a limiter starts from. */
export const MAX_IN_FLIGHT=6;
/** Successes in a row that raise a lowered cap by one. */
export const RAISE_AFTER=6;
/** Attempts before a download is reported as failed. */
export const ATTEMPTS=6;
/** The pause before the second attempt; it doubles each time, up to MAX_RETRY_DELAY_MS. */
export const FIRST_RETRY_DELAY_MS=500;
export const MAX_RETRY_DELAY_MS=8000;
/** A download that receives nothing for this long is dropped and retried. */
export const STALL_MS=30000;

/** A response with an unsuccessful status. The message is `<url>: HTTP <status>`. */
export class HttpError extends Error{
 constructor(url,status){super(`${url}: HTTP ${status}`);this.name='HttpError';this.status=status;}
}
/** A download that received nothing for `stallMs`. */
export class StallError extends Error{
 constructor(url,ms){super(`${url}: no data for ${Math.round(ms/1000)} s`);this.name='StallError';}
}

/**
 * A body that ended short of its Content-Length. Chrome, for one, ends a body
 * normally when an HTTP/2 server resets the stream part-way (as a server's
 * send timeout does), so a cut-off is seen only by counting. Some servers and
 * protocol handlers state a length above the body every time, though: a body
 * that ends at the same byte on the next attempt is taken as the whole body
 * (a cut link does not stop at the same byte twice).
 */
export class TruncatedError extends Error{
 constructor(url,received,length){super(`${url}: the download ended after ${received} of ${length} bytes`);this.name='TruncatedError';this.received=received;this.length=length;}
}

/**
 * Whether trying again may help: a network error or a body cut off, a stall,
 * or HTTP 408, 429 or 5xx. Other HTTP errors (404 and the rest of 4xx), and
 * errors in the content itself, are permanent.
 */
export function isRetryable(error){
 if(!error||typeof error!=='object')return false;
 if(error instanceof HttpError||error.name==='HttpError')return error.status===408||error.status===429||error.status>=500;
 if(error instanceof StallError||error.name==='StallError'||error instanceof TruncatedError||error.name==='TruncatedError')return true;
 // fetch() rejects, and a body read that is cut off throws, a TypeError
 // ("Failed to fetch", "network error", "terminated"); some engines a NetworkError.
 return error instanceof TypeError||error.name==='TypeError'||error.name==='NetworkError';
}

/** The pause before attempt `attempt + 1` (attempt counts from 1): 0.5, 1, 2, 4, 8 s, each ±25 %. */
export function retryDelay(attempt,random=Math.random){
 const nominal=Math.min(MAX_RETRY_DELAY_MS,FIRST_RETRY_DELAY_MS*2**Math.max(0,attempt-1));
 return Math.round(nominal*(0.75+0.5*random()));
}

const aborted=signal=>signal?.reason??new DOMException('This operation was aborted','AbortError');

/** Resolve after `ms`, or reject with the signal's reason when it aborts. */
export function sleep(ms,signal){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(aborted(signal));return;}
  const done=()=>{signal?.removeEventListener('abort',stop);resolve();};
  const timer=setTimeout(done,ms);
  const stop=()=>{clearTimeout(timer);reject(aborted(signal));};
  signal?.addEventListener('abort',stop,{once:true});
 });
}

/**
 * At most `cap` requests open at once, in the order they asked. The cap starts
 * at `max`; `failed` halves it (floor `min`), `succeeded` raises it by one
 * after `raiseAfter` successes in a row. A failure of a request that began
 * before the last decrease does not decrease it again: the requests open when
 * the link failed all tend to fail together, and count as one signal.
 */
export class RequestLimiter{
 constructor({max=MAX_IN_FLIGHT,min=1,raiseAfter=RAISE_AFTER}={}){
  this.max=max;this.min=min;this.raiseAfter=raiseAfter;
  this.cap=max;this.open=0;this.peak=0;this.streak=0;this.round=0;
  this.queue=[];
  this.counts={succeeded:0,failed:0,decreases:0};
 }
 get queued(){return this.queue.length;}
 /** A place now, if one is free and nobody is waiting; otherwise undefined. */
 tryAcquire(){return this.open<this.cap&&!this.queue.length?this.take():undefined;}
 /** Wait for a place. Resolves with a ticket to pass to `succeeded`/`failed` and then `release`. */
 acquire(signal){
  if(signal?.aborted)return Promise.reject(aborted(signal));
  if(this.open<this.cap&&!this.queue.length)return Promise.resolve(this.take());
  return new Promise((resolve,reject)=>{
   const entry={resolve:ticket=>{signal?.removeEventListener('abort',cancel);resolve(ticket);}};
   const cancel=()=>{const at=this.queue.indexOf(entry);if(at>=0)this.queue.splice(at,1);reject(aborted(signal));};
   signal?.addEventListener('abort',cancel,{once:true});
   this.queue.push(entry);
  });
 }
 take(){this.open++;this.peak=Math.max(this.peak,this.open);return {round:this.round,released:false};}
 release(ticket){
  if(ticket.released)return;ticket.released=true;this.open--;this.drain();
 }
 succeeded(){
  this.counts.succeeded++;
  if(this.cap<this.max&&++this.streak>=this.raiseAfter){this.cap++;this.streak=0;this.drain();}
 }
 failed(ticket){
  this.counts.failed++;this.streak=0;
  if(ticket&&ticket.round!==this.round)return;
  const cap=Math.max(this.min,Math.floor(this.cap/2));
  if(cap<this.cap){this.cap=cap;this.counts.decreases++;}
  this.round++;
 }
 drain(){while(this.open<this.cap&&this.queue.length)this.queue.shift().resolve(this.take());}
}

/** The limiter every scene-data download of the streamed-scene loader shares. */
export const sceneRequests=new RequestLimiter();

/**
 * The number of bytes the body must have, or 0 when that cannot be known: a
 * Content-Length counts the encoded bytes, so it is used only when the body is
 * not encoded and the headers are all visible (not a CORS response, whose
 * Content-Encoding is hidden).
 */
function expectedLength(response){
 if(response.type==='cors'||response.type==='opaque')return 0;
 const encoding=response.headers.get('content-encoding');
 if(encoding&&encoding.toLowerCase()!=='identity')return 0;
 const length=Number(response.headers.get('content-length'));
 return Number.isSafeInteger(length)&&length>0?length:0;
}

/**
 * The response's body, each chunk calling `touch`; cancelling it cancels the
 * original, and when `signal` aborts (a stall, or the caller) it fails with
 * the signal's reason, whatever its reader is waiting for. A body that ends
 * short of its known length fails with a TruncatedError, unless it ends at
 * exactly `acceptShort` bytes (where the last attempt ended too): then it
 * ends normally and `onAccepted` is called. Its headers and status are the
 * response's.
 */
function watched(url,response,touch,signal,acceptShort,onAccepted){
 if(!response.body)return response;
 const reader=response.body.getReader(),length=expectedLength(response);
 let stream,received=0;
 const stop=()=>{try{stream.error(signal.reason);}catch{}void reader.cancel(signal.reason).catch(()=>{});};
 const body=new ReadableStream({
  start(controller){stream=controller;signal.addEventListener('abort',stop,{once:true});},
  async pull(controller){
   let chunk;
   try{chunk=await reader.read();}
   catch(error){signal.removeEventListener('abort',stop);throw error;}
   if(signal.aborted)return;
   if(chunk.done){
    signal.removeEventListener('abort',stop);
    if(received<length&&received!==acceptShort)controller.error(new TruncatedError(url,received,length));
    else{if(received<length)onAccepted();controller.close();}
    return;
   }
   received+=chunk.value.byteLength;
   touch();controller.enqueue(chunk.value);
  },
  cancel(reason){signal.removeEventListener('abort',stop);return reader.cancel(reason);},
 },{highWaterMark:0});
 return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
}

/**
 * Fetch `url` and read it with `read(response, signal)`, retrying as above.
 * Resolves with what `read` returns. `read` gets a successful response only;
 * it must stop when `signal` aborts (an abort is how a stall is cut off).
 *
 * @template T
 * @param {string} url
 * @param {(response:Response,signal:AbortSignal)=>Promise<T>} read
 * @param {{signal?:AbortSignal,limiter?:RequestLimiter|null,attempts?:number,stallMs?:number,fetch?:typeof fetch,delay?:(attempt:number)=>number,onRetry?:(error:unknown,attempt:number)=>void}} [options]
 * @returns {Promise<T>}
 */
export async function fetchWithRetry(url,read,{signal,limiter=sceneRequests,attempts=ATTEMPTS,stallMs=STALL_MS,fetch:request,delay=retryDelay,onRetry}={}){
 // The last attempt's short body: its length, and its request, whose failure
 // counts for the limiter only once the next attempt shows it was a cut.
 let short;
 const cut=()=>{if(short){limiter?.failed(short.ticket);short=undefined;}};
 for(let attempt=1;;attempt++){
  signal?.throwIfAborted();
  // A free place is taken at once, so the request starts in this same task.
  const ticket=limiter?limiter.tryAcquire()??await limiter.acquire(signal):undefined;
  const own=new AbortController(),active=signal?AbortSignal.any([signal,own.signal]):own.signal;
  let timer;
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>own.abort(new StallError(url,stallMs)),stallMs);};
  try{
   touch();
   const response=await (request??globalThis.fetch)(url,{signal:active});
   if(!response.ok){void response.body?.cancel().catch(()=>{});throw new HttpError(url,response.status);}
   let accepted=false;
   const result=await read(watched(url,response,touch,active,short?.received,()=>{accepted=true;}),active);
   clearTimeout(timer);signal?.throwIfAborted();
   // Ended where the last attempt did: the length header is wrong, the link is not.
   if(accepted)short=undefined;else cut();
   limiter?.succeeded(ticket);
   return result;
  }catch(caught){
   // A cancelled download ends here, whatever it was doing.
   if(signal?.aborted)throw caught;
   const error=own.signal.aborted?own.signal.reason:caught;
   if(!isRetryable(error)){cut();throw error;}
   cut();
   if(error instanceof TruncatedError&&attempt<attempts)short={received:error.received,ticket};
   else limiter?.failed(ticket);
   if(attempt>=attempts)throw error;
   onRetry?.(error,attempt);
  }finally{
   clearTimeout(timer);
   if(ticket)limiter.release(ticket);
  }
  await sleep(delay(attempt),signal);
 }
}
