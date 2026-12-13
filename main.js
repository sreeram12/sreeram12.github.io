// Sreeram's Lodge: tiny bits of 2006 magic
(function () {
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  };

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), 2200);
  }

  // ---------- Arrival from the pond ----------
  if (document.documentElement.classList.contains('arriving')) {
    // drop the #from-pond hash so a reload doesn't replay the effect
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => document.documentElement.classList.remove('arriving'), 1500);
  }

  // ---------- Dam-building game + tail slap ----------
  const DAM_MAX = 5;
  let dam = Math.min(DAM_MAX, Number(store.get('lodge-dam') || 0));
  const meter = $('dammeter');
  const riverDam = $('riverDam');

  function renderDam() {
    if (meter) {
      meter.querySelectorAll('.dammeter__logs i').forEach((log, i) => log.classList.toggle('on', i < dam));
      $('damCount').textContent = `${dam}/${DAM_MAX}`;
      meter.classList.toggle('is-done', dam >= DAM_MAX);
      $('damHint').textContent = dam >= DAM_MAX
        ? '🏆 Dam complete! You are now an honorary beaver.'
        : dam === 0 ? 'psst… pat the beaver to help build the dam' : 'keep patting, the dam is growing (look down at the river ↓)';
    }
    if (riverDam) riverDam.className = `river__dam lvl-${dam}`;
  }
  renderDam();

  const beaver = $('beaver');
  if (beaver) {
    beaver.addEventListener('click', () => {
      beaver.classList.remove('is-slapping');
      void beaver.offsetWidth; // restart the animation
      beaver.classList.add('is-slapping');
      if (dam < DAM_MAX) {
        dam++;
        store.set('lodge-dam', String(dam));
        renderDam();
        if (dam === DAM_MAX) toast('🏆 Dam complete! You are now an honorary beaver.');
        else toast(`🪵 +1 log for the dam (${dam}/${DAM_MAX})`);
      }
    });
    beaver.addEventListener('animationend', (e) => {
      if (e.animationName === 'splash') beaver.classList.remove('is-slapping');
    });
  }

  // ---------- Log Pile: expand / collapse all ----------
  const logToggle = $('logToggle');
  if (logToggle) {
    const posts = [...document.querySelectorAll('#logpile details.post')];
    const sync = () => {
      const all = posts.every((d) => d.open);
      logToggle.textContent = all ? 'Collapse all' : 'Expand all';
      logToggle.setAttribute('aria-pressed', String(all));
    };
    logToggle.addEventListener('click', () => {
      const open = !posts.every((d) => d.open);
      posts.forEach((d) => { d.open = open; });
      sync();
    });
    posts.forEach((d) => d.addEventListener('toggle', sync));
  }

  // ---------- Guestbook: decorative, signing pops a fake XP error ----------
  const gbSign = $('gbSign'), gbDialog = $('gbDialog');
  if (gbSign && gbDialog && typeof gbDialog.showModal === 'function') {
    gbSign.addEventListener('click', (e) => { e.preventDefault(); gbDialog.showModal(); });
    // click outside the window closes it, like dismissing a popup
    gbDialog.addEventListener('click', (e) => { if (e.target === gbDialog) gbDialog.close(); });
  }

  // ---------- Layout (theme) switcher ----------
  const pick = $('themePick');
  if (pick) {
    pick.value = store.get('lodge-theme') || 'river';
    pick.addEventListener('change', () => {
      const v = pick.value;
      if (v === 'river') document.documentElement.removeAttribute('data-theme');
      else document.documentElement.setAttribute('data-theme', v);
      store.set('lodge-theme', v);
      toast({ river: '🌊 Layout: Classic River', sunset: '🌅 Layout: Sunset', night: '🌙 Layout: Night Lodge' }[v]);
    });
  }

  // ---------- "Hit counter": counts your own visits on this device ----------
  const counter = $('counter');
  if (counter) {
    const visits = Number(store.get('lodge-visits') || 0) + 1;
    store.set('lodge-visits', String(visits));
    counter.textContent = String(4270 + visits).padStart(7, '0');
  }

  // ---------- Cursor trail of wood chips + sparkles ----------
  if (!calm && matchMedia('(pointer: fine)').matches) {
    let last = 0;
    let live = 0;
    addEventListener('pointermove', (e) => {
      const now = performance.now();
      if (now - last < 45 || live > 18) return;
      last = now;
      const el = document.createElement('span');
      const spark = Math.random() < 0.3;
      el.className = spark ? 'chip chip--spark' : 'chip';
      if (spark) el.textContent = '✦';
      el.style.setProperty('--x', `${e.clientX + 6}px`);
      el.style.setProperty('--y', `${e.clientY + 8}px`);
      el.style.setProperty('--dx', `${(Math.random() - 0.5) * 24}px`);
      el.style.setProperty('--r', `${(Math.random() - 0.5) * 360}deg`);
      document.body.appendChild(el);
      live++;
      el.addEventListener('animationend', () => { el.remove(); live--; });
    }, { passive: true });
  }
})();
