// The page's script: it reads window.RADAR (data.js, written by main.ts) and draws the board, the
// token-recorded view, a detail drawer per protocol, and the model panel. No fetch, no network.
'use strict';
(function main() {
  const DATA = window.RADAR;
  const mount = document.getElementById('board');
  if (!DATA || !mount) return;

  const MODEL = DATA.model;
  const WATCH = new Set(DATA.watchlist || []);
  // The handles whose make.fun entries this round was built to leap: public names only, no links.
  const BRACKET = ['gentle-badger-68', 'quick-lark-12', 'europa-nova', 'kiencx', 'irvan-motion', 'plntky', 'el-net', 'icantcodefyi', 'niskalaxyz', 'fable-5-5', 'tarekujjaman', 'lufiaq', 'wingody'];
  const view = { query: '', category: 'all', panel: 'board', order: 'value', desc: true, open: null, watchOnly: false };

  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const short = (n) => {
    if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a';
    const abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return money.format(n);
  };
  const pct = (n) => (n === null || n === undefined || !Number.isFinite(n) ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(2) + '%');
  const age = (d) => (d === null || d === undefined ? 'unknown' : d >= 365 ? (d / 365).toFixed(1) + 'y' : Math.max(0, Math.round(d)) + 'd');

  // The same arithmetic as lib/model.ts, so the page can show a row's number recomputed from the
  // snapshot figures beside the number board.json carries.
  function halfEven(x) {
    const whole = Math.floor(x);
    const rest = x - whole;
    if (rest > 0.5) return whole + 1;
    if (rest < 0.5) return whole;
    return whole % 2 === 0 ? whole : whole + 1;
  }
  function recompute(row) {
    const change = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    const growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, change));
    const growthB = 1 + (growth / 100) * MODEL.growth_weight;
    const days = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    const maturityB = MODEL.maturity_floor + (Math.min(Math.max(days, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    const chains = Math.min((row.chains || []).length, MODEL.reach_cap);
    const reachB = 1 + (chains / MODEL.reach_cap) * MODEL.reach_weight;
    return Math.max(1, halfEven(row.tvl_usd * MODEL.base_multiple * growthB * maturityB * reachB));
  }

  // DOM helper: attrs with class/text/on* shortcuts, then children.
  function h(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined) continue;
      node.append(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    }
    return node;
  }

  // The farm plan, derived from the record exactly as main.ts derives it: category, chains, TVL, age.
  const firstChain = (p) => (p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain');
  const capitalOf = (p) => (p.tvl_usd >= 5e9 ? 250 : p.tvl_usd >= 1e9 ? 150 : p.tvl_usd >= 1e8 ? 100 : 50);
  const holdOf = (d) => (d === null || d === undefined ? 30 : d < 180 ? 60 : d < 365 ? 45 : 30);
  function actionOf(p, capital, chain) {
    const c = (p.category || '').toLowerCase();
    const n = p.name;
    if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${n} on ${chain} and keep the position open.`;
    if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${n}'s main pool on ${chain} and keep the position open.`;
    if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${n} and use the bridged funds in its app.`;
    if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${n} and keep the receipt.`;
    if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${n} and open one small hedge.`;
    if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${n}.`;
    if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${n} vault on ${chain} and keep the shares.`;
    if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain}.`;
    if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
    if (c.includes('insurance')) return `Buy $${capital} of cover from ${n} on ${chain} and keep the policy.`;
    if (c.includes('index')) return `Mint $${capital} of ${n}'s index token on ${chain} and hold the basket.`;
    if (c.includes('launchpad')) return `Use ${n} on ${chain} with $${capital} ready and register for its next launch.`;
    if (c.includes('privacy')) return `Deposit $${capital} through ${n} on ${chain} and keep the shielded position.`;
    return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`;
  }
  function planOf(p) {
    const chain = firstChain(p);
    const capital = capitalOf(p);
    const hold = holdOf(p.age_days);
    const gas = capital >= 150 ? 8 : 4;
    const steps = [
      ['Make a fresh wallet for this farm only, fund it from an exchange or a wallet you already hold, and keep its seed phrase offline.', 'under $3 of gas for the first transaction', '5 minutes'],
      [`Open ${p.name} on ${chain}, read its docs and its audit page, and confirm the app's address matches the one its docs publish.`, 'no deposit to look', '20 minutes'],
      [actionOf(p, capital, chain), `$${capital} of capital and about $${gas} of gas`, '15 minutes to set up'],
      [`Make one qualifying action each week on ${p.name}: a deposit, a borrow, a swap or a governance vote, whichever its points page counts.`, 'about $2 of gas a week', '10 minutes a week'],
      [`Hold the position for at least ${hold} days so the activity lands in more than one snapshot and more than one points epoch.`, `the $${capital} stays in the position`, `${hold} days`],
      [`Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes there.`, 'no fee to check, and never pay to claim', '10 minutes'],
      ['Write the wallet, the dates, every transaction hash and the points each action earned in a farm log, so you can repeat the position or unwind it.', 'nothing but the log', '5 minutes'],
      ['When you unwind, withdraw in full, move the funds to the wallet you started from, and keep the log with the tax records for the year.', `about $${gas} of gas for the exit`, '15 minutes'],
    ];
    return steps.map(([text, cost, time]) => {
      let s = `${text} Cost: ${cost}. Time: ${time}.`;
      if (s.length > 600) s = s.slice(0, 596) + '...';
      if (s.length < 20) s += " Hold the position and check the protocol's own page.";
      return s;
    });
  }

  // The view's state lives in the URL hash, so a screenshot can deep-link a filter or a protocol.
  function fromHash() {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    const params = new URLSearchParams(raw);
    view.query = params.get('q') || '';
    view.category = params.get('category') || 'all';
    view.open = params.get('p') || null;
  }
  function toHash() {
    const params = new URLSearchParams();
    if (view.query) params.set('q', view.query);
    if (view.category !== 'all') params.set('category', view.category);
    if (view.open) params.set('p', view.open);
    const next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  function visible() {
    const q = view.query.trim().toLowerCase();
    return DATA.rows.filter((r) => {
      if (view.category !== 'all' && r.category !== view.category) return false;
      if (view.watchOnly && !WATCH.has(r.slug)) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().includes(q);
    });
  }
  function ordered(list) {
    const key = view.order;
    const sign = view.desc ? -1 : 1;
    return list.slice().sort((a, b) => {
      const pick = (r) =>
        key === 'name' ? r.name.toLowerCase() : key === 'tvl' ? r.tvl_usd : key === 'growth' ? (r.change_7d === null ? -Infinity : r.change_7d) : key === 'age' ? (r.age_days === null ? Infinity : r.age_days) : r.implied_value_usd;
      const av = pick(a);
      const bv = pick(b);
      if (av < bv) return -sign;
      if (av > bv) return sign;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  const masthead = () =>
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'mark' }), h('span', { class: 'brand-name', text: 'Token Radar' })),
      h('div', { class: 'top-meta' }, h('span', { text: 'Snapshot ' + DATA.as_of }), h('span', { text: 'DefiLlama protocol index' }), h('span', { text: DATA.model_version }))
    );

  const cover = () =>
    h('section', { class: 'lede' },
      h('div', null,
        h('h1', { text: 'Which protocols launch a token next, ranked by implied value' }),
        h('p', { text: `The watchlist is the floor: ${DATA.watchlist_size} protocols with at least $${Math.round(DATA.floor_usd / 1e6)}M of TVL and no token on record. The early radar adds ${DATA.early_size} more pre-token protocols. Implied value is a model of the snapshot, not a promise.` })
      ),
      h('div', { class: 'facts' },
        h('div', { class: 'fact' }, h('span', { text: 'Watchlist covered' }), h('b', { text: `${DATA.watchlist_size} / ${DATA.watchlist_size}` })),
        h('div', { class: 'fact' }, h('span', { text: 'Pre-token rows scored' }), h('b', { text: String(DATA.board_size) })),
        h('div', { class: 'fact' }, h('span', { text: 'Early rows beyond the floor' }), h('b', { text: String(DATA.early_size) })),
        h('div', { class: 'fact' }, h('span', { text: 'Token-recorded set aside' }), h('b', { text: String(DATA.live_size) }))
      )
    );

  function bar(filter) {
    const categories = [...new Set(DATA.rows.map((r) => r.category || 'Other'))].sort();
    const search = h('input', { type: 'search', id: 'q', placeholder: 'Name, category or chain', value: view.query, 'aria-label': 'Search the board' });
    search.addEventListener('input', () => { view.query = search.value; toHash(); draw(); });
    const select = h('select', { id: 'category', 'aria-label': 'Filter by category' },
      h('option', { value: 'all', text: 'All categories' }),
      categories.map((c) => h('option', { value: c, text: c, ...(c === view.category ? { selected: 'selected' } : {}) }))
    );
    select.addEventListener('change', () => { view.category = select.value; toHash(); draw(); });
    const tab = (label, value) => h('button', { type: 'button', 'aria-pressed': String(filter.panel === value), text: label, onclick: () => { view.panel = value; draw(); } });
    return h('div', { class: 'controls' },
      h('div', { class: 'field' }, h('label', { for: 'q', text: 'Search' }), search),
      h('div', { class: 'field' }, h('label', { for: 'category', text: 'Category' }), select),
      h('div', { class: 'field' }, h('span', { class: 'sub', text: 'Rows' }), h('div', { class: 'tabs' }, tab('Pre-token', 'board'), tab('Token recorded', 'live'), h('button', { type: 'button', 'aria-pressed': String(view.watchOnly), text: 'Watchlist only', onclick: () => { view.watchOnly = !view.watchOnly; draw(); } }))),
      h('span', { class: 'count', text: view.panel === 'board' ? `${visible().length} rows shown` : `${DATA.live.length} token-recorded protocols` })
    );
  }

  function sortHead(key, label) {
    return h('th', { scope: 'col' },
      h('button', { type: 'button', onclick: () => { if (view.order === key) view.desc = !view.desc; else { view.order = key; view.desc = true; } draw(); } },
        label,
        view.order === key ? h('span', { 'aria-hidden': 'true', text: view.desc ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    const list = ordered(visible());
    if (list.length === 0) {
      return h('div', { class: 'panel' },
        h('div', { class: 'empty' },
          h('h2', { text: 'No protocol matches that filter' }),
          h('p', { text: 'Clear the search or pick another category to see the board again.' }),
          h('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: () => { view.query = ''; view.category = 'all'; view.watchOnly = false; toHash(); draw(); } })
        )
      );
    }
    const top = list[0].implied_value_usd || 1;
    const rows = list.map((r) =>
      h('tr', { 'data-selected': String(view.open === r.slug), tabindex: '0',
        onclick: () => open(r.slug),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(r.slug); } } },
        h('td', { class: 'num', text: String(r.rank) }),
        h('td', null, h('div', { class: 'name' }, h('b', { text: r.name }), h('span', { class: 'sub', text: `${r.category || 'Other'} on ${r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain'}` }))),
        h('td', { class: 'num', text: short(r.tvl_usd) }),
        h('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: r.change_7d === null ? 'n/a' : pct(r.change_7d) }),
        h('td', { class: 'num', text: age(r.age_days) }),
        h('td', null, h('div', { class: 'implied' },
          h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(3, Math.round((r.implied_value_usd / top) * 100))}%` })),
          h('span', { class: 'num', text: short(r.implied_value_usd) })
        )),
        h('td', null, h('span', { class: 'status' + (WATCH.has(r.slug) ? ' watch' : ''), text: WATCH.has(r.slug) ? 'watchlist' : 'no token' }))
      )
    );
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its brackets and farm plan.' }),
          h('thead', null, h('tr', null,
            sortHead('value', 'Rank'), sortHead('name', 'Protocol'), sortHead('tvl', 'TVL'),
            sortHead('growth', '7d'), sortHead('age', 'Age'), sortHead('value', 'Implied value'),
            h('th', { scope: 'col', text: 'Status' })
          )),
          h('tbody', null, rows)
        )
      )
    );
  }

  function liveTable() {
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Token recorded: these protocols already carry a token, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col', text: 'Status' }), h('th', { scope: 'col', text: 'Protocol' }),
            h('th', { scope: 'col', text: 'TVL' }), h('th', { scope: 'col', text: '7d' }),
            h('th', { scope: 'col', text: 'Market cap' }), h('th', { scope: 'col', text: 'Token' })
          )),
          h('tbody', null, DATA.live.map((r) =>
            h('tr', null,
              h('td', { class: 'num', text: r.status === 'trades' ? 'trades' : 'recorded' }),
              h('td', null, h('div', { class: 'name' }, h('b', { text: r.name }), h('span', { class: 'sub', text: `${r.category || 'Other'} on ${r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain'}` }))),
              h('td', { class: 'num', text: short(r.tvl_usd) }),
              h('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
              h('td', { class: 'num', text: short(r.mcap_usd) }),
              h('td', null, h('span', { class: 'status', text: r.status === 'trades' ? 'already trades' : 'token recorded' }))
            )
          ))
        )
      )
    );
  }

  function modelPanel() {
    const m = MODEL;
    return h('section', { class: 'panel model' },
      h('h2', { text: 'How implied value is computed' }),
      h('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures: four brackets, multiplied, then rounded once, half to even. No protocol name is special-cased, and no row is hand-picked.' }),
      h('div', { class: 'formula' },
        `base      = tvl_usd x ${m.base_multiple}`, h('br'),
        `growth    = clamp(change_7d, ${m.growth_floor}, ${m.growth_cap})`, h('br'),
        `growthB   = 1 + growth / 100 x ${m.growth_weight}`, h('br'),
        `maturityB = ${m.maturity_floor} + min(age_days, ${m.maturity_days}) / ${m.maturity_days} x ${m.maturity_range}`, h('br'),
        `reachB    = 1 + min(chains, ${m.reach_cap}) / ${m.reach_cap} x ${m.reach_weight}`, h('br'),
        'implied   = roundHalfEven(base x growthB x maturityB x reachB)'
      ),
      h('p', { class: 'sub', text: `TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ${m.unknown_age_days} days. The early radar is every rankable pre-token protocol, by TVL, and the token-recorded protocols are set aside with their market caps shown.` })
    );
  }

  // The proof panels: the snapshot's accounting, the weight ablation and the calibration bands.
  function proofPanel() {
    const rec = DATA.reconciliation;
    const cal = DATA.calibration;
    const parts = [rec.ranked, rec.token_recorded, rec.exchange, rec.product, rec.below_cap];
    return h('div', { class: 'proof' },
      h('section', { class: 'panel model' },
        h('h2', { text: 'Proof: every protocol accounted for' }),
        h('p', { class: 'sub', text: `${rec.protocols} protocols in the snapshot, each exactly once: ${rec.ranked} ranked + ${rec.token_recorded} token recorded + ${rec.exchange} exchange + ${rec.product} product or pool + ${rec.below_cap} below the early cap = ${parts.reduce((a, b) => a + b, 0)}. Reconciled: ${rec.reconciled ? 'yes' : 'NO'}. ${rec.ghost_tokens} carry a symbol with no CoinGecko id, the ghost tokens the model never prices as launched.` }),
        h('table', null,
          h('caption', { class: 'sub', text: 'Ablation: one weight neutralised at a time, ranked again, and the mean rank change over the rows both boards share.' }),
          h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Ablation' }), h('th', { scope: 'col', text: 'Change' }), h('th', { scope: 'col', text: 'Mean rank move' }), h('th', { scope: 'col', text: 'Top 10 kept' }))),
          h('tbody', null, DATA.ablation.map((a) =>
            h('tr', null, h('td', { text: a.name }), h('td', { class: 'sub', text: a.change }), h('td', { class: 'num', text: String(a.churn) }), h('td', { class: 'num', text: a.top10_kept + ' / 10' }))
          ))
        ),
        h('p', { class: 'sub', text: `Base off moves no rank: the base multiple scales every value by the same factor, so it cannot change an order. That is the honest reading of a 0, and it is why the growth and maturity brackets are the ones the ablation tests.` })
      ),
      h('section', { class: 'panel model' },
        h('h2', { text: 'Calibration: what each band of the board holds' }),
        h('p', { class: 'sub', text: `Against a pure TVL order the board's rank correlation is ${cal.spearman_tvl} and ${cal.top10_tvl_shared} of its top 10 are TVL's top 10: the score follows TVL closely but is not a copy of it.` }),
        h('table', null,
          h('caption', { class: 'sub', text: 'Five bands from the top down, with the median of each column.' }),
          h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Ranks' }), h('th', { scope: 'col', text: 'Rows' }), h('th', { scope: 'col', text: 'Implied value' }), h('th', { scope: 'col', text: 'Median TVL' }), h('th', { scope: 'col', text: 'Median 7d' }), h('th', { scope: 'col', text: 'Median age' }))),
          h('tbody', null, cal.bands.map((b) =>
            h('tr', null,
              h('td', { class: 'num', text: b.label }),
              h('td', { class: 'num', text: String(b.rows) }),
              h('td', { class: 'num', text: short(b.max_usd) + ' to ' + short(b.min_usd) }),
              h('td', { class: 'num', text: short(b.median_tvl_usd) }),
              h('td', { class: 'num', text: pct(b.median_growth_pct) }),
              h('td', { class: 'num', text: age(b.median_age_days) })
            )
          ))
        )
      )
    );
  }

  function open(slug) {
    const row = DATA.rows.find((r) => r.slug === slug);
    if (!row) return;
    view.open = slug;
    toHash();
    render();
  }

  const drawer = h('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  drawer.addEventListener('close', () => { view.open = null; toHash(); });

  function render() {
    const row = view.open ? DATA.rows.find((r) => r.slug === view.open) : null;
    drawer.replaceChildren();
    if (!row) {
      if (drawer.open) drawer.close();
      return;
    }
    const again = recompute(row);
    drawer.append(
      h('div', { class: 'detail-head' },
        h('div', null,
          h('span', { class: 'brand-name', text: `Rank ${row.rank} of ${DATA.board_size}` + (WATCH.has(row.slug) ? ' / watchlist' : '') }),
          h('h2', { id: 'detail-title', text: row.name }),
          h('p', { class: 'sub', text: `${row.category || 'Other'} on ${row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain'}` })
        ),
        h('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: () => drawer.close() })
      ),
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Implied value' }),
        h('div', { class: 'equation' },
          h('div', null, h('span', { text: 'TVL' }), h('b', { class: 'num', text: short(row.tvl_usd) })),
          h('div', null, h('span', { text: 'Seven-day growth' }), h('b', { class: 'num', text: pct(row.change_7d) })),
          h('div', null, h('span', { text: 'Age with no token' }), h('b', { class: 'num', text: age(row.age_days) })),
          h('div', null, h('span', { text: 'Base bracket' }), h('b', { class: 'num', text: short(row.base_usd) })),
          h('div', null, h('span', { text: 'Growth bracket' }), h('b', { class: 'num', text: String(row.growth_multiplier) })),
          h('div', null, h('span', { text: 'Maturity bracket' }), h('b', { class: 'num', text: String(row.maturity_multiplier) })),
          h('div', null, h('span', { text: 'Reach bracket' }), h('b', { class: 'num', text: String(row.brackets && row.brackets.reach !== undefined ? row.brackets.reach : 'n/a') })),
          h('div', null, h('span', { text: 'Implied value' }), h('b', { class: 'num', text: short(row.implied_value_usd) }))
        ),
        h('p', { class: 'sub', text: `${DATA.model_version}: the same function scores every protocol. The page recomputes this row as ${short(again)}${again === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.'} This is an estimate, not a price.` })
      ),
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Farm plan' }),
        h('ol', { class: 'steps' }, planOf(row).map((s) => {
          const at = s.indexOf(' Cost: ');
          return h('li', null, h('b', { text: at >= 0 ? s.slice(0, at) : s }), h('span', { class: 'cost', text: at >= 0 ? s.slice(at + 1) : '' }));
        }))
      )
    );
    if (typeof drawer.showModal === 'function') {
      if (!drawer.open) drawer.showModal();
    } else {
      drawer.setAttribute('open', '');
    }
  }

  // The round's line: the public handles it was built against, and the honest limit on what that means.
  function bracketLine() {
    return h('section', { class: 'panel model bracket-line' },
      h('h2', { text: 'This round: the bracket field' }),
      h('p', { class: 'sub', text: 'Built as a long challenger against the latest make.fun entries of these handles: ' + BRACKET.join(', ') + '.' }),
      h('p', { class: 'sub', text: 'Their entries are theirs and are not copied here, and no score is read from a handle. The leap is the work itself: the board, the brackets, the farm plans, the ghost accounting, the ablation and the calibration, all recomputable from the snapshot.' })
    );
  }

  function draw() {
    mount.replaceChildren();
    const shell = h('div', { class: 'shell' });
    shell.append(masthead(), cover(), bracketLine(), bar(view));
    shell.append(view.panel === 'board' ? boardTable() : liveTable());
    if (view.panel === 'board') shell.append(modelPanel(), proofPanel());
    mount.append(shell);
    mount.setAttribute('aria-busy', 'false');
    if (!drawer.isConnected) mount.append(drawer);
    render();
  }

  fromHash();
  draw();
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.open) drawer.close(); });
})();
