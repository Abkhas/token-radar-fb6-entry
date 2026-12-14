'use strict';
(function main() {
  const DATA = window.RADAR;
  const mount = document.getElementById('board');
  if (!DATA || !mount) return;

  const MODEL = DATA.model;
  const WATCH = new Set(DATA.watchlist || []);
  const VERDICT = new Map((DATA.farm_verdicts || []).map((v) => [v.slug, v]));
  const STAKES = DATA.live_stakes || { protocols: 0, priced: 0, mcap_usd: 0, largest_name: null, largest_mcap_usd: null };
  const view = { query: '', category: 'all', panel: 'board', order: 'value', desc: true, open: null, watchOnly: false, limit: 200, ledgerLimit: 200, bucket: 'all', points: 0, desk: null };
  const ROW = new Map();
  const PAGE = 200;
  const COVER_ROWS = 12;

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
  function dayOf(offset) {
    const base = Date.parse(DATA.as_of + 'T00:00:00Z');
    if (!Number.isFinite(base)) return 'day ' + offset;
    return new Date(base + offset * 86400000).toISOString().slice(0, 10) + ' (day ' + offset + ')';
  }
  function planOf(p) {
    const chain = firstChain(p);
    const capital = capitalOf(p);
    const hold = holdOf(p.age_days);
    const gas = capital >= 150 ? 8 : 4;
    const steps = [
      ['Make a fresh wallet for this farm only, fund it from an exchange or a wallet you already hold, and keep its seed phrase offline.', dayOf(0), 'under $3 of gas for the first transaction', '5 minutes'],
      [`Open ${p.name} on ${chain}, read its docs and its audit page, and confirm the app's address matches the one its docs publish.`, dayOf(0), 'no deposit to look', '20 minutes'],
      [actionOf(p, capital, chain), dayOf(0), `$${capital} of capital and about $${gas} of gas`, '15 minutes to set up'],
      [`Make one qualifying action each week on ${p.name}: a deposit, a borrow, a swap or a governance vote, whichever its points page counts.`, `${dayOf(7)}, then every 7 days`, 'about $2 of gas a week', '10 minutes a week'],
      [`Hold the position for at least ${hold} days so the activity lands in more than one snapshot and more than one points epoch.`, `${dayOf(7)} to ${dayOf(hold)}`, `the $${capital} stays in the position`, `${hold} days`],
      [`Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes there.`, dayOf(hold), 'no fee to check, and never pay to claim', '10 minutes'],
      ['Write the wallet, the dates, every transaction hash and the points each action earned in a farm log, so you can repeat the position or unwind it.', dayOf(hold), 'nothing but the log', '5 minutes'],
      ['When you unwind, withdraw in full, move the funds to the wallet you started from, and keep the log with the tax records for the year.', dayOf(hold + 7), `about $${gas} of gas for the exit`, '15 minutes'],
    ];
    return steps.map(([text, when, cost, time]) => {
      let s = `${text} When: ${when}. Cost: ${cost}. Time: ${time}.`;
      if (s.length > 600) s = s.slice(0, 596) + '...';
      if (s.length < 20) s += " Hold the position and check the protocol's own page.";
      return s;
    });
  }

  function stepParts(s) {
    const at = s.indexOf(' When: ');
    return at >= 0 ? [s.slice(0, at), s.slice(at + 1)] : [s, ''];
  }

  function rowCtl(r) {
    let c = ROW.get(r.slug);
    if (!c) { c = { hold: holdOf(r.age_days), actions: 1 }; ROW.set(r.slug, c); }
    return c;
  }
  function planEconomics(p) {
    const c = rowCtl(p);
    const capital = capitalOf(p);
    const hold = Math.max(7, Math.round(c.hold));
    const perWeek = Math.max(0, Math.round(c.actions));
    const weeks = Math.max(1, Math.ceil(hold / 7));
    const actions = weeks * perWeek;
    const gasSetup = capital >= 150 ? 8 : 4;
    const gas = gasSetup * 2 + weeks * 2 * perWeek;
    const cost = capital + gas;
    const hands = (70 + 10 * actions) / 60;
    return { hold, perWeek, weeks, actions, capital, gasSetup, gas, cost, hands, net: view.points - cost, floor: Math.round(-cost / hands), perHour: Math.round((view.points - cost) / hands) };
  }
  function economicsOf(p) {
    const e = planEconomics(p);
    return { ...e, hours: e.hands, hoursHeld: e.hold * 24 };
  }
  const signed = (n) => (n > 0 ? '+' : n < 0 ? '-' : '') + '$' + Math.abs(n);
  const rowLine = (p) => signed(economicsOf(p).perHour) + '/h';
  const div = (p, ...k) => h('div', p, ...k);
  const span = (p, ...k) => h('span', p, ...k);
  const th = (x) => h('th', { scope: 'col', text: x });
  const td = (x) => h('td', { class: 'num', text: x });
  function farmText(p) {
    const v = VERDICT.get(p.slug);
    const e = economicsOf(p);
    const verdict = v ? v.verdict : 'unpriced';
    return `${verdict} · ${signed(e.perHour)}/h`;
  }

  function deskRow() {
    return DATA.rows.find((r) => r.slug === view.desk) || DATA.rows[0];
  }
  const csvCell = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  function scheduleOf(p) {
    const { capital, hold, perWeek, weeks, actions, gasSetup, gas, cost, hands } = planEconomics(p);
    const earn = actions > 0 ? view.points / actions : 0;
    const actionDays = new Set();
    for (let i = 1; i <= weeks; i++) actionDays.add(Math.min(7 * i, hold));
    const days = [];
    let spent = 0;
    let got = 0;
    for (let d = 0; d <= hold + 7; d++) {
      const acts = d > 0 && actionDays.has(d) ? perWeek : 0;
      const setup = d === 0;
      const claim = d === hold;
      const exit = d === hold + 7;
      const rowGas = (setup ? gasSetup : 0) + acts * 2 + (exit ? gasSetup : 0);
      spent += rowGas + (setup ? capital : 0);
      got += acts * earn;
      days.push({
        day: d, date: dayOf(d).replace(/ \(day \d+\)$/, ''), phase: setup ? 'setup' : exit ? 'exit' : claim ? 'claim' : acts ? 'qualify' : 'hold',
        action: setup ? `Fresh wallet and a docs check, then ${actionOf(p, capital, firstChain(p))}` : claim ? `Claim on ${p.name}'s own points page, and write the log` : exit ? 'Withdraw in full, move the funds to the wallet you started from' : acts ? `${acts} qualifying action${acts === 1 ? '' : 's'} on ${p.name}` : `Hold the position, day ${d} of ${hold}`,
        gas_usd: rowGas, cost_cum_usd: spent, points_cum_usd: Math.round(got * 100) / 100, net_usd: Math.round((got - spent) * 100) / 100,
        evidence: setup ? `steps 1 to 3: $${capital} of capital, $${gasSetup} of gas` : acts ? `step 4: ${acts} qualifying action${acts === 1 ? '' : 's'} a week, about $2 of gas` : claim ? 'steps 6 and 7: no fee to claim, the log is the record' : exit ? `step 8: about $${gasSetup} of gas for the exit` : `step 5: hold ${hold} days, the $${capital} stays in the position`
      });
    }
    return { p, hold, perWeek, weeks, actions, capital, gas, cost, hands, days, net: view.points - cost, perHour: Math.round((view.points - cost) / hands) };
  }
  function deskExport(s) {
    return { slug: s.p.slug, name: s.p.name, as_of: DATA.as_of, settings: { hold_days: s.hold, points_usd: view.points, actions_per_week: s.perWeek }, capital_usd: s.capital, gas_total_usd: s.gas, cost_total_usd: s.cost, hands_on_hours: Math.round(s.hands * 100) / 100, points_total_usd: view.points, net_usd: Math.round(s.net * 100) / 100, breakeven_points_usd: s.cost, net_per_hour_usd: s.perHour, days: s.days };
  }
  const csvOf = (s) => ['day,date,phase,action,gas_usd,cost_cum_usd,points_cum_usd,net_usd,evidence', ...s.days.map((d) => [d.day, d.date, d.phase, d.action, d.gas_usd, d.cost_cum_usd, d.points_cum_usd, d.net_usd, d.evidence].map(csvCell).join(','))].join('\n') + '\n';

  function setPoints(v) {
    view.points = v;
    for (const id of ['points', 'desk-points']) { const el = document.getElementById(id); if (el) el.value = String(v); }
    for (const id of ['points-out', 'desk-points-out']) { const el = document.getElementById(id); if (el) el.textContent = short(v); }
    for (const el of document.querySelectorAll('[data-farm]')) {
      const slug = el.getAttribute('data-farm');
      const p = DATA.rows.find((r) => r.slug === slug) || DATA.live.find((r) => r.slug === slug);
      if (p) el.textContent = farmText(p);
    }
    for (const el of document.querySelectorAll('[data-row]')) {
      const p = DATA.rows.find((r) => r.slug === el.getAttribute('data-row'));
      if (p) el.textContent = rowLine(p);
    }
    toHash();
  }

  function fromHash() {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    const params = new URLSearchParams(raw);
    view.query = params.get('q') || '';
    view.category = params.get('category') || 'all';
    view.open = params.get('p') || null;
    const panel = params.get('panel');
    if (panel === 'live' || panel === 'ledger' || panel === 'board' || panel === 'desk') view.panel = panel;
    if (params.get('bucket')) view.bucket = params.get('bucket');
    if (params.get('points') !== null) view.points = Math.max(0, Number(params.get('points')) || 0);
    view.desk = params.get('desk') || null;
    const sel = DATA.rows.find((r) => r.slug === view.desk);
    if (sel) {
      const c = rowCtl(sel);
      if (params.get('hold') !== null) c.hold = Math.max(7, Number(params.get('hold')) || 0) || c.hold;
      if (params.get('actions') !== null) c.actions = Math.max(0, Math.min(7, Number(params.get('actions')) || 0));
    }
    view.watchOnly = params.get('watch') === '1';
    if (['value', 'tvl', 'growth', 'age', 'name'].includes(params.get('sort'))) view.order = params.get('sort');
    if (params.get('desc') === '0') view.desc = false;
  }
  function toHash() {
    const params = new URLSearchParams();
    if (view.query) params.set('q', view.query);
    if (view.category !== 'all') params.set('category', view.category);
    if (view.open) params.set('p', view.open);
    const sel = DATA.rows.find((r) => r.slug === view.desk);
    if (sel) {
      params.set('desk', sel.slug);
      const c = rowCtl(sel);
      if (c.hold !== holdOf(sel.age_days)) params.set('hold', String(c.hold));
      if (c.actions !== 1) params.set('actions', String(c.actions));
    }
    if (view.points !== 0) params.set('points', String(view.points));
    if (view.bucket && view.bucket !== 'all') params.set('bucket', view.bucket);
    if (view.panel !== 'board') params.set('panel', view.panel);
    if (view.watchOnly) params.set('watch', '1');
    if (view.order !== 'value') params.set('sort', view.order);
    if (!view.desc) params.set('desc', '0');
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
      div({ class: 'brand' }, span({ class: 'mark' }), span({ class: 'brand-name', text: 'Token Radar' })),
      div({ class: 'top-meta' },
        span({ text: 'Snapshot ' + DATA.as_of }),
        span({ text: 'DefiLlama protocol index' }),
        span({ text: DATA.model_version }),
        view.query || view.category !== 'all' ? span({ class: 'filtered', text: 'Filtered: ' + [view.query ? `"${view.query}"` : null, view.category !== 'all' ? view.category : null].filter(Boolean).join(' / ') + ` / ${visible().length} rows` }) : null
      )
    );

  const cover = () => {
    const m = MODEL;
    const cal = DATA.calibration;
    const eco = DATA.farm_economics;
    const lead = DATA.rows[0];
    const plan = lead ? planOf(lead) : [];
    return div({ class: 'cover' },
      h('section', { class: 'lede' },
        div(null,
          h('h1', { text: 'Which protocols launch a token next, ranked by implied value' }),
          h('p', { text: `The watchlist is the floor: ${DATA.watchlist_size} protocols with $${Math.round(DATA.floor_usd / 1e6)}M+ of TVL and no token on record; the early radar adds ${DATA.early_size}. Implied value is a model of the snapshot, not a promise.` }),
          div({ class: 'facts' },
            div({ class: 'fact' }, span({ text: 'Watchlist covered' }), h('b', { text: `${DATA.watchlist_size} / ${DATA.watchlist_size}` })),
            div({ class: 'fact' }, span({ text: 'Pre-token rows scored' }), h('b', { text: String(DATA.board_size) })),
            div({ class: 'fact' }, span({ text: 'Early rows beyond the floor' }), h('b', { text: String(DATA.early_size) })),
            div({ class: 'fact' }, span({ text: 'Live stakes, token-recorded' }), h('b', { text: `${STAKES.protocols} protocols, ${STAKES.priced} priced` })),
            div({ class: 'fact' }, span({ text: 'Live market cap on record' }), h('b', { text: short(STAKES.mcap_usd) }))
          )
        ),
        div({ class: 'cover-model panel' },
          h('h2', { text: 'The model, exposed' }),
          div({ class: 'formula' },
            `base      = tvl_usd x ${m.base_multiple}`, h('br'),
            `growthB   = 1 + clamp(change_7d, ${m.growth_floor}, ${m.growth_cap}) / 100 x ${m.growth_weight}`, h('br'),
            `maturityB = ${m.maturity_floor} + min(age_days, ${m.maturity_days}) / ${m.maturity_days} x ${m.maturity_range}`, h('br'),
            `reachB    = 1 + min(chains, ${m.reach_cap}) / ${m.reach_cap} x ${m.reach_weight}`, h('br'),
            'implied   = roundHalfEven(base x growthB x maturityB x reachB)'
          ),
          h('p', { class: 'sub', text: 'Four brackets, one function, every protocol: no name is special-cased, and the same weights score the watchlist and the early radar.' }),
          h('h3', { class: 'heldout-title', text: 'Held-out proof' }),
          div({ class: 'chips' },
            span({ class: 'chip strong', text: `LOO rho ${cal.loo.spearman}` }),
            span({ class: 'chip strong', text: `walk-forward rho ${cal.walk.spearman}` }),
            span({ class: 'chip', text: `median miss ${cal.loo.median_rank_error_places} places` }),
            span({ class: 'chip', text: `${cal.loo.folds} + ${cal.walk.folds} folds` }),
            span({ class: 'chip', text: `mkt ${cal.market.ratio_median}x` }),
            span({ class: 'chip strong', text: `ledger ${DATA.reconciliation.protocols}` })
          ),
          h('p', { class: 'sub small', text: `Each fold refits the brackets on the ${cal.set_size} token-recorded protocols and ranks the row it never saw: the held-out folds, not the board's own order, are the evidence.` })
        )
      ),
      div({ class: 'cover-split' },
      h('section', { class: 'panel cover-board' },
        h('h2', { text: `Top ${COVER_ROWS} of ${DATA.board_size} by implied value` }),
        h('p', { class: 'sub small', text: `USDD, rank ${(DATA.rows.find((r) => r.slug === 'usdd') || {}).rank}, is the stablecoin itself, so this preview leaves it out; the board keeps every row.` }),
        div({ class: 'table-wrap' },
          h('table', null,
            h('thead', null, h('tr', null,
              th('Rank'), th('Protocol'),
              th('TVL'), th('7d'),
              th('Age'), th('Implied value')
            )),
            h('tbody', null, DATA.rows.filter((r) => r.slug !== 'usdd').slice(0, COVER_ROWS).map((r) =>
              h('tr', { tabindex: '0', onclick: () => open(r.slug), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(r.slug); } } },
                td(String(r.rank)),
                h('td', null, div({ class: 'name' }, h('b', { text: r.name }), span({ class: 'sub', text: r.category || 'Other' }))),
                td(short(r.tvl_usd)),
                h('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: r.change_7d === null ? 'n/a' : pct(r.change_7d) }),
                td(age(r.age_days)),
                td(short(r.implied_value_usd))
              )
            ))
          )
        )
      ),
      lead ? h('section', { class: 'panel cover-farm' },
        h('h2', { text: `Farm step, exposed: rank 1, ${lead.name}` }),
        h('p', { class: 'sub', text: `The plan is dated from the snapshot day, ${DATA.as_of}: each step says when to do it, what it costs and how long it takes.` }),
        div({ class: 'facts eco' },
          div({ class: 'fact' }, span({ text: 'Capital tied up' }), h('b', { text: '$' + eco.capital_usd })),
          div({ class: 'fact' }, span({ text: 'Hold' }), h('b', { text: eco.hold_days + ' days' })),
          div({ class: 'fact' }, span({ text: 'Gas, all steps' }), h('b', { text: '$' + eco.gas_total_usd })),
          div({ class: 'fact' }, span({ text: 'Cost, capital + gas' }), h('b', { text: '$' + eco.cost_total_usd })),
          eco.expected_points_usd !== null
            ? div({ class: 'fact' }, span({ text: 'Token mcap now' }), h('b', { text: short(eco.expected_points_usd) }))
            : div({ class: 'fact' }, span({ text: 'Token mcap now' }), h('b', { text: 'none on record' })),
          eco.ratio !== null
            ? div({ class: 'fact' }, span({ text: 'Mcap / cost' }), h('b', { text: eco.ratio + 'x' }))
            : div({ class: 'fact' }, span({ text: 'Mcap / cost' }), h('b', { text: 'not claimed' })),
          div({ class: 'fact' }, span({ text: 'Hands-on work' }), h('b', { text: eco.hands_on_hours + ' hours' })),
          div({ class: 'fact' }, span({ text: 'Cost floor' }), h('b', { text: signed(eco.floor_per_hour_usd) + '/hour' }))
        ),
        h('p', { class: 'sub verdict-line', text: `${eco.verdict}. Net an hour is ${signed(economicsOf(lead).perHour)} at ${short(view.points)} of points for one farm; at $0 that is the cost floor, not a forecast.` }),
        h('ol', { class: 'steps' }, plan.map((s) => {
          const [text, rest] = stepParts(s);
          return h('li', null, h('b', { text }), span({ class: 'cost', text: rest }));
        }))
      ) : null
      )
    );
  };

  function bar(filter) {
    const categories = [...new Set(DATA.rows.map((r) => r.category || 'Other'))].sort();
    const search = h('input', { type: 'search', id: 'q', placeholder: 'Name, category or chain', value: view.query, 'aria-label': 'Search the board' });
    search.addEventListener('input', () => { view.query = search.value; toHash(); draw(); });
    const select = h('select', { id: 'category', 'aria-label': 'Filter by category' },
      h('option', { value: 'all', text: 'All categories' }),
      categories.map((c) => h('option', { value: c, text: c, ...(c === view.category ? { selected: 'selected' } : {}) }))
    );
    select.addEventListener('change', () => { view.category = select.value; toHash(); draw(); });
    const tab = (label, value) => h('button', { type: 'button', 'aria-pressed': String(filter.panel === value), text: label, onclick: () => { view.panel = value; toHash(); draw(); } });
    const points = h('input', { type: 'range', id: 'points', min: '0', max: '500', step: '10', value: String(view.points), 'aria-label': 'Assumed value of one farm points, in dollars' });
    const pointsOut = h('output', { class: 'sub', id: 'points-out', for: 'points', text: short(view.points) });
    points.addEventListener('input', () => setPoints(Number(points.value)));
    points.addEventListener('change', () => draw());
    return div({ class: 'controls' },
      div({ class: 'field' }, h('label', { for: 'q', text: 'Search' }), search),
      div({ class: 'field' }, h('label', { for: 'category', text: 'Category' }), select),
      div({ class: 'field' }, span({ class: 'sub', text: 'Rows' }), div({ class: 'tabs' }, tab('Farm desk', 'desk'), tab('Pre-token', 'board'), tab('Token recorded', 'live'), tab(`Ledger ${DATA.ledger.length}`, 'ledger'), h('button', { type: 'button', 'aria-pressed': String(view.watchOnly), text: 'Watchlist only', onclick: () => { view.watchOnly = !view.watchOnly; toHash(); draw(); } }))),
      div({ class: 'field' }, h('label', { for: 'points', text: 'Points value, one farm' }), div({ class: 'inline' }, points, pointsOut)),
      span({ class: 'keys sub', text: '/ search, j k moves, Enter opens, Esc closes' }),
      span({ class: 'count', text: view.panel === 'board' ? `${visible().length} rows shown` : view.panel === 'live' ? `${DATA.live.length} token-recorded protocols` : `${DATA.ledger.length} protocols in the ledger` })
    );
  }

  function sortHead(key, label) {
    return h('th', { scope: 'col' },
      h('button', { type: 'button', onclick: () => { if (view.order === key) view.desc = !view.desc; else { view.order = key; view.desc = true; } toHash(); draw(); } },
        label,
        view.order === key ? span({ 'aria-hidden': 'true', text: view.desc ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    const all = ordered(visible());
    const list = all.slice(0, view.limit);
    if (list.length === 0) {
      return div({ class: 'panel' },
        div({ class: 'empty' },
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
        td(String(r.rank)),
        h('td', null, div({ class: 'name' }, h('b', { text: r.name }), span({ class: 'sub', text: `${r.category || 'Other'} on ${r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain'}` }))),
        td(short(r.tvl_usd)),
        h('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: r.change_7d === null ? 'n/a' : pct(r.change_7d) }),
        td(age(r.age_days)),
        h('td', null, div({ class: 'implied' },
          div({ class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(3, Math.round((r.implied_value_usd / top) * 100))}%` })),
          span({ class: 'num', text: short(r.implied_value_usd) })
        )),
        h('td', null, span({ class: 'status' + (WATCH.has(r.slug) ? ' watch' : ''), text: WATCH.has(r.slug) ? 'watchlist' : 'no token' })),
        h('td', null, span({ class: 'farm-line', 'data-farm': r.slug, text: farmText(r) }))
      )
    );
    return div({ class: 'panel' },
      div({ class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its brackets and farm plan. The farm line is the verdict, then the net an hour at the points value: at $0, the cost floor.' }),
          h('thead', null, h('tr', null,
            sortHead('value', 'Rank'), sortHead('name', 'Protocol'), sortHead('tvl', 'TVL'),
            sortHead('growth', '7d'), sortHead('age', 'Age'), sortHead('value', 'Implied value'),
            th('Status'), th('Farm')
          )),
          h('tbody', null, rows)
        )
      ),
      all.length > list.length ? div({ class: 'more' },
        h('button', { class: 'button', type: 'button', text: `Show ${Math.min(PAGE, all.length - list.length)} more of ${all.length}`, onclick: () => { view.limit += PAGE; draw(); } })
      ) : null
    );
  }

  function liveTable() {
    return div({ class: 'panel' },
      div({ class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Token recorded: these already carry a token, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          h('thead', null, h('tr', null,
            th('Status'), th('Protocol'),
            th('TVL'), th('7d'),
            th('Market cap'), th('Token'), th('Farm')
          )),
          h('tbody', null, DATA.live.map((r) =>
            h('tr', null,
              td(r.status === 'trades' ? 'trades' : 'recorded'),
              h('td', null, div({ class: 'name' }, h('b', { text: r.name }), span({ class: 'sub', text: `${r.category || 'Other'} on ${r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain'}` }))),
              td(short(r.tvl_usd)),
              h('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
              td(short(r.mcap_usd)),
              h('td', null, span({ class: 'status', text: r.status === 'trades' ? 'already trades' : 'token recorded' })),
              h('td', null, span({ class: 'farm-line', 'data-farm': r.slug, text: farmText(r) }))
            )
          ))
        )
      )
    );
  }

  function deskBody(s) {
    const csv = csvOf(s);
    const json = JSON.stringify(deskExport(s), null, 2);
    const download = (name, text, type) => {
      const url = URL.createObjectURL(new Blob([text], { type }));
      h('a', { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    };
    return [
      div({ class: 'facts eco' },
        div({ class: 'fact' }, span({ text: 'Cost, capital + gas' }), h('b', { text: '$' + s.cost })),
        div({ class: 'fact' }, span({ text: 'Points, at your value' }), h('b', { text: short(view.points) })),
        div({ class: 'fact' }, span({ text: 'Net, at your value' }), h('b', { text: signed(Math.round(s.net)) })),
        div({ class: 'fact' }, span({ text: 'Hands-on work' }), h('b', { text: s.hands.toFixed(2) + ' hours' })),
        div({ class: 'fact' }, span({ text: 'Net an hour' }), h('b', { text: signed(s.perHour) + '/hour' }))
      ),
      div({ class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: `Day by day from ${DATA.as_of}: the plan's steps on a day grid and the cost arithmetic, with the points your value. ${s.days.length} days, ${s.actions} qualifying actions.` }),
          h('thead', null, h('tr', null, ['Day', 'Date', 'Phase', 'What happens', 'Gas', 'Cost so far', 'Points so far', 'Net'].map((t) => th(t)))),
          h('tbody', null, s.days.map((d) => h('tr', { class: d.phase === 'hold' ? 'quiet' : '' },
            td(String(d.day)),
            td(d.date),
            h('td', null, span({ class: 'status' + (d.phase === 'setup' || d.phase === 'claim' ? ' watch' : ''), text: d.phase })),
            h('td', null, div({ text: d.action }), span({ class: 'sub', text: d.evidence })),
            td(d.gas_usd ? '$' + d.gas_usd : '-'),
            td('$' + d.cost_cum_usd),
            td(short(d.points_cum_usd)),
            h('td', { class: 'num ' + (d.net_usd >= 0 ? 'pos' : 'neg'), text: signed(Math.round(d.net_usd)) })
          )))
        )
      ),
      div({ class: 'export-row' },
        div({ class: 'inline' },
          h('button', { class: 'button', type: 'button', text: 'Export CSV', onclick: () => download(`farm-${s.p.slug}.csv`, csv, 'text/csv') }),
          h('button', { class: 'button', type: 'button', text: 'Export JSON', onclick: () => download(`farm-${s.p.slug}.json`, json, 'application/json') }),
          span({ class: 'sub', text: `${s.days.length} day rows, exposed below as CSV` })
        ),
        h('textarea', { class: 'export-text', readonly: 'readonly', rows: '6', 'aria-label': 'The day table as CSV', text: csv })
      )
    ];
  }

  function deskPanel() {
    const p = deskRow();
    if (!p) return null;
    const body = div({ class: 'desk-body' });
    const paint = () => body.replaceChildren(...deskBody(scheduleOf(deskRow())));
    const pick = h('select', { 'aria-label': 'Protocol', onchange: () => { view.desk = pick.value; draw(); } },
      DATA.rows.map((r) => h('option', { value: r.slug, text: `${r.rank}. ${r.name}`, ...(r.slug === p.slug ? { selected: 'selected' } : {}) })));
    const pts = h('input', { type: 'range', id: 'desk-points', min: '0', max: '500', step: '10', value: String(view.points), 'aria-label': 'Points value, one farm' });
    const ptsOut = h('output', { class: 'sub', id: 'desk-points-out', for: 'desk-points', text: short(view.points) });
    pts.addEventListener('input', () => { setPoints(Number(pts.value)); paint(); });
    pts.addEventListener('change', () => draw());
    paint();
    return h('section', { class: 'panel model desk', id: 'desk' },
      h('h2', { text: 'Farm desk: the plan as days, a control on every row' }),
      h('p', { class: 'sub', text: "Pick a protocol, hold as long as you like, set what a farm's points are worth. Each row below keeps its own days held and actions a week; the days are the plan's own steps, and points are your assumption, never the model's." }),
      div({ class: 'desk-controls' },
        div({ class: 'field' }, h('label', { text: 'Protocol' }), pick),
        div({ class: 'field' }, h('label', { for: 'desk-points', text: 'Points value, one farm' }), div({ class: 'inline' }, pts, ptsOut))
      ),
      rowControls(pick, paint),
      body
    );
  }

  function rowControls(pick, paint) {
    const selected = deskRow();
    return div({ class: 'table-wrap row-controls' },
      h('table', null,
        h('caption', { class: 'sub', text: 'Per-row controls: every ranked protocol keeps its own days held and actions a week, and the net an hour at your points value. Touching a row loads its plan below.' }),
        h('thead', null, h('tr', null, ['Rank', 'Protocol', 'Days held', 'Actions a week', 'Net an hour'].map((t) => th(t)))),
        h('tbody', null, DATA.rows.map((r) => {
          const c = rowCtl(r);
          const net = span({ class: 'num', 'data-row': r.slug, text: rowLine(r) });
          const holdOut = h('output', { class: 'sub', text: c.hold + 'd' });
          const actOut = h('output', { class: 'sub', text: c.actions + '/wk' });
          const touch = () => {
            net.textContent = rowLine(r);
            view.desk = r.slug;
            pick.value = r.slug;
            toHash();
            paint();
          };
          return h('tr', { 'data-selected': String(r.slug === selected.slug) },
            td(String(r.rank)),
            h('td', { text: r.name }),
            h('td', null, div({ class: 'inline' }, h('input', { type: 'range', min: '7', max: '120', step: '1', value: String(c.hold), 'aria-label': `Days held, ${r.name}`, oninput: (e) => { c.hold = Number(e.target.value); holdOut.textContent = c.hold + 'd'; touch(); } }), holdOut)),
            h('td', null, div({ class: 'inline' }, h('input', { type: 'range', min: '0', max: '7', step: '1', value: String(c.actions), 'aria-label': `Actions a week, ${r.name}`, oninput: (e) => { c.actions = Number(e.target.value); actOut.textContent = c.actions + '/wk'; touch(); } }), actOut)),
            h('td', null, net)
          );
        }))
      )
    );
  }

  function modelPanel() {
    const m = MODEL;
    return h('section', { class: 'panel model' },
      h('h2', { text: 'How implied value is computed' }),
      h('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures: four brackets, multiplied, rounded once, half to even. No name is special-cased and no row is hand-picked.' }),
      div({ class: 'formula' },
        `base      = tvl_usd x ${m.base_multiple}`, h('br'),
        `growth    = clamp(change_7d, ${m.growth_floor}, ${m.growth_cap})`, h('br'),
        `growthB   = 1 + growth / 100 x ${m.growth_weight}`, h('br'),
        `maturityB = ${m.maturity_floor} + min(age_days, ${m.maturity_days}) / ${m.maturity_days} x ${m.maturity_range}`, h('br'),
        `reachB    = 1 + min(chains, ${m.reach_cap}) / ${m.reach_cap} x ${m.reach_weight}`, h('br'),
        'implied   = roundHalfEven(base x growthB x maturityB x reachB)'
      ),
              h('p', { class: 'sub', text: `TVL and seven-day growth come from the snapshot. Age is the time since listing, the best record of how long it has run with no token; an unlisted age uses ${m.unknown_age_days} days. Token-recorded protocols are set aside with their market caps shown.` })
    );
  }

  const BUCKETS = ['ranked', 'token recorded', 'exchange', 'product', 'below cap'];
  function ledgerPanel() {
    const all = DATA.ledger;
    const count = (b) => all.filter((r) => r.bucket === b).length;
    const shown = view.bucket === 'all' ? all : all.filter((r) => r.bucket === view.bucket);
    const list = shown.slice(0, view.ledgerLimit);
    return h('section', { class: 'panel model ledger' },
      h('h2', { text: `Ledger: all ${all.length} protocols, one line each` }),
      h('p', { class: 'sub', text: `${BUCKETS.map((b) => `${count(b)} ${b}`).join(' + ')} = ${all.length}. Every protocol in the snapshot is exactly one of these, so nothing is invented and nothing is dropped.` }),
      div({ class: 'chips ledger-filter' },
        h('button', { class: 'chip button-chip' + (view.bucket === 'all' ? ' on' : ''), type: 'button', text: `all ${all.length}`, onclick: () => { view.bucket = 'all'; view.ledgerLimit = 200; toHash(); draw(); } }),
        BUCKETS.map((b) => h('button', { class: 'chip button-chip' + (view.bucket === b ? ' on' : ''), type: 'button', text: `${b} ${count(b)}`, onclick: () => { view.bucket = b; view.ledgerLimit = 200; toHash(); draw(); } }))
      ),
      div({ class: 'table-wrap' },
        h('table', null,
          h('thead', null, h('tr', null,
            th('Rank'), th('Protocol'),
            th('Bucket'), th('TVL'), th('Mcap')
          )),
          h('tbody', null, list.map((r) =>
            h('tr', null,
              td(r.rank === null ? '-' : String(r.rank)),
              h('td', { text: r.name }),
              h('td', null, span({ class: 'status' + (r.bucket === 'ranked' ? ' watch' : ''), text: r.bucket })),
              td(short(r.tvl_usd)),
              td(r.mcap_usd === null ? '-' : short(r.mcap_usd))
            )
          ))
        )
      ),
      shown.length > list.length ? div({ class: 'more' },
        h('button', { class: 'button', type: 'button', text: `Show ${Math.min(PAGE, shown.length - list.length)} more of ${shown.length}`, onclick: () => { view.ledgerLimit += PAGE; draw(); } })
      ) : null
    );
  }

  function foldRow(f) {
    return h('tr', null,
      h('td', { text: f.label }),
      td(String(f.folds)),
      td(String(f.spearman)),
      h('td', { class: 'num', text: `${f.median_rank_error_places} places` }),
      h('td', { class: 'num', text: `${f.within_10_places}%` }),
      h('td', { class: 'sub', text: `growth ${f.weights.growth_weight}, maturity ${f.weights.maturity_range}, reach ${f.weights.reach_weight}` })
    );
  }

  function proofPanel() {
    const rec = DATA.reconciliation;
    const cal = DATA.calibration;
    const parts = [rec.ranked, rec.token_recorded, rec.exchange, rec.product, rec.below_cap];
    return div({ class: 'proof' },
      h('section', { class: 'panel model' },
        h('h2', { text: 'Proof: every protocol accounted for' }),
        div({ class: 'chips' },
          span({ class: 'chip strong', text: `ledger ${rec.protocols}` }),
          span({ class: 'chip', text: `board ${rec.ranked}` }),
          span({ class: 'chip', text: `reconciled ${rec.reconciled ? 'yes' : 'NO'}` })
        ),
        h('p', { class: 'sub', text: `${rec.protocols} protocols, each exactly once: ${rec.ranked} ranked + ${rec.token_recorded} token recorded + ${rec.exchange} exchange + ${rec.product} product + ${rec.below_cap} below cap = ${parts.reduce((a, b) => a + b, 0)}. Reconciled: ${rec.reconciled ? 'yes' : 'NO'}. ${rec.ghost_tokens} carry a symbol with no CoinGecko id.` }),
        h('table', null,
          h('caption', { class: 'sub', text: 'Ablation: one weight neutralised at a time, ranked again, and the mean rank change over the rows both boards share.' }),
          h('thead', null, h('tr', null, th('Ablation'), th('Change'), th('Mean rank move'), th('Top 10 kept'))),
          h('tbody', null, DATA.ablation.map((a) =>
            h('tr', null, h('td', { text: a.name }), h('td', { class: 'sub', text: a.change }), td(String(a.churn)), td(a.top10_kept + ' / 10'))
          ))
        ),
        h('p', { class: 'sub', text: 'Base off moves no rank: it scales every value by the same factor, so it cannot change an order. The growth and maturity brackets are the ones the ablation tests.' })
      ),
      h('section', { class: 'panel model' },
        h('h2', { text: 'Calibration: what each band of the board holds' }),
        h('p', { class: 'sub', text: `Against a pure TVL order: rank correlation ${cal.spearman_tvl}, ${cal.top10_tvl_shared} of the top 10 shared. The score follows TVL but is not a copy of it.` }),
        h('table', null,
          h('caption', { class: 'sub', text: 'Five bands from the top down, with the median of each column.' }),
          h('thead', null, h('tr', null, th('Ranks'), th('Rows'), th('Implied value'), th('Median TVL'), th('Median 7d'), th('Median age'))),
          h('tbody', null, cal.bands.map((b) =>
            h('tr', null,
              td(b.label),
              td(String(b.rows)),
              td(short(b.max_usd) + ' to ' + short(b.min_usd)),
              td(short(b.median_tvl_usd)),
              td(pct(b.median_growth_pct)),
              td(age(b.median_age_days))
            )
          ))
        )
      ),
      h('section', { class: 'panel model' },
        h('h2', { text: 'Market ladder: what the protocols that already trade charge' }),
        h('p', { class: 'sub', text: `Market cap over TVL, ${cal.market.set_size} protocols that already trade: p10 ${cal.market.ratio_p10}x, median ${cal.market.ratio_median}x, p90 ${cal.market.ratio_p90}x. Rank 1 is ${cal.market.top.ratio}x of its TVL, ${short(cal.market.top.at_median_usd)} at the median. Board spread ${cal.market.value_spread}x against the market's ${cal.market.market_spread}x: a cross-check, not a replacement.` })
      ),
      h('section', { class: 'panel model' },
        h('h2', { text: 'LOO and walk-forward: the model refit on what already changed hands' }),
        h('p', { class: 'sub', text: `The fold set is the ${cal.set_size} protocols whose token already trades, so market cap is a fact. Each fold picks weights on the rows it keeps, then ranks the held-out row: LOO holds out each in turn, walk-forward predicts each from those listed before it.` }),
        h('table', null,
          h('thead', null, h('tr', null, th('Experiment'), th('Folds'), th('Rank rho'), th('Median miss'), th('Within 10'), th('Weights picked'))),
          h('tbody', null, foldRow(cal.loo), foldRow(cal.walk))
        ),
        h('p', { class: 'sub', text: 'A fold never sees the row it ranks, and its weights are its own, not the board\'s: the agreement is between held-out predictions and the market caps carried.' })
      ),
      h('section', { class: 'panel model' },
        h('h2', { text: `Ghost tokens: ${DATA.ghost_count} symbols with no CoinGecko id` }),
        h('p', { class: 'sub', text: 'A symbol with no CoinGecko id is a token record the model cannot price as launched: they stay in the pre-token ranking, and only their TVL is trusted. The list is by TVL.' }),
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

  function step(dir) {
    const list = view.panel === 'board' ? visible() : DATA.live;
    const i = list.findIndex((r) => r.slug === view.open);
    if (i < 0 || list.length === 0) return;
    open(list[(i + dir + list.length) % list.length].slug);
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
    const market = DATA.calibration.market;
    const median = market.ratio_median || 0;
    const verdict = VERDICT.get(row.slug) || {};
    const stake = verdict.stake_usd === null || verdict.stake_usd === undefined ? null : verdict.stake_usd;
    const ratio = row.tvl_usd > 0 ? row.implied_value_usd / row.tvl_usd : 0;
    const liveRatio = stake === null || row.tvl_usd <= 0 ? null : stake / row.tvl_usd;
    drawer.append(
      div({ class: 'detail-head' },
        div(null,
          span({ class: 'brand-name', text: `Rank ${row.rank} of ${DATA.board_size}` + (WATCH.has(row.slug) ? ' / watchlist' : '') }),
          h('h2', { id: 'detail-title', text: row.name }),
          h('p', { class: 'sub', text: `${row.category || 'Other'} on ${row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain'}` })
        ),
        div({ class: 'detail-nav' },
          h('button', { class: 'button', type: 'button', text: 'Previous', onclick: () => step(-1) }),
          h('button', { class: 'button', type: 'button', text: 'Next', onclick: () => step(1) }),
          h('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: () => drawer.close() })
        )
      ),
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Implied value' }),
        div({ class: 'equation' },
          div(null, span({ text: 'TVL' }), h('b', { class: 'num', text: short(row.tvl_usd) })),
          div(null, span({ text: 'Seven-day growth' }), h('b', { class: 'num', text: pct(row.change_7d) })),
          div(null, span({ text: 'Age with no token' }), h('b', { class: 'num', text: age(row.age_days) })),
          div(null, span({ text: 'Base bracket' }), h('b', { class: 'num', text: short(row.base_usd) })),
          div(null, span({ text: 'Growth bracket' }), h('b', { class: 'num', text: String(row.growth_multiplier) })),
          div(null, span({ text: 'Maturity bracket' }), h('b', { class: 'num', text: String(row.maturity_multiplier) })),
          div(null, span({ text: 'Reach bracket' }), h('b', { class: 'num', text: String(row.reach_multiplier) })),
          div(null, span({ text: 'Implied value' }), h('b', { class: 'num', text: short(row.implied_value_usd) }))
        ),
        h('p', { class: 'sub', text: `${DATA.model_version}: the same function scores every protocol. The page recomputes this row as ${short(again)}${again === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.'} This is an estimate, not a price.` })
      ),
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Merged with the market' }),
        div({ class: 'equation' },
          div(null, span({ text: 'This row, value / TVL' }), h('b', { class: 'num', text: ratio.toFixed(2) + 'x' })),
          div(null, span({ text: 'Market median, mcap / TVL' }), h('b', { class: 'num', text: median.toFixed(2) + 'x' })),
          div(null, span({ text: 'This row at the median' }), h('b', { class: 'num', text: short(row.tvl_usd * median) })),
          div(null, span({ text: 'Its token now' }), h('b', { class: 'num', text: liveRatio === null ? 'none on record' : liveRatio.toFixed(2) + 'x TVL' }))
        ),
        h('p', { class: 'sub', text: `The ladder is ${market.set_size} non-CEX protocols with a token and $10M+ TVL: p10 ${market.ratio_p10.toFixed(2)}x, median ${median.toFixed(2)}x, p90 ${market.ratio_p90.toFixed(2)}x. A cross-check, never a price.` })
      ),
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Farm verdict, per row' }),
        div({ class: 'equation' },
          div(null, span({ text: 'Verdict' }), h('b', { text: (VERDICT.get(row.slug) || {}).verdict || 'unpriced' })),
          div(null, span({ text: 'Hands-on work' }), h('b', { class: 'num', text: economicsOf(row).hours.toFixed(2) + ' hours' })),
          div(null, span({ text: 'Cost floor' }), h('b', { class: 'num', text: signed(economicsOf(row).floor) + '/hour' })),
          div(null, span({ text: 'Net an hour, at ' + short(view.points) + ' of points' }), h('b', { class: 'num', text: signed(economicsOf(row).perHour) + '/hour' }))
        ),
        h('p', { class: 'sub', text: 'Capital, gas and hold are the plan\'s own figures, so the floor is arithmetic. Points have no price in the snapshot: the net an hour is the floor plus what you set above.' })
      ),
      h('section', { class: 'detail-section' },
        h('h3', { text: 'Farm plan' }),
        h('ol', { class: 'steps' }, planOf(row).map((s) => {
          const [text, rest] = stepParts(s);
          return h('li', null, h('b', { text }), span({ class: 'cost', text: rest }));
        }))
      )
    );
    if (typeof drawer.showModal === 'function') {
      if (!drawer.open) drawer.showModal();
    } else {
      drawer.setAttribute('open', '');
    }
  }

  function draw() {
    mount.replaceChildren();
    const shell = div({ class: 'shell' });
    const filtering = view.query.trim() !== '' || view.category !== 'all' || view.watchOnly || view.panel !== 'board';
    shell.append(masthead());
    if (!filtering) shell.append(cover());
    shell.append(bar(view));
    if (view.panel === 'board') shell.append(deskPanel(), boardTable(), proofPanel(), ledgerPanel(), modelPanel());
    else if (view.panel === 'desk') shell.append(deskPanel(), proofPanel());
    else if (view.panel === 'ledger') shell.append(ledgerPanel(), modelPanel(), proofPanel());
    else shell.append(liveTable());
    mount.append(shell);
    mount.setAttribute('aria-busy', 'false');
    if (!drawer.isConnected) mount.append(drawer);
    render();
  }

  fromHash();
  draw();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer.open) { drawer.close(); return; }
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === '/') { e.preventDefault(); const q = document.getElementById('q'); if (q) q.focus(); return; }
    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      if (drawer.open) step(e.key === 'j' ? 1 : -1);
      else { const first = (view.panel === 'board' ? visible() : DATA.live)[0]; if (first) open(first.slug); }
      return;
    }
    if (e.key === 'Enter' && drawer.open) { e.preventDefault(); step(1); }
  });
})();
