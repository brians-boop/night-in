// Our night in: a tiny home server for the media shelf app.
// No packages to install. Needs Node 18 or newer (the Docker setup uses Node 22).
'use strict';
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8787;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const IMG = path.join(DATA, 'images');
const DB = path.join(DATA, 'items.json');
const PUB = path.join(__dirname, 'public');
const env = k => (process.env[k] || '').trim();
const KEYS = {
  igdbId: env('IGDB_CLIENT_ID'),
  igdbSecret: env('IGDB_CLIENT_SECRET'),
  discogs: env('DISCOGS_TOKEN'),
  bgg: env('BGG_TOKEN'),
  steamKey: env('STEAM_API_KEY'),
  steamId: env('STEAM_ID'),
};
const UA = 'OurNightIn/1.0 (home media shelf)';
const IMAGE_HOSTS = ['images.igdb.com', 'i.discogs.com', 'cf.geekdo-images.com', 'shared.steamstatic.com', 'cdn.cloudflare.steamstatic.com', 'cdn.akamai.steamstatic.com', 'steamcdn-a.akamaihd.net'];

fs.mkdirSync(IMG, { recursive: true });

// ---------- storage ----------
let items = {};
try {
  items = JSON.parse(fs.readFileSync(DB, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') {
    console.error('Could not read items.json. Fix or restore it before starting:', e.message);
    process.exit(1);
  }
}
let queue = Promise.resolve();
let lastBackup = '';
function persist() {
  queue = queue.then(async () => {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== lastBackup && fs.existsSync(DB)) {
      await fsp.copyFile(DB, DB + '.bak').catch(() => {});
      lastBackup = day;
    }
    const tmp = DB + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(items, null, 1));
    await fsp.rename(tmp, DB);
  }).catch(e => console.error('Save failed:', e.message));
  return queue;
}
const newId = () => crypto.randomBytes(9).toString('base64url');
const validId = s => /^[A-Za-z0-9_-]{1,40}$/.test(s);
const validImg = s => /^[A-Za-z0-9_-]{1,40}\.(jpg|png|webp|gif)$/.test(s);

async function removeImage(name) {
  if (name && validImg(name)) await fsp.unlink(path.join(IMG, name)).catch(() => {});
}

// Remove uploaded photos that never got attached to an item (form cancelled), once they are a day old.
async function sweepImages() {
  const used = new Set(Object.values(items).map(i => i.img).filter(Boolean));
  for (const f of await fsp.readdir(IMG).catch(() => [])) {
    if (used.has(f)) continue;
    const st = await fsp.stat(path.join(IMG, f)).catch(() => null);
    if (st && Date.now() - st.mtimeMs > 86400000) await removeImage(f);
  }
}

const CATS = ['games', 'vinyl', 'board'];
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const strList = (v, n, max) => (Array.isArray(v) ? [...new Set(v.map(x => str(x, n)).filter(Boolean))].slice(0, max) : []);
function clean(body, prev) {
  const tags = {};
  if (body.tags && typeof body.tags === 'object') {
    for (const [k, v] of Object.entries(body.tags)) if (/^[a-z]{1,20}$/.test(k)) { const l = strList(v, 40, 20); if (l.length) tags[k] = l; }
  }
  return {
    cat: CATS.includes(body.cat) ? body.cat : 'games',
    title: str(body.title, 200),
    sub: str(body.sub, 200),
    notes: str(body.notes, 4000),
    year: Number.isInteger(body.year) && body.year > 1800 && body.year < 2200 ? body.year : null,
    tags,
    custom: strList(body.custom, 40, 30),
    img: validImg(body.img || '') ? body.img : null,
    fav: !!body.fav,
    played: /^\d{4}-\d{2}-\d{2}$/.test(body.played || '') ? body.played : null,
    coverAuto: !!body.coverAuto && validImg(body.img || ''),
    coverMissed: !!body.coverMissed && !validImg(body.img || ''),
    steamAppId: Number.isInteger(body.steamAppId) && body.steamAppId > 0 ? body.steamAppId : (prev?.steamAppId || null),
    dupOk: body.dupOk === undefined ? !!prev?.dupOk : !!body.dupOk,
    archived: body.archived === undefined ? !!prev?.archived : !!body.archived,
    created: prev?.created || Date.now(),
    updated: Date.now(),
  };
}

// ---------- images ----------
function extFor(type) {
  return { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[(type || '').split(';')[0].trim()] || null;
}
async function saveImage(buf, type) {
  const ext = extFor(type);
  if (!ext) throw httpErr(415, 'That file type is not a supported image (use JPEG, PNG, WebP or GIF).');
  const name = newId() + '.' + ext;
  await fsp.writeFile(path.join(IMG, name), buf);
  return name;
}
async function fetchImage(url) {
  let u;
  try { u = new URL(url); } catch { throw httpErr(400, 'Not a valid image link.'); }
  if (u.protocol !== 'https:' || !IMAGE_HOSTS.includes(u.hostname)) throw httpErr(400, 'Covers can only be fetched from the lookup sources.');
  const r = await fetch(u, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw httpErr(502, 'The cover image could not be downloaded (' + r.status + ').');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 15e6) throw httpErr(413, 'That cover image is too large.');
  return saveImage(buf, r.headers.get('content-type'));
}

// ---------- lookups ----------
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const dec = s => String(s || '').replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|#039);/gi, (m, e) => {
  const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  if (map[e.toLowerCase()]) return map[e.toLowerCase()];
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return Number.isFinite(n) ? String.fromCodePoint(n) : m;
});
const add = (tags, k, v) => { (tags[k] = tags[k] || []).includes(v) || tags[k].push(v); };

// Video games: IGDB (needs a free Twitch developer app)
let twitch = { token: '', exp: 0 };
async function igdbToken() {
  if (twitch.token && Date.now() < twitch.exp - 60000) return twitch.token;
  const q = new URLSearchParams({ client_id: KEYS.igdbId, client_secret: KEYS.igdbSecret, grant_type: 'client_credentials' });
  const r = await fetch('https://id.twitch.tv/oauth2/token?' + q, { method: 'POST' });
  if (!r.ok) throw httpErr(502, 'IGDB sign-in failed. Check IGDB_CLIENT_ID and IGDB_CLIENT_SECRET.');
  const j = await r.json();
  twitch = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return twitch.token;
}
async function lookupGames(q) {
  const token = await igdbToken();
  const body = `search "${q.replace(/["\\]/g, ' ')}"; fields name,cover.image_id,first_release_date,platforms.name,game_modes.name,multiplayer_modes.offlinecoop,multiplayer_modes.onlinecoop,multiplayer_modes.splitscreen,involved_companies.developer,involved_companies.company.name; limit 12;`;
  const r = await fetch('https://api.igdb.com/v4/games', {
    method: 'POST',
    headers: { 'Client-ID': KEYS.igdbId, Authorization: 'Bearer ' + token, Accept: 'application/json' },
    body,
  });
  if (r.status === 401) { twitch.token = ''; throw httpErr(502, 'IGDB rejected the sign-in. Try again in a moment.'); }
  if (!r.ok) throw httpErr(502, 'IGDB search failed (' + r.status + ').');
  const list = await r.json();
  return list.map(g => {
    const tags = {};
    const modes = (g.game_modes || []).map(m => m.name);
    const mm = g.multiplayer_modes || [];
    const coop = modes.includes('Co-operative') || mm.some(m => m.offlinecoop || m.onlinecoop);
    if (coop) add(tags, 'mode', 'Co-op');
    if (modes.includes('Multiplayer') && !coop) add(tags, 'mode', 'Versus');
    if (modes.includes('Split screen') || mm.some(m => m.splitscreen || m.offlinecoop)) add(tags, 'where', 'Couch');
    if (mm.some(m => m.onlinecoop) || modes.some(m => /Massively/.test(m))) add(tags, 'where', 'Online');
    for (const p of (g.platforms || []).map(p => p.name)) {
      if (/Nintendo Switch/.test(p)) add(tags, 'platform', 'Switch');
      else if (/^PlayStation [45]|PlayStation 5|PlayStation 4/.test(p)) add(tags, 'platform', 'PlayStation');
      else if (/PC \(Microsoft Windows\)|Mac|Linux/.test(p)) add(tags, 'platform', 'PC');
    }
    const dev = (g.involved_companies || []).find(c => c.developer)?.company?.name || '';
    const year = g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : null;
    return {
      title: g.name, sub: dev, year, tags,
      cover: g.cover?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg` : '',
      thumb: g.cover?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_small/${g.cover.image_id}.jpg` : '',
      detail: (g.platforms || []).map(p => p.name).slice(0, 3).join(', '),
    };
  });
}

// Vinyl: Discogs (needs a free personal access token)
const DISCOGS_GENRE = { 'Jazz': 'Jazz', 'Funk / Soul': 'Soul & R&B', 'Blues': 'Soul & R&B', 'Rock': 'Rock', 'Pop': 'Pop', 'Hip Hop': 'Hip-hop', 'Electronic': 'Electronic', 'Classical': 'Classical', 'Folk, World, & Country': 'Country' };
function era(y) {
  if (!y) return null;
  return y < 1970 ? 'Pre-70s' : y < 1980 ? '70s' : y < 1990 ? '80s' : y < 2000 ? '90s' : y < 2010 ? '2000s' : '2010s+';
}
async function discogsSearch(params) {
  const q = new URLSearchParams({ per_page: '12', ...params });
  const r = await fetch('https://api.discogs.com/database/search?' + q, {
    headers: { 'User-Agent': UA, Authorization: 'Discogs token=' + KEYS.discogs },
  });
  if (r.status === 401) throw httpErr(502, 'Discogs rejected the token. Check DISCOGS_TOKEN.');
  if (!r.ok) throw httpErr(502, 'Discogs search failed (' + r.status + ').');
  return (await r.json()).results || [];
}
async function lookupVinyl(q) {
  let res = await discogsSearch({ q, type: 'master' });
  if (!res.length) res = await discogsSearch({ q, type: 'release', format: 'Vinyl' });
  return res.map(x => {
    const [artist, ...rest] = String(x.title || '').split(' - ');
    const title = rest.length ? rest.join(' - ') : artist;
    const year = Number(x.year) || null;
    const tags = {};
    for (const g of x.genre || []) if (DISCOGS_GENRE[g]) add(tags, 'genre', DISCOGS_GENRE[g]);
    if ((x.style || []).some(s => /^Indie/.test(s))) add(tags, 'genre', 'Indie');
    if (!tags.genre && (x.genre || []).length) add(tags, 'genre', 'Other');
    if (era(year)) add(tags, 'era', era(year));
    const cover = /spacer\.gif/.test(x.cover_image || '') ? '' : (x.cover_image || '');
    return {
      title, sub: rest.length ? artist.replace(/\s\(\d+\)$/, '') : '', year, tags, cover,
      thumb: x.thumb || cover,
      detail: [year, (x.style || []).slice(0, 2).join(', ')].filter(Boolean).join(' · '),
    };
  });
}

// Board games: BoardGameGeek XML API (needs a free application token)
const attr = (s, a) => { const m = s.match(new RegExp('\\b' + a + '="([^"]*)"')); return m ? dec(m[1]) : ''; };
const tagVal = (s, t) => { const m = s.match(new RegExp('<' + t + '\\b[^>]*\\bvalue="([^"]*)"')); return m ? dec(m[1]) : ''; };
async function bgg(pathname) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://boardgamegeek.com/xmlapi2/' + pathname, {
      headers: { 'User-Agent': UA, Authorization: 'Bearer ' + KEYS.bgg },
    });
    if (r.status === 202 || r.status === 429) { await new Promise(res => setTimeout(res, 1500 * (i + 1))); continue; }
    if (r.status === 401 || r.status === 403) throw httpErr(502, 'BoardGameGeek rejected the token. Check BGG_TOKEN.');
    if (!r.ok) throw httpErr(502, 'BoardGameGeek search failed (' + r.status + ').');
    return r.text();
  }
  throw httpErr(503, 'BoardGameGeek is busy. Try again in a few seconds.');
}
async function lookupBoard(q) {
  const xml = await bgg('search?type=boardgame&query=' + encodeURIComponent(q));
  const found = [...xml.matchAll(/<item\b[^>]*\bid="(\d+)"[^>]*>([\s\S]*?)<\/item>/g)].map(m => ({ id: m[1], name: tagVal(m[2], 'name') }));
  if (!found.length) return [];
  const ql = q.toLowerCase();
  found.sort((a, b) => (b.name.toLowerCase() === ql) - (a.name.toLowerCase() === ql));
  const ids = [...new Set(found.map(f => f.id))].slice(0, 20);
  const things = await bgg('thing?stats=1&id=' + ids.join(','));
  const out = [];
  for (const m of things.matchAll(/<item\b([^>]*)>([\s\S]*?)<\/item>/g)) {
    const s = m[2];
    const nameM = s.match(/<name\b[^>]*type="primary"[^>]*value="([^"]*)"/);
    const title = nameM ? dec(nameM[1]) : '';
    if (!title) continue;
    const img = (s.match(/<image>\s*([^<]+?)\s*<\/image>/) || [])[1] || '';
    const thumb = (s.match(/<thumbnail>\s*([^<]+?)\s*<\/thumbnail>/) || [])[1] || img;
    const min = Number(tagVal(s, 'minplayers')) || 0;
    const max = Number(tagVal(s, 'maxplayers')) || 0;
    const time = Number(tagVal(s, 'playingtime')) || 0;
    const weight = Number(tagVal(s, 'averageweight')) || 0;
    const ratings = Number(tagVal(s, 'usersrated')) || 0;
    const year = Number(tagVal(s, 'yearpublished')) || null;
    const links = [...s.matchAll(/<link\b([^>]*)\/>/g)].map(l => ({ type: attr(l[1], 'type'), value: attr(l[1], 'value') }));
    const mech = links.filter(l => l.type === 'boardgamemechanic').map(l => l.value);
    const publisher = links.find(l => l.type === 'boardgamepublisher')?.value || '';
    const tags = {};
    if (mech.includes('Cooperative Game')) add(tags, 'mode', 'Co-op');
    else if (mech.some(x => /Team-Based/.test(x))) add(tags, 'mode', 'Team');
    else if (max >= 2) add(tags, 'mode', 'Versus');
    const best = (s.match(/<result\b[^>]*name="bestwith"[^>]*value="([^"]*)"/) || [])[1] || '';
    const nums = (dec(best).match(/\d+/g) || []).map(Number);
    const bestHas2 = nums.length === 1 ? nums[0] === 2 : nums.length >= 2 ? nums[0] <= 2 && 2 <= nums[1] : false;
    if (min > 2) add(tags, 'players', 'Better with more');
    else if (bestHas2 || max === 2) add(tags, 'players', 'Great at 2');
    else if (nums.length && min <= 2) add(tags, 'players', 'Better with more');
    if (time) add(tags, 'len', time < 30 ? 'Under 30 min' : time <= 60 ? '30–60 min' : '60+ min');
    if (weight) add(tags, 'weight', weight < 2.2 ? 'Light' : weight < 3.2 ? 'Medium' : 'Heavy');
    const fix = u => (u.startsWith('//') ? 'https:' + u : u);
    out.push({
      title, sub: publisher, year, tags, cover: fix(dec(img)), thumb: fix(dec(thumb)), ratings,
      detail: [year, min && max ? (min === max ? min : min + '–' + max) + ' players' : '', time ? time + ' min' : ''].filter(Boolean).join(' · '),
    });
  }
  out.sort((a, b) => (b.title.toLowerCase() === ql) - (a.title.toLowerCase() === ql) || b.ratings - a.ratings);
  return out.slice(0, 12).map(({ ratings, ...r }) => r);
}

// ---------- bulk: import a list, then find covers ----------
const normTitle = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
async function importItems(list) {
  if (!Array.isArray(list)) throw httpErr(400, 'That file has no list of items in it.');
  if (list.length > 5000) throw httpErr(413, 'That list is too long to import at once.');
  const have = new Set(Object.values(items).map(i => i.cat + ':' + looseTitle(i.title)));
  let added = 0, skipped = 0;
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') { skipped++; continue; }
    const it = clean({ ...raw, img: null, fav: false, played: null });
    const key = it.cat + ':' + looseTitle(it.title);
    if (!it.title || have.has(key)) { skipped++; continue; }
    have.add(key);
    items[newId()] = it;
    added++;
  }
  if (added) await persist();
  return { added, skipped };
}

const coverJob = { running: false, total: 0, done: 0, found: 0, missed: 0, error: '', finished: 0 };
// Pick the result whose title best matches; only accept a close match so wrong covers are rare.
function bestMatch(title, results) {
  const want = normTitle(title);
  const withCover = results.filter(r => r.cover);
  const exact = withCover.find(r => normTitle(r.title) === want);
  if (exact) return exact;
  const close = withCover.find(r => { const n = normTitle(r.title); return n.length > 3 && (n.startsWith(want) || want.startsWith(n)); });
  return close || null;
}
async function fillCovers(retryMissed) {
  if (coverJob.running) return;
  const todo = Object.entries(items).filter(([, it]) => !it.img && SOURCES[it.cat]?.ready() && (retryMissed || !it.coverMissed));
  Object.assign(coverJob, { running: true, total: todo.length, done: 0, found: 0, missed: 0, error: '', finished: 0 });
  let failures = 0;
  for (const [id, it] of todo) {
    if (!items[id] || items[id].img) { coverJob.done++; continue; }
    try {
      const query = it.title.split('/')[0].replace(/\(.*?\)/g, '').trim() || it.title;
      const hit = bestMatch(query, await SOURCES[it.cat].run(query));
      const cur = items[id];
      if (!cur || cur.img) { coverJob.done++; continue; }
      if (hit) {
        const img = await fetchImage(hit.cover);
        items[id] = { ...cur, img, coverAuto: true, coverMissed: false, year: cur.year || hit.year || null, sub: cur.sub || hit.sub || '', updated: Date.now() };
        coverJob.found++;
      } else {
        items[id] = { ...cur, coverMissed: true };
        coverJob.missed++;
      }
      failures = 0;
      if (coverJob.done % 10 === 0) await persist();
    } catch (e) {
      failures++;
      coverJob.missed++;
      if (failures >= 5) { coverJob.error = e.message || 'Lookups keep failing.'; break; }
    }
    coverJob.done++;
    await new Promise(r => setTimeout(r, process.env.FAST ? 1 : (it.cat === "board" ? 2500 : 400))); // stay well under each site's rate limit
  }
  await persist();
  coverJob.running = false;
  coverJob.finished = Date.now();
}

// ---------- Steam library sync ----------
// Loose title key so "The Witcher 3: Wild Hunt - GOTY Edition" matches "Witcher 3: wild hunt".
function looseTitle(t) {
  let s = String(t || '').toLowerCase().replace(/[™®©]/g, '').replace(/&/g, ' and ');
  s = s.replace(/\b(game of the year|goty|definitive|enhanced|complete|deluxe|ultimate|anniversary|remastered|special|gold|digital deluxe|standard|director'?s cut)( edition)?\b/g, ' ');
  s = s.replace(/\bedition\b/g, ' ').replace(/^the\s+/, '').replace(/\s+the\s+/g, ' ');
  s = s.replace(/\biv\b/g, '4').replace(/\biii\b/g, '3').replace(/\bii\b/g, '2');
  return s.replace(/[^a-z0-9]/g, '');
}
const STEAM_TAGS = [
  [/^single-player$/i, { mode: ['Solo'] }],
  [/^online co-op$/i, { mode: ['Co-op'], where: ['Online'] }],
  [/^lan co-op$/i, { mode: ['Co-op'] }],
  [/^shared\/split screen co-op$/i, { mode: ['Co-op'], where: ['Couch'] }],
  [/^co-op$/i, { mode: ['Co-op'] }],
  [/^online pvp$/i, { mode: ['Versus'], where: ['Online'] }],
  [/^shared\/split screen pvp$/i, { mode: ['Versus'], where: ['Couch'] }],
  [/^(pvp|lan pvp)$/i, { mode: ['Versus'] }],
  [/^shared\/split screen$/i, { where: ['Couch'] }],
  [/^remote play together$/i, { where: ['Online'] }],
];
const ORDER = { mode: ['Co-op', 'Versus', 'Take turns', 'Party', 'Solo'], where: ['Couch', 'Online'], platform: ['Switch', 'PlayStation', 'PC'] };
function mergeTags(a, b) {
  const out = JSON.parse(JSON.stringify(a || {}));
  for (const [k, vals] of Object.entries(b || {})) {
    const set = new Set([...(out[k] || []), ...vals]);
    out[k] = ORDER[k] ? ORDER[k].filter(v => set.has(v)) : [...set];
  }
  return out;
}
async function steamJson(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (r.status === 429) { await new Promise(res => setTimeout(res, 30000 * (i + 1))); continue; }
    if (r.status === 401 || r.status === 403) throw httpErr(502, 'Steam rejected the API key. Check STEAM_API_KEY.');
    if (!r.ok) throw httpErr(502, 'Steam request failed (' + r.status + ').');
    return r.json();
  }
  throw httpErr(503, 'Steam is rate-limiting requests. Try again in a few minutes.');
}
async function steamId64() {
  const id = KEYS.steamId.replace(/^https?:\/\/steamcommunity\.com\/(id|profiles)\//, '').replace(/\/+$/, '');
  if (/^\d{17}$/.test(id)) return id;
  const j = await steamJson('https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?' + new URLSearchParams({ key: KEYS.steamKey, vanityurl: id }));
  if (j?.response?.success !== 1) throw httpErr(400, "Couldn't find that Steam ID. Use the 17-digit number or your profile's custom name.");
  return j.response.steamid;
}
async function steamCover(appid) {
  for (const u of [
    `https://shared.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900_2x.jpg`,
    `https://shared.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
  ]) {
    try { return await fetchImage(u); } catch {}
  }
  return null;
}
const steamJob = { running: false, total: 0, done: 0, added: 0, matched: 0, skipped: 0, error: '', finished: 0 };
async function syncSteam() {
  if (steamJob.running) return;
  Object.assign(steamJob, { running: true, total: 0, done: 0, added: 0, matched: 0, skipped: 0, error: '', finished: 0 });
  try {
    const sid = await steamId64();
    const j = await steamJson('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?' + new URLSearchParams({ key: KEYS.steamKey, steamid: sid, include_appinfo: '1', include_played_free_games: '1', skip_unvetted_apps: '0' }));
    const owned = j?.response?.games;
    if (!owned) throw httpErr(409, "Steam didn't return any games. On Steam, set Privacy Settings > Game details to Public, then try again.");
    steamJob.total = owned.length;
    const byApp = new Map(), byTitle = new Map();
    for (const [id, it] of Object.entries(items)) {
      if (it.cat !== 'games') continue;
      if (it.steamAppId) byApp.set(it.steamAppId, id);
      byTitle.set(looseTitle(it.title), id);
    }
    let since = 0;
    for (const g of owned) {
      const appid = Number(g.appid);
      try {
        let id = byApp.get(appid) || byTitle.get(looseTitle(g.name));
        const known = id && items[id]?.steamAppId === appid;
        // Already synced before and has a cover: nothing new to learn.
        if (known && items[id].img && !items[id].coverAuto) { steamJob.matched++; continue; }
        let d = null;
        try {
          const r = await steamJson('https://store.steampowered.com/api/appdetails?appids=' + appid + '&l=english');
          d = r?.[appid]?.success ? r[appid].data : null;
        } catch (e) { if (e.status === 503) throw e; }
        await new Promise(r => setTimeout(r, process.env.FAST ? 1 : 1600)); // Steam store allows about 200 lookups per 5 minutes
        if (d && d.type && d.type !== 'game') { steamJob.skipped++; continue; }
        let tags = { platform: ['PC'] };
        for (const c of d?.categories || []) for (const [re, t] of STEAM_TAGS) if (re.test(c.description)) tags = mergeTags(tags, t);
        const year = Number((d?.release_date?.date || '').match(/\d{4}/)?.[0]) || null;
        const genres = (d?.genres || []).map(x => x.description).filter(Boolean);
        if (id && items[id]) {
          const cur = items[id];
          const next = { ...cur, steamAppId: appid, tags: mergeTags(cur.tags, tags), year: cur.year || year, sub: cur.sub || (d?.developers || [])[0] || '', updated: Date.now() };
          if (!cur.img || cur.coverAuto) {
            const img = await steamCover(appid);
            if (img) { if (cur.img) await removeImage(cur.img); Object.assign(next, { img, coverAuto: false, coverMissed: false }); }
          }
          items[id] = next;
          steamJob.matched++;
        } else {
          const img = await steamCover(appid);
          const it = clean({ cat: 'games', title: d?.name || g.name, sub: (d?.developers || [])[0] || '', year, tags, notes: genres.length ? 'Genre: ' + genres.join('; ') : '', img, steamAppId: appid });
          it.img = img; it.steamAppId = appid;
          const nid = newId();
          items[nid] = it;
          byApp.set(appid, nid); byTitle.set(looseTitle(it.title), nid);
          steamJob.added++;
        }
        if (++since >= 10) { since = 0; await persist(); }
      } finally { steamJob.done++; }
    }
  } catch (e) {
    steamJob.error = e.message || 'Steam sync failed.';
  }
  await persist();
  steamJob.running = false;
  steamJob.finished = Date.now();
}

// ---------- duplicates ----------
// Groups of items in the same category whose titles match loosely. A group the
// user marked "not duplicates" stays hidden unless a new item joins it.
function findDuplicates() {
  const groups = new Map();
  for (const [id, it] of Object.entries(items)) {
    const key = it.cat + ':' + looseTitle(it.title);
    if (key.endsWith(':')) continue;
    (groups.get(key) || groups.set(key, []).get(key)).push({ id, ...it });
  }
  return [...groups.values()].filter(g => g.length > 1 && !g.every(i => i.dupOk))
    .sort((a, b) => a[0].title.localeCompare(b[0].title, undefined, { sensitivity: 'base' }));
}
async function resolveDuplicate(keepId, removeIds, merge) {
  const keep = items[keepId];
  if (!keep) throw httpErr(404, 'That item is gone. Refresh and try again.');
  const others = removeIds.filter(id => id !== keepId && items[id] && items[id].cat === keep.cat).map(id => ({ id, it: items[id] }));
  if (!others.length) throw httpErr(400, 'Nothing to remove.');
  const next = { ...keep, updated: Date.now() };
  if (merge) {
    for (const { it } of others) {
      next.tags = mergeTags(next.tags, it.tags);
      next.custom = [...new Set([...(next.custom || []), ...(it.custom || [])])];
      const lines = new Set((next.notes || '').split('\n').filter(Boolean));
      for (const l of (it.notes || '').split('\n')) if (l && !lines.has(l)) lines.add(l);
      next.notes = [...lines].join('\n').slice(0, 4000);
      next.fav = next.fav || !!it.fav;
      if (it.played && (!next.played || it.played > next.played)) next.played = it.played;
      next.year = next.year || it.year || null;
      next.sub = next.sub || it.sub || '';
      next.steamAppId = next.steamAppId || it.steamAppId || null;
    }
  }
  // Keep a cover if the kept item has none.
  if (!next.img) {
    const withImg = others.find(o => o.it.img);
    if (withImg) { next.img = withImg.it.img; next.coverAuto = !!withImg.it.coverAuto; next.coverMissed = false; withImg.it = { ...withImg.it, img: null }; }
  }
  items[keepId] = next;
  for (const { id, it } of others) {
    delete items[id];
    if (it.img && it.img !== next.img) await removeImage(it.img);
  }
  await persist();
  return { id: keepId, ...next };
}

const SOURCES = {
  games: { ready: () => KEYS.igdbId && KEYS.igdbSecret, run: lookupGames },
  vinyl: { ready: () => KEYS.discogs, run: lookupVinyl },
  board: { ready: () => KEYS.bgg, run: lookupBoard },
};

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
function send(res, status, body, type = 'application/json') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(httpErr(413, 'That upload is too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const readJson = async req => { try { return JSON.parse((await readBody(req, 1e6)).toString('utf8') || '{}'); } catch (e) { throw e.status ? e : httpErr(400, 'Bad request.'); } };

async function serveFile(res, file, cache) {
  try {
    const buf = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(buf);
  } catch { send(res, 404, 'Not found', 'text/plain'); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  try {
    if (p === '/api/items' && req.method === 'GET') return send(res, 200, Object.entries(items).map(([id, it]) => ({ id, ...it })));
    if (p === '/api/status') return send(res, 200, { lookup: Object.fromEntries(Object.entries(SOURCES).map(([k, s]) => [k, !!s.ready()])), steam: !!(KEYS.steamKey && KEYS.steamId) });

    let m = p.match(/^\/api\/items\/([^/]+)$/);
    if (m) {
      const id = m[1];
      if (!validId(id)) throw httpErr(400, 'Bad item id.');
      if (req.method === 'PUT') {
        const body = await readJson(req);
        const prev = items[id];
        const it = clean(body, prev);
        if (!it.title) throw httpErr(400, 'A title is required.');
        if (it.img && !fs.existsSync(path.join(IMG, it.img))) it.img = prev?.img || null;
        items[id] = it;
        await persist();
        if (prev?.img && prev.img !== it.img) await removeImage(prev.img);
        return send(res, 200, { id, ...it });
      }
      if (req.method === 'DELETE') {
        const prev = items[id];
        delete items[id];
        await persist();
        if (prev?.img) await removeImage(prev.img);
        return send(res, 200, { ok: true });
      }
    }
    if (p === '/api/items' && req.method === 'POST') {
      const body = await readJson(req);
      const it = clean(body);
      if (!it.title) throw httpErr(400, 'A title is required.');
      const id = newId();
      items[id] = it;
      await persist();
      return send(res, 200, { id, ...it });
    }
    if (p === '/api/images' && req.method === 'POST') {
      const buf = await readBody(req, 20e6);
      return send(res, 200, { img: await saveImage(buf, req.headers['content-type']) });
    }
    if (p === '/api/images/fetch' && req.method === 'POST') {
      const { url: u } = await readJson(req);
      return send(res, 200, { img: await fetchImage(String(u || '')) });
    }
    if (p === '/api/import' && req.method === 'POST') {
      let body;
      try { body = JSON.parse((await readBody(req, 20e6)).toString('utf8') || '{}'); } catch (e) { throw e.status ? e : httpErr(400, "That file isn't a Night In list. Pick the .json file you were given."); }
      return send(res, 200, await importItems(Array.isArray(body) ? body : body.items));
    }
    if (p === '/api/covers' && req.method === 'POST') {
      const { retryMissed } = await readJson(req);
      if (!coverJob.running) fillCovers(!!retryMissed).catch(e => { coverJob.running = false; coverJob.error = e.message; });
      return send(res, 200, coverJob);
    }
    if (p === '/api/covers' && req.method === 'GET') return send(res, 200, coverJob);
    if (p === '/api/steam' && req.method === 'POST') {
      if (!(KEYS.steamKey && KEYS.steamId)) throw httpErr(409, 'Add STEAM_API_KEY and STEAM_ID to the compose file first.');
      if (!steamJob.running) syncSteam();
      return send(res, 200, { ...steamJob, running: true });
    }
    if (p === '/api/steam' && req.method === 'GET') return send(res, 200, steamJob);
    if (p === '/api/duplicates' && req.method === 'GET') return send(res, 200, findDuplicates());
    if (p === '/api/duplicates/resolve' && req.method === 'POST') {
      const { keep, remove, merge } = await readJson(req);
      if (!validId(String(keep || '')) || !Array.isArray(remove) || !remove.every(r => validId(String(r)))) throw httpErr(400, 'Bad request.');
      return send(res, 200, await resolveDuplicate(keep, remove, merge !== false));
    }
    if (p === '/api/duplicates/ignore' && req.method === 'POST') {
      const { ids } = await readJson(req);
      if (!Array.isArray(ids)) throw httpErr(400, 'Bad request.');
      for (const id of ids) if (validId(String(id)) && items[id]) items[id] = { ...items[id], dupOk: true };
      await persist();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/export' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="night-in-backup.json"', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ format: 'night-in-import', version: 1, items: Object.values(items) }, null, 1));
    }
    if (p === '/api/lookup' && req.method === 'GET') {
      const cat = url.searchParams.get('cat');
      const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
      const src = SOURCES[cat];
      if (!src) throw httpErr(400, 'Unknown category.');
      if (!src.ready()) throw httpErr(409, 'Lookup for this category is not set up yet. See the setup guide.');
      if (!q) return send(res, 200, []);
      return send(res, 200, await src.run(q));
    }
    if (p.startsWith('/api/')) throw httpErr(404, 'Not found.');

    m = p.match(/^\/img\/([^/]+)$/);
    if (m && validImg(m[1])) return serveFile(res, path.join(IMG, m[1]), 'public, max-age=31536000, immutable');

    const file = path.normalize(path.join(PUB, p === '/' ? 'index.html' : p));
    if (!file.startsWith(PUB + path.sep)) return send(res, 404, 'Not found', 'text/plain');
    return serveFile(res, file, p === '/' || p.endsWith('.html') ? 'no-cache' : 'public, max-age=3600');
  } catch (e) {
    if (!e.status) console.error(req.method, p, e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong on the server.' });
  }
});

server.listen(PORT, () => {
  console.log(`Our night in is running on port ${PORT}. Data folder: ${DATA}`);
  for (const [k, s] of Object.entries(SOURCES)) console.log(`  ${k} lookup: ${s.ready() ? 'on' : 'off (no key)'}`);
  console.log(`  steam sync: ${KEYS.steamKey && KEYS.steamId ? 'on' : 'off (no key)'}`);
  sweepImages();
  setInterval(sweepImages, 6 * 3600 * 1000).unref();
});
