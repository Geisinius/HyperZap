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
  let rotating = false, prefs = {}, host, pendingHost, playback;
  const players = new Map();
  // A cleared rotation can still have one player on screen.
  let standalone;
  const current = () => standalone || players.get(queue[index]);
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
    if (i < 0 && queue.length >= max) return notice('Rotation voll · Entferne zuerst einen Titel.');
    let before = queue[index];
    if (i >= 0) {
      if (players.get(queue[i])===current() && current()) return notice('Zum Entfernen zuerst einen anderen Titel wählen.');
      release(queue[i]);
      queue.splice(i,1);
    } else if (standalone?.item.id===id) {
      before=standalone.item;
      queue.push(before);
      standalone=null;
    } else queue.push({id,name});
    index = Math.max(0, queue.indexOf(before));
    if (pendingHost && queue.length<max) attachHost();
    if (rotating && queue.length<2) disable();
    else if (rotating && i<0) prepare(queue.at(-1));
    save();
    if (dialog) renderQueue();
    else notice(`${i < 0 ? 'Hinzugefügt' : 'Entfernt'} · HyperZap ${queue.length}/5`);
    updateButtons();
  }
  function clearQueue() {
    disable();
    standalone=current();
    queue=[];
    index=0;
    if (pendingHost) {
      attachHost();
      standalone=host;
      queue=[];
    }
    save();
    updateButtons();
    renderQueue();
  }
  function updateButtons() {
    for (const b of document.querySelectorAll('[data-jt-id]')) {
      const on = queue.some(q => q.id === b.dataset.jtId);
      const icon = on ? 'check' : 'add';
      if (b.textContent !== icon) b.firstElementChild.textContent = icon;
      b.title = on ? 'Aus HyperZap entfernen' : 'Zur HyperZap-Rotation hinzufügen';
      b.setAttribute('aria-label',b.title);
      b.setAttribute('aria-pressed',String(on));
    }
  }
  function addButton(id,name) {
    const b = button('add','Zur HyperZap-Rotation hinzufügen',() => toggle(id,name));
    b.dataset.jtId = id;
    return b;
  }
  function label(item) {
    return item.SeriesName ? `${item.SeriesName} · S${item.ParentIndexNumber ?? '?'} E${item.IndexNumber ?? '?'} · ${item.Name}` : item.Name;
  }
  function renderQueue() {
    const list = $('.jt-list',dialog);
    list.replaceChildren();
    $('.jt-list-tools',dialog).hidden = !queue.length;
    $('.jt-count',dialog).textContent = `${queue.length} / 5`;
    $('.jt-start',dialog).disabled = !rotating && (queue.length < 2 || !!pendingHost);
    $('.jt-start',dialog).textContent = rotating ? 'Fertig' : 'Rotation starten';
    $('.jt-power',dialog).textContent = rotating ? 'Ein' : 'Aus';
    $('.jt-power',dialog).setAttribute('aria-pressed',String(rotating));
    $('.jt-power',dialog).disabled = $('.jt-start',dialog).disabled;
    if (!queue.length) list.append(make('p','Wähle Videos aus – hier oder per + auf dem Poster.'));
    queue.forEach((q,i) => {
      const row = make('div','','jt-row listItem');
      const name = make('button',q.name,'jt-name listItemBody emby-button button-flat');
      const slot = players.get(q);
      const selected = !!slot && slot===current();
      name.disabled = queue.length < 2 || !!pendingHost;
      if (selected) row.setAttribute('aria-current','true');
      const video = slot?.video;
      if (video?.duration && Number.isFinite(video.duration))
        name.append(make('small',` · ${Math.round(100*video.currentTime/video.duration)} %`));
      name.onclick = () => start(i);
      const img = make('img');
      img.alt = ''; img.loading = 'lazy';
      img.onerror=()=>img.remove();
      img.src = api.getScaledImageUrl(q.id,{type:'Primary',maxWidth:96});
      row.append(make('span',selected?'play_arrow':String(i+1),selected?'material-icons':'jt-number'),img,name);
      if (i) row.append(button('arrow_upward','Nach oben',() => {
        const keep = queue[index];
        queue.splice(i-1,0,...queue.splice(i,1));
        index = queue.indexOf(keep);
        save(); renderQueue();
      }));
      if (!selected) row.append(button('close','Entfernen',() => toggle(q.id,q.name,q)));
      list.append(row);
    });
  }
  const searches = new Map();
  let posters;
  function lookup(term,series) {
    const id = series ? `series:${series}` : `term:${term}`;
    const cached = searches.get(id);
    if (cached && performance.now()<cached.until) return cached.request;
    const params = {UserId:api.getCurrentUserId(),Recursive:true,Limit:term||series?50:20,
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
      },{root:results,rootMargin:'100px'});
      if (series) {
        const back = make('button','‹  Zurück zur Suche','jt-name');
        back.onclick = () => search();
        results.append(back);
      }
      if (!Items.length) results.append(make('p','Keine Treffer'));
      for (const item of Items) {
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
  const active = p => p === current() && !document.hidden;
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
    if (standalone===p) standalone=null;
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
    else try { Promise.resolve(p.pm?.stop()).catch(()=>{}); } catch {}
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
    if (queue.length<2 || pendingHost) return;
    const previous = current();
    if (previous && previous.item!==queue[i]) {
      if (previous.started && previous.video) previous.userPaused = previous.video.paused;
      pause(previous);
    }
    rotating = true;
    index = i; elapsed = 0; lastTick = performance.now();
    standalone=null;
    hidePanel();
    if (!current()) prepare(queue[i]);
    if (previous && !queue.includes(previous.item)) release(previous.item);
    for (const item of queue) if (!players.has(item)) prepare(item);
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
    if (rotating && !editing) start((index+direction+queue.length)%queue.length,direction);
  }
  function setAuto(enabled) {
    auto = enabled; elapsed = 0; lastTick = performance.now();
    $('.jt-auto',dialog).checked = auto;
    if (current()) controls(docOf(current()));
  }
  function tick() {
    const now = performance.now(), delta = Math.min(now-lastTick,500);
    lastTick = now;
    const p = current();
    if (!dialog || !p) return;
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
      release(p.item);
      if (auto) move(1);
      else edit();
      return;
    }
    if (osd && v) {
      p.hasOsd = true;
      p.missingSince = null;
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
    if (reveal && !dialog.querySelector('aside:focus-within')) focusPlayer(p);
    dialog.classList.toggle('jt-hide',!loading && (menu ||
      (osd?.classList.contains('videoOsdBottom-hidden') && !(now < p.showUntil))));
    const msg = $('.jt-msg',dialog);
    const text = failed ? 'Erneut starten' : needPlay ? 'Wiedergabe starten' : loading ? 'Player wird geladen …' : '';
    if (msg.textContent !== text) msg.textContent = text;
    msg.disabled = !(failed || needPlay);
    const nextPrompt = doc?.querySelector('.upNextContainer:not(.hide)')?.offsetWidth;
    if (rotating && auto && active(p) && !p.backPressed && !loading && !menu && !nextPrompt && v && !v.paused && !v.seeking && v.readyState>=3) {
      elapsed += delta;
      if (elapsed>=seconds*1000) return move(1);
    }
    const left = Math.ceil(seconds-elapsed/1000);
    const countdown = left < 60 ? `${left} s` : `${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`;
    const title = rotating ? `${index+1}/${queue.length}`+(auto ? ` · ${countdown}` : '') : '';
    const counter = $('.jt-position',doc);
    if (counter && counter.textContent !== title) counter.textContent = title;
  }
  // Use the existing Jellyfin OSD in the document that owns this player.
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
          if (!dialog && !openNative()) return;
          action();
        };
        anchor.before(b);
        return b;
      }
      add('video_library','HyperZap','jt-manage',edit);
      const clock=add('timer','Autoscroll umschalten','jt-clock',()=>{
        if (!rotating) return edit();
        setAuto(!auto); focusPlayer(current());
      });
      clock.append(make('small','','jt-position'));
      add('power_settings_new','HyperZap ein- oder ausschalten','jt-switch',switchPower);
    }
    const clock=$('.jt-clock',bar), power=$('.jt-switch',bar);
    clock.classList.toggle('hide',!prefs.clock);
    power.classList.toggle('hide',!prefs.power);
    for (const b of [power,$('.jt-manage',bar),clock]) {
      const on=String(b===clock ? auto && rotating : rotating);
      if (b.getAttribute('aria-pressed')!==on) b.setAttribute('aria-pressed',on);
    }
  }
  function attachHost() {
    const {pm,video,meta}=pendingHost;
    let item=queue.find(q=>q.id===meta.Id);
    if (!item && queue.length>=max) return;
    if (!item) {
      item={id:meta.Id,name:label(meta)};
      queue.unshift(item);
    }
    index=queue.indexOf(item);
    host={item,native:true,pm,video,started:true,hasOsd:true,created:performance.now()};
    players.set(item,host);
    pendingHost=null;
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
    } else if (queue.length>=2 && !pendingHost) start(index);
    else edit();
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
    if (pendingHost) notice('Rotation voll. Entferne einen Titel, um das laufende Video aufzunehmen.');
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
    standalone=host=pendingHost=null;
    save();
    const old = dialog, owner = key;
    dialog = null;
    old.close(); old.removeAttribute('id');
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
      <dialog class="jt-panel dialog actionSheet actionSheetContent opened" aria-label="HyperZap bearbeiten">
      <header><h2>HyperZap</h2><button class="jt-power emby-button raised" aria-label="HyperZap ein- oder ausschalten">Aus</button></header>
      <nav role="tablist">
        <button role="tab" class="emby-tab-button" data-tab="queue">Rotation</button>
        <button role="tab" class="emby-tab-button" data-tab="add">Hinzufügen</button>
        <button role="tab" class="emby-tab-button" data-tab="prefs">Optionen</button>
      </nav>
      <main class="actionSheetScroller scrollY">
      <section data-page="queue"><div class="jt-list-tools">
        <small class="jt-count"></small>
        <button class="jt-clear emby-button button-flat"><span class="material-icons" aria-hidden="true">delete_sweep</span>Liste leeren</button>
        </div><div class="jt-list"></div>
        <button class="jt-add emby-button button-flat"><span class="material-icons" aria-hidden="true">add</span>Video hinzufügen</button>
        <div class="jt-settings"><label><input type="checkbox" class="jt-auto"> Autoscroll</label>
        <div class="jt-duration" role="group" aria-label="Dauer pro Video">
          <label><input class="emby-input jt-minutes" type="number" inputmode="numeric" min="0" max="60" aria-label="Minuten pro Video"> Min.</label>
          <label><input class="emby-input jt-seconds" type="number" inputmode="numeric" min="0" max="59" aria-label="Sekunden pro Video"> Sek.</label>
        </div></div>
        </section>
        <section data-page="add" hidden><div class="jt-searchbox"><input class="jt-search emby-input" type="search" placeholder="Filme, Serien und Folgen suchen" aria-label="Bibliothek durchsuchen"></div>
        <div class="jt-results"></div></section>
        <section data-page="prefs" hidden>
          <label><input type="checkbox" data-pref="autoplay"> Beim Wechsel automatisch abspielen</label>
          <p class="fieldDescription">Aus: Jeder Titel merkt sich während der Rotation, ob er pausiert war.</p>
          <label><input type="checkbox" data-pref="clock"> Timer in der Playerleiste</label>
          <label><input type="checkbox" data-pref="power"> Ein-/Ausschalter in der Playerleiste</label>
        </section></main>
        <button class="jt-start emby-button raised button-submit">Rotation starten</button></dialog>
      <button class="jt-msg raised emby-button"></button><aside></aside>`;
    $('header',d).append(button('close','Fenster schließen',dismiss));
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
        if (current()) controls(docOf(current()));
      };
    }
    $('aside',d).append(button('keyboard_arrow_up','Vorheriges Video',()=>move(-1)),
      button('keyboard_arrow_down','Nächstes Video',()=>move(1)));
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
    $('.jt-start',d).onclick = () => rotating ? hidePanel() : start(index);
    let timer;
    const input=$('.jt-search',d);
    const reset=button('cancel','Suche leeren',()=>{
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
  }
  function bindInput(win,slot) {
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
      prefs={autoplay:true};
      try { Object.assign(prefs,JSON.parse(localStorage.getItem(`${key}:options`))); } catch {}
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
