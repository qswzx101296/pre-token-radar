// Pre-Token Radar dashboard: renders window.RADAR (written by main.ts into ../data.js).
// No network, no framework. State lives in the URL hash so a view can be linked or captured:
//   #detail=<slug>            open a protocol's detail view
//   #compare=<slug>,<slug>    compare two or three protocols side by side
//   #cat=Dexs&growers=1       a filtered board
//   #sort=tvl_usd&dir=-1      a sorted board
(function () {
  var D = window.RADAR;
  if (!D) { document.getElementById('tbody').innerHTML = '<tr><td colspan="10">No data: run main.ts to write data.js.</td></tr>'; return; }
  var rows = D.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var maxImplied = rows.length ? rows[0].implied_value_usd : 1;

  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(v) { return v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ageText(d) { return d === null ? 'unknown' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd'; }

  // Header stats: coverage first, because a radar that misses the watchlist is not a radar.
  var covered = rows.filter(function (r) { return r.watchlist; }).length;
  document.getElementById('stats').innerHTML =
    stat(D.scanned, 'protocols scanned') +
    stat(D.pre_token, 'record no token') +
    stat(covered + ' / ' + D.watchlist_size, 'watchlist covered', true) +
    stat(D.board_size, 'ranked on board') +
    stat(D.early_size, 'early, below floor') +
    stat(D.as_of, 'snapshot date');
  function stat(v, label, hot) { return '<div class="stat' + (hot ? ' hot' : '') + '"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>'; }

  document.getElementById('coverageNote').textContent =
    'The snapshot holds ' + D.scanned + ' protocols; ' + D.pre_token + ' record no token. The board ranks ' + D.board_size +
    ' of them: all ' + D.watchlist_size + ' watchlist protocols (TVL at or above ' + money(D.floor_usd) + ', no token recorded, not a wrapped or staked product) plus the ' +
    D.early_size + ' strongest pre-token protocols below that floor. Wrapped, staked, bridged and versioned products are left out, and protocols whose token already trades appear only in the peer evidence below.';
  document.getElementById('footNote').textContent =
    'Snapshot: ' + D.source + '. Model ' + D.model_version + ': peer multiples are medians of the snapshot\'s own live-token protocols (global median ' +
    D.global_multiple.toFixed(2) + '× TVL). A protocol "records no token" in DefiLlama\'s record; that is not proof none exists.';

  // Early signals: below-floor rows with a reason to look now, strongest first, one per
  // category so the strip shows five different corners of the market, not one crowded trade.
  var early = [];
  var earlyCats = {};
  rows.forEach(function (r) {
    if (!r.early_signal || early.length >= 5) return;
    var c = r.category || 'Uncategorized';
    if (earlyCats[c]) return;
    earlyCats[c] = 1;
    early.push(r);
  });
  document.getElementById('earlyGrid').innerHTML = early.length ? early.map(function (r) {
    return '<button class="early-card" data-slug="' + esc(r.slug) + '"><span class="nm">#' + r.rank + ' ' + esc(r.name) + '</span>' +
      '<div class="why">' + esc(r.early_signal) + '</div>' +
      '<div class="meta">TVL ' + money(r.tvl_usd) + ' · implied ' + money(r.implied_value_usd) + ' · ' + esc(r.category || 'Uncategorized') + '</div></button>';
  }).join('') : '<p>No below-floor protocol is moving right now.</p>';

  // Filter controls, populated from the data itself.
  var cats = {}, chains = {};
  rows.forEach(function (r) { cats[r.category || 'Uncategorized'] = 1; r.chains.forEach(function (c) { chains[c] = 1; }); });
  fillSelect('cat', Object.keys(cats).sort(), 'All categories');
  fillSelect('chain', Object.keys(chains).sort(), 'All chains');
  function fillSelect(id, values, allLabel) {
    var el = document.getElementById(id);
    el.innerHTML = '<option value="">' + allLabel + '</option>' + values.map(function (v) { return '<option>' + esc(v) + '</option>'; }).join('');
  }

  var state = { q: '', cat: '', chain: '', mintvl: 0, growers: false, earlyOnly: false, sort: 'rank', dir: 1 };
  var pinned = [];
  function applyHash() {
    var h = {};
    location.hash.replace(/^#/, '').split('&').forEach(function (kv) { var p = kv.split('='); if (p[0]) h[p[0]] = decodeURIComponent(p[1] || ''); });
    if (h.cat) { state.cat = h.cat; document.getElementById('cat').value = h.cat; }
    if (h.chain) { state.chain = h.chain; document.getElementById('chain').value = h.chain; }
    if (h.growers) { state.growers = true; document.getElementById('growers').checked = true; }
    if (h.early) { state.earlyOnly = true; document.getElementById('earlyOnly').checked = true; }
    if (h.sort) { state.sort = h.sort; state.dir = h.dir === '-1' ? -1 : 1; }
    if (h.detail && bySlug[h.detail]) openDetail(bySlug[h.detail]);
    if (h.compare) {
      var picks = h.compare.split(',').map(function (s) { return bySlug[s.trim()]; }).filter(Boolean).slice(0, 3);
      picks.forEach(function (r) { if (pinned.indexOf(r.slug) < 0) pinned.push(r.slug); });
      if (picks.length >= 2) openCompare();
    }
  }

  function filtered() {
    var out = rows.filter(function (r) {
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) < 0) return false;
      if (state.cat && (r.category || 'Uncategorized') !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.mintvl) return false;
      if (state.growers && !(r.change_7d !== null && r.change_7d > 0)) return false;
      if (state.earlyOnly && !r.early_signal) return false;
      return true;
    });
    var k = state.sort;
    out.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (x === null || x === undefined) x = -Infinity;
      if (y === null || y === undefined) y = -Infinity;
      if (typeof x === 'string') return state.dir * x.localeCompare(y);
      return state.dir * (x - y) || a.rank - b.rank;
    });
    return out;
  }

  function render() {
    var list = filtered();
    document.getElementById('count').textContent = list.length + ' of ' + rows.length + ' shown';
    document.querySelectorAll('th[data-sort]').forEach(function (th) { th.classList.toggle('sorted', th.dataset.sort === state.sort); });
    document.getElementById('tbody').innerHTML = list.map(function (r) {
      var chg = r.change_7d === null ? '<span class="chip flat">no 7d data</span>'
        : '<span class="chip ' + (r.change_7d > 0.5 ? 'up' : r.change_7d < -0.5 ? 'down' : 'flat') + '">' + pct(r.change_7d) + '</span>';
      var sig = r.early_signal ? '<span class="chip warn">early</span>' : r.watchlist ? '<span class="chip">watchlist</span>' : '';
      var w = Math.max(2, Math.round(100 * r.implied_value_usd / maxImplied));
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.watchlist ? ' class="watch"' : '') + '>' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="cdot ' + r.confidence + '" title="confidence: ' + r.confidence + '"></span><span class="pname">' + esc(r.name) + '</span><div class="pslug">' + esc(r.slug) + '</div></td>' +
        '<td>' + esc(r.category || 'Uncategorized') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + chg + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num">' + r.peer_multiple.toFixed(2) + '×</td>' +
        '<td class="num bar"><span>' + money(r.implied_value_usd) + '</span><div class="track"><i style="width:' + w + '%"></i></div><div class="band">' + money(r.implied_low_usd) + '–' + money(r.implied_high_usd) + '</div></td>' +
        '<td>' + sig + ' <button class="pinbtn' + (pinned.indexOf(r.slug) >= 0 ? ' on' : '') + '" data-pin="' + esc(r.slug) + '" type="button" title="Pin to compare">' + (pinned.indexOf(r.slug) >= 0 ? 'pinned' : '+ compare') + '</button></td></tr>';
    }).join('') || '<tr><td colspan="10">No protocol matches these filters. Loosen one and the board comes back.</td></tr>';
  }

  function breakdown(r) {
    function row(label, mult, max, amber) {
      var w = Math.max(3, Math.min(100, Math.round(100 * mult / max)));
      return '<div class="brow"><span>' + label + '</span><div class="track"><div class="fill' + (amber ? ' amber' : '') + '" style="width:' + w + '%"></div></div><span class="val">×' + mult.toFixed(3) + '</span></div>';
    }
    return '<div class="breakdown">' +
      row('Peer multiple', r.peer_multiple, 3) +
      row('Growth', r.growth_multiplier, 1.5, r.growth_multiplier < 1) +
      row('Maturity', r.maturity_multiplier, 1.25) +
      row('Chain reach', r.chain_multiplier, 1.2) +
      '</div><p style="font-size:12.5px">Peer basis: ' + esc(r.peer_basis) + '. Growth uses ' + (r.change_7d === null ? 'no 7-day figure (priced flat)' : pct(r.change_7d) + ' over 7 days') +
      '; maturity uses ' + (r.age_days === null ? 'an assumed 365 days (no listing date)' : r.age_days + ' days tracked with no token recorded') + '.</p>';
  }

  function openDetail(r) {
    var steps = r.farm_steps.map(function (s) {
      var m = s.match(/^(.*) Cost: (.*)\. Time: (.*)\.$/);
      return m ? '<li>' + esc(m[1]) + '<span class="ct">Cost: ' + esc(m[2]) + ' · Time: ' + esc(m[3]) + '</span></li>' : '<li>' + esc(s) + '</li>';
    }).join('');
    document.getElementById('detailBody').innerHTML =
      '<h2>#' + r.rank + ' ' + esc(r.name) + '</h2><div class="slug">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorized') + (r.watchlist ? ' · watchlist' : ' · early, below the floor') + '</div>' +
      '<div class="bigval">' + money(r.implied_value_usd) + ' <small>implied launch value</small></div>' +
      '<p class="bandline">Peer range ' + money(r.implied_low_usd) + '–' + money(r.implied_high_usd) + ' at the peer interquartile multiples (×' + r.peer_low_multiple.toFixed(3) + '–×' + r.peer_high_multiple.toFixed(3) + '), same growth, maturity and chain multipliers.</p>' +
      (r.early_signal ? '<p><span class="chip warn">early signal</span> ' + esc(r.early_signal) + '</p>' : '') +
      '<div class="kv">' +
      kv('TVL', money(r.tvl_usd)) + kv('7-day change', pct(r.change_7d)) +
      kv('Tracked since', r.listed_at || 'not reported') + kv('Age', ageText(r.age_days)) +
      kv('Chains', r.chains.join(', ') || 'not reported') + kv('Confidence', r.confidence) +
      '</div>' +
      '<h3>Why this price</h3>' + breakdown(r) +
      '<h3>Farm plan</h3><ol class="steps">' + steps + '</ol>' +
      '<button class="copybtn" id="copyPlan" type="button">Copy farm plan</button>';
    document.getElementById('detail').classList.remove('wide');
    document.getElementById('detail').hidden = false;
    document.getElementById('scrim').hidden = false;
    document.getElementById('copyPlan').addEventListener('click', function () {
      var text = r.name + ' farm plan (Pre-Token Radar, snapshot ' + D.as_of + ')\n' + r.farm_steps.map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
      if (navigator.clipboard) navigator.clipboard.writeText(text);
      this.textContent = 'Copied';
    });
  }
  function kv(k, v) { return '<div><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>'; }
  function closeDetail() { document.getElementById('detail').hidden = true; document.getElementById('scrim').hidden = true; }

  // Compare: pin up to three protocols and read them side by side on the model's own terms.
  function farmSummary(r) {
    var capital = '', hold = '';
    r.farm_steps.forEach(function (s) {
      var cm = s.match(/\$(\d+) of capital/);
      if (!capital && cm) capital = '$' + cm[1] + ' capital';
      var hm = s.match(/Time: (\d+ days)\.$/);
      if (hm) hold = 'hold ' + hm[1];
    });
    return (capital || 'see plan') + (hold ? ' · ' + hold : '');
  }
  function renderTray() {
    var tray = document.getElementById('compareTray');
    if (!pinned.length) { tray.hidden = true; tray.innerHTML = ''; return; }
    tray.hidden = false;
    tray.innerHTML = '<span class="traylabel">Compare</span>' + pinned.map(function (s) {
      return '<span class="traychip">#' + bySlug[s].rank + ' ' + esc(bySlug[s].name) + ' <button type="button" data-unpin="' + esc(s) + '" aria-label="Remove">×</button></span>';
    }).join('') + (pinned.length >= 2 ? '<button class="copybtn" id="openCompare" type="button">Compare side by side</button>' : '<span class="trayhint">pin one more to compare</span>');
    var btn = document.getElementById('openCompare');
    if (btn) btn.addEventListener('click', openCompare);
  }
  function openCompare() {
    var picks = pinned.map(function (s) { return bySlug[s]; }).filter(Boolean).slice(0, 3);
    if (picks.length < 2) return;
    function line(label, fn) {
      return '<tr><th>' + esc(label) + '</th>' + picks.map(function (r) { return '<td>' + fn(r) + '</td>'; }).join('') + '</tr>';
    }
    document.getElementById('detailBody').innerHTML =
      '<h2>Side by side</h2><div class="slug">Same model, same snapshot: what separates these prices.</div>' +
      '<table class="compare"><thead><tr><th></th>' + picks.map(function (r) { return '<th>#' + r.rank + ' ' + esc(r.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      line('Implied value', function (r) { return '<b>' + money(r.implied_value_usd) + '</b>'; }) +
      line('Peer range', function (r) { return money(r.implied_low_usd) + '–' + money(r.implied_high_usd); }) +
      line('TVL', function (r) { return money(r.tvl_usd); }) +
      line('7-day change', function (r) { return pct(r.change_7d); }) +
      line('Age, no token', function (r) { return ageText(r.age_days); }) +
      line('Category', function (r) { return esc(r.category || 'Uncategorized'); }) +
      line('Peer multiple', function (r) { return '×' + r.peer_multiple.toFixed(3) + ' (' + r.peer_peers + ' peers)'; }) +
      line('Growth ×', function (r) { return '×' + r.growth_multiplier.toFixed(3); }) +
      line('Maturity ×', function (r) { return '×' + r.maturity_multiplier.toFixed(3); }) +
      line('Chain ×', function (r) { return '×' + r.chain_multiplier.toFixed(3); }) +
      line('Confidence', function (r) { return r.confidence; }) +
      line('Farm entry', function (r) { return esc(farmSummary(r)); }) +
      '</tbody></table>' +
      '<p style="font-size:12.5px">The range is the peer interquartile band at each protocol\'s own multipliers: where the ranking is tight, the bands overlap and the farm cost decides; where they do not overlap, the peer evidence separates them.</p>';
    document.getElementById('detail').classList.add('wide');
    document.getElementById('detail').hidden = false;
    document.getElementById('scrim').hidden = false;
  }

  document.getElementById('tbody').addEventListener('click', function (e) {
    var pin = e.target.closest('[data-pin]');
    if (pin) {
      var slug = pin.dataset.pin;
      var at = pinned.indexOf(slug);
      if (at >= 0) pinned.splice(at, 1);
      else if (pinned.length < 3) pinned.push(slug);
      renderTray();
      render();
      return;
    }
    var tr = e.target.closest('tr[data-slug]');
    if (tr && bySlug[tr.dataset.slug]) openDetail(bySlug[tr.dataset.slug]);
  });
  document.getElementById('compareTray').addEventListener('click', function (e) {
    var un = e.target.closest('[data-unpin]');
    if (un) {
      var at = pinned.indexOf(un.dataset.unpin);
      if (at >= 0) pinned.splice(at, 1);
      renderTray();
      render();
    }
  });
  document.getElementById('earlyGrid').addEventListener('click', function (e) {
    var b = e.target.closest('[data-slug]');
    if (b && bySlug[b.dataset.slug]) openDetail(bySlug[b.dataset.slug]);
  });
  document.getElementById('detailClose').addEventListener('click', closeDetail);
  document.getElementById('scrim').addEventListener('click', closeDetail);
  document.getElementById('earlyToggle').addEventListener('click', function () {
    state.earlyOnly = !state.earlyOnly;
    document.getElementById('earlyOnly').checked = state.earlyOnly;
    render();
  });
  document.getElementById('q').addEventListener('input', function () { state.q = this.value.trim().toLowerCase(); render(); });
  document.getElementById('cat').addEventListener('change', function () { state.cat = this.value; render(); });
  document.getElementById('chain').addEventListener('change', function () { state.chain = this.value; render(); });
  document.getElementById('mintvl').addEventListener('change', function () { state.mintvl = Number(this.value); render(); });
  document.getElementById('growers').addEventListener('change', function () { state.growers = this.checked; render(); });
  document.getElementById('earlyOnly').addEventListener('change', function () { state.earlyOnly = this.checked; render(); });
  document.querySelectorAll('th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.dataset.sort;
      if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = k === 'name' || k === 'category' ? 1 : -1; }
      render();
    });
  });

  // Peer evidence and the live set: the market's own values, kept apart from the ranking.
  document.getElementById('peerBody').innerHTML = D.peers.map(function (p) {
    return '<tr><td>' + esc(p.category) + '</td><td class="num">' + p.peers + '</td><td class="num">' + p.median_ratio.toFixed(3) + '×</td><td class="num">' + p.used_multiple.toFixed(3) + '×</td><td class="num">' + p.low_multiple.toFixed(3) + '–' + p.high_multiple.toFixed(3) + '×</td></tr>';
  }).join('');
  document.getElementById('liveBody').innerHTML = D.live.map(function (r) {
    return '<tr><td><span class="pname">' + esc(r.name) + '</span></td><td>' + esc(r.category || 'Uncategorized') + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + money(r.mcap_usd) + '</td><td class="num">' + r.ratio.toFixed(2) + '×</td><td class="num">' + pct(r.change_7d) + '</td></tr>';
  }).join('');

  applyHash();
  render();
})();
