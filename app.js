/* أدوات الذكاء — تطبيق ويب بسيط بدون أي مكتبات */
(function () {
  'use strict';

  var LS_CUSTOM = 'adawat_custom_v1';
  var LS_FAV = 'adawat_fav_v1';
  var LS_UI = 'adawat_ui_v1';

  var state = {
    catalog: null,
    q: '',
    cat: 'all',
    freeOnly: false,
    favOnly: false,
    manage: false,
    custom: { added: [], edits: {}, hidden: [] },
    fav: []
  };

  var el = {};
  var deferredPrompt = null;

  /* ---------- storage ---------- */
  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : fallback;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }
  function loadState() {
    var c = loadJSON(LS_CUSTOM, null);
    if (c) {
      state.custom = {
        added: Array.isArray(c.added) ? c.added : [],
        edits: c.edits && typeof c.edits === 'object' ? c.edits : {},
        hidden: Array.isArray(c.hidden) ? c.hidden : []
      };
    }
    var f = loadJSON(LS_FAV, null);
    if (Array.isArray(f)) state.fav = f;
    var ui = loadJSON(LS_UI, null);
    if (ui) {
      if (typeof ui.cat === 'string') state.cat = ui.cat;
      state.freeOnly = !!ui.freeOnly;
      state.favOnly = !!ui.favOnly;
    }
  }
  function persistUI() {
    saveJSON(LS_UI, { cat: state.cat, freeOnly: state.freeOnly, favOnly: state.favOnly });
  }

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي').replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه').replace(/ؤ/g, 'و')
      .replace(/\s+/g, ' ').trim();
  }
  var PRICE_LABEL = { free: 'مجاني', freemium: 'مجاني جزئياً', paid: 'اشتراك مدفوع' };
  function catName(id) {
    var cats = state.catalog ? state.catalog.categories : [];
    for (var i = 0; i < cats.length; i++) if (cats[i].id === id) return cats[i].name;
    return 'أخرى';
  }
  function fixUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u;
  }
  function isFav(id) { return state.fav.indexOf(id) !== -1; }
  function uid() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.toast.hidden = true; }, 2200);
  }

  /* ---------- data ---------- */
  function allTools() {
    var base = (state.catalog.tools || []).map(function (t) {
      var patch = state.custom.edits[t.id];
      var merged = Object.assign({}, t, patch || {});
      merged.custom = false;
      return merged;
    });
    var added = state.custom.added.map(function (t) {
      return Object.assign({}, t, { custom: true });
    });
    return added.concat(base);
  }

  function scoreTool(t, tokens) {
    if (!tokens.length) return 0;
    var name = norm(t.name), cat = norm(catName(t.category)), tags = norm(t.tags), desc = norm(t.desc);
    var s = 0;
    for (var i = 0; i < tokens.length; i++) {
      var k = tokens[i];
      if (name.indexOf(k) === 0) s += 8;
      else if (name.indexOf(k) !== -1) s += 5;
      else if (cat.indexOf(k) !== -1) s += 4;
      else if (tags.indexOf(k) !== -1) s += 3;
      else if (desc.indexOf(k) !== -1) s += 1;
      else return -1;
    }
    return s;
  }

  function visibleTools() {
    var hidden = state.custom.hidden;
    var q = norm(state.q);
    var tokens = q ? q.split(' ') : [];
    var out = [];
    allTools().forEach(function (t) {
      if (!state.manage && hidden.indexOf(t.id) !== -1) return;
      if (state.cat !== 'all' && t.category !== state.cat) return;
      if (state.freeOnly && t.pricing !== 'free') return;
      if (state.favOnly && !isFav(t.id)) return;
      var sc = scoreTool(t, tokens);
      if (sc < 0) return;
      out.push({ t: t, s: sc });
    });
    if (tokens.length) out.sort(function (a, b) { return b.s - a.s; });
    return out.map(function (x) { return x.t; });
  }

  /* ---------- render ---------- */
  function renderChips() {
    var cats = [{ id: 'all', name: 'الكل', icon: '✦' }].concat(state.catalog.categories);
    el.chips.innerHTML = cats.map(function (c) {
      return '<button class="chip" role="tab" data-cat="' + esc(c.id) + '" aria-selected="' +
        (state.cat === c.id ? 'true' : 'false') + '"><span aria-hidden="true">' + esc(c.icon) + '</span>' +
        esc(c.name) + '</button>';
    }).join('');
  }

  function cardHTML(t) {
    var hidden = state.custom.hidden.indexOf(t.id) !== -1;
    var price = PRICE_LABEL[t.pricing] || 'مجاني جزئياً';
    var html = '<article class="card' + (hidden ? ' hidden-tool' : '') + '" data-id="' + esc(t.id) + '">' +
      '<div class="card-top">' +
        '<h3 class="card-name">' + esc(t.name) + '</h3>' +
        '<button class="star" data-act="fav" aria-pressed="' + (isFav(t.id) ? 'true' : 'false') + '" aria-label="حفظ في المفضلة">★</button>' +
      '</div>' +
      '<p class="card-desc">' + esc(t.desc) + '</p>' +
      '<div class="card-foot">' +
        '<span class="pill ' + esc(t.pricing) + '">' + esc(price) + '</span>' +
        '<span class="cat-tag">' + esc(catName(t.category)) + (t.pricing === 'paid' ? ' · بيفتح على موقعه' : '') + (t.custom ? ' · مضافة' : '') + (hidden ? ' · مخفية' : '') + '</span>' +
        '<a class="open-btn" href="' + esc(fixUrl(t.url)) + '" target="_blank" rel="noopener noreferrer" data-act="open">فتح ↗</a>' +
      '</div>';
    if (state.manage) {
      html += '<div class="admin-row">' +
        '<button data-act="edit">تعديل</button>' +
        (hidden ? '<button data-act="restore">استعادة</button>' : '<button data-act="hide" class="danger">إخفاء</button>') +
        (t.custom ? '<button data-act="delete" class="danger">حذف</button>' : '') +
      '</div>';
    }
    return html + '</article>';
  }

  function render() {
    var list = visibleTools();
    el.list.innerHTML = list.map(cardHTML).join('');
    el.empty.hidden = list.length > 0;
    var total = allTools().length;
    el.count.textContent = list.length === total ? String(total) + ' أداة في الدليل'
      : String(list.length) + ' من ' + String(total) + ' أداة';
    el.freeBtn.setAttribute('aria-pressed', state.freeOnly ? 'true' : 'false');
    el.favBtn.setAttribute('aria-pressed', state.favOnly ? 'true' : 'false');
    el.manageBtn.classList.toggle('on', state.manage);
    el.manageBar.hidden = !state.manage;
  }

  /* ---------- sheet ---------- */
  function openSheet(title, bodyHTML) {
    el.sheetTitle.textContent = title;
    el.sheetBody.innerHTML = bodyHTML;
    el.sheet.hidden = false;
    el.scrim.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    el.sheet.hidden = true;
    el.scrim.hidden = true;
    el.sheetBody.innerHTML = '';
    document.body.style.overflow = '';
  }

  function showDetail(id) {
    var t = null;
    allTools().forEach(function (x) { if (x.id === id) t = x; });
    if (!t) return;
    var price = PRICE_LABEL[t.pricing] || '';
    var body = '<p class="desc">' + esc(t.desc) + '</p>' +
      '<div class="meta">' +
        '<span class="pill ' + esc(t.pricing) + '">' + esc(price) + '</span>' +
        '<span class="cat-tag">' + esc(catName(t.category)) + '</span>' +
      '</div>' +
      (t.pricing === 'paid' ? '<p class="paid-note">الأداة دي محتاجة اشتراك مدفوع عندهم، فهي بتفتح على موقعها ومش شغالة جوه التطبيق.</p>' : '') +
      (t.tags ? '<p class="cat-tag" style="margin-bottom:16px">' + esc(t.tags.split(' ').join(' · ')) + '</p>' : '') +
      '<div class="actions">' +
        '<a class="btn primary" href="' + esc(fixUrl(t.url)) + '" target="_blank" rel="noopener noreferrer">افتح الأداة ↗</a>' +
        '<button class="btn" data-act="fav" data-id="' + esc(t.id) + '">' + (isFav(t.id) ? '★ في المفضلة' : '☆ حفظ') + '</button>' +
        '<button class="btn" data-act="edit" data-id="' + esc(t.id) + '">تعديل</button>' +
      '</div>';
    openSheet(t.name, body);
  }

  function categoryOptions(selected) {
    return state.catalog.categories.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === selected ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');
  }
  function priceOptions(selected) {
    return ['free', 'freemium', 'paid'].map(function (p) {
      return '<option value="' + p + '"' + (p === selected ? ' selected' : '') + '>' + PRICE_LABEL[p] + '</option>';
    }).join('');
  }

  function showForm(tool) {
    var t = tool || { id: '', name: '', url: '', category: state.cat === 'all' ? 'writing' : state.cat, pricing: 'freemium', desc: '', tags: '' };
    var body = '<form id="toolForm" novalidate>' +
      '<label class="field"><span>اسم الأداة</span><input name="name" value="' + esc(t.name) + '" placeholder="مثال: ChatGPT" autocomplete="off" required></label>' +
      '<label class="field"><span>الرابط</span><input name="url" value="' + esc(t.url) + '" placeholder="chatgpt.com" inputmode="url" autocomplete="off" required></label>' +
      '<label class="field"><span>التصنيف</span><select name="category">' + categoryOptions(t.category) + '</select></label>' +
      '<label class="field"><span>السعر</span><select name="pricing">' + priceOptions(t.pricing) + '</select></label>' +
      '<label class="field"><span>وصف في سطر</span><textarea name="desc" placeholder="بتعمل إيه؟">' + esc(t.desc) + '</textarea></label>' +
      '<label class="field"><span>كلمات للبحث (اختياري)</span><input name="tags" value="' + esc(t.tags || '') + '" placeholder="صور تصميم مجاني"></label>' +
      '<div class="err" id="formErr" hidden></div>' +
      '<div class="form-actions"><button type="submit" class="btn primary">حفظ</button>' +
      '<button type="button" class="btn ghost" data-act="cancel">إلغاء</button></div>' +
      '</form>';
    openSheet(tool ? 'تعديل الأداة' : 'أضف أداة', body);
    var form = el.sheetBody.querySelector('#toolForm');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var name = String(fd.get('name') || '').trim();
      var url = fixUrl(fd.get('url'));
      if (!name) return formError('اكتب اسم الأداة');
      if (!url || !/^https?:\/\/[^\s.]+\.[^\s]+/i.test(url)) return formError('اكتب رابط صحيح');
      var rec = {
        name: name, url: url,
        category: String(fd.get('category') || 'writing'),
        pricing: String(fd.get('pricing') || 'freemium'),
        desc: String(fd.get('desc') || '').trim(),
        tags: String(fd.get('tags') || '').trim()
      };
      if (tool) {
        if (tool.custom) {
          state.custom.added = state.custom.added.map(function (x) {
            return x.id === tool.id ? Object.assign({}, x, rec) : x;
          });
        } else {
          state.custom.edits[tool.id] = rec;
        }
      } else {
        rec.id = uid();
        rec.custom = true;
        state.custom.added.unshift(rec);
        state.cat = 'all';
        state.q = '';
        el.q.value = '';
      }
      saveJSON(LS_CUSTOM, state.custom);
      persistUI();
      closeSheet();
      renderChips();
      render();
      toast(tool ? 'تم التعديل' : 'تمت إضافة «' + name + '»');
    });
  }
  function formError(msg) {
    var e = el.sheetBody.querySelector('#formErr');
    if (e) { e.textContent = msg; e.hidden = false; }
  }

  /* ---------- actions ---------- */
  function toggleFav(id) {
    var i = state.fav.indexOf(id);
    if (i === -1) state.fav.push(id); else state.fav.splice(i, 1);
    saveJSON(LS_FAV, state.fav);
    render();
    toast(i === -1 ? 'اتحفظت في المفضلة' : 'اتشالت من المفضلة');
  }
  function hideTool(id) {
    if (state.custom.hidden.indexOf(id) === -1) state.custom.hidden.push(id);
    saveJSON(LS_CUSTOM, state.custom);
    render();
    toast('اتخفت — تقدر ترجعها من وضع الإدارة');
  }
  function restoreTool(id) {
    state.custom.hidden = state.custom.hidden.filter(function (x) { return x !== id; });
    saveJSON(LS_CUSTOM, state.custom);
    render();
    toast('رجعت تظهر');
  }
  function deleteTool(id) {
    state.custom.added = state.custom.added.filter(function (x) { return x.id !== id; });
    delete state.custom.edits[id];
    saveJSON(LS_CUSTOM, state.custom);
    render();
    toast('اتحذفت');
  }
  function exportCustom() {
    var payload = JSON.stringify(state.custom, null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(payload).then(function () {
        toast('اتنسخ — الصقه في ملف tools.json لو عايزها للكل');
      }, function () { fallbackCopy(payload); });
    } else fallbackCopy(payload);
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('اتنسخ'); } catch (e) { toast('مش قادر أنسخ'); }
    document.body.removeChild(ta);
  }

  /* ---------- events ---------- */
  function bind() {
    el.q.addEventListener('input', function () {
      state.q = el.q.value;
      el.clearQ.hidden = !state.q;
      render();
    });
    el.clearQ.addEventListener('click', function () {
      el.q.value = ''; state.q = ''; el.clearQ.hidden = true; render(); el.q.focus();
    });
    el.chips.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      state.cat = b.getAttribute('data-cat');
      persistUI();
      renderChips();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    el.freeBtn.addEventListener('click', function () {
      state.freeOnly = !state.freeOnly; persistUI(); render();
    });
    el.favBtn.addEventListener('click', function () {
      state.favOnly = !state.favOnly; persistUI(); render();
    });
    el.manageBtn.addEventListener('click', function () {
      state.manage = !state.manage;
      render();
      if (state.manage) toast('وضع الإدارة: تقدر تعدل أو تخفي');
    });
    el.exportBtn.addEventListener('click', exportCustom);
    el.fab.addEventListener('click', function () { showForm(null); });
    el.emptyAdd.addEventListener('click', function () { showForm(null); });
    el.closeSheet.addEventListener('click', closeSheet);
    el.scrim.addEventListener('click', closeSheet);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });

    el.list.addEventListener('click', function (e) {
      var card = e.target.closest('.card');
      if (!card) return;
      var id = card.getAttribute('data-id');
      var actEl = e.target.closest('[data-act]');
      var act = actEl ? actEl.getAttribute('data-act') : null;
      if (act === 'fav') { e.preventDefault(); toggleFav(id); return; }
      if (act === 'open') return;
      if (act === 'edit') { e.preventDefault(); var t = findTool(id); showForm(t); return; }
      if (act === 'hide') { e.preventDefault(); hideTool(id); return; }
      if (act === 'restore') { e.preventDefault(); restoreTool(id); return; }
      if (act === 'delete') { e.preventDefault(); deleteTool(id); return; }
      showDetail(id);
    });

    el.sheetBody.addEventListener('click', function (e) {
      var actEl = e.target.closest('[data-act]');
      if (!actEl) return;
      var act = actEl.getAttribute('data-act');
      var id = actEl.getAttribute('data-id');
      if (act === 'cancel') { e.preventDefault(); closeSheet(); return; }
      if (act === 'fav' && id) { e.preventDefault(); toggleFav(id); closeSheet(); return; }
      if (act === 'edit' && id) { e.preventDefault(); var t = findTool(id); showForm(t); return; }
    });

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      el.install.hidden = false;
    });
    el.installBtn.addEventListener('click', function () {
      el.install.hidden = true;
      if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; }
    });
    el.installX.addEventListener('click', function () { el.install.hidden = true; });
    window.addEventListener('appinstalled', function () { el.install.hidden = true; });
  }

  function findTool(id) {
    var found = null;
    allTools().forEach(function (t) { if (t.id === id) found = t; });
    return found;
  }

  /* ---------- boot ---------- */
  function boot() {
    ['q', 'clearQ', 'chips', 'freeBtn', 'favBtn', 'manageBtn', 'manageBar', 'exportBtn', 'list', 'empty',
      'emptyAdd', 'fab', 'scrim', 'sheet', 'sheetTitle', 'sheetBody', 'closeSheet', 'toast', 'count',
      'install', 'installBtn', 'installX'].forEach(function (id) { el[id] = document.getElementById(id); });

    loadState();
    fetch('tools.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (data) {
        state.catalog = data;
        if (state.cat !== 'all' && !data.categories.some(function (c) { return c.id === state.cat; })) state.cat = 'all';
        el.q.value = state.q;
        bind();
        renderChips();
        render();
      })
      .catch(function (err) {
        el.list.innerHTML = '<p class="empty">مش قادر أجيب قائمة الأدوات. جرّب تحديث الصفحة.<br><small>' + esc(err.message) + '</small></p>';
      });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* جوه التطبيق: زرار التحميل ينزّل الملف لمجلد التنزيلات بدل ما يفتح متصفح */
(function () {
  if (!window.AdawatApp || !window.AdawatApp.save) return;
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.indexOf('http') !== 0) return;
    e.preventDefault();
    try { window.AdawatApp.save(href); } catch (err) {}
  }, true);
})();
