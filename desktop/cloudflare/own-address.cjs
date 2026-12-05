'use strict';
// An own address for a tour: a hostname on a domain that Cloudflare manages in the connected account,
// attached to the tour's Worker (plan CF12; README 2.5 option 2, 5.3, 8, 13).
//
// The calls (Cloudflare's API reference, read 5 December 2026):
//   List Worker Domains    GET    /accounts/{a}/workers/domains?service=&hostname=
//   Attach Worker Domain   PUT    /accounts/{a}/workers/domains   { hostname, service, previews_enabled }
//   Detach Worker Domain   DELETE /accounts/{a}/workers/domains/{domain_id}
// Cloudflare creates the DNS record and a certificate for the hostname when it is attached; the
// certificate stays when the address is detached (README 8, [S31]).
//
// createOwnAddresses({ client, accountId, assertOurs }) -> { list, attach, detach, detachAll, inUse }
//   assertOurs(name, siteId)  the host's check that the Worker carries this tour's two tags
//                             (workers-host.cjs). Called immediately before every write here.
//
// Rules this file keeps (README 8):
//   - Only a hostname the author typed is attached (`attach` is called with the dialog's field
//     only), or one the author attached before and asked to have back ("Put it back online").
//   - Nothing is attached over a hostname Cloudflare lists for any other Worker: Attach is a PUT,
//     and what it does to a hostname that is already attached elsewhere is not documented, so
//     Studio looks first and refuses (K27) without writing.
//   - A domain is detached only when Cloudflare lists it for this tour's Worker, and only after the
//     Worker's marks were proved again.
//   - No zone setting and no DNS record is touched by any other call; no zone is read.

const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

function ownError(code, message, fields = {}) {
  return Object.assign(new Error(message), { publishCode: code, code, ...fields });
}

/**
 * The hostname in what the author typed, or '' when it is not one Studio can attach. Accepts
 * "tour.example.com", "https://tour.example.com" and "https://tour.example.com/" (a pasted link);
 * refuses a path, a port, credentials, an IP address and Cloudflare's own addresses.
 */
function hostnameOf(typed) {
  let text = typeof typed === 'string' ? typed.trim().toLowerCase() : '';
  if (!text || text.length > 300) return '';
  text = text.replace(/^https?:\/\//, '').replace(/\/$/, '').replace(/\.$/, '');
  if (!HOSTNAME.test(text)) return '';
  if (/(^|\.)(workers\.dev|pages\.dev|r2\.dev|cloudflare\.com|cloudflarestorage\.com)$/.test(text)) return '';
  return text;
}

// The domain to name in K26: the hostname without its first label when it has three or more.
function domainOf(hostname) {
  const parts = String(hostname || '').split('.');
  return parts.length > 2 ? parts.slice(1).join('.') : String(hostname || '');
}

const addressOf = (hostname) => `https://${hostname}/`;

// Cloudflare's answer to an attach, as one of Studio's refusals. The exact codes and wording of these
// refusals are not documented and were not seen on a real account (release gate, plan CF14); the
// patterns are deliberately narrow and an answer they do not recognise stays `unexpected`, with
// Cloudflare's own message in Technical details.
function attachRefusal(error, hostname) {
  if (!error || typeof error !== 'object') return null;
  if (error.code === 'sign-in-needed' || error.code === 'no-answer' || error.code === 'rate-limited' || error.code === 'stopped') return null;
  const said = `${error.serviceSays || ''} ${error.message || ''}`;
  if (error.code === 'no-permission' || error.status === 403) {
    return ownError('own-address-not-allowed', 'This token may not attach addresses on that domain.', { status: error.status, technical: error.technical, problemValues: { hostname } });
  }
  if (error.status === 409 || /\b(already|in use|exists|conflict|CNAME|DNS record)\b/i.test(said)) {
    return ownError('own-address-in-use', `${hostname} is already used for something else in Cloudflare.`, { status: error.status, technical: error.technical, problemValues: { hostname } });
  }
  if (error.status === 404 || /\bzone\b/i.test(said)) {
    return ownError('own-address-not-in-account', `${domainOf(hostname)} is not in this Cloudflare account.`, { status: error.status, technical: error.technical, problemValues: { hostname, domain: domainOf(hostname) } });
  }
  return null;
}

function createOwnAddresses({ client, accountId, assertOurs }) {
  if (!client || typeof assertOurs !== 'function') throw new Error('Own addresses need the API client and the ownership check.');
  const route = `/accounts/${accountId}/workers/domains`;
  const query = (params) => Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  // Every domain Cloudflare lists, as { id, hostname, service, zoneName }. Cloudflare's filter is not
  // trusted on its own: the caller filters again by what it asked for.
  async function listed(params = {}) {
    const q = query(params);
    const result = await client.request('GET', q ? `${route}?${q}` : route);
    return (Array.isArray(result) ? result : [])
      .filter((d) => d && typeof d.id === 'string' && typeof d.hostname === 'string' && typeof d.service === 'string')
      .map((d) => ({ id: d.id, hostname: d.hostname.toLowerCase(), service: d.service, zoneName: typeof d.zone_name === 'string' ? d.zone_name : '' }));
  }

  /** The own addresses Cloudflare lists for this Worker, hostnames sorted. A read: no ownership check needed. */
  async function list(name) {
    const found = (await listed({ service: name })).filter((d) => d.service === name);
    return found.sort((x, y) => x.hostname.localeCompare(y.hostname));
  }

  /** Every own address on the account, by Worker name (the management view's one call). */
  async function all() {
    const out = new Map();
    for (const d of await listed()) {
      if (!out.has(d.service)) out.set(d.service, []);
      out.get(d.service).push(d.hostname);
    }
    for (const list of out.values()) list.sort();
    return out;
  }

  /** The Worker another hostname is attached to, or '' when Cloudflare lists it for none. */
  async function inUse(hostname, name) {
    const other = (await listed({ hostname })).find((d) => d.hostname === hostname && d.service !== name);
    return other ? other.service : '';
  }

  /**
   * attach(name, siteId, typed) -> { hostname, address, id, already }
   * Throws own-address-not-valid, own-address-in-use, own-address-not-in-account,
   * own-address-not-allowed, or the client's own errors.
   */
  async function attach(name, siteId, typed, { signal } = {}) {
    const hostname = hostnameOf(typed);
    if (!hostname) throw ownError('own-address-not-valid', 'That is not an address Studio can use.');
    await assertOurs(name, siteId);
    const same = (await listed({ hostname })).filter((d) => d.hostname === hostname);
    if (same.some((d) => d.service !== name)) throw ownError('own-address-in-use', `${hostname} is already used for something else in Cloudflare.`, { problemValues: { hostname } });
    const mine = same.find((d) => d.service === name);
    if (mine) return { hostname, address: addressOf(hostname), id: mine.id, already: true };
    await assertOurs(name, siteId);
    let result;
    try {
      result = await client.request('PUT', route, { body: { hostname, service: name, previews_enabled: false }, signal });
    } catch (error) {
      throw attachRefusal(error, hostname) || error;
    }
    // Cloudflare answered for this hostname and this Worker, or the answer is not believed.
    if (result && typeof result === 'object' && ((result.hostname && String(result.hostname).toLowerCase() !== hostname) || (result.service && result.service !== name))) {
      throw ownError('unexpected', 'Cloudflare answered for a different address.', { technical: 'PUT /accounts/:account/workers/domains answered for another hostname or Worker' });
    }
    return { hostname, address: addressOf(hostname), id: typeof result?.id === 'string' ? result.id : '', already: false };
  }

  /** detach(name, siteId, hostname) -> { hostname, detached } ; detached false when Cloudflare no longer lists it for this Worker. */
  async function detach(name, siteId, hostname, { signal } = {}) {
    const wanted = hostnameOf(hostname);
    if (!wanted) throw ownError('own-address-not-valid', 'That is not an address Studio can use.');
    const found = (await listed({ service: name, hostname: wanted })).filter((d) => d.service === name && d.hostname === wanted);
    if (!found.length) return { hostname: wanted, detached: false };
    for (const d of found) {
      await assertOurs(name, siteId);
      await client.request('DELETE', `${route}/${encodeURIComponent(d.id)}`, { signal });
    }
    return { hostname: wanted, detached: true };
  }

  /** Detaches every own address of this Worker (take down, delete): the hostnames detached. */
  async function detachAll(name, siteId, { signal } = {}) {
    const done = [];
    for (const d of await list(name)) {
      await assertOurs(name, siteId);
      await client.request('DELETE', `${route}/${encodeURIComponent(d.id)}`, { signal });
      done.push(d.hostname);
    }
    return done;
  }

  /**
   * move(from, to, siteId, hostname) -> { hostname, moved: true } (plan CF12 with issue #51's new name)
   * An own address from this tour's old Worker to its new one, both carrying this tour's marks (proved before each
   * write). Attach first; Cloudflare does not document what Attach does to a hostname attached to another Worker,
   * so if it refuses, the old attachment is detached and the new one made, and if that attach fails too the address
   * is attached to the old Worker again before the error is passed on. Never touches a hostname listed for any
   * Worker other than these two.
   */
  async function move(from, to, siteId, typed, { signal } = {}) {
    const hostname = hostnameOf(typed);
    if (!hostname) throw ownError('own-address-not-valid', 'That is not an address Studio can use.');
    await assertOurs(from, siteId);
    await assertOurs(to, siteId);
    const same = (await listed({ hostname })).filter((d) => d.hostname === hostname);
    if (same.some((d) => d.service !== from && d.service !== to)) throw ownError('own-address-in-use', `${hostname} is already used for something else in Cloudflare.`, { problemValues: { hostname } });
    const old = same.filter((d) => d.service === from);
    if (!old.length) {
      if (same.some((d) => d.service === to)) return { hostname, moved: true };
      return { ...(await attach(to, siteId, hostname, { signal })), moved: true };
    }
    await assertOurs(to, siteId);
    try {
      await client.request('PUT', route, { body: { hostname, service: to, previews_enabled: false }, signal });
    } catch (error) {
      const refusal = attachRefusal(error, hostname);
      if (!refusal || refusal.code !== 'own-address-in-use') throw refusal || error;
      // Refused because the old Worker has it: detach there, attach here, and put it back if that fails.
      for (const d of old) {
        await assertOurs(from, siteId);
        await client.request('DELETE', `${route}/${encodeURIComponent(d.id)}`, { signal });
      }
      try {
        await assertOurs(to, siteId);
        await client.request('PUT', route, { body: { hostname, service: to, previews_enabled: false }, signal });
      } catch (again) {
        try {
          await assertOurs(from, siteId);
          await client.request('PUT', route, { body: { hostname, service: from, previews_enabled: false }, signal });
        } catch {}
        throw attachRefusal(again, hostname) || again;
      }
      return { hostname, moved: true };
    }
    // Accepted: whatever Cloudflare still lists for the old Worker under this hostname goes.
    for (const d of (await listed({ hostname })).filter((x) => x.hostname === hostname && x.service === from)) {
      await assertOurs(from, siteId);
      await client.request('DELETE', `${route}/${encodeURIComponent(d.id)}`, { signal });
    }
    return { hostname, moved: true };
  }

  return { list, all, inUse, attach, detach, detachAll, move };
}

/**
 * Whether the own address serves this tour yet (K25): its version file names this siteId. Reads with
 * no credential, through the client's fetchAddress, which only reaches the origins it was given.
 * -> true (ready), false (not yet: no answer, a certificate not issued yet, another site, an error).
 */
async function serves(client, hostname, siteId, { signal } = {}) {
  try {
    const answer = await client.fetchAddress(`${addressOf(hostname)}config/site-publication.json`, { signal, maxBytes: 16 * 1024 * 1024 });
    if (answer.status !== 200) return false;
    const file = JSON.parse(answer.body.toString('utf8'));
    return file?.siteId === siteId;
  } catch {
    return false;
  }
}

module.exports = { createOwnAddresses, hostnameOf, domainOf, addressOf, serves, attachRefusal };
