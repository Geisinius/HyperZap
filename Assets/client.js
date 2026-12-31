(() => {
  'use strict';
  // A slot loads the unchanged Jellyfin Web app, including its configured skin.
  if (window.frameElement?.hasAttribute('data-jt-slot')) {
    window.frameElement.jtBind?.(window);
    return;
  }
  const route = '#/home?jellytok=1';
  const max = 5;
  const tr=(de,en)=>/^de(?:-|$)/i.test(document.documentElement.lang || navigator.language) ? de : en;
  const $ = (s, root = document) => root.querySelector(s);
  const make = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  function button(icon, label, action) {
    const b = make('button', '', 'paper-icon-button-light');
    b.append(make('span',icon,'material-icons'));
    b.title = label;
    b.setAttribute('aria-label', label);
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); action(); };
    return b;
  }
  let key, api, queue = [], dialog, editing, index = 0, searchId = 0;
  let seconds = 60, auto = false, elapsed = 0, tickTimer, lastTick, lastWheel = -Infinity;
  let rotating = false, prefs = {}, host, pendingHost, playback;
  const players = new Map();
  // The selected queue entry always owns the visible player, including solo
  // playback. Menu-only sessions have no player until the user starts one.
  const current = () => players.get(queue[index]);
  const enabledCount = () => queue.filter(q=>!q.suspended).length;
  function nextIndex(direction) {
    for (let step=1;step<=queue.length;step++) {
      const i=(index+step*direction+queue.length)%queue.length;
      if (!queue[i].suspended) return i;
    }
    return -1;
  }
  const firstIndex = () => queue[index]?.suspended ? nextIndex(1) : index;
  const docOf = p => p.native ? document : p.frame.contentDocument;
  function focusPlayer(p) {
    if (!p) return;
    if (p.native) {
      window.focus();
      dialog.focus({preventScroll:true});
    } else {
      p.frame.focus({preventScroll:true});
      p.frame.contentWindow?.focus();
    }
  }
  function compatible(a) {
    const ua = navigator.userAgent;
    return /^(Jellyfin Web|Jellyfin%20Web)$/i.test(a?.appName?.()) &&
      !window.NativeShell && !window.Android && !window.tizen && !window.webOS &&
      !/SMART-TV|SmartTV|Tizen|Web0S|webOS|HbbTV|Android TV|Fire TV|AFT\w+|CrKey|iPhone|iPad|iPod|;\s*wv\)/i.test(ua) &&
      !(navigator.platform==='MacIntel' && navigator.maxTouchPoints>1) &&
      !document.documentElement.classList.contains('layout-tv') &&
      !!window.webpackChunk && !!window.HTMLDialogElement?.prototype.showModal &&
      'inert' in HTMLElement.prototype && !!window.IntersectionObserver;
  }
  function store(name,value) {
    try { localStorage.setItem(name,value); }
    catch { notice(tr('Browserspeicher nicht verfügbar – Änderungen gelten nur bis zum Neuladen.','Browser storage unavailable. Changes last until the page reloads.')); }
  }
  const save = () => {
    if (key) store(key,JSON.stringify({queue,index,seconds}));
  };
  function loadDuration(fallback) {
    // Keep an older open tab from overwriting a newly chosen duration on close.
    let value;
    try { value = localStorage.getItem(`${key}:interval`); } catch {}
    return Math.max(1,Math.min(3600,Math.round(Number(value ?? fallback) || 60)));
  }
  function durationInputs(d) {
    const minutes = $('.jt-minutes',d), rest = $('.jt-seconds',d);
    const display = () => {
      minutes.value = Math.floor(seconds/60);
      rest.value = seconds%60;
    };
    const update = (value) => {
      seconds = Math.max(1,Math.min(3600,value));
      elapsed = 0;
      store(`${key}:interval`,String(seconds));
    };
    minutes.oninput = rest.oninput = () => {
      const whole = el => Math.max(0,Math.trunc(el.valueAsNumber || 0));
      update(whole(minutes)*60 + whole(rest));
    };
    for (const [field,step] of [[minutes,60],[rest,1]]) {
      field.addEventListener('wheel',e=>{
        if (e.ctrlKey || !e.deltaY) return;
        e.preventDefault();
        const change = -Math.sign(e.deltaY)*step;
        if (step===60 && seconds+change<0) return;
        update(seconds+change);
        display();
      },{passive:false});
    }
    $('.jt-duration',d).addEventListener('focusout',e=>{
      if (!e.currentTarget.contains(e.relatedTarget)) display();
    });
    display();
  }
  function notice(msg) {
    let toast = $('.jt-toast');
    if (!toast) {
      toast = make('div', '', 'jt-toast');
      toast.setAttribute('role','status');
      (dialog?.querySelector('dialog[open]') || dialog || document.body).append(toast);
    }
    toast.textContent = msg;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => toast.remove(), 2200);
  }
  function toggle(id, name, slot) {
    const i = slot ? queue.indexOf(slot) : queue.findIndex(q => q.id === id);
    if (i < 0 && queue.length >= max) return notice(tr('Rotation voll · Entferne zuerst einen Titel.','Rotation full. Remove a title first.'));
    const before = queue[index];
    if (i >= 0) {
      if (players.get(queue[i])===current() && current()) return notice(tr('Zum Entfernen zuerst einen anderen Titel wählen.','Switch to another title before removing this one.'));
      release(queue[i]);
      queue.splice(i,1);
    } else queue.push({id,name});
    index = Math.max(0, queue.indexOf(before));
    if (pendingHost && queue.length<max) attachHost();
    if (rotating && enabledCount()<2) disable();
    else if (rotating && i<0 && !players.has(queue.at(-1))) prepare(queue.at(-1));
    save();
    if (dialog) renderQueue();
    else notice(`${i < 0 ? tr('Hinzugefügt','Added') : tr('Entfernt','Removed')} · HyperZap ${queue.length}/5`);
    updateButtons();
  }
  function clearQueue() {
    disable();
    const keep=current()?.item;
    queue=keep?[keep]:[];
    index=0;
    if (pendingHost) attachHost();
    save();
    updateButtons();
    renderQueue();
  }
  function updateButtons() {
    for (const b of document.querySelectorAll('[data-jt-id]')) {
      const on = queue.some(q => q.id === b.dataset.jtId);
      const icon = on ? 'check' : 'add';
      if (b.textContent !== icon) b.firstElementChild.textContent = icon;
      b.title = on ? tr('Aus HyperZap entfernen','Remove from HyperZap') : tr('Zur HyperZap-Rotation hinzufügen','Add to HyperZap');
      b.setAttribute('aria-label',b.title);
      b.setAttribute('aria-pressed',String(on));
    }
  }
  function addButton(id,name) {
    const b = button('add',tr('Zur HyperZap-Rotation hinzufügen','Add to HyperZap'),() => toggle(id,name));
    b.dataset.jtId = id;
    return b;
  }
  function label(item) {
    return item.SeriesName ? `${item.SeriesName} · S${item.ParentIndexNumber ?? '?'} E${item.IndexNumber ?? '?'} · ${item.Name}` : item.Name;
  }
  // Query each saved slot, including suspended ones. A player already on
  // screen owns its live position. Ignore late replies after a session change.
  const progress = new WeakMap();
  async function refreshProgress(item,owner) {
    const id=item.id;
    try {
      const meta=await api.getItem(api.getCurrentUserId(),id);
      if (dialog!==owner || !queue.includes(item) || item.id!==id || players.has(item)) return;
      const ticks=meta.UserData?.PlaybackPositionTicks;
      if (!Number.isFinite(ticks)) return;
      item.time=ticks/1e7;
      progress.set(item,meta.RunTimeTicks ? Math.round(100*ticks/meta.RunTimeTicks) : 0);
      save();
      const row=$('.jt-list',owner).children[queue.indexOf(item)];
      const info=row && $('.jt-progress',row);
      if (info) info.textContent=` · ${progress.get(item)} %`;
    } catch { /* Retry at playback using the player's own API. */ }
  }
  function suspend(item) {
    const slot=players.get(item);
    if (!queue.includes(item) || (slot && slot===current()) ||
        (!item.suspended && enabledCount()<=1)) return;
    item.suspended=!item.suspended;
    if (item.suspended) {
      // Keep loaded inactive players paused until the rotation ends.
      // Stopping the original Jellyfin player also navigates its document.
      if (slot) pause(slot);
      if (rotating && enabledCount()<2) disable();
      if (!current() && queue[index]===item) index=nextIndex(1);
    } else if (rotating) {
      if (!slot) prepare(item);
    }
    else refreshProgress(item,dialog);
    save(); renderQueue();
  }
  function showCurrentVideo() {
    const row=$('.jt-current',dialog);
    const meta=pendingHost?.meta || (!current() && localVideo()?.meta);
    const missing=meta && !queue.some(q=>q.id===meta.Id);
    row.hidden=!missing;
    if (!missing) return;
    row.textContent=`${tr('Aktuelles Video','Current video')}: ${label(meta)} · ${queue.length>=max?tr('Platz freigeben','Free a slot'):tr('+ Hinzufügen','+ Add')}`;
    row.onclick=()=>{
      if (queue.length>=max) return tab('queue');
      if (!current() && !pendingHost) pendingHost=localVideo();
      if (pendingHost) attachHost();
      renderQueue();
    };
  }
  function renderQueue() {
    showCurrentVideo();
    const list = $('.jt-list',dialog);
    list.replaceChildren();
    const pending=$('.jt-pending',dialog);
    pending.hidden=!pendingHost;
    pending.textContent=pendingHost
      ? `${tr('Aktuelles Video','Current video')}: ${label(pendingHost.meta)}. ${tr('Alle fünf Plätze sind belegt. Entferne einen Titel, um dieses Video aufzunehmen.','All five slots are full. Remove a title to add this video.')}`
      : '';
    $('.jt-list-tools',dialog).hidden = !queue.length;
    const clear=$('.jt-clear',dialog);
    clear.lastChild.textContent=current() || pendingHost ? tr('Andere entfernen','Remove others') : tr('Liste leeren','Clear list');
    clear.disabled=!!current() && queue.length===1;
    $('.jt-count',dialog).textContent = `${queue.length} / 5`;
    const power=$('.jt-power',dialog);
    power.textContent=rotating ? tr('Aus','Off') : 'Start';
    power.setAttribute('aria-pressed',String(rotating));
    power.disabled=!rotating && (enabledCount()<2 || !!pendingHost);
    if (!queue.length) list.append(make('p',tr('Füge Videos hinzu, um eine Rotation zu starten.','Add videos to start a rotation.')));
    queue.forEach((q,i) => {
      const row = make('div','','jt-row listItem');
      const name = make('button',q.name,'jt-name listItemBody emby-button button-flat');
      const slot = players.get(q);
      const selected = !!slot && slot===current();
      name.disabled = !!q.suspended || enabledCount() < 2 || !!pendingHost;
      row.classList.toggle('jt-suspended',!!q.suspended);
      if (selected) {
        row.setAttribute('aria-current','true');
        name.append(make('small',tr('Aktuelles Video','Current video'),'jt-state'));
      }
      const video = slot?.video;
      const percent=video?.duration && Number.isFinite(video.duration)
        ? Math.round(100*video.currentTime/video.duration) : progress.get(q);
      name.append(make('small',percent==null?'':` · ${percent} %`,'jt-progress'));
      if (q.suspended) name.append(make('small',tr('Ausgesetzt','Suspended'),'jt-state'));
      name.onclick = () => start(i);
      const img = make('img');
      img.alt = ''; img.loading = 'lazy';
      img.onerror=()=>img.remove();
      img.src = api.getScaledImageUrl(q.id,{type:'Primary',maxWidth:96});
      row.append(img,name);
      const up=button('arrow_upward',tr('Nach oben','Move up'),() => {
        const from=queue.indexOf(q);
        if (from<=0) return;
        const keep = queue[index];
        [queue[from-1],queue[from]]=[q,queue[from-1]];
        index = queue.indexOf(keep);
        save(); renderQueue();
      });
      up.disabled=i===0;
      const skip=button(q.suspended?'play_arrow':'pause',q.suspended?tr('Wieder aufnehmen','Resume'):tr('Aussetzen','Suspend'),()=>suspend(q));
      skip.disabled=selected || (!q.suspended && enabledCount()<=1);
      skip.setAttribute('aria-pressed',String(!!q.suspended));
      const remove=button('close',tr('Entfernen','Remove'),() => toggle(q.id,q.name,q));
      remove.disabled=selected;
      if (selected) {
        skip.title=remove.title=tr('Aktuelles Video – zuerst den Titel wechseln','Current video – switch to another title first');
      }
      row.append(up,skip,remove);
      list.append(row);
    });
  }
  const searches = new Map();
  let posters;
  async function suggestions() {
    const user=api.getCurrentUserId();
    const get=(path,args)=>api.getJSON(api.getUrl(path,{UserId:user,Limit:12,ImageTypeLimit:1,
      EnableImageTypes:'Primary',EnableTotalRecordCount:false,...args}));
    const groups=await Promise.allSettled([
      get('UserItems/Resume',{MediaTypes:'Video'}),
      get('Shows/NextUp',{}),
      get(`Users/${user}/Items/Latest`,{IncludeItemTypes:'Movie,Episode,Video',GroupItems:false})
    ]);
    if(groups.every(g=>g.status==='rejected')) throw Error('Suggestions');
    const seen=new Set(),Items=[];
    for(const [section,g] of groups.entries()) {
      if(g.status!=='fulfilled') continue;
      let count=0;
      for(const item of g.value.Items || g.value) {
        if(!item.Id || seen.has(item.Id) || !['Movie','Video','Episode','Series'].includes(item.Type)) continue;
        seen.add(item.Id); Items.push({...item,section});
        if(++count===4) break;
      }
    }
    return {Items};
  }
  function lookup(term,series) {
    const id = series ? `series:${series}` : `term:${term}`;
    const cached = searches.get(id);
    if (cached && performance.now()<cached.until) return cached.request;
    const params = {UserId:api.getCurrentUserId(),Recursive:true,Limit:50,
      EnableTotalRecordCount:false,EnableUserData:false,ImageTypeLimit:1,EnableImageTypes:'Primary',
      IncludeItemTypes:series ? 'Episode' : 'Movie,Episode,Video,Series',
      SortBy:series ? 'SortName' : 'DateCreated',SortOrder:series ? 'Ascending' : 'Descending'};
    if (series) params.ParentId = series;
    else if (term) params.SearchTerm = term;
    const request = term || series ? api.getJSON(api.getUrl('Items',params)) : suggestions();
    searches.delete(id);
    searches.set(id,{request,until:performance.now()+30000});
    if (searches.size>12) searches.delete(searches.keys().next().value);
    request.catch(()=>{if (searches.get(id)?.request===request) searches.delete(id);});
    return request;
  }
  async function search(series) {
    const seq = ++searchId;
    const results = $('.jt-results',dialog);
    const term = $('.jt-search',dialog).value.trim();
    results.textContent = tr('Wird geladen …','Loading …');
    try {
      const {Items} = await lookup(term,series);
      if (seq !== searchId) return;
      results.replaceChildren();
      results.scrollTop = 0;
      posters?.disconnect();
      posters = new IntersectionObserver(entries=>{
        for (const {target,isIntersecting} of entries) if (isIntersecting) {
          target.src = target.dataset.src;
          posters.unobserve(target);
        }
      },{root:results,rootMargin:'100px'});
      if (series) {
        const back = make('button',tr('‹  Zurück zur Suche','‹  Back to search'),'jt-name');
        back.onclick = () => search();
        results.append(back);
      }
      if (!Items.length) results.append(make('p',tr('Keine Treffer','No results')));
      const headings=[tr('Weiterschauen','Continue Watching'),tr('Als Nächstes','Next Up'),tr('Zuletzt hinzugefügt','Recently Added')];
      let section;
      for (const item of Items) {
        if(item.section!==section){
          section=item.section;
          results.append(make('h3',headings[section],'sectionTitle'));
        }
        const row = make('div','','jt-row listItem');
        const name = label(item);
        const text = make('button',name,'jt-name listItemBody emby-button button-flat');
        if (item.ImageTags?.Primary) {
          const img = make('img');
          img.alt = ''; img.decoding = 'async';
          img.dataset.src = api.getScaledImageUrl(item.Id,{type:'Primary',maxWidth:100,tag:item.ImageTags.Primary});
          posters.observe(img);
          row.append(img);
        }
        row.append(text);
        if (item.Type === 'Series') {
          text.onclick = () => search(item.Id);
          row.append(button('chevron_right',tr('Folgen anzeigen','Show episodes'),text.onclick));
        } else {
          text.onclick = () => toggle(item.Id,name);
          row.append(addButton(item.Id,name));
        }
        results.append(row);
      }
      updateButtons();
    } catch { if (seq === searchId) results.textContent = tr('Bibliothek konnte nicht geladen werden.','Could not load the library.'); }
  }

  // Resolve Jellyfin Web 12.4 singletons without hard-coding webpack module IDs.
  function singleton(win,marker,matches) {
    let runtime;
    win.webpackChunk.push([[`jt-${Date.now()}`],{},r=>{runtime=r;}]);
    for (const [id,factory] of Object.entries(runtime.m)) {
      if (!factory.toString().includes(marker)) continue;
      const instance = Object.values(runtime(id)).find(matches);
      if (instance) return instance;
    }
  }
  async function refreshHome(owner) {
    searches.delete('term:');
    if (owner!==key || !api || owner!==`jellytok:${api.serverId()}:${api.getCurrentUserId()}`) return;
    // The parent page never sees the embedded players' playbackstop events.
    const client = singleton(window,'jellyfin-query-cache',x=>x?.invalidateQueries);
    const user = api.getCurrentUserId();
    await client?.invalidateQueries({refetchType:'none',predicate:({queryKey:[scope,id,type,params]})=>
      scope==='User' && id===user && (type==='NextUp' ||
        (type==='ResumeItems' && params?.mediaTypes?.includes('Video')))});
    if (owner!==key || dialog) return;
    for (const row of document.querySelectorAll('.homePage .itemsContainer[data-monitor="videoplayback,markplayed"]'))
      row.notifyRefreshNeeded?.(true);
  }
  const active = p => p === current() && !document.hidden;
  const alive = p => players.get(p.item) === p;
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen();
        if (dialog) dialog.dataset.fullscreen='1';
      }
    } catch { notice(tr('Vollbild hier nicht verfügbar','Fullscreen unavailable')); }
  }
  function pause(p) {
    if (!p?.video) return;
    p.video.pause();
    if (!p.video.ended && p.video.readyState && p.video.currentTime > 0) p.item.time = p.video.currentTime;
  }
  function resume(p) {
    if (!active(p) || !p.video) return;
    if (p.quiet) {
      p.video.muted = p.wasMuted;
      p.quiet = false;
    }
    if (p.video.paused) p.video.play().catch(()=>{ if (alive(p)) p.blocked = true; });
  }
  function release(item) {
    const p = players.get(item);
    if (!p) return;
    players.delete(item);
    pause(p);
    if (p.native) {
      host = null;
      if (dialog?.dataset.hasFrames && location.hash.startsWith('#/video')) {
        // The frames share browser history. Let Jellyfin stop on viewhide:
        // pm.stop() would go back in the *visible* iframe instead.
        dialog.dataset.origin='#/home';
        location.replace('#/home');
        return;
      }
      try { Promise.resolve(p.pm.stop()).catch(()=>{}); } catch {}
      return;
    }
    // Let Jellyfin report Stopped and release its transcode before unloading.
    p.frame.inert = true;
    p.frame.classList.remove('jt-active');
    // A player's stop() can traverse the shared history of another slot.
    // Leave only this frame's video view; Jellyfin reports Stopped on hide.
    const loc=p.frame.contentWindow?.location;
    if (loc?.hash.startsWith('#/video')) loc.replace('#/home');
    // A frame already on its home page has left playback. Calling stop()
    // there can pop the next entry from the shared browser history.
    setTimeout(()=>p.frame.remove(),500);
  }
  function identify(p) {
    const player = p.pm?.getCurrentPlayer();
    const next = player && p.pm.currentItem(player);
    if (!next?.Id || !['Episode','Movie','Video'].includes(next.Type)) return;
    if (p.item.id !== next.Id) {
      p.item.id = next.Id;
      p.item.name = label(next);
      p.item.time = 0;
      if (p.frame) p.frame.title = p.item.name;
      if (p === current()) elapsed = 0;
      save(); updateButtons();
      if (editing) renderQueue();
    }
  }
  function prepare(item) {
    dialog.dataset.hasFrames='1';
    const frame = make('iframe');
    const p = {frame,item,created:performance.now()};
    players.set(item,p);
    frame.dataset.jtSlot = '';
    frame.inert = !active(p);
    frame.jtBind = w=>bindInput(w,p);
    frame.title = item.name;
    frame.allow = 'autoplay; fullscreen';
    frame.src = location.href.split('#')[0]+'#/home';
    frame.onload = async () => {
      if (!alive(p) || p.pm) return;
      try {
        const w = frame.contentWindow;
        const doc = frame.contentDocument;
        for (let attempt=0;attempt<150;attempt++) {
          if (!alive(p)) return;
          if (w.ApiClient?.getCurrentUserId?.() && doc.querySelector('.card,.homePage,.homeSectionsContainer')) break;
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        if (!alive(p) || w.ApiClient?.getCurrentUserId() !== api.getCurrentUserId() ||
            w.ApiClient.serverId() !== api.serverId()) return;
        p.pm = singleton(w,'_playNextAfterEnded',x=>x?.getCurrentPlayer && x?.play && x?.currentItem);
        if (!p.pm) throw Error('Jellyfin-Player nicht gefunden');
        // Fullscreen must contain the entire rotation, including the other frames.
        p.pm.toggleFullscreen = toggleFullscreen;
        p.pm.isFullscreen = () => !!document.fullscreenElement;
        doc.addEventListener('ended',e=>{
          if (e.target.tagName !== 'VIDEO' || !alive(p)) return;
          p.item.time = 0;
          p.endedAt = performance.now();
        },true);
        doc.addEventListener('play',e=>{
          const v = e.target;
          if (v.tagName !== 'VIDEO') return;
          if (!alive(p)) return v.pause();
          p.video = v;
          if (!active(p) && !p.quiet) {
            p.wasMuted = v.muted;
            p.quiet = true;
            v.muted = true;
          }
        },true);
        doc.addEventListener('playing',e=>{
          if (e.target.tagName !== 'VIDEO') return;
          if (!alive(p)) return e.target.pause();
          p.video = e.target;
          p.started = true;
          dialog.dataset.played = '1';
          p.endedAt = 0;
          p.blocked = false;
          p.error = false;
          // Allow Jellyfin's own first playing handler to mount the OSD.
          if (!active(p)) p.video.pause();
          else if (!editing) p.frame.focus();
          setTimeout(()=>{if(alive(p)) identify(p);},100);
        },true);
        const meta = await w.ApiClient.getItem(api.getCurrentUserId(),item.id);
        if (!alive(p)) return;
        if (!item.name || item.name==='Video' || meta.SeriesName) {
          item.name = label(meta);
          frame.title = item.name;
        }
        const ticks = meta.UserData?.PlaybackPositionTicks ?? Math.round((item.time||0)*1e7);
        item.time=ticks/1e7;
        await p.pm.play({ids:[item.id],serverId:api.serverId(),fullscreen:true,
          enableRemotePlayers:false,startPositionTicks:ticks});
      } catch {
        if (alive(p)) p.error = true;
      }
    };
    $('.jt-stage',dialog).append(frame);
  }
  function start(i,dir=0) {
    if (!dialog || !queue[i] || queue[i].suspended || enabledCount()<2 || pendingHost) return;
    const previous = current();
    if (previous && previous.item!==queue[i]) {
      if (previous.started && previous.video) previous.userPaused = previous.video.paused;
      pause(previous);
    }
    rotating = true;
    index = i; elapsed = 0; lastTick = performance.now();
    hidePanel();
    if (!current()) prepare(queue[i]);
    for (const item of queue) if (!item.suspended && !players.has(item)) prepare(item);
    const p = current();
    dialog.classList.toggle('jt-native',!!p.native);
    dialog.classList.remove('jt-solo');
    for (const slot of players.values()) {
      if (slot.frame) {
        slot.frame.classList.toggle('jt-active',slot===p);
        slot.frame.inert = slot!==p;
      }
      if (slot!==p) pause(slot);
    }
    if (dir && previous?.frame && p.frame && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const timing = {duration:185,easing:'ease-out'};
      previous.frame.animate([{opacity:1,transform:'translateY(0)'},{opacity:1,transform:`translateY(${-dir*100}%)`}],timing);
      p.frame.animate([{transform:`translateY(${dir*100}%)`},{transform:'translateY(0)'}],timing);
    }
    if (p!==previous && (prefs.autoplay!==false || !p.userPaused)) resume(p);
    focusPlayer(p);
    save(); tick();
  }
  function move(direction) {
    if (rotating && !editing) start(nextIndex(direction),direction);
  }
  function setAuto(enabled) {
    auto = enabled; elapsed = 0; lastTick = performance.now();
    $('.jt-auto',dialog).checked = auto;
    if (current()) controls(docOf(current()));
  }
  function tick() {
    const now = performance.now(), delta = Math.min(now-lastTick,500);
    lastTick = now;
    if (!dialog) return;
    if (location.hash!==dialog.dataset.origin) return sync();
    if (pendingHost) {
      const live=localVideo();
      if (live && live.meta.Id!==pendingHost.meta.Id) {
        pendingHost=live;
        attachHost();
        renderQueue();
      }
    }
    const p = current();
    if (!p) {
      if (!editing && !pendingHost) exit();
      return;
    }
    const doc = docOf(p);
    if (host && host!==p && !host.video.paused) pause(host);
    const v = doc?.querySelector('video');
    if (v) p.video = v;
    const osd = doc?.querySelector('#videoOsdPage .videoOsdBottom-maincontrols');
    if (osd && v) {
      identify(p);
      controls(doc);
    }
    if (editing) return;
    if (p.endedAt && !p.backPressed && now-p.endedAt>1800 && !p.pm?.getNextItem() && (!v || v.ended)) {
      p.endedAt = 0;
      if (!rotating) return exit();
      if (auto) {
        const next=nextIndex(1);
        release(p.item);
        start(next);
      } else {
        disable();
        release(p.item);
        dialog.classList.remove('jt-loading','jt-native');
        edit();
      }
      return;
    }
    if (osd && v) {
      p.hasOsd = true;
      p.missingSince = null;
    } else if (p.hasOsd) {
      p.missingSince ??= now;
      if (now-p.missingSince>2200) return exit();
    }
    const menu = [...(doc?.querySelectorAll('.dialog:not(.hide),[role="menu"],.actionSheet')||[])]
      .some(el=>el.offsetWidth && el.checkVisibility?.({visibilityProperty:true})!==false);
    const failed = p.error || (!p.hasOsd && now-p.created>25000);
    const needPlay = p.blocked || (!p.started && v?.paused && v.readyState>=2);
    const loading = !p.hasOsd || failed || needPlay;
    // A hidden stage cannot accept focus when the first playing event fires.
    const reveal = !loading && dialog.classList.contains('jt-loading');
    dialog.classList.toggle('jt-loading',loading);
    if (reveal && !dialog.querySelector('aside:focus-within')) focusPlayer(p);
    dialog.classList.toggle('jt-hide',!loading && (menu ||
      (osd?.classList.contains('videoOsdBottom-hidden') && !(now < p.showUntil))));
    const msg = $('.jt-msg',dialog);
    const text = failed ? (rotating?tr('Erneut starten','Retry'):tr('Player schließen','Close player')) : needPlay ? tr('Wiedergabe starten','Play') : loading ? tr('Player wird geladen …','Loading player …') : '';
    if (msg.textContent !== text) msg.textContent = text;
    msg.disabled = !(failed || needPlay);
    const nextPrompt = doc?.querySelector('.upNextContainer:not(.hide)')?.offsetWidth;
    if (rotating && auto && active(p) && !p.backPressed && !loading && !menu && !nextPrompt && v && !v.paused && !v.seeking && v.readyState>=3) {
      elapsed += delta;
      if (elapsed>=seconds*1000) return move(1);
    }
    const left = Math.ceil(seconds-elapsed/1000);
    const countdown = left < 60 ? `${left} s` : `${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`;
    const preview=now<(p.intervalUntil||0);
    const title = rotating ? `${index+1}/${queue.length}`+(auto || preview ? ` · ${countdown}` : '') : '';
    const counter = $('.jt-position',doc);
    if (counter && counter.textContent !== title) counter.textContent = title;
  }
  // Use the existing Jellyfin OSD in the document that owns this player.
  function canStart(doc) {
    if (pendingHost) return false;
    if (current() || doc!==document) return enabledCount()>=2;
    const id=localVideo()?.meta.Id;
    if(!id) return false;
    const item=queue.find(q=>q.id===id);
    return (!!item || queue.length<max) && enabledCount()+(item && !item.suspended ? 0 : 1)>=2;
  }
  function controls(doc) {
    const bars = [...(doc?.querySelectorAll('#videoOsdPage .videoOsdBottom-maincontrols') || [])];
    const bar = bars.find(el=>el.offsetWidth) || bars.at(-1);
    if (!bar) return;
    const anchor = $('.btnSubtitles',bar) || $('.btnAudio',bar) || $('.btnFullscreen',bar);
    if (!anchor) return;
    if (!$('.jt-manage',bar) || !$('.jt-clock',bar) || !$('.jt-switch',bar)) {
      bar.querySelectorAll('.jt-manage,.jt-clock,.jt-switch').forEach(el=>el.remove());
      function add(icon,title,cls,action) {
        const b = doc.createElement('button');
        b.className=`paper-icon-button-light autoSize ${cls}`;
        b.title=title;
        b.setAttribute('aria-label',title);
        const glyph=doc.createElement('span');
        glyph.className=`xlargePaperIconButton material-icons ${icon}`;
        glyph.setAttribute('aria-hidden','true');
        b.append(glyph);
        b.onclick=e=>{
          e.preventDefault(); e.stopPropagation();
          if (doc!==document && (!current() || docOf(current())!==doc)) return;
          if (cls==='jt-clock' && !rotating) return;
          if (cls==='jt-switch' && !rotating && !canStart(doc)) return;
          if (!dialog && !openNative()) return;
          action();
        };
        anchor.before(b);
        return b;
      }
      add('video_library','HyperZap','jt-manage',edit);
      const clock=add('timer',tr('Autoscroll umschalten · Scrollen ändert die Dauer','Toggle auto-switching · Scroll to adjust the interval'),'jt-clock',()=>{
        if (!rotating) return;
        setAuto(!auto); focusPlayer(current());
      });
      clock.append(make('small','','jt-position'));
      add('power_settings_new',tr('HyperZap ein- oder ausschalten','Toggle HyperZap'),'jt-switch',switchPower);
    }
    const clock=$('.jt-clock',bar), power=$('.jt-switch',bar);
    clock.classList.toggle('hide',!rotating);
    power.classList.toggle('hide',!rotating && !canStart(doc));
    for (const b of [power,$('.jt-manage',bar),clock]) {
      const on=String(b===clock ? auto && rotating : rotating);
      if (b.getAttribute('aria-pressed')!==on) b.setAttribute('aria-pressed',on);
    }
  }
  function attachHost() {
    const {pm,video,meta}=pendingHost;
    let item=queue.find(q=>q.id===meta.Id && !q.suspended) || queue.find(q=>q.id===meta.Id);
    if (!item && queue.length>=max) return;
    if (!item) {
      item={id:meta.Id,name:label(meta)};
      queue.unshift(item);
    }
    item.suspended=false;
    item.name=label(meta);
    index=queue.indexOf(item);
    host={item,native:true,pm,video,started:true,hasOsd:true,created:performance.now()};
    players.set(item,host);
    pendingHost=null;
    save();
    updateButtons();
  }
  function localVideo() {
    const video=$('video.htmlvideoplayer:not([hidden])') || $('video:not([hidden])');
    if (!video) return;
    playback ||= singleton(window,'_playNextAfterEnded',x=>x?.getCurrentPlayer && x?.play && x?.currentItem);
    const player=playback?.getCurrentPlayer();
    const meta=player?.isLocalPlayer && playback.currentItem(player);
    if (meta?.Id && ['Episode','Movie','Video'].includes(meta.Type)) return {pm:playback,video,meta};
  }
  function openNative() {
    pendingHost=localVideo();
    if (!pendingHost) return false;
    attachHost();
    open(true);
    return true;
  }
  function switchPower() {
    if (rotating) {
      disable();
      hidePanel();
    } else if (enabledCount()>=2 && !pendingHost) start(firstIndex());
  }
  function disable() {
    rotating=false;
    setAuto(false);
    dialog.classList.add('jt-solo');
    const keep=current();
    for (const item of players.keys()) if (item!==keep?.item) release(item);
    save();
  }
  function tab(name) {
    for (const page of dialog.querySelectorAll('[data-page]')) page.hidden=page.dataset.page!==name;
    for (const b of dialog.querySelectorAll('[data-tab]')) {
      const on=b.dataset.tab===name;
      b.classList.toggle('emby-tab-button-active',on);
      b.setAttribute('aria-selected',String(on));
    }
    if (name==='add') {
      showCurrentVideo();
      search();
      $('.jt-search',dialog).focus();
    }
  }
  function edit() {
    editing=true;
    dialog.classList.toggle('jt-in-player',!!current() || !!pendingHost);
    dialog.classList.add('jt-edit');
    renderQueue();
    const panel=$('.jt-panel',dialog);
    if (!panel.open) panel.showModal();
    tab('queue');
  }
  function hidePanel() {
    editing=false;
    dialog.classList.remove('jt-edit');
    $('.jt-panel',dialog).close();
    lastTick=performance.now();
    focusPlayer(current());
    if (!rotating && (host || pendingHost)) {
      // Return the original player to Jellyfin without calling pause/play/stop.
      if (host) {
        // Jellyfin owns further progress once the rotation is off.
        delete host.item.time;
        players.delete(host.item);
      }
      host=pendingHost=null;
      close();
      controls(document);
    }
  }
  function dismiss() {
    if (current() || pendingHost) hidePanel();
    else exit();
  }
  function close() {
    if (!dialog) return;
    editing = rotating = auto = false; searchId++; clearInterval(tickTimer);
    posters?.disconnect();
    $('.jt-panel',dialog).close();
    for (const item of players.keys()) release(item);
    host=pendingHost=null;
    save();
    const old = dialog, owner = key;
    dialog = null;
    old.close(); old.removeAttribute('id');
    // Only closing frames need time to report Stopped. Discard old controls
    // immediately, even when the menu is reopened in the same animation.
    for (const child of [...old.children]) if (!child.matches('.jt-stage')) child.remove();
    if (!old.querySelector('iframe')) old.remove();
    setTimeout(()=>{
      old.remove();
      if (old.dataset.played) refreshHome(owner).catch(()=>console.warn('HyperZap: Startseite konnte nicht aktualisiert werden.'));
    },550);
    if (old.dataset.fullscreen && document.fullscreenElement === document.documentElement)
      document.exitFullscreen().catch(()=>{});
  }
  function exit() {
    close();
    if (location.hash === route) location.replace('#/home');
  }
  function open(native=false) {
    const d = dialog = make('dialog');
    d.id = 'jt';
    d.className = 'jt-solo'+(native?' jt-native':'');
    d.dataset.origin=location.hash;
    d.setAttribute('aria-label','HyperZap');
    d.innerHTML = `<div class="jt-stage"></div>
      <dialog class="jt-panel dialog actionSheet actionSheetContent opened" aria-label="${tr('HyperZap bearbeiten','Edit HyperZap')}">
      <header><h2><span class="material-icons" aria-hidden="true">video_library</span> HyperZap</h2><button class="jt-power emby-button raised">Start</button></header>
      <nav role="tablist">
        <button role="tab" class="emby-tab-button" data-tab="queue">Rotation</button>
        <button role="tab" class="emby-tab-button" data-tab="add">${tr('Hinzufügen','Add')}</button>
        <button role="tab" class="emby-tab-button" data-tab="prefs">${tr('Optionen','Options')}</button>
      </nav>
      <main class="actionSheetScroller scrollY">
      <section data-page="queue"><p class="jt-pending" role="status" hidden></p><div class="jt-list-tools">
        <small class="jt-count"></small>
        <button class="jt-clear emby-button button-flat"><span class="material-icons" aria-hidden="true">delete_sweep</span>${tr('Liste leeren','Clear list')}</button>
        </div><div class="jt-list"></div>
        <button class="jt-add emby-button button-flat"><span class="material-icons" aria-hidden="true">add</span>${tr('Video hinzufügen','Add video')}</button>
        <div class="jt-settings"><label><input type="checkbox" class="jt-auto"> ${tr('Autoscroll','Auto-switch')}</label>
        <div class="jt-duration" role="group" aria-label="${tr('Dauer pro Video','Time per video')}">
          <label><input class="emby-input jt-minutes" type="number" inputmode="numeric" min="0" max="60" aria-label="${tr('Minuten pro Video','Minutes per video')}"> ${tr('Min.','min')}</label>
          <label><input class="emby-input jt-seconds" type="number" inputmode="numeric" min="0" max="59" aria-label="${tr('Sekunden pro Video','Seconds per video')}"> ${tr('Sek.','sec')}</label>
        </div></div>
        </section>
        <section data-page="add" hidden><button class="jt-current jt-name emby-button button-flat" hidden></button>
        <div class="jt-searchbox"><input class="jt-search emby-input" type="search" placeholder="${tr('Filme, Serien und Folgen suchen','Search movies, shows and episodes')}" aria-label="${tr('Bibliothek durchsuchen','Search library')}"></div>
        <div class="jt-results"></div></section>
        <section data-page="prefs" hidden>
          <label><input type="checkbox" data-pref="autoplay"> ${tr('Beim Wechsel automatisch abspielen','Play automatically when switching')}</label>
          <p class="fieldDescription">${tr('Aus: Jeder Titel merkt sich während der Rotation, ob er pausiert war.','Off: Each title remembers whether it was paused during rotation.')}</p>
          <label><input type="checkbox" data-pref="plus"> ${tr('Plus auf Medienkarten anzeigen','Show plus button on media cards')}</label>
        </section></main></dialog>
      <button class="jt-msg raised emby-button"></button><aside></aside>`;
    const leave=button('close',tr('Player schließen','Close player'),exit);
    leave.classList.add('jt-leave');
    d.append(leave);
    $('header',d).append(button('close',tr('Fenster schließen','Close window'),dismiss));
    for (const input of d.querySelectorAll('input[type=checkbox]')) input.setAttribute('role','switch');
    $('.jt-power',d).onclick=switchPower;
    for (const b of d.querySelectorAll('[data-tab]')) b.onclick=()=>tab(b.dataset.tab);
    $('.jt-add',d).onclick=()=>tab('add');
    $('.jt-clear',d).onclick=clearQueue;
    for (const input of d.querySelectorAll('[data-pref]')) {
      input.checked=!!prefs[input.dataset.pref];
      input.onchange=()=>{
        prefs[input.dataset.pref]=input.checked;
        store(`${key}:options`,JSON.stringify(prefs));
        if (input.dataset.pref==='plus') syncCards();
      };
    }
    $('aside',d).append(button('keyboard_arrow_up',tr('Vorheriges Video','Previous video'),()=>move(-1)),
      button('keyboard_arrow_down',tr('Nächstes Video','Next video'),()=>move(1)));
    setAuto(false);
    $('.jt-auto',d).onchange = e=>setAuto(e.target.checked);
    seconds = loadDuration(seconds);
    durationInputs(d);
    $('.jt-msg',d).onclick = ()=>{
      const p = current();
      if (!p) return exit();
      if (p.error || performance.now()-p.created>25000 && !p.hasOsd) {
        if (!rotating) return exit();
        release(p.item); start(index);
      } else resume(p);
    };
    let timer;
    const input=$('.jt-search',d);
    const reset=button('cancel',tr('Suche leeren','Clear search'),()=>{
      input.value='';
      input.oninput();
      input.focus();
    });
    reset.hidden=true;
    input.after(reset);
    input.oninput = () => {
      reset.hidden=!input.value;
      searchId++;
      $('.jt-results',d).replaceChildren();
      clearTimeout(timer);
      const term = $('.jt-search',d).value.trim();
      if (!term || searches.has(`term:${term}`)) search();
      else timer = setTimeout(()=>{if(dialog===d && editing) search();},100);
    };
    const panel=$('.jt-panel',d);
    panel.oncancel=e=>{e.preventDefault();e.stopPropagation();dismiss();};
    panel.onclick=e=>{
      if (e.target!==panel) return;
      const r=panel.getBoundingClientRect();
      if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dismiss();
    };
    d.oncancel = e=>{e.preventDefault(); exit();};
    document.body.append(d);
    if (native) d.show();
    else d.showModal();
    lastTick = performance.now();
    tickTimer = setInterval(tick,200);
    if (!native) edit();
    for (const item of queue) if (!players.has(item)) refreshProgress(item,d);
  }
  function bindInput(win,slot) {
    // Session history is shared by the main document and ALL frames. Back
    // can land in a paused frame without changing the parent's hash.
    if (slot) {
      let enteredVideo=false;
      const onNavigation=e=>{
        if (!alive(slot) || !dialog) return;
        if (win.location.hash.startsWith('#/video')) {
          enteredVideo=true;
          return;
        }
        if (!enteredVideo && !e.oldURL?.includes('#/video')) return;
        if (slot.endedAt) return; // Normal completion is handled by tick().
        exit();
      };
      win.addEventListener('popstate',onNavigation,true);
      win.addEventListener('hashchange',onNavigation,true);
      win.addEventListener('pagehide',e=>{
        if (e.isTrusted && alive(slot) && dialog) exit();
      },true);
    }
    let touch;
    // Jellyfin focuses its pause button when the OSD finishes loading, even
    // inside a preloaded iframe. Never let it steal keys from the visible one.
    if (slot) win.addEventListener('focusin',()=>{
      if (alive(slot) && current() && slot!==current() && !editing) focusPlayer(current());
    });
    if (slot) win.addEventListener('pointermove',()=>{
      if (active(slot)) {
        slot.showUntil = performance.now()+2300;
        dialog?.classList.remove('jt-hide');
      }
    },true);
    const enabled = e => dialog && !editing && (!slot || active(slot)) &&
      !e.target.closest?.('input,select,textarea,.dialog:not(#jt),[role="menu"],.actionSheet');
    const consume = e=>{e.preventDefault(); e.stopImmediatePropagation();};
    win.addEventListener('keydown',e=>{
      if (slot && !alive(slot)) return;
      if (editing && e.key==='Escape') {
        consume(e); dismiss(); return;
      }
      if (!enabled(e)) return;
      const k = ({38:'ArrowUp',40:'ArrowDown',37:'ArrowLeft',39:'ArrowRight',13:'Enter'})[e.keyCode] || e.key;
      if (k==='Escape' || k==='GoBack' || e.keyCode===10009) exit();
      else if (!rotating) return;
      else if (k==='ArrowDown') move(1);
      else if (k==='ArrowUp') move(-1);
      else if (['Enter',' ','MediaPlayPause'].includes(k) && !e.target.closest?.('button')) current()?.pm?.playPause();
      else return;
      consume(e);
    },true);
    win.addEventListener('wheel',e=>{
      if (!rotating || !enabled(e) || e.ctrlKey) return;
      consume(e);
      if (e.target.closest?.('.jt-clock')) {
        if (!e.deltaY) return;
        seconds=Math.max(1,Math.min(3600,seconds-Math.sign(e.deltaY)));
        elapsed=0; lastTick=performance.now();
        current().intervalUntil=lastTick+1800;
        store(`${key}:interval`,String(seconds));
        $('.jt-minutes',dialog).value=Math.floor(seconds/60);
        $('.jt-seconds',dialog).value=seconds%60;
        tick(); return;
      }
      if (Math.abs(e.deltaY)<(e.deltaMode?1:8) || performance.now()-lastWheel<350) return;
      lastWheel = performance.now(); move(Math.sign(e.deltaY));
    },{passive:false,capture:true});
    win.addEventListener('touchstart',e=>{
      touch = rotating && enabled(e) && e.touches.length===1 && !e.target.closest?.('button,.sliderContainer') ? e.touches[0] : null;
    },{capture:true,passive:true});
    win.addEventListener('touchmove',e=>{
      if (touch && Math.abs(e.touches[0].clientY-touch.clientY)>12) consume(e);
    },{capture:true,passive:false});
    win.addEventListener('touchend',e=>{
      if (!touch || !enabled(e)) return;
      const end = e.changedTouches[0], y = touch.clientY-end.clientY;
      if (Math.abs(y)>45 && Math.abs(y)>Math.abs(touch.clientX-end.clientX)) { consume(e); move(Math.sign(y)); }
      touch = null;
    },{capture:true,passive:false});
    function isBack(target) {
      const button = target.closest?.('button');
      return target.closest?.('.headerBackButton,.btnBack') ||
        (button?.closest('.MuiToolbar-root') && button.querySelector('[data-testid="ArrowBackIcon"]'));
    }
    // Keep the frame under the pointer until the toolbar click has completed.
    win.addEventListener('pointerdown',e=>{
      const target = slot || host;
      if (!target || !active(target) || !e.isPrimary || e.button || !isBack(e.target)) return;
      const button = e.target.closest('button') || e.target;
      button.setPointerCapture(e.pointerId);
      target.backPressed = true;
      clearTimeout(target.backRelease);
      button.addEventListener('lostpointercapture',()=>{
        target.backRelease = setTimeout(()=>{target.backPressed=false;},300);
      },{once:true});
    },true);
    win.addEventListener('click',e=>{
      const target=slot || host;
      if (target && active(target) && isBack(e.target)) {
        consume(e);
        exit();
      }
    },true);
  }
  bindInput(window);
  document.addEventListener('click',e=>{
    if (!key || dialog || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey ||
        !e.target.closest?.('[data-jt-menu]')) return;
    e.preventDefault(); e.stopPropagation();
    open();
  },true);
  function warmLibrary(e) {
    if (key && !dialog && e.target.closest?.('[data-jt-menu]'))
      lookup('').catch(()=>{});
  }
  document.addEventListener('pointerover',warmLibrary);
  document.addEventListener('focusin',warmLibrary);
  let playerCheck;
  function sync() {
    clearTimeout(playerCheck);
    const a = window.ApiClient, user = a?.getCurrentUserId?.();
    const next = user && compatible(a) ? `jellytok:${a.serverId()}:${user}` : null;
    if (key !== next) {
      close();
      searches.clear();
      key = next; api = a;
      let state;
      try { state = JSON.parse(localStorage.getItem(key)); } catch {}
      prefs={autoplay:true,plus:false};
      try {
        const options=JSON.parse(localStorage.getItem(`${key}:options`));
        prefs.autoplay=options?.autoplay!==false;
        prefs.plus=options?.plus===true;
      } catch {}
      if(!prefs.plus) document.querySelectorAll('[data-jt-card]').forEach(b=>b.remove());
      queue = Array.isArray(state?.queue) ? state.queue.filter(q=>/^[a-f0-9-]{32,36}$/i.test(q?.id)).slice(0,max) : [];
      index = queue[state?.index] ? state.index : 0;
      seconds = loadDuration(state?.seconds);
      updateButtons();
    }
    if (!next) {
      document.querySelectorAll('[data-jt-menu],[data-jt-id],.jt-manage,.jt-clock,.jt-switch').forEach(el=>el.remove());
      return;
    }
    if (dialog && dialog.dataset.origin!==location.hash) {
      if (host) players.delete(host.item); // Jellyfin stops its own player on navigation.
      close();
    }
    if (!dialog && location.hash===route) open();
    if (dialog) return;
    if (location.hash.startsWith('#/video')) {
      // Playback metadata can arrive after the last DOM mutation. Jellyfin
      // can also rebuild its controls without changing the route.
      playerCheck=setTimeout(schedule,800);
      if (localVideo()) controls(document);
      else document.querySelectorAll('.jt-manage,.jt-clock,.jt-switch').forEach(el=>el.remove());
      return;
    }
    for (const searchLink of document.querySelectorAll('a.MuiIconButton-root[href="#/search"]')) {
      if (searchLink.parentElement.querySelector('.jt-mobile')) continue;
      const link = make('a','video_library','material-icons jt-mobile');
      link.dataset.jtMenu = 'mobile';
      link.title = 'HyperZap';
      link.setAttribute('aria-label','HyperZap');
      link.href = route;
      searchLink.before(link);
    }
    for (const fav of document.querySelectorAll('a.MuiButtonBase-root[href="#/home?tab=1"],.customMenuOptions')) {
      const drawer = fav.matches('.customMenuOptions');
      const parent = drawer ? fav : fav.parentElement;
      if (parent.querySelector('[data-jt-menu]')) continue;
      const link = make('a','',drawer?'navMenuOption lnkMediaFolder':fav.className);
      link.href = route;
      link.dataset.jtMenu = '1';
      link.innerHTML = '<span class="material-icons" aria-hidden="true">video_library</span> HyperZap';
      if (drawer) parent.append(link);
      else (parent.querySelector('[data-jb-menu]') || fav).after(link);
    }
    if (prefs.plus) syncCards();
  }
  function syncCards() {
    for(const b of document.querySelectorAll('[data-jt-card]')) {
      if(!prefs.plus || b.closest('[data-id]')?.dataset.id!==b.dataset.jtId) b.remove();
    }
    if(!prefs.plus) return;
    let added=false;
    for (const card of document.querySelectorAll(':is(.card,.listItem)[data-id]:is([data-type="Movie"],[data-type="Episode"],[data-type="Video"])')) {
      const box=$('.cardScalable,.listItemImage',card);
      if(!box || $('[data-jt-card]',box) || card.closest('#jt,.jb-probe')) continue;
      const name=$('.cardImageContainer',card)?.getAttribute('aria-label') || $('.cardText,.listItemBodyText',card)?.textContent || 'Video';
      const plus=addButton(card.dataset.id,name);
      plus.dataset.jtCard='';box.append(plus);added=true;
    }
    if(added) updateButtons();
  }
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(()=>{pending=false; sync();});
  }
  new MutationObserver(records=>{
    if (records.some(r=>r.target !== dialog && !dialog?.contains(r.target) && r.addedNodes.length)) schedule();
  }).observe(document.documentElement,{subtree:true,childList:true});
  window.addEventListener('hashchange',schedule);
  for (const event of ['loadedmetadata','playing']) document.addEventListener(event,e=>{
    if (e.target.tagName==='VIDEO') schedule();
  },true);
  // Jellyfin also dispatches pagehide for individual views inside the SPA.
  window.addEventListener('pagehide',e=>{if (e.isTrusted) close();});
  new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  window.addEventListener('pageshow',schedule);
  window.addEventListener('storage',schedule);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && current()) { pause(current()); save(); }
  });
  schedule();
})();
