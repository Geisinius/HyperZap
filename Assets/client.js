(() => {
  'use strict';
  // A slot loads the unchanged Jellyfin Web app, including its configured skin.
  if (window.frameElement?.hasAttribute('data-jt-slot')) {
    window.frameElement.jtBind?.(window);
    return;
  }
  const route = '#/home?jellytok=1';
  const max = 5;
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
  const players = new Map();
  const current = () => players.get(queue[index]);
  function store(name,value) {
    try { localStorage.setItem(name,value); }
    catch { notice('Browserspeicher nicht verfügbar – Änderungen gelten nur bis zum Neuladen.'); }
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
    const update = () => {
      const whole = el => Math.max(0,Math.trunc(el.valueAsNumber || 0));
      seconds = Math.max(1,Math.min(3600,whole(minutes)*60 + whole(rest)));
      elapsed = 0;
      store(`${key}:interval`,String(seconds));
    };
    minutes.oninput = rest.oninput = update;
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
      (dialog || document.body).append(toast);
    }
    toast.textContent = msg;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => toast.remove(), 2200);
  }
  function toggle(id, name, slot) {
    const i = slot ? queue.indexOf(slot) : queue.findIndex(q => q.id === id);
    if (i < 0 && queue.length >= max) return notice('Rotation voll · Entferne zuerst einen Titel.');
    const before = queue[index];
    if (i >= 0) {
      release(queue[i]);
      queue.splice(i,1);
    } else queue.push({id,name});
    index = Math.max(0, queue.indexOf(before));
    save();
    if (dialog) renderQueue();
    else notice(`${i < 0 ? 'Hinzugefügt' : 'Entfernt'} · JellyTok ${queue.length}/5`);
    updateButtons();
  }
  function updateButtons() {
    for (const b of document.querySelectorAll('[data-jt-id]')) {
      const on = queue.some(q => q.id === b.dataset.jtId);
      const icon = on ? 'check' : 'add';
      if (b.textContent !== icon) b.firstElementChild.textContent = icon;
      b.title = on ? 'Aus JellyTok entfernen' : 'Zur JellyTok-Rotation hinzufügen';
      b.setAttribute('aria-label',b.title);
      b.setAttribute('aria-pressed',String(on));
    }
  }
  function addButton(id,name) {
    const b = button('add','Zur JellyTok-Rotation hinzufügen',() => toggle(id,name));
    b.dataset.jtId = id;
    return b;
  }
  function label(item) {
    return item.SeriesName ? `${item.SeriesName} · S${item.ParentIndexNumber ?? '?'} E${item.IndexNumber ?? '?'} · ${item.Name}` : item.Name;
  }
  function renderQueue() {
    const list = $('.jt-list',dialog);
    list.replaceChildren();
    $('.jt-count',dialog).textContent = `${queue.length} / 5`;
    $('.jt-start',dialog).disabled = queue.length < 2;
    if (!queue.length) list.append(make('p','Wähle zwei bis fünf Videos aus. Mit dem Plus auf Jellyfin-Postern kannst du sie auch direkt hinzufügen.'));
    queue.forEach((q,i) => {
      const row = make('div','','jt-row');
      const name = make('button',q.name,'jt-name');
      name.disabled = queue.length < 2;
      name.onclick = () => start(i);
      row.append(make('small',String(i+1),'jt-number'),name);
      if (i) row.append(button('arrow_upward','Nach oben',() => {
        const keep = queue[index];
        queue.splice(i-1,0,...queue.splice(i,1));
        index = queue.indexOf(keep);
        save(); renderQueue();
      }));
      row.append(button('close','Entfernen',() => toggle(q.id,q.name,q)));
      list.append(row);
    });
  }
  const searches = new Map();
  let posters;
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
    const request = api.getJSON(api.getUrl('Items',params));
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
    results.textContent = 'Wird geladen …';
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
      },{rootMargin:'120px'});
      if (series) {
        const back = make('button','‹  Zurück zur Suche','jt-name');
        back.onclick = () => search();
        results.append(back);
      }
      if (!Items.length) results.append(make('p','Keine Treffer'));
      for (const item of Items) {
        const row = make('div','','jt-row');
        const name = label(item);
        const text = make('button',name,'jt-name');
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
          row.append(button('chevron_right','Folgen anzeigen',text.onclick));
        } else {
          text.onclick = () => toggle(item.Id,name);
          row.append(addButton(item.Id,name));
        }
        results.append(row);
      }
      updateButtons();
    } catch { if (seq === searchId) results.textContent = 'Bibliothek konnte nicht geladen werden.'; }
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
  const active = p => p === current() && !editing && !document.hidden;
  const alive = p => players.get(p.item) === p;
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen();
        if (dialog) dialog.dataset.fullscreen='1';
      }
    } catch { notice('Vollbild hier nicht verfügbar'); }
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
    // Let Jellyfin report Stopped and release its transcode before unloading.
    p.frame.inert = true;
    p.frame.classList.remove('jt-active');
    try { Promise.resolve(p.pm?.stop()).catch(()=>{}); } catch {}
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
      p.frame.title = p.item.name;
      if (p === current()) elapsed = 0;
      save(); updateButtons();
      if (editing) renderQueue();
    }
  }
  function prepare(item) {
    const frame = make('iframe');
    const p = {frame,item,created:performance.now()};
    players.set(item,p);
    frame.dataset.jtSlot = '';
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
          else p.frame.focus();
          setTimeout(()=>{if(alive(p)) identify(p);},100);
        },true);
        const meta = await w.ApiClient.getItem(api.getCurrentUserId(),item.id);
        if (!alive(p)) return;
        if (!item.name || item.name==='Video' || meta.SeriesName) {
          item.name = label(meta);
          frame.title = item.name;
        }
        const ticks = item.time > 0 ? Math.round(item.time*1e7) : meta.UserData?.PlaybackPositionTicks || 0;
        await p.pm.play({ids:[item.id],serverId:api.serverId(),fullscreen:true,
          enableRemotePlayers:false,startPositionTicks:ticks});
      } catch {
        if (alive(p)) p.error = true;
      }
    };
    $('.jt-stage',dialog).append(frame);
  }
  function start(i,dir=0) {
    if (queue.length<2) return;
    const previous = current();
    if (previous) pause(previous);
    index = i; editing = false; elapsed = 0; lastTick = performance.now();
    dialog.classList.remove('jt-edit','dialog');
    if (!current()) prepare(queue[i]);
    for (const item of queue) if (!players.has(item)) prepare(item);
    const p = current();
    for (const slot of players.values()) {
      slot.frame.classList.toggle('jt-active',slot===p);
      slot.frame.inert = slot!==p;
      if (slot!==p) pause(slot);
    }
    if (dir && previous && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const timing = {duration:185,easing:'ease-out'};
      previous.frame.animate([{opacity:1,transform:'translateY(0)'},{opacity:1,transform:`translateY(${-dir*100}%)`}],timing);
      p.frame.animate([{transform:`translateY(${dir*100}%)`},{transform:'translateY(0)'}],timing);
    }
    resume(p);
    p.frame.focus();
    save(); tick();
  }
  function move(direction) {
    if (dialog && !editing) start((index+direction+queue.length)%queue.length,direction);
  }
  function setAuto(enabled) {
    auto = enabled; elapsed = 0; lastTick = performance.now();
    $('.jt-auto',dialog).checked = auto;
    $('.jt-clock',dialog).setAttribute('aria-pressed',String(auto));
  }
  function tick() {
    const now = performance.now(), delta = Math.min(now-lastTick,500);
    lastTick = now;
    const p = current();
    if (!dialog || editing || !p) return;
    const doc = p.frame.contentDocument;
    const v = doc?.querySelector('video');
    if (v) p.video = v;
    const osd = doc?.querySelector('#videoOsdPage .videoOsdBottom-maincontrols');
    if (p.endedAt && !p.backPressed && now-p.endedAt>1800 && !p.pm?.getNextItem() && (!v || v.ended)) {
      p.endedAt = 0;
      release(p.item);
      if (auto) move(1);
      else edit();
      return;
    }
    if (osd && v) {
      p.hasOsd = true;
      p.missingSince = null;
      identify(p);
    } else if (p.hasOsd) {
      p.missingSince ??= now;
      if (now-p.missingSince>2200) p.error = true;
    }
    const menu = [...(doc?.querySelectorAll('.dialog:not(.hide),[role="menu"],.actionSheet')||[])]
      .some(el=>el.offsetWidth && el.checkVisibility?.({visibilityProperty:true})!==false);
    const failed = p.error || (!p.hasOsd && now-p.created>25000);
    const needPlay = p.blocked || (!p.started && v?.paused && v.readyState>=2);
    const loading = !p.hasOsd || failed || needPlay;
    // A hidden stage cannot accept focus when the first playing event fires.
    const reveal = !loading && dialog.classList.contains('jt-loading');
    dialog.classList.toggle('jt-loading',loading);
    if (reveal && !dialog.querySelector('aside:focus-within')) p.frame.focus();
    dialog.classList.toggle('jt-hide',!loading && (menu ||
      (osd?.classList.contains('videoOsdBottom-hidden') && !(now < p.showUntil))));
    const msg = $('.jt-msg',dialog);
    const text = failed ? 'Erneut starten' : needPlay ? 'Wiedergabe starten' : loading ? 'Player wird geladen …' : '';
    if (msg.textContent !== text) msg.textContent = text;
    msg.disabled = !(failed || needPlay);
    const nextPrompt = doc?.querySelector('.upNextContainer:not(.hide)')?.offsetWidth;
    if (auto && active(p) && !p.backPressed && !loading && !menu && !nextPrompt && v && !v.paused && !v.seeking && v.readyState>=3) {
      elapsed += delta;
      if (elapsed>=seconds*1000) return move(1);
    }
    const left = Math.ceil(seconds-elapsed/1000);
    const countdown = left < 60 ? `${left} s` : `${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`;
    const title = `${index+1}/${queue.length}`+(auto ? ` · ${countdown}` : '');
    if ($('.jt-position',dialog).textContent !== title) $('.jt-position',dialog).textContent = title;
  }
  function edit() {
    editing = true;
    for (const p of players.values()) pause(p);
    dialog.classList.add('jt-edit','dialog');
    renderQueue(); search();
    $('.jt-start',dialog).focus();
  }
  function close() {
    if (!dialog) return;
    editing = true; searchId++; clearInterval(tickTimer);
    posters?.disconnect();
    for (const item of players.keys()) release(item);
    save();
    const old = dialog, owner = key;
    dialog = null;
    old.close(); old.removeAttribute('id');
    setTimeout(()=>{
      old.remove();
      if (old.dataset.played) refreshHome(owner).catch(()=>console.warn('JellyTok: Startseite konnte nicht aktualisiert werden.'));
    },550);
    if (old.dataset.fullscreen && document.fullscreenElement === document.documentElement)
      document.exitFullscreen().catch(()=>{});
  }
  function exit() {
    close();
    if (location.hash === route) location.replace('#/home');
  }
  function open() {
    const d = dialog = make('dialog');
    d.id = 'jt';
    d.className = 'dialog';
    d.setAttribute('aria-label','JellyTok');
    d.innerHTML = `<div class="jt-stage"></div>
      <header><h1>JellyTok</h1></header>
      <main><section><h2>Rotation <small class="jt-count"></small></h2>
        <div class="jt-list"></div>
        <div class="jt-settings"><label><input type="checkbox" class="jt-auto"> Autoscroll</label>
        <div class="jt-duration" role="group" aria-label="Dauer pro Video">
          <label><input class="emby-input jt-minutes" type="number" inputmode="numeric" min="0" max="60" aria-label="Minuten pro Video"> Min.</label>
          <label><input class="emby-input jt-seconds" type="number" inputmode="numeric" min="0" max="59" aria-label="Sekunden pro Video"> Sek.</label>
        </div></div>
        <button class="jt-start emby-button raised button-submit">Rotation starten</button></section>
        <section><h2>Bibliothek</h2><input class="jt-search emby-input" type="search" placeholder="Filme, Serien und Folgen suchen" aria-label="Bibliothek durchsuchen">
        <div class="jt-results"></div></section></main>
      <button class="jt-msg raised emby-button"></button><aside><span class="jt-position"></span></aside>`;
    $('header',d).prepend(button('arrow_back','Schließen',exit));
    const clock = button('timer','Autoscroll umschalten',()=>{
      setAuto(!auto);
      current()?.frame.focus();
    });
    clock.classList.add('jt-clock');
    const manage = button('playlist_add','Rotation bearbeiten',edit);
    manage.classList.add('jt-manage');
    $('aside',d).append(button('keyboard_arrow_up','Vorheriges Video',()=>move(-1)),clock,
      manage,button('keyboard_arrow_down','Nächstes Video',()=>move(1)),button('close','JellyTok schließen',exit));
    setAuto(false);
    $('.jt-auto',d).onchange = e=>setAuto(e.target.checked);
    seconds = loadDuration(seconds);
    durationInputs(d);
    $('.jt-msg',d).onclick = ()=>{
      const p = current();
      if (p.error || performance.now()-p.created>25000 && !p.hasOsd) {
        release(p.item); start(index);
      } else resume(p);
    };
    $('.jt-start',d).onclick = () => start(index);
    let timer;
    $('.jt-search',d).oninput = () => {
      searchId++;
      $('.jt-results',d).replaceChildren();
      clearTimeout(timer);
      const term = $('.jt-search',d).value.trim();
      if (!term || searches.has(`term:${term}`)) search();
      else timer = setTimeout(()=>{if(dialog===d && editing) search();},100);
    };
    d.oncancel = e=>{e.preventDefault(); exit();};
    document.body.append(d);
    d.showModal();
    lastTick = performance.now();
    tickTimer = setInterval(tick,200);
    if (queue.length>=2) start(index);
    else edit();
  }
  function bindInput(win,slot) {
    let touch;
    if (slot) win.addEventListener('pointermove',()=>{
      if (active(slot)) {
        slot.showUntil = performance.now()+2300;
        dialog?.classList.remove('jt-hide');
      }
    },true);
    const enabled = e => dialog && !editing && (!slot || alive(slot)) &&
      !e.target.closest?.('input,select,textarea,.dialog:not(#jt),[role="menu"],.actionSheet');
    const consume = e=>{e.preventDefault(); e.stopImmediatePropagation();};
    win.addEventListener('keydown',e=>{
      if (!enabled(e)) return;
      const k = ({38:'ArrowUp',40:'ArrowDown',37:'ArrowLeft',39:'ArrowRight',13:'Enter'})[e.keyCode] || e.key;
      if (k==='Escape' || k==='GoBack' || e.keyCode===10009) exit();
      else if (k==='ArrowDown') move(1);
      else if (k==='ArrowUp') move(-1);
      else if (['Enter',' ','MediaPlayPause'].includes(k) && !e.target.closest?.('button')) current()?.pm?.playPause();
      else return;
      consume(e);
    },true);
    win.addEventListener('wheel',e=>{
      if (!enabled(e) || e.ctrlKey) return;
      consume(e);
      if (Math.abs(e.deltaY)<(e.deltaMode?1:8) || performance.now()-lastWheel<350) return;
      lastWheel = performance.now(); move(Math.sign(e.deltaY));
    },{passive:false,capture:true});
    win.addEventListener('touchstart',e=>{
      touch = enabled(e) && e.touches.length===1 && !e.target.closest?.('button,.sliderContainer') ? e.touches[0] : null;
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
    if (!slot) return;
    function isBack(target) {
      const button = target.closest?.('button');
      return target.closest?.('.headerBackButton,.btnBack') ||
        (button?.closest('.MuiToolbar-root') && button.querySelector('[data-testid="ArrowBackIcon"]'));
    }
    // Keep the frame under the pointer until the toolbar click has completed.
    win.addEventListener('pointerdown',e=>{
      if (!active(slot) || !e.isPrimary || e.button || !isBack(e.target)) return;
      const button = e.target.closest('button') || e.target;
      button.setPointerCapture(e.pointerId);
      slot.backPressed = true;
      clearTimeout(slot.backRelease);
      button.addEventListener('lostpointercapture',()=>{
        slot.backRelease = setTimeout(()=>{slot.backPressed=false;},300);
      },{once:true});
    },true);
    win.addEventListener('click',e=>{
      if (active(slot) && isBack(e.target)) {
        consume(e);
        exit();
      }
    },true);
  }
  bindInput(window);
  function warmLibrary(e) {
    if (key && !dialog && queue.length<2 && e.target.closest?.('[data-jt-menu]'))
      lookup('').catch(()=>{});
  }
  document.addEventListener('pointerover',warmLibrary);
  document.addEventListener('focusin',warmLibrary);
  function sync() {
    const a = window.ApiClient, user = a?.getCurrentUserId?.();
    const next = user ? `jellytok:${a.serverId()}:${user}` : null;
    if (key !== next) {
      close();
      searches.clear();
      key = next; api = a;
      let state;
      try { state = JSON.parse(localStorage.getItem(key)); } catch {}
      queue = Array.isArray(state?.queue) ? state.queue.filter(q=>/^[a-f0-9-]{32,36}$/i.test(q?.id)).slice(0,max) : [];
      index = queue[state?.index] ? state.index : 0;
      seconds = loadDuration(state?.seconds);
      updateButtons();
    }
    if (!user || location.hash !== route) close();
    else if (!dialog) open();
    if (!user || dialog) return;
    for (const searchLink of document.querySelectorAll('a.MuiIconButton-root[href="#/search"]')) {
      if (searchLink.parentElement.querySelector('.jt-mobile')) continue;
      const link = make('a','video_library','material-icons jt-mobile');
      link.dataset.jtMenu = 'mobile';
      link.title = 'JellyTok';
      link.setAttribute('aria-label','JellyTok');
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
      link.innerHTML = '<span class="material-icons" aria-hidden="true">video_library</span> JellyTok';
      if (drawer) parent.append(link);
      else (parent.querySelector('[data-jb-menu]') || fav).after(link);
    }
    let added = false;
    for (const card of document.querySelectorAll('.card[data-id]:is([data-type="Movie"],[data-type="Episode"],[data-type="Video"])')) {
      const box = $('.cardScalable',card);
      if (!box || $('[data-jt-id]',box) || card.closest('.jb-root')) continue;
      const name = $('.cardImageContainer',card)?.getAttribute('aria-label') || $('.cardText',card)?.textContent || 'Video';
      box.append(addButton(card.dataset.id,name));
      added = true;
    }
    if (added) updateButtons();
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
  window.addEventListener('pagehide',close);
  window.addEventListener('pageshow',schedule);
  window.addEventListener('storage',schedule);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && current()) { pause(current()); save(); }
  });
  schedule();
})();
