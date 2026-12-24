{
const CATS={
  games:{label:'Video games',one:'video game',sub:'',shape:'3/4',c:'var(--games)',src:'IGDB',groups:[
    ['mode','Play style',['Co-op','Versus','Take turns','Party','Solo']],
    ['where','Where',['Couch','Online']],
    ['platform','Platform',['Switch','PlayStation','PC']],
    ['len','Session',['Quick','One evening','Ongoing']],
    ['format','Format',['Digital','Physical']]]},
  vinyl:{label:'Vinyl',one:'record',sub:'Artist',shape:'1/1',c:'var(--vinyl)',src:'Discogs',groups:[
    ['mood','Mood',['Chill','Romantic','Upbeat','Dance','Moody']],
    ['genre','Genre',['Jazz','Soul & R&B','Rock','Pop','Hip-hop','Electronic','Indie','Classical','Country','Other']],
    ['era','Era',['Pre-70s','70s','80s','90s','2000s','2010s+']]]},
  board:{label:'Board games',one:'board game',sub:'Publisher',shape:'1/1',c:'var(--board)',src:'BoardGameGeek',groups:[
    ['mode','Play style',['Co-op','Versus','Team']],
    ['players','Players',['Great at 2','Better with more']],
    ['len','Length',['Under 30 min','30–60 min','60+ min']],
    ['weight','Weight',['Light','Medium','Heavy']]]}
};
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const fmtDate=s=>{if(!s)return'';const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})};
const heart='<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.1 5.2 3 1.6-1.9 3.1-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z"/></svg>';
const xIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';

/* ---- server calls ---- */
async function api(path,opts={}){
  const r=await fetch(path,{...opts,headers:opts.body&&!(opts.body instanceof Blob)?{'Content-Type':'application/json',...opts.headers}:opts.headers});
  let j=null;try{j=await r.json()}catch(e){}
  if(!r.ok)throw new Error(j?.error||'The server could not be reached.');
  return j;
}
const putItem=(id,data)=>api('/api/items/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify(data)});

let items=new Map(),loaded=false,lookupOn={},steamOn=false,steamGridOn=false,psnOn=false;
let view={cat:'games',f:{},fav:false,fresh:false,nocover:false,archived:false,plus:'',q:''};
try{const d=JSON.parse(localStorage.getItem('nightin-view'));if(d&&CATS[d.cat])view={cat:d.cat,f:d.f||{},fav:!!d.fav,fresh:false,nocover:!!d.nocover,archived:!!d.archived,plus:['only','owned'].includes(d.plus)?d.plus:'',q:d.q||''}}catch(e){}
const saveView=()=>{try{localStorage.setItem('nightin-view',JSON.stringify(view))}catch(e){}};

// Video games don't show a studio; vinyl shows the artist, board games the publisher.
const subOf=it=>CATS[it.cat]?.sub?(it.sub||''):'';
const imgUrl=it=>it.img?'/img/'+encodeURIComponent(it.img):'';
const coverHTML=(it,extra='')=>{const c=CATS[it.cat];const u=imgUrl(it);
  return `<div class="cover" style="aspect-ratio:${c.shape};--acc:${c.c}">${u?`<img src="${esc(u)}" alt="" loading="lazy">`:`<div class="ph">${esc(it.title)}</div>`}${extra}</div>`};
const tagList=it=>{const c=CATS[it.cat];const out=[];c.groups.forEach(([k,,opts])=>(it.tags?.[k]||[]).forEach(v=>opts.includes(v)&&out.push(v)));(it.custom||[]).forEach(v=>out.push(v));return out};

function filtered(){
  const q=view.q.trim().toLowerCase();
  return [...items.values()].filter(it=>{
    if(it.cat!==view.cat)return false;
    if(view.fav&&!it.fav)return false;
    if(view.nocover&&it.img)return false;
    if(!!it.archived!==view.archived)return false;
    if(view.plus==='only'&&!it.psPlus)return false;
    if(view.plus==='owned'&&it.psPlus)return false;
    for(const[k,vals]of Object.entries(view.f)){if(!vals.length)continue;
      const have=k==='_custom'?(it.custom||[]):(it.tags?.[k]||[]);
      if(!vals.some(v=>have.includes(v)))return false}
    if(q&&![it.title,subOf(it),it.notes,it.year,...tagList(it)].join(' ').toLowerCase().includes(q))return false;
    return true
  }).sort((a,b)=>(a.title||'').localeCompare(b.title||'',undefined,{sensitivity:'base'}))
}

const hasPlus=()=>view.cat==='games'&&[...items.values()].some(i=>i.cat==='games'&&i.psPlus);
const archCount=()=>[...items.values()].filter(i=>i.cat===view.cat&&i.archived).length;
function renderTabs(){
  const n=k=>[...items.values()].filter(i=>i.cat===k&&!i.archived).length;
  $('tabs').innerHTML=Object.entries(CATS).map(([k,c])=>`<button class="tab" role="tab" data-cat="${k}" style="--c:${c.c}" aria-selected="${view.cat===k}"><i></i>${c.label}<small>${loaded?n(k):''}</small></button>`).join('');
}
function renderFilters(){
  const c=CATS[view.cat];
  const customs=[...new Set([...items.values()].filter(i=>i.cat===view.cat).flatMap(i=>i.custom||[]))].sort();
  const rows=c.groups.map(g=>g);
  if(customs.length)rows.push(['_custom','Your tags',customs]);
  const any=Object.values(view.f).some(v=>v.length)||view.fav||view.fresh||view.nocover||view.archived||!!view.plus;
  $('filters').innerHTML=rows.map(([k,l,opts])=>`<div class="frow"><b>${esc(l)}</b>${opts.map(o=>`<button class="chip" data-g="${esc(k)}" data-v="${esc(o)}" aria-pressed="${(view.f[k]||[]).includes(o)}">${esc(o)}</button>`).join('')}</div>`).join('')+
    `<div class="frow"><b>Show</b><button class="chip" data-t="fav" aria-pressed="${view.fav}">Favorites</button><button class="chip" data-t="nocover" aria-pressed="${view.nocover}">Needs a cover</button>${hasPlus()?`<button class="chip" data-plus="only" aria-pressed="${view.plus==='only'}">PS Plus</button><button class="chip" data-plus="owned" aria-pressed="${view.plus==='owned'}">Not PS Plus</button>`:''}<button class="chip" data-t="archived" aria-pressed="${view.archived}">Archived${archCount()?` (${archCount()})`:''}</button>${any?'<button class="chip clear" data-t="clear">Clear filters</button>':''}</div>`;
}
function renderGrid(){
  const list=filtered(),c=CATS[view.cat];
  const total=[...items.values()].filter(i=>i.cat===view.cat&&!!i.archived===view.archived).length;
  $('count').textContent=loaded?(list.length===total?`${total} ${total===1?c.one:c.one+'s'}`:`${list.length} of ${total} shown`):'';
  const g=$('grid');g.className='grid '+view.cat;
  if(!loaded){g.innerHTML='';return}
  if(!total&&view.archived){g.innerHTML=`<div class="empty"><h2>Nothing archived</h2><p>Open a ${c.one} and tap Archive to tuck it away here once you're done with it.</p><button class="btn pri" data-act="clear">Back to your shelf</button></div>`;return}
  if(!total){g.innerHTML=`<div class="empty"><h2>No ${c.one}s yet</h2><p>${lookupOn[view.cat]?`Add one and look it up by name to pull in the cover.`:`Add your first one with a photo of the cover.`}</p><button class="btn pri" data-act="add">Add a ${c.one}</button></div>`;return}
  if(!list.length){g.innerHTML=`<div class="empty"><h2>Nothing matches</h2><p>Try turning off a filter or two.</p><button class="btn pri" data-act="clear">Clear filters</button></div>`;return}
  g.innerHTML=list.map(it=>`<button class="card" data-id="${esc(it.id)}">${coverHTML(it,(it.fav?`<span class="fav">${heart}</span>`:'')+(it.archived?'<span class="new">Archived</span>':it.psPlus?`<span class="new plus">${it.psPlusGone?'PS Plus · gone':'PS Plus'}</span>`:''))}<h3>${esc(it.title)}</h3>${(subOf(it)||(it.cat==='games'&&it.year))?`<p>${esc(subOf(it)||it.year)}</p>`:''}</button>`).join('');
}
function render(){document.body.dataset.cat=view.cat;if($('q').value!==view.q)$('q').value=view.q;renderTabs();renderFilters();renderGrid()}

let statusT=null;
const status=(msg,ms)=>{const s=$('status');s.hidden=!msg;s.textContent=msg||'';clearTimeout(statusT);if(msg&&ms)statusT=setTimeout(()=>status(''),ms)};

/* ---- dialogs ---- */
const dlg=$('dlg'),body=$('dbody');
const open=html=>{body.innerHTML=html;if(!dlg.open)dlg.showModal();body.scrollTop=0};
const close=()=>dlg.open&&dlg.close();
dlg.addEventListener('click',e=>{if(e.target===dlg)close()});

function showDetail(id){
  const it=items.get(id);if(!it)return;const c=CATS[it.cat];
  open(`<div class="dhead"><span class="count">${esc(c.label)}</span><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
  <div class="detail">${coverHTML(it)}<div class="meta"><h2>${esc(it.title)}</h2>${subOf(it)||it.year?`<p class="sub">${esc([subOf(it),it.year].filter(Boolean).join(' · '))}</p>`:''}
  <div class="tags">${tagList(it).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div>
  ${it.notes?`<p class="notes">${esc(it.notes)}</p>`:''}
  ${it.psPlus?`<p class="played"><b>PS Plus game.</b> ${it.psPlusGone?"It's no longer in your PlayStation library. It may have left the PS Plus catalog, or your membership ended.":'Playable only while your PlayStation Plus membership is active.'}</p>`:''}
  ${it.archived?'<p class="played"><b>Archived.</b> It only shows under Show → Archived, and Pick for us skips it.</p>':''}
  ${it.coverAuto?'<p class="played">Cover found automatically. Wrong one? Tap Edit to change it.</p>':''}
  ${it.played?`<p class="played">Last picked ${esc(fmtDate(it.played))}</p>`:''}
  <div class="acts"><button class="btn soft" data-act="fav" data-id="${esc(id)}">${it.fav?'Unfavorite':'Favorite'}</button><button class="btn soft" data-act="archive" data-id="${esc(id)}">${it.archived?'Unarchive':'Archive'}</button><button class="btn soft" data-act="edit" data-id="${esc(id)}">Edit</button><button class="btn danger" data-act="del" data-id="${esc(id)}">Delete</button></div>
  </div></div>`);
}

/* ---- add / edit form ---- */
let draft=null;
function showForm(id){
  const it=id?items.get(id):null;
  draft={id:id||null,psPlus:!!it?.psPlus,psPlus0:!!it?.psPlus,cat:it?.cat||view.cat,title:it?.title||'',sub:it?.sub||'',year:it?.year||null,notes:it?.notes||'',tags:JSON.parse(JSON.stringify(it?.tags||{})),custom:(it?.custom||[]).join(', '),img:it?.img||null,file:null,preview:null,remote:null,
    lq:'',results:null,picked:-1,looking:false,lerr:''};
  drawForm();
  if(!id&&lookupOn[draft.cat])setTimeout(()=>$('lq')?.focus(),50);
}
function lookupHTML(d,c){
  if(!lookupOn[d.cat])return`<p class="look hint">Lookup for ${esc(c.label.toLowerCase())} isn't set up yet. Add a ${esc(c.src)} key on the server to turn it on. You can still add a photo below.</p>`;
  let res='';
  if(d.looking)res='<p class="hint">Searching…</p>';
  else if(d.lerr)res=`<p class="err">${esc(d.lerr)}</p>`;
  else if(d.results&&!d.results.length)res='<p class="hint">No matches. Try fewer words, or fill it in by hand below.</p>';
  else if(d.results)res=`<div class="res">${d.results.map((r,i)=>`<button type="button" data-pick="${i}" aria-pressed="${d.picked===i}">${r.thumb?`<img src="${esc(r.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:'<span class="noimg"></span>'}<b>${esc(r.title)}</b><small>${esc([c.sub?r.sub:r.year,r.detail].filter(Boolean).join(' · '))}</small></button>`).join('')}</div><p class="hint">Tap the right one to fill in the cover and details.</p>`;
  return`<div class="look"><div class="row"><input id="lq" type="search" enterkeyhint="search" placeholder="Look up a ${esc(c.one)} on ${esc(c.src)}" value="${esc(d.lq)}" autocomplete="off"><button type="button" class="btn pri" data-act="look">Search</button></div>${res}</div>`;
}
function drawForm(err=''){
  const d=draft,c=CATS[d.cat];
  const prev=d.preview||d.remote||(d.img?'/img/'+encodeURIComponent(d.img):'');
  open(`<div class="dhead"><h2>${d.id?'Edit':'Add'} ${esc(c.one)}</h2><button class="x" type="button" data-act="close" aria-label="Close">${xIcon}</button></div>
  <form id="form">
  <div class="grp"><b>Category</b><div class="seg">${Object.entries(CATS).map(([k,cc])=>`<button type="button" class="chip" data-fcat="${k}" aria-pressed="${d.cat===k}">${cc.label}</button>`).join('')}</div></div>
  ${lookupHTML(d,c)}
  <div class="two">
    <label class="photo"><span class="field"><span>Cover</span></span><div class="cover" style="aspect-ratio:${c.shape}">${prev?`<img src="${esc(prev)}" alt="" referrerpolicy="no-referrer">`:'<div class="ph">Tap to take a photo or choose one</div>'}</div><input type="file" id="file" accept="image/*"><p class="src">${d.remote?'Cover from '+esc(c.src)+'. Tap to use your own photo instead.':'You can also paste a copied image.'}</p></label>
    <div style="display:grid;gap:14px">
      <label class="field"><span>Title</span><input id="f-title" required value="${esc(d.title)}" autocomplete="off"></label>
      ${c.sub?`<label class="field"><span>${esc(c.sub)} (optional)</span><input id="f-sub" value="${esc(d.sub)}" autocomplete="off"></label>`:''}
      <label class="field"><span>Year (optional)</span><input id="f-year" inputmode="numeric" value="${esc(d.year||'')}" autocomplete="off"></label>
    </div>
  </div>
  ${c.groups.map(([k,l,opts])=>`<div class="grp"><b>${esc(l)}</b><div class="seg">${opts.map(o=>`<button type="button" class="chip" data-fg="${k}" data-v="${esc(o)}" aria-pressed="${(d.tags[k]||[]).includes(o)}">${esc(o)}</button>`).join('')}</div></div>`).join('')}
  ${d.cat==='games'?`<label class="check"><input type="checkbox" id="f-plus" ${d.psPlus?'checked':''}> PS Plus game (only playable with an active PlayStation Plus membership)</label>`:''}
  <label class="field"><span>Your own tags, separated by commas (optional)</span><input id="f-custom" value="${esc(d.custom)}" placeholder="e.g. Christmas, Rainy day, Wishlist" autocomplete="off"></label>
  <label class="field"><span>Notes (optional)</span><textarea id="f-notes">${esc(d.notes)}</textarea></label>
  ${err?`<p class="err">${esc(err)}</p>`:''}
  <div class="acts"><button class="btn pri" type="submit" id="saveBtn">Save</button>${d.id?'':'<button class="btn soft" type="button" data-act="saveMore">Save &amp; add another</button>'}<button class="btn soft" type="button" data-act="close">Cancel</button></div>
  </form>`);
}
const syncDraft=()=>{if(!draft||!$('f-title'))return;if($('f-plus'))draft.psPlus=$('f-plus').checked;draft.title=$('f-title').value;draft.sub=$('f-sub')?$('f-sub').value:'';draft.custom=$('f-custom').value;draft.notes=$('f-notes').value;
  const y=parseInt($('f-year').value,10);draft.year=y>1800&&y<2200?y:null;if($('lq'))draft.lq=$('lq').value};

async function lookup(){
  syncDraft();const d=draft;const q=d.lq.trim();if(!q)return;
  d.looking=true;d.lerr='';d.results=null;d.picked=-1;drawForm();
  try{const r=await api('/api/lookup?cat='+d.cat+'&q='+encodeURIComponent(q));if(draft!==d)return;d.results=r}
  catch(e){if(draft!==d)return;d.lerr=e.message}
  d.looking=false;drawForm();
}
function pickResult(i){
  syncDraft();const d=draft,r=d.results?.[i];if(!r)return;
  d.picked=i;d.title=r.title;d.sub=CATS[d.cat].sub?(r.sub||d.sub):'';d.year=r.year||d.year;
  for(const[k,v]of Object.entries(r.tags||{})){const a=d.tags[k]||[];d.tags[k]=[...new Set([...a,...v])]}
  if(r.cover&&!d.file){d.remote=r.cover}
  drawForm();
}

async function shrink(file){
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error("That image couldn't be read. Try a JPEG or PNG."));i.src=url});
    const s=Math.min(1,1200/Math.max(img.naturalWidth,img.naturalHeight));
    const cv=document.createElement('canvas');cv.width=Math.round(img.naturalWidth*s);cv.height=Math.round(img.naturalHeight*s);
    cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);
    return await new Promise(r=>cv.toBlob(r,'image/jpeg',.86));
  }finally{URL.revokeObjectURL(url)}
}

async function save(more){
  syncDraft();const d=draft;
  if(!d.title.trim()){drawForm('Give it a title first.');return}
  const b=$('saveBtn');b.disabled=true;b.textContent='Saving…';
  try{
    let img=d.img;
    if(d.file){const blob=await shrink(d.file);img=(await api('/api/images',{method:'POST',body:blob,headers:{'Content-Type':'image/jpeg'}})).img}
    else if(d.remote){img=(await api('/api/images/fetch',{method:'POST',body:JSON.stringify({url:d.remote})})).img}
    const c=CATS[d.cat],tags={};
    c.groups.forEach(([k,,opts])=>{const v=(d.tags[k]||[]).filter(x=>opts.includes(x));if(v.length)tags[k]=v});
    const prev=d.id?items.get(d.id):null;
    const data={cat:d.cat,title:d.title.trim(),sub:CATS[d.cat].sub?d.sub.trim():'',year:d.year,notes:d.notes.trim(),tags,custom:d.custom.split(',').map(s=>s.trim()).filter(Boolean),img:img||null,...(d.cat==='games'&&d.psPlus!==d.psPlus0?{psPlus:d.psPlus,psPlusManual:true,psPlusGone:false}:{}),fav:!!prev?.fav,played:prev?.played||null};
    const saved=d.id?await putItem(d.id,data):await api('/api/items',{method:'POST',body:JSON.stringify(data)});
    items.set(saved.id,saved);view.cat=d.cat;saveView();render();
    if(more){showForm();status(`Added ${saved.title}.`,3000)}
    else{draft=null;showDetail(saved.id)}
  }catch(e){drawForm(e.message||'Could not save. Try again.')}
}

async function patch(id,fields){
  const it=items.get(id);if(!it)return;
  const next={...it,...fields};items.set(id,next);render();
  try{items.set(id,await putItem(id,next))}catch(e){items.set(id,it);render();status('Could not save that change. Is the server on?',5000)}
}

let delArm=null;
async function del(id,btn){
  if(delArm!==id){delArm=id;btn.textContent='Tap again to delete';return}
  delArm=null;
  try{await api('/api/items/'+encodeURIComponent(id),{method:'DELETE'});items.delete(id);close();render()}
  catch(e){btn.textContent='Could not delete'}
}

/* ---- tools: import, covers, backup ---- */
let coverPoll=null;
function showTools(msg=''){
  const missing=[...items.values()].filter(i=>!i.img).length;
  open(`<div class="dhead"><h2>Shelf tools</h2><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
  <div class="grp"><b>Import a list</b><p style="margin:0">Pick a Night In list file (.json). Anything already on your shelf is skipped, so it's safe to import the same file twice.</p>
  <label class="btn soft" style="width:max-content">Choose file<input type="file" id="importFile" accept=".json,application/json" style="display:none"></label></div>
  <div class="grp"><b>Find missing covers</b><p style="margin:0">${missing} item${missing===1?'':'s'} without a cover. The server looks each one up and downloads the best match. It runs in the background, and you can close this and keep using the app.</p>
  <div id="coverBox"></div></div>
  <div class="grp"><b>Steam library</b><p style="margin:0">Adds every game you own on Steam with its Steam cover and co-op details. Games already on your shelf get their missing cover and tags filled in instead of a second copy. Run it again any time to pick up new purchases.</p>
  <div id="steamBox"></div></div>
  <div class="grp"><b>PlayStation library</b><p style="margin:0">Adds your digital PS4 and PS5 games, including PS Plus games you've added to your library. PS Plus games get a "PS Plus" label, since you can only play them while your membership is active. Games already on your shelf are matched instead of added twice. Disc games aren't included.</p>
  <div id="psnBox"></div></div>
  <div class="grp"><b>Archive from a Steam collection</b><p style="margin:0">Pick the Steam file that holds your collections, choose one (like "Archive"), and archive every game in it at once. It only finds games linked to Steam, so run the Steam library sync first. On Windows the file is usually at <code>C:\\Program Files (x86)\\Steam\\userdata\\(number)\\config\\cloudstorage\\cloud-storage-namespace-1.json</code>.</p>
  <label class="btn soft" style="width:max-content">Choose Steam file<input type="file" id="steamColFile" accept=".json,application/json" style="display:none"></label></div>
  <div class="grp"><b>Duplicates</b><p style="margin:0">Finds items that look like the same thing listed twice, like "Witcher 3" and "The Witcher 3". You choose which one to keep, one at a time, and nothing is removed until you confirm.</p><button class="btn soft" style="width:max-content" data-act="dups">Find duplicates</button></div>
  <div class="grp"><b>Backup</b><p style="margin:0">Download your whole list (covers not included) as a file you can import again later.</p><a class="btn soft" style="width:max-content" href="/api/export" download>Download backup</a></div>
  ${msg?`<p class="note" style="margin:0">${esc(msg)}</p>`:''}`);
  drawCovers();drawSteam();drawPsn();
}
async function drawCovers(job){
  const box=$('coverBox');if(!box)return;
  if(!job){try{job=await api('/api/covers')}catch(e){box.innerHTML=`<p class="err">${esc(e.message)}</p>`;return}}
  if(!$('coverBox'))return;
  const on=true;
  const missingN=[...items.values()].filter(i=>!i.img&&!i.archived).length;
  if(job.running){box.innerHTML=`<p style="margin:0;font-weight:700">Working… ${job.done} of ${job.total} checked, ${job.found} covers found</p>`;clearTimeout(coverPoll);coverPoll=setTimeout(()=>{load();drawCovers()},3000);return}
  const last=job.finished?`<p style="margin:0" class="played">Last run: ${job.found} found, ${job.missed} not matched${job.error?'. Stopped early: '+esc(job.error):''}.</p>`:'';
  box.innerHTML=last+(on?`<div class="acts"><button class="btn pri" data-act="covers">Find covers</button><button class="btn soft" data-act="coversAll">Also retry ones it couldn't match</button>${missingN?`<button class="btn soft" data-act="review">Review missing covers (${missingN})</button>`:''}</div><p class="played" style="margin:0">Searches ${esc([lookupOn.games?'IGDB':'',lookupOn.vinyl?'Discogs':'',lookupOn.board?'BoardGameGeek':'','Steam',steamGridOn?'SteamGridDB':''].filter(Boolean).join(', '))}.${steamGridOn?'':' Add a SteamGridDB key on the server for even more game covers.'}</p>`:'<p class="err" style="margin:0">Add a lookup key on the server first.</p>');
}
let steamPoll=null;
async function drawSteam(job){
  const box=$('steamBox');if(!box)return;
  if(!steamOn){box.innerHTML='<p class="err" style="margin:0">Add STEAM_API_KEY and STEAM_ID to the compose file on the server to turn this on.</p>';return}
  if(!job){try{job=await api('/api/steam')}catch(e){box.innerHTML=`<p class="err">${esc(e.message)}</p>`;return}}
  if(!$('steamBox'))return;
  if(job.running){box.innerHTML=`<p style="margin:0;font-weight:700">Syncing… ${job.done} of ${job.total||'?'} games checked: ${job.added} added, ${job.matched} already on your shelf</p><p class="played" style="margin:0">Steam limits how fast this can go, so a big library takes a while. You can close this.</p>`;clearTimeout(steamPoll);steamPoll=setTimeout(()=>{load();drawSteam()},4000);return}
  const last=job.finished?(job.error?`<p class="err" style="margin:0">${esc(job.error)}</p>`:`<p class="played" style="margin:0">Last sync: ${job.added} added, ${job.matched} matched to games already here${job.skipped?`, ${job.skipped} non-games skipped`:''}.</p>`):'';
  box.innerHTML=last+'<div class="acts"><button class="btn pri" data-act="steam">Sync Steam library</button></div>';
}
let psnPoll=null;
async function drawPsn(job){
  const box=$('psnBox');if(!box)return;
  if(!psnOn){box.innerHTML='<p class="err" style="margin:0">Add PSN_NPSSO to the compose file on the server to turn this on.</p>';return}
  if(!job){try{job=await api('/api/psn')}catch(e){box.innerHTML=`<p class="err">${esc(e.message)}</p>`;return}}
  if(!$('psnBox'))return;
  if(job.running){box.innerHTML=`<p style="margin:0;font-weight:700">Syncing your PlayStation library…${job.total?` ${job.done} of ${job.total}`:''}</p>`;clearTimeout(psnPoll);psnPoll=setTimeout(()=>{load();drawPsn()},3000);return}
  const last=job.finished?(job.error?`<p class="err" style="margin:0">${esc(job.error)}</p>`:`<p class="played" style="margin:0">Last sync: ${job.added} added, ${job.matched} matched to games already here, ${job.plus} PS Plus${job.gone?`, ${job.gone} PS Plus game${job.gone===1?'':'s'} no longer in your library`:''}.${job.added?' Covers for new games are being looked up now.':''}</p>`):'';
  box.innerHTML=last+'<div class="acts"><button class="btn pri" data-act="psn">Sync PlayStation library</button></div>';
}
async function startPsn(){
  try{const job=await api('/api/psn',{method:'POST',body:'{}'});drawPsn(job)}
  catch(e){showTools(e.message)}
}
async function startSteam(){
  try{const job=await api('/api/steam',{method:'POST',body:'{}'});drawSteam(job)}
  catch(e){showTools(e.message)}
}
async function startCovers(retryMissed){
  try{const job=await api('/api/covers',{method:'POST',body:JSON.stringify({retryMissed})});drawCovers({...job,running:true})}
  catch(e){showTools(e.message)}
}
async function importFile(f){
  try{
    const text=await f.text();
    const r=await api('/api/import',{method:'POST',body:text});
    await load();
    showTools(`Imported ${r.added} item${r.added===1?'':'s'}${r.skipped?`, skipped ${r.skipped} already on your shelf`:''}.`);
  }catch(e){showTools(e.message)}
}

/* ---- archive from a Steam collection ---- */
let col=null;
function parseSteamCollections(text){
  let data;try{data=JSON.parse(text)}catch(e){throw new Error("That file couldn't be read. Pick cloud-storage-namespace-1.json from Steam's cloudstorage folder.")}
  const entries=Array.isArray(data)?data:Object.entries(data||{});
  const special={favorite:'Favorites',hidden:'Hidden'},out=[];
  for(const e of entries){
    const [key,obj]=Array.isArray(e)?e:[e?.key,e];
    if(!String(key||'').startsWith('user-collections.')||!obj||obj.is_deleted||typeof obj.value!=='string')continue;
    let v;try{v=JSON.parse(obj.value)}catch(_){continue}
    const removed=new Set((v.removed||[]).map(Number));
    const apps=[...new Set((v.added||[]).map(Number))].filter(a=>a&&!removed.has(a));
    out.push({id:v.id||key,name:v.name||special[v.id]||'Untitled collection',apps,dynamic:!!v.filterSpec&&!apps.length});
  }
  if(!out.length)throw new Error("No Steam collections were found in that file. Make sure it's cloud-storage-namespace-1.json.");
  return out.sort((a,b)=>(b.name.toLowerCase()==='archive')-(a.name.toLowerCase()==='archive')||a.name.localeCompare(b.name));
}
function colMatches(c){
  const want=new Set(c.apps),hits=[...items.values()].filter(i=>i.cat==='games'&&i.steamAppId&&want.has(i.steamAppId));
  return {todo:hits.filter(i=>!i.archived),already:hits.filter(i=>i.archived),missing:c.apps.length-hits.length};
}
async function openSteamCollections(f){
  try{col={list:parseSteamCollections(await f.text()),pick:null,done:null,err:''};drawCollections()}
  catch(e){showTools(e.message)}
}
function drawCollections(){
  const st=col;if(!st)return;
  const linked=[...items.values()].filter(i=>i.cat==='games'&&i.steamAppId).length;
  if(st.done){
    open(`<div class="dhead"><h2>Archived ${st.done.ids.length} game${st.done.ids.length===1?'':'s'}</h2><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
    <p>Games from "${esc(st.done.name)}" are now under Show → Archived.</p>
    ${st.err?`<p class="err">${esc(st.err)}</p>`:''}
    <div class="acts"><button class="btn pri" data-act="close">Done</button><button class="btn soft" data-act="colUndo">Undo</button><button class="btn soft" data-act="colBack">Pick another collection</button></div>`);return;
  }
  const c=st.pick&&st.list.find(x=>x.id===st.pick);
  if(c){
    const m=colMatches(c);
    open(`<div class="dhead"><span class="count">Steam collection</span><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
    <h2>Archive ${m.todo.length} game${m.todo.length===1?'':'s'} from "${esc(c.name)}"?</h2>
    ${m.todo.length?`<ol class="names">${m.todo.sort((a,b)=>a.title.localeCompare(b.title,undefined,{sensitivity:'base'})).map(i=>`<li>${esc(i.title)}</li>`).join('')}</ol>`:''}
    <p class="played" style="margin:0">${[m.already.length?`${m.already.length} already archived`:'',m.missing?`${m.missing} not on your shelf or not linked to Steam yet${linked?'':' (run Tools → Sync Steam library first)'}`:''].filter(Boolean).join('. ')||'Every game in this collection is on your shelf.'}</p>
    ${st.err?`<p class="err">${esc(st.err)}</p>`:''}
    <div class="acts">${m.todo.length?`<button class="btn pri" data-act="colGo">Archive ${m.todo.length} game${m.todo.length===1?'':'s'}</button>`:''}<button class="btn soft" data-act="colBack">Back</button></div>`);return;
  }
  open(`<div class="dhead"><h2>Your Steam collections</h2><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
  <p style="margin:0">Pick the collection to archive.${linked?'':' None of your games are linked to Steam yet, so run Tools → Sync Steam library first.'}</p>
  <div class="colls">${st.list.map(x=>{const m=colMatches(x);return `<button type="button" data-col="${esc(x.id)}" ${x.dynamic?'disabled':''}><span>${esc(x.name)}</span><small>${x.dynamic?'Dynamic collection, not supported':`${x.apps.length} game${x.apps.length===1?'':'s'}, ${m.todo.length} to archive`}</small></button>`}).join('')}</div>
  <div class="acts"><button class="btn soft" data-act="tools">Back to tools</button></div>`);
}
async function colArchive(archived){
  const st=col;
  const ids=archived?colMatches(st.list.find(x=>x.id===st.pick)).todo.map(i=>i.id):st.done.ids;
  try{
    await api('/api/items/archive',{method:'POST',body:JSON.stringify({ids,archived})});
    ids.forEach(id=>{const it=items.get(id);if(it)items.set(id,{...it,archived})});render();
    if(archived){st.done={ids,name:st.list.find(x=>x.id===st.pick).name};st.err=''}
    else{status(`Undone: ${ids.length} game${ids.length===1?'':'s'} back on your shelf.`,5000);st.done=null}
    drawCollections();
  }catch(e){st.err=e.message;drawCollections()}
}

/* ---- review missing covers ---- */
let rev=null;
function startReview(){
  const order=[view.cat,...Object.keys(CATS).filter(k=>k!==view.cat)];
  const list=[...items.values()].filter(i=>!i.img&&!i.archived).sort((a,b)=>order.indexOf(a.cat)-order.indexOf(b.cat)||a.title.localeCompare(b.title,undefined,{sensitivity:'base'}));
  rev={ids:list.map(i=>i.id),i:0,set:0,deleted:0,q:'',cands:null,loading:false,err:'',delArm:false};
  reviewLoad();
}
const cleanQuery=t=>String(t||'').split('/')[0].replace(/\(.*?\)|\[.*?\]/g,' ').replace(/[*?]/g,' ').replace(/\btil\b/gi,'till').replace(/\s+/g,' ').trim();
async function reviewLoad(q){
  const st=rev;if(!st)return;
  while(st.i<st.ids.length&&(!items.get(st.ids[st.i])||items.get(st.ids[st.i]).img))st.i++;
  const it=items.get(st.ids[st.i]);
  if(!it){drawReview();return}
  st.q=q??cleanQuery(it.title);st.cands=null;st.loading=true;st.err='';st.delArm=false;drawReview();
  try{const r=await api('/api/items/'+encodeURIComponent(it.id)+'/candidates?q='+encodeURIComponent(st.q));if(rev!==st)return;st.cands=r}
  catch(e){if(rev!==st)return;st.err=e.message}
  st.loading=false;drawReview();
}
function drawReview(){
  const st=rev;if(!st)return;
  const it=items.get(st.ids[st.i]);
  if(!it){open(`<div class="dhead"><h2>${st.ids.length?'All done':'No missing covers'}</h2><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div><p>${st.ids.length?`Added ${st.set} cover${st.set===1?'':'s'}${st.deleted?` and deleted ${st.deleted} item${st.deleted===1?'':'s'}`:''}.`:'Everything on your shelf has a cover.'}</p><div class="acts"><button class="btn pri" data-act="close">Done</button><button class="btn soft" data-act="tools">Back to tools</button></div>`);return}
  const c=CATS[it.cat];
  let body_='';
  if(st.loading)body_='<p class="played">Searching…</p>';
  else if(st.err)body_=`<p class="err">${esc(st.err)}</p>`;
  else if(!st.cands?.length)body_='<p class="played">No covers found for that search. Try a shorter or different name, or skip it.</p>';
  else body_=`<div class="cands">${st.cands.map((r,i)=>`<button type="button" data-cand="${i}"><img src="${esc(r.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('button').hidden=true"><b>${esc(r.title)}</b><small>${esc([r.source,r.year].filter(Boolean).join(' · '))}</small></button>`).join('')}</div>`;
  open(`<div class="dhead"><span class="count">Missing cover ${st.i+1} of ${st.ids.length} · ${esc(c.label)}</span><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
  <h2>${esc(it.title)}</h2>
  <div class="look"><div class="row"><input id="rq" type="search" enterkeyhint="search" value="${esc(st.q)}" autocomplete="off" aria-label="Search for a cover"><button type="button" class="btn pri" data-act="revSearch">Search</button></div><p class="hint">Tap the right cover to use it. Covers that won't load are hidden.</p></div>
  ${body_}
  <div class="acts"><button class="btn soft" data-act="revSkip">Skip</button><button class="btn soft" data-act="revPhoto" data-id="${esc(it.id)}">Use my own photo</button><button class="btn soft" data-act="close">Stop for now</button><button class="btn ${st.delArm?'warn':'danger'}" data-act="revDelete">${st.delArm?'Tap again to delete':'Delete from shelf'}</button></div>`);
}
async function reviewDelete(){
  const st=rev,it=items.get(st.ids[st.i]);if(!it)return;
  if(!st.delArm){st.delArm=true;drawReview();return}
  st.delArm=false;
  try{await api('/api/items/'+encodeURIComponent(it.id),{method:'DELETE'});items.delete(it.id);render();st.deleted++;st.i++;reviewLoad()}
  catch(e){st.err=e.message;drawReview()}
}
async function reviewPick(i){
  const st=rev,it=items.get(st.ids[st.i]),r=st.cands?.[i];if(!it||!r)return;
  st.loading=true;st.cands=null;drawReview();
  try{
    const saved=await api('/api/items/'+encodeURIComponent(it.id)+'/cover',{method:'POST',body:JSON.stringify({url:r.cover,steamAppId:r.steamAppId,year:r.year||null,sub:CATS[it.cat].sub?(r.sub||''):''})});
    items.set(saved.id,saved);renderGrid();st.set++;st.i++;reviewLoad();
  }catch(e){st.loading=false;st.err=e.message+' Try another cover.';drawReview()}
}

/* ---- duplicates review ---- */
let dupState=null;
async function startDups(){
  open(`<div class="dhead"><h2>Duplicates</h2><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div><p>Looking…</p>`);
  try{const groups=await api('/api/duplicates');dupState={groups,i:0,removed:0,kept:0,skipped:0,merge:true,pick:null,armed:false,err:''};drawDup()}
  catch(e){showTools(e.message)}
}
function defaultKeep(g){
  const score=it=>(it.steamAppId?4:0)+(it.img?(it.coverAuto?1:3):0)+tagList(it).length*.5+(it.notes?.5:0)+(it.fav?1:0)+(it.played?.5:0);
  return [...g].sort((a,b)=>score(b)-score(a))[0].id;
}
function drawDup(){
  const st=dupState;if(!st)return;
  const g=st.groups[st.i];
  if(!g){
    const none=!st.groups.length;
    open(`<div class="dhead"><h2>${none?'No duplicates':'All done'}</h2><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
      <p>${none?'Nothing on your shelf looks like it\'s listed twice.':`Removed ${st.removed} duplicate${st.removed===1?'':'s'}${st.kept?`, kept ${st.kept} pair${st.kept===1?'':'s'} marked as not duplicates`:''}${st.skipped?`, skipped ${st.skipped} for later`:''}.`}</p>
      <div class="acts"><button class="btn pri" data-act="close">Done</button><button class="btn soft" data-act="tools">Back to tools</button></div>`);
    return;
  }
  if(!st.pick||!g.some(x=>x.id===st.pick))st.pick=defaultKeep(g);
  const n=g.length-1,c=CATS[g[0].cat];
  open(`<div class="dhead"><span class="count">Possible duplicate ${st.i+1} of ${st.groups.length} · ${esc(c.label)}</span><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
  <h2>Which one do you want to keep?</h2>
  <div class="dups" role="radiogroup" aria-label="Item to keep">${g.map(it=>{const meta=[subOf(it),it.year,it.steamAppId?'From Steam':'',it.fav?'Favorite':'',it.played?'Played '+fmtDate(it.played):''].filter(Boolean).join(' · ');
    return `<button type="button" class="dup" role="radio" data-keep="${esc(it.id)}" aria-checked="${st.pick===it.id}">${coverHTML(it)}<span><b>${esc(it.title)}</b>${meta?`<small>${esc(meta)}</small>`:''}<small>${esc(tagList(it).join(', ')||'No tags')}</small>${it.notes?`<small>${esc(it.notes)}</small>`:''}<span class="keep">${st.pick===it.id?'Keep this one':'Remove'}</span></span></button>`}).join('')}</div>
  <label class="check"><input type="checkbox" id="dupMerge" ${st.merge?'checked':''}> Copy the tags, notes and favorite from the removed ${n===1?'one':'ones'} onto the one I keep</label>
  ${st.err?`<p class="err">${esc(st.err)}</p>`:''}
  <div class="acts"><button class="btn ${st.armed?'warn':'pri'}" data-act="dupRemove">${st.armed?`Tap again to remove ${n===1?'it':n+' items'}`:`Remove the other ${n===1?'one':n}`}</button><button class="btn soft" data-act="dupNot">Not duplicates</button><button class="btn soft" data-act="dupSkip">Skip for now</button></div>`);
}
async function dupRemove(){
  const st=dupState,g=st.groups[st.i];
  if(!st.armed){st.armed=true;st.err='';drawDup();return}
  st.armed=false;
  try{
    const saved=await api('/api/duplicates/resolve',{method:'POST',body:JSON.stringify({keep:st.pick,remove:g.filter(x=>x.id!==st.pick).map(x=>x.id),merge:st.merge})});
    g.forEach(x=>{if(x.id!==st.pick)items.delete(x.id)});items.set(saved.id,saved);render();
    st.removed+=g.length-1;st.i++;st.pick=null;st.err='';drawDup();
  }catch(e){st.err=e.message;drawDup()}
}
async function dupNot(){
  const st=dupState,g=st.groups[st.i];
  try{await api('/api/duplicates/ignore',{method:'POST',body:JSON.stringify({ids:g.map(x=>x.id)})});g.forEach(x=>{const it=items.get(x.id);if(it)items.set(x.id,{...it,dupOk:true})});st.kept++;st.i++;st.pick=null;st.armed=false;st.err='';drawDup()}
  catch(e){st.err=e.message;drawDup()}
}

/* ---- pick for us ---- */
let spinT=null;
function pick(){
  const list=filtered(),c=CATS[view.cat];
  if(!list.length){open(`<div class="dhead"><h2>Nothing to pick from</h2><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div><p>There are no ${esc(c.one)}s that match your filters. Clear a filter or add some first.</p>`);return}
  const choice=list[Math.floor(Math.random()*list.length)];
  const reduce=matchMedia('(prefers-reduced-motion:reduce)').matches;
  const final=()=>open(`<div class="dhead"><span class="count">Tonight's ${esc(c.one)}</span><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div>
    <div class="reveal" style="display:grid;gap:16px">${coverHTML(choice)}<h2>${esc(choice.title)}</h2>${subOf(choice)||choice.year?`<p class="sub" style="margin:0;color:var(--mute);font-weight:600">${esc([subOf(choice),choice.year].filter(Boolean).join(' · '))}</p>`:''}
    <div class="acts" style="justify-content:center"><button class="btn pri" data-act="tonight" data-id="${esc(choice.id)}">Let's do it</button><button class="btn soft" data-act="pick">Spin again</button><button class="btn soft" data-act="open" data-id="${esc(choice.id)}">Details</button></div></div>`);
  clearTimeout(spinT);
  if(reduce||list.length<3){final();return}
  let n=0;
  const tick=()=>{const r=list[Math.floor(Math.random()*list.length)];
    open(`<div class="dhead"><span class="count">Shuffling…</span><button class="x" data-act="close" aria-label="Close">${xIcon}</button></div><div class="reveal spin" style="display:grid;gap:16px">${coverHTML(r)}<h2>${esc(r.title)}</h2></div>`);
    if(++n<10)spinT=setTimeout(tick,60+n*22);else spinT=setTimeout(final,200)};
  tick();
}

/* ---- events ---- */
$('tabs').addEventListener('click',e=>{const t=e.target.closest('[data-cat]');if(!t)return;view.cat=t.dataset.cat;view.f={};saveView();render()});
$('filters').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.plus){view.plus=view.plus===b.dataset.plus?'':b.dataset.plus;saveView();renderFilters();renderGrid();return}
  if(b.dataset.t==='clear'){view.f={};view.fav=false;view.fresh=false;view.nocover=false;view.archived=false;view.plus=''}
  else if(b.dataset.t){view[b.dataset.t]=!view[b.dataset.t]}
  else{const g=b.dataset.g,v=b.dataset.v,a=view.f[g]||[];view.f[g]=a.includes(v)?a.filter(x=>x!==v):[...a,v]}
  saveView();renderFilters();renderGrid()});
$('q').addEventListener('input',e=>{view.q=e.target.value;saveView();renderGrid()});
$('grid').addEventListener('click',e=>{const a=e.target.closest('[data-act]');if(a){if(a.dataset.act==='add')showForm();if(a.dataset.act==='clear'){view.f={};view.fav=false;view.fresh=false;view.nocover=false;view.archived=false;view.plus='';view.q='';saveView();render()}return}
  const c=e.target.closest('.card');if(c)showDetail(c.dataset.id)});
$('addBtn').addEventListener('click',()=>showForm());
$('pickBtn').addEventListener('click',()=>pick());
$('toolsBtn').addEventListener('click',()=>showTools());
dlg.addEventListener('close',()=>{dupState=null;rev=null;col=null;clearTimeout(psnPoll);clearTimeout(spinT);clearTimeout(coverPoll);clearTimeout(steamPoll);delArm=null;if(draft?.preview)URL.revokeObjectURL(draft.preview);draft=null});
body.addEventListener('click',e=>{
  const fc=e.target.closest('[data-fcat]');if(fc){syncDraft();if(draft.cat!==fc.dataset.fcat){draft.cat=fc.dataset.fcat;draft.results=null;draft.picked=-1;draft.lerr=''}drawForm();return}
  const fg=e.target.closest('[data-fg]');if(fg){const g=fg.dataset.fg,v=fg.dataset.v,a=draft.tags[g]||[];draft.tags[g]=a.includes(v)?a.filter(x=>x!==v):[...a,v];fg.setAttribute('aria-pressed',draft.tags[g].includes(v));return}
  const pk=e.target.closest('[data-pick]');if(pk){pickResult(Number(pk.dataset.pick));return}
  const cl=e.target.closest('[data-col]');if(cl&&col){col.pick=cl.dataset.col;col.err='';drawCollections();return}
  const cd=e.target.closest('[data-cand]');if(cd&&rev){rev.delArm=false;reviewPick(Number(cd.dataset.cand));return}
  const kp=e.target.closest('[data-keep]');if(kp&&dupState){dupState.pick=kp.dataset.keep;dupState.armed=false;drawDup();return}
  const a=e.target.closest('[data-act]');if(!a)return;const id=a.dataset.id;
  switch(a.dataset.act){
    case'close':close();break;
    case'covers':startCovers(false);break;
    case'dups':startDups();break;
    case'colGo':colArchive(true);break;
    case'colUndo':colArchive(false);break;
    case'colBack':col.pick=null;col.done=null;col.err='';drawCollections();break;
    case'review':startReview();break;
    case'revSearch':reviewLoad($('rq')?.value||'');break;
    case'revSkip':rev.i++;reviewLoad();break;
    case'revDelete':reviewDelete();break;
    case'revPhoto':rev=null;showForm(id);break;
    case'tools':dupState=null;rev=null;col=null;showTools();break;
    case'dupRemove':dupRemove();break;
    case'dupNot':dupNot();break;
    case'dupSkip':dupState.skipped++;dupState.i++;dupState.pick=null;dupState.armed=false;dupState.err='';drawDup();break;
    case'steam':startSteam();break;
    case'psn':startPsn();break;
    case'coversAll':startCovers(true);break;
    case'look':lookup();break;
    case'saveMore':save(true);break;
    case'edit':showForm(id);break;
    case'open':clearTimeout(spinT);showDetail(id);break;
    case'pick':pick();break;
    case'fav':patch(id,{fav:!items.get(id)?.fav}).then(()=>showDetail(id));break;
    case'archive':{const it=items.get(id);if(!it)break;const on=!it.archived;close();patch(id,{archived:on}).then(()=>status(on?`Archived ${it.title}. Find it under Show → Archived.`:`${it.title} is back on your shelf.`,5000));break}
    case'tonight':patch(id,{played:today()}).then(()=>{close();status(`Enjoy ${items.get(id)?.title||'your night'}!`,4000)});break;
    case'del':del(id,a);break;
  }
});
body.addEventListener('keydown',e=>{if(e.target.id==='lq'&&e.key==='Enter'){e.preventDefault();lookup()}if(e.target.id==='rq'&&e.key==='Enter'){e.preventDefault();reviewLoad(e.target.value)}});
const useFile=f=>{if(!f||!draft)return;syncDraft();if(draft.preview)URL.revokeObjectURL(draft.preview);draft.file=f;draft.remote=null;draft.preview=URL.createObjectURL(f);drawForm()};
body.addEventListener('change',e=>{if(e.target.id==='dupMerge'&&dupState)dupState.merge=e.target.checked;if(e.target.id==='file')useFile(e.target.files?.[0]);if(e.target.id==='importFile'&&e.target.files?.[0])importFile(e.target.files[0]);if(e.target.id==='steamColFile'&&e.target.files?.[0])openSteamCollections(e.target.files[0])});
document.addEventListener('paste',e=>{if(!draft)return;const f=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'));if(f){e.preventDefault();useFile(f)}});
body.addEventListener('submit',e=>{e.preventDefault();save(false)});

/* ---- data ---- */
async function load(first){
  try{
    const list=await api('/api/items');
    const m=new Map();list.forEach(it=>m.set(it.id,it));items=m;loaded=true;status('');
    if(!draft&&!(dlg.open))render();else{renderTabs();renderFilters();renderGrid()}
  }catch(e){if(first){loaded=true;render()}status("Can't reach the server. Check that the tablet is on your home Wi-Fi and the NAS is on.")}
}
render();
status('Loading your shelf…');
api('/api/status').then(s=>{lookupOn=s.lookup||{};steamOn=!!s.steam;steamGridOn=!!s.steamgrid;psnOn=!!s.psn;if(loaded)renderGrid()}).catch(()=>{});
load(true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
setInterval(()=>{if(!document.hidden&&!draft)load()},30000);
}
