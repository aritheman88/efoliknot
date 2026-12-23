/* Methodology page: tables, charts and the worked CPD example, from data/methodology.json */
(function () {
    'use strict';

    const SVGNS = 'http://www.w3.org/2000/svg';
    const MINUS = '−';
    const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600'];
    const BANDS = [
        { max: -8, color: '#006400', label: 'זול ב־8% ומעלה' },
        { max: -3, color: '#32CD32', label: 'זול ב־3% עד 8%' },
        { max: 3, color: '#FFFF00', label: 'בין 3% זול ל־3% יקר' },
        { max: 8, color: '#FF8C00', label: 'יקר ב־3% עד 8%' },
        { max: Infinity, color: '#FF0000', label: 'יקר ב־8% ומעלה' }
    ];
    const SHORT = { osh_026: 'אושר עד תלפיות', ram_001: 'רמי לוי תלפיות', shu_045: 'שופרסל דיל תלפיות', shu_002: 'שופרסל שלי אגרון' };
    const DAY_NAMES = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

    let J = null;
    const tip = () => document.getElementById('tooltip');

    // ---------- formatting ----------
    const nf = (x, d = 0) => Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const signed = (x, d = 1) => (x < 0 ? MINUS : x > 0 ? '+' : '') + nf(Math.abs(x), d);
    const num = s => `<span class="num">${s}</span>`;
    const pct = (x, d = 1) => num(signed(x, d) + '%');
    const shekel = x => x == null ? '' : num(nf(x, 2)) + ' ₪';
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const dayLabel = iso => { const d = new Date(iso + 'T12:00:00'); return `${d.getDate()}.${d.getMonth() + 1}`; };
    const bandOf = x => BANDS.findIndex(b => x <= b.max);

    function el(tag, attrs = {}, parent) {
        const e = document.createElementNS(SVGNS, tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        if (parent) parent.appendChild(e);
        return e;
    }

    function showTip(html, evt, host) {
        const t = tip();
        t.innerHTML = html;
        t.style.display = 'block';
        const box = document.getElementById('main-content').getBoundingClientRect();
        let x = evt.clientX - box.left + 14, y = evt.clientY - box.top + 14;
        const w = t.offsetWidth;
        if (evt.clientX + w + 24 > window.innerWidth) x = evt.clientX - box.left - w - 14;
        t.style.left = x + 'px';
        t.style.top = y + 'px';
    }
    const hideTip = () => { tip().style.display = 'none'; };

    function svgFor(id, height) {
        const host = document.getElementById(id);
        host.innerHTML = '';
        const W = Math.max(host.clientWidth, 280);
        const svg = el('svg', { viewBox: `0 0 ${W} ${height}`, width: W, height, direction: 'ltr', role: 'img' }, host);
        return { svg, W, H: height, host };
    }

    // ---------- static text ----------
    function fillText() {
        const d = J.dates.map(iso => new Date(iso + 'T12:00:00'));
        const month = d[0].toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
        const short = `${d.slice(0, -1).map(x => x.getDate()).join(', ')} ו־${d[d.length - 1].getDate()} ב${month}`;
        const long = d.map((x, i) => `${i === d.length - 1 ? 'ו' : ''}יום ${DAY_NAMES[x.getDay()]} ${x.getDate()}`).join(', ').replace(/, ו/, ' ו') + ` ב${month}`;
        document.querySelectorAll('[data-dates]').forEach(e => { e.textContent = short; });
        document.querySelectorAll('[data-dates-long]').forEach(e => { e.textContent = long; });
        document.querySelectorAll('[data-count]').forEach(e => { e.textContent = nf(J.counts[e.dataset.count]); });

        const [eggs, snacks] = J.weights_compare;
        document.getElementById('eggs-snacks').innerHTML =
            `קבוצת ה${eggs.group} שוקלת ${num(nf(eggs.share, 2) + '%')} מהציון ויש בה ${nf(eggs.items)} מוצרים. ` +
            `קבוצת ה${snacks.group} שוקלת כמעט אותו דבר, ${num(nf(snacks.share, 2) + '%')}, אבל יש בה ${nf(snacks.items)} מוצרים. ` +
            `לכן כל סוג ביצים שוקל פי ${nf(eggs.per_item / snacks.per_item)} מכל סוג חטיף, ואלף סוגי החטיפים לא "מציפים" את הציון. ` +
            `בלי משקלים, חטיפים היו שוקלים פי 9 מביצים רק כי יש מהם יותר ברקודים.`;
    }

    // ---------- stage 1 and 8: the per-day table ----------
    function dayTables() {
        const D = J.days, dates = J.dates;
        let h = '<thead><tr><th rowspan="2">סניף</th>' + dates.map(x => `<th colspan="2" class="n" style="text-align:center">${dayLabel(x)}</th>`).join('') +
            '</tr><tr>' + dates.map(() => '<th class="n">מדף</th><th class="n">מבצע</th>').join('') + '</tr></thead><tbody>';
        for (const r of D.rows) {
            h += `<tr><td>${SHORT[r.store]}</td>` + r.price.map((p, i) =>
                `<td class="n">${p == null ? '–' : nf(p, 2)}</td><td class="n">${r.promo[i] == null ? '<span class="muted">אין</span>' : nf(r.promo[i], 2)}</td>`).join('') + '</tr>';
        }
        document.getElementById('t-days').innerHTML = h + '</tbody>';
        document.getElementById('t-days').insertAdjacentHTML('beforebegin', '');

        let e = '<thead><tr><th>סניף</th>' + dates.map(x => `<th class="n">אפקטיבי ${dayLabel(x)}</th>`).join('') +
            '<th class="n">ממוצע מדף</th><th class="n">ממוצע אפקטיבי</th></tr></thead><tbody>';
        const rows = D.rows.map(r => {
            const eff = r.price.map((p, i) => r.promo[i] != null ? Math.min(p, r.promo[i]) : p);
            const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
            return { r, eff, shelf: avg(r.price), effAvg: avg(eff) };
        });
        const minEff = Math.min(...rows.map(x => x.effAvg));
        for (const x of rows) {
            e += `<tr${x.effAvg === minEff ? ' class="hl"' : ''}><td>${SHORT[x.r.store]}</td>` +
                x.eff.map(v => `<td class="n">${nf(v, 2)}</td>`).join('') +
                `<td class="n">${nf(x.shelf, 2)}</td><td class="n"><b>${nf(x.effAvg, 2)}</b></td></tr>`;
        }
        document.getElementById('t-eff').innerHTML = e + '</tbody>';
    }

    // ---------- stage 3: the 2-of-3 rule ----------
    function dayRule() {
        const R = J.day_rule, n = R.n_days;
        const total = (n[1] || 0) + (n[2] || 0) + (n[3] || 0);
        const cards = [
            [nf(n[3]), 'מוצרים הופיעו בכל שלושת הימים'],
            [nf(n[2]), 'הופיעו ביומיים מתוך שלושה: נכנסים, לפי ממוצע היומיים'],
            [nf(n[1]), 'הופיעו ביום אחד בלבד: לא נכנסים'],
            [nf(n[3] + n[2]), `נכנסים לשלב הבא (${nf((n[3] + n[2]) / total * 100, 1)}%)`]
        ];
        document.getElementById('day-cards').innerHTML = cards.map(c => `<div class="stat-card"><div class="v">${c[0]}</div><div class="k">${c[1]}</div></div>`).join('');
        let h = '<thead><tr><th>מוצר</th>' + J.dates.map(x => `<th class="n">${dayLabel(x)}</th>`).join('') + '<th class="n">המחיר בחישוב</th><th></th></tr></thead><tbody>';
        for (const x of R.examples) {
            const byDay = J.dates.map(d => { const i = x.days.indexOf(d); return i < 0 ? null : x.prices[i]; });
            const keep = x.days.length >= 2;
            const avg = x.prices.reduce((s, v) => s + v, 0) / x.prices.length;
            h += `<tr${keep ? '' : ' class="dim"'}><td>${esc(x.name)}</td>` +
                byDay.map(v => v == null ? '<td class="missing">—</td>' : `<td class="n">${nf(v, 2)}</td>`).join('') +
                `<td class="n">${keep ? nf(avg, 2) : '–'}</td><td>${keep ? `<span class="tag keep">${x.days.length} ימים: נכנס</span>` : '<span class="tag drop">יום אחד: לא נכנס</span>'}</td></tr>`;
        }
        document.getElementById('t-day-rule').innerHTML = h + '</tbody>';
    }

    // ---------- stage 5: weights chart ----------
    function weightsChart() {
        const rows = J.weights.filter(w => !w.group.startsWith('('));
        const rowH = 26, top = 6, labelW = Math.min(250, document.getElementById('c-weights').clientWidth * 0.42);
        const { svg, W } = svgFor('c-weights', top + rows.length * rowH + 22);
        const plotR = W - labelW - 8, plotL = 46;
        const max = Math.ceil(Math.max(...rows.map(r => r.share)));
        const x = v => plotR - (v / max) * (plotR - plotL);    // bars grow right-to-left, from the labels
        const g = el('g', { class: 'grid' }, svg);
        for (let v = 0; v <= max; v++) {
            el('line', { x1: x(v), x2: x(v), y1: top, y2: top + rows.length * rowH }, g);
            const t = el('text', { x: x(v), y: top + rows.length * rowH + 15, 'text-anchor': 'middle' }, svg);
            t.textContent = v + '%';
        }
        rows.forEach((r, i) => {
            const y = top + i * rowH;
            const lab = el('text', { x: W - 4, y: y + rowH / 2 + 4, 'text-anchor': 'start', direction: 'rtl', class: 'label-strong' }, svg);
            lab.textContent = r.group.length > 34 ? r.group.slice(0, 33) + '…' : r.group;
            const bw = plotR - x(r.share);
            el('rect', { x: x(r.share), y: y + 5, width: Math.max(bw, 1), height: rowH - 10, rx: 4, fill: SERIES[0] }, svg);
            const v = el('text', { x: x(r.share) - 5, y: y + rowH / 2 + 4, 'text-anchor': 'end' }, svg);
            v.textContent = nf(r.share, 1) + '%';
            const hit = el('rect', { x: plotL - 40, y, width: W - plotL + 40, height: rowH, fill: 'transparent' }, svg);
            hit.addEventListener('mousemove', e => showTip(`<div class="t-head">${esc(r.group)}</div>${num(nf(r.share, 2) + '%')} מהמשקל · ${nf(r.items)} מוצרים<br>משקל לכל מוצר: ${num(nf(r.per_item, 4) + '%')}`, e));
            hit.addEventListener('mouseleave', hideTip);
        });
    }

    // ---------- stage 6: the worked example ----------
    const demo = { mode: 'cpd', round: 0, hist: null };

    function solveDemo() {
        const P = J.mini.map(r => r.prices);
        const nS = P[0].length;
        const has = (i, s) => P[i][s] != null;
        const y = P.map(r => r.map(p => p == null ? null : Math.log(p)));
        // old method: arithmetic mean reference, mean of % gaps
        const oldRef = P.map(r => { const v = r.filter(p => p != null); return v.reduce((a, b) => a + b, 0) / v.length; });
        const oldScore = [...Array(nS).keys()].map(s => {
            const g = P.map((r, i) => has(i, s) ? (r[s] / oldRef[i] - 1) * 100 : null).filter(v => v != null);
            return g.reduce((a, b) => a + b, 0) / g.length;
        });
        // CPD rounds: alpha from current beta, then beta from alpha, centred
        let beta = Array(nS).fill(0);
        const hist = [];
        for (let k = 1; k <= 200; k++) {
            const alpha = y.map((r, i) => { let s = 0, n = 0; r.forEach((v, j) => { if (v != null) { s += v - beta[j]; n++; } }); return s / n; });
            let nb = [...Array(nS).keys()].map(j => { let s = 0, n = 0; y.forEach((r, i) => { if (r[j] != null) { s += r[j] - alpha[i]; n++; } }); return s / n; });
            const m = nb.reduce((a, b) => a + b, 0) / nS;
            nb = nb.map(b => b - m);
            const delta = Math.max(...nb.map((b, j) => Math.abs(b - beta[j])));
            hist.push({ alpha, beta: nb, score: nb.map(b => 100 * (Math.exp(b) - 1)), delta });
            beta = nb;
            if (delta < 1e-6) break;
        }
        demo.hist = hist;
        demo.oldRef = oldRef;
        demo.oldScore = oldScore;
    }

    function demoTable() {
        const S = J.stores, k = demo.round, isOld = demo.mode === 'old';
        const h = k > 0 ? demo.hist[k - 1] : null;
        const ref = i => isOld ? demo.oldRef[i] : (h ? Math.exp(h.alpha[i]) : null);
        let t = '<thead><tr><th>מוצר</th>' + S.map(s => `<th class="n">${SHORT[s.code]}</th>`).join('') +
            `<th class="n">${isOld ? 'ממוצע פשוט' : 'מחיר ייחוס'}</th></tr></thead><tbody>`;
        J.mini.forEach((r, i) => {
            const pl = r.prices.filter(p => p != null).length < S.length;
            t += `<tr><td>${esc(r.name)}${pl ? ' <span class="tag pl">' + (r.prices.filter(p => p != null).length === 1 ? 'רק ברמי לוי' : 'רק בשופרסל') + '</span>' : ''}</td>`;
            r.prices.forEach(p => {
                if (p == null) { t += '<td class="missing">לא נמכר</td>'; return; }
                const rf = ref(i);
                const gap = rf ? (p / rf - 1) * 100 : null;
                t += `<td class="n">${nf(p, 2)}${gap == null ? '' : `<br><span class="cell-gap">${num(signed(gap, 1) + '%')}</span>`}</td>`;
            });
            t += `<td class="n"><b>${ref(i) ? nf(ref(i), 2) : '–'}</b></td></tr>`;
        });
        const sc = isOld ? demo.oldScore : (h ? h.score : null);
        t += '</tbody><tfoot><tr><td>ציון הסניף</td>' + S.map((s, j) => `<td class="n">${sc ? num(signed(sc[j], 2) + '%') : '–'}</td>`).join('') + '<td></td></tr></tfoot>';
        document.getElementById('t-demo').innerHTML = t;

        const last = demo.hist.length;
        document.getElementById('d-round').textContent = isOld ? '–' : `${k} מתוך ${last}`;
        document.getElementById('d-step').disabled = isOld || k >= last;
        document.getElementById('d-run').disabled = isOld || k >= last;
        document.getElementById('cpd-controls').style.opacity = isOld ? .45 : 1;
        let note;
        if (isOld) note = 'ממוצע פערים פשוט: מחיר הייחוס הוא הממוצע הפשוט של המחירים בסניפים שמוכרים את המוצר, והציון הוא ממוצע הפערים. שימו לב לפריכיות: הממוצע שלהן הוא המחיר של רמי לוי עצמה, ולכן רמי לוי מקבלת עליהן פער של 0%.';
        else if (k === 0) note = 'אלה המחירים. לחצו "סבב הבא": בסבב הראשון המודל מניח שכל הסניפים באותה רמה, ומחיר הייחוס של כל מוצר הוא הממוצע (הגאומטרי) של מחיריו.';
        else if (k === 1) note = 'סבב 1: מחיר הייחוס הוא ממוצע המחירים, ורמת כל סניף היא ממוצע הפערים שלו (מדד Jevons). אבל עכשיו ידוע שרמי לוי זול ושופרסל שלי יקר, ולכן מחיר הייחוס של מוצר שנמכר רק אצלם מוטה. הסבב הבא מתקן את זה.';
        else if (k < last) note = `סבב ${k}: מחירי הייחוס חושבו מחדש אחרי ניכוי רמת הסניפים מהסבב הקודם, והרמות חושבו מחדש מול מחירי הייחוס החדשים. השינוי מהסבב הקודם: ${num(nf(h.delta * 100, 3))} נקודות.`;
        else note = `התכנסות אחרי ${k} סבבים: המספרים כבר לא זזים. מחיר הייחוס של הפריכיות עלה ל־${nf(Math.exp(h.alpha[7]), 2)} ₪, כי רמי לוי, הסניף היחיד שמוכר אותן, זול ב־${nf(-h.score[1], 1)}% מהממוצע.`;
        document.getElementById('d-note').innerHTML = note;
        convChart();
    }

    function convChart() {
        const S = J.stores, H = demo.hist, K = H.length;
        const { svg, W, H: ht } = svgFor('c-conv', 230);
        const L = 44, R = W - 120, T = 10, B = ht - 28;
        const all = H.flatMap(h => h.score).concat(demo.oldScore);
        const lo = Math.floor(Math.min(...all) / 5) * 5, hi = Math.ceil(Math.max(...all) / 5) * 5;
        const x = k => L + (k - 1) / Math.max(K - 1, 1) * (R - L);
        const y = v => B - (v - lo) / (hi - lo) * (B - T);
        const g = el('g', { class: 'grid' }, svg);
        for (let v = lo; v <= hi; v += 5) {
            el('line', { x1: L, x2: R, y1: y(v), y2: y(v), stroke: v === 0 ? '#9aa7b6' : null }, g);
            const t = el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, svg);
            t.textContent = signed(v, 0) + '%';
        }
        for (let k = 1; k <= K; k++) {
            const t = el('text', { x: x(k), y: B + 16, 'text-anchor': 'middle' }, svg);
            t.textContent = k;
        }
        const xl = el('text', { x: (L + R) / 2, y: ht - 1, 'text-anchor': 'middle' }, svg);
        xl.setAttribute('direction', 'rtl');
        xl.textContent = 'סבב';
        const shown = demo.mode === 'old' ? 0 : demo.round;
        S.forEach((s, j) => {
            el('line', { x1: L, x2: R, y1: y(demo.oldScore[j]), y2: y(demo.oldScore[j]), stroke: SERIES[j], 'stroke-width': 1.5, 'stroke-dasharray': '4 4', opacity: .7 }, svg);
            if (shown > 0) {
                const pts = H.slice(0, shown).map((h, k) => `${x(k + 1)},${y(h.score[j])}`).join(' ');
                el('polyline', { points: pts, fill: 'none', stroke: SERIES[j], 'stroke-width': 2 }, svg);
                const v = H[shown - 1].score[j];
                el('circle', { cx: x(shown), cy: y(v), r: 4.5, fill: SERIES[j], stroke: '#fff', 'stroke-width': 2 }, svg);
            }
            const v = shown > 0 ? H[shown - 1].score[j] : demo.oldScore[j];
            const lab = el('text', { x: R + 8, y: y(v) + 4, class: 'label-strong', direction: 'rtl', 'text-anchor': 'end' }, svg);
            lab.textContent = `${SHORT[s.code].replace(' תלפיות', '').replace(' אגרון', '')} ‎${signed(v, 1)}%`;
        });
        // de-overlap the direct labels
        const labs = [...svg.querySelectorAll('text.label-strong')].sort((a, b) => a.getAttribute('y') - b.getAttribute('y'));
        for (let i = 1; i < labs.length; i++) {
            const p = +labs[i - 1].getAttribute('y'), c = +labs[i].getAttribute('y');
            if (c - p < 14) labs[i].setAttribute('y', p + 14);
        }
        // hover: values in a round
        const cross = el('line', { y1: T, y2: B, stroke: '#9aa7b6', 'stroke-width': 1, visibility: 'hidden' }, svg);
        const hit = el('rect', { x: L - 10, y: T, width: R - L + 20, height: B - T, fill: 'transparent' }, svg);
        hit.addEventListener('mousemove', e => {
            const r = svg.getBoundingClientRect();
            const px = (e.clientX - r.left) * (W / r.width);
            const k = Math.min(K, Math.max(1, Math.round((px - L) / (R - L) * (K - 1) + 1)));
            cross.setAttribute('x1', x(k)); cross.setAttribute('x2', x(k)); cross.setAttribute('visibility', 'visible');
            showTip(`<div class="t-head">סבב ${k}</div>` + S.map((s, j) =>
                `<span class="legend"><span class="sw line" style="background:${SERIES[j]}"></span></span>${SHORT[s.code]}: ${num(signed(H[k - 1].score[j], 2) + '%')}` +
                ` <span class="muted">(ממוצע פערים ${num(signed(demo.oldScore[j], 2) + '%')})</span>`).join('<br>'), e);
        });
        hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
    }

    function demoFindings() {
        const H = demo.hist[demo.hist.length - 1], o = demo.oldScore, S = J.stores;
        const real = s => S.find(x => x.code === s).score;
        const items = [
            `<b>רמי לוי זול יותר ב־CPD</b>: ${pct(H.score[1])} לעומת ${pct(o[1])} בממוצע הפערים הפשוט. בממוצע הפשוט, הפריכיות שנמכרות רק ברמי לוי "משוות" את רמי לוי לעצמה ומוסיפות לממוצע פער של 0%. ב־CPD מחיר הייחוס שלהן (${nf(Math.exp(H.alpha[7]), 2)} ₪) גבוה ממחירן ברמי לוי (6.90 ₪), כי ידוע שרמי לוי זול.`,
            `<b>הפסטה של שופרסל</b> נמכרת רק בשני סניפי שופרסל, שניהם יקרים מהממוצע. בממוצע הפשוט מחיר הייחוס שלה הוא הממוצע שלהם (${nf(demo.oldRef[6], 2)} ₪), כך שהיא "מרככת" את היוקר שלהם. ב־CPD מחיר הייחוס שלה ${nf(Math.exp(H.alpha[6]), 2)} ₪, נמוך משני המחירים, והציונים של שני הסניפים עולים (דיל: ${pct(o[2])} ← ${pct(H.score[2])}; שלי: ${pct(o[3])} ← ${pct(H.score[3])}).`,
            `<b>אושר עד</b>, שאין לה בדוגמה מוצר ייחודי, כמעט לא זזה (${pct(o[0])} ← ${pct(H.score[0])}).`,
            `בנתונים המלאים, עם כל ${nf(J.counts.popular_items)} המוצרים, כל הסניפים ומשקלי הלמ"ס, הציונים של ארבעת הסניפים במפה הם: ${S.map(s => `${SHORT[s.code]} ${pct(s.score, 1)}`).join(', ')}. הדוגמה הקטנה מראה את המנגנון, לא את הציון הסופי.`
        ];
        document.getElementById('demo-findings').innerHTML = items.map(x => `<li>${x}</li>`).join('');
    }

    function setupDemo() {
        solveDemo();
        document.querySelectorAll('.demo .seg button').forEach(b => b.addEventListener('click', () => {
            document.querySelectorAll('.demo .seg button').forEach(x => x.classList.toggle('on', x === b));
            demo.mode = b.dataset.mode;
            demoTable();
        }));
        document.getElementById('d-step').addEventListener('click', () => { demo.round = Math.min(demo.round + 1, demo.hist.length); demoTable(); });
        document.getElementById('d-reset').addEventListener('click', () => { demo.round = 0; demoTable(); });
        document.getElementById('d-run').addEventListener('click', () => {
            const tick = () => { if (demo.round < demo.hist.length && demo.mode === 'cpd') { demo.round++; demoTable(); setTimeout(tick, 280); } };
            tick();
        });
        const lg = document.getElementById('l-conv');
        lg.innerHTML = J.stores.map((s, j) => `<span><span class="sw line" style="background:${SERIES[j]}"></span>${SHORT[s.code]}</span>`).join('');
        demoFindings();
        demoTable();
    }

    // ---------- stage 7: histogram ----------
    let histView = 'effective';   // the map shows the effective price
    function histChart() {
        const counts = J.hist[histView], [lo] = J.hist_edges;
        const { svg, W, H } = svgFor('c-hist', 260);
        const L = 40, R = W - 10, T = 10, B = H - 40;
        const n = counts.length, max = Math.max(...counts, ...J.hist[histView === 'regular' ? 'effective' : 'regular']);
        const ymax = Math.ceil(max / 20) * 20;
        const bw = (R - L) / n;
        const y = v => B - v / ymax * (B - T);
        const g = el('g', { class: 'grid' }, svg);
        for (let v = 0; v <= ymax; v += 20) {
            el('line', { x1: L, x2: R, y1: y(v), y2: y(v) }, g);
            const t = el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, svg);
            t.textContent = v;
        }
        counts.forEach((c, i) => {
            const a = lo + i, mid = a + .5;
            const col = BANDS[bandOf(mid)].color;
            const x0 = L + i * bw;
            if (c > 0) el('rect', { x: x0 + 1, y: y(c), width: Math.max(bw - 2, 1), height: B - y(c), rx: Math.min(3, bw / 3), fill: col, stroke: col === '#FFFF00' ? '#b9a700' : 'none', 'stroke-width': .8 }, svg);
            const hit = el('rect', { x: x0, y: T, width: bw, height: B - T, fill: 'transparent' }, svg);
            const range = i === 0 ? `${signed(a + 1, 0)}% ומטה` : i === n - 1 ? `${signed(a, 0)}% ומעלה` : `${signed(a, 0)}% עד ${signed(a + 1, 0)}%`;
            hit.addEventListener('mousemove', e => showTip(`<div class="t-head">${num(range)}</div>${nf(c)} סניפים`, e));
            hit.addEventListener('mouseleave', hideTip);
        });
        for (let v = lo; v <= lo + n; v += 5) {
            const xx = L + (v - lo) * bw;
            el('line', { x1: xx, x2: xx, y1: B, y2: B + 4, stroke: '#9aa7b6' }, svg);
            const t = el('text', { x: xx, y: B + 16, 'text-anchor': 'middle', class: v === 0 ? 'label-strong' : '' }, svg);
            t.textContent = signed(v, 0) + '%';
        }
        el('line', { x1: L + (0 - lo) * bw, x2: L + (0 - lo) * bw, y1: T, y2: B, stroke: '#5f6b7a', 'stroke-dasharray': '3 3' }, svg);
        const t1 = el('text', { x: L, y: H - 2, 'text-anchor': 'end', direction: 'rtl' }, svg); t1.textContent = 'זול מהסניף הממוצע ←';
        const t2 = el('text', { x: R, y: H - 2, 'text-anchor': 'start', direction: 'rtl' }, svg); t2.textContent = '→ יקר מהסניף הממוצע';
    }

    function bandLegend() {
        document.getElementById('l-bands').innerHTML = BANDS.map((b, i) =>
            `<span><span class="sw${b.color === '#FFFF00' ? ' yellow' : ''}" style="background:${b.color}"></span>${b.label} <span class="muted">(${nf(J.bands[histView][i])} סניפים)</span></span>`).join('');
    }

    // ---------- stage 8: chain dot plot ----------
    function chainChart() {
        const C = J.chains, rowH = 28, T = 8;
        const { svg, W } = svgFor('c-chains', T + C.length * rowH + 26);
        const labelW = 90, L = 30, R = W - labelW - 10;
        const lo = -20, hi = 20;
        const x = v => L + (v - lo) / (hi - lo) * (R - L);
        const B = T + C.length * rowH;
        const g = el('g', { class: 'grid' }, svg);
        for (let v = lo; v <= hi; v += 5) {
            el('line', { x1: x(v), x2: x(v), y1: T, y2: B, stroke: v === 0 ? '#9aa7b6' : null }, g);
            const t = el('text', { x: x(v), y: B + 16, 'text-anchor': 'middle' }, svg);
            t.textContent = signed(v, 0) + '%';
        }
        C.forEach((c, i) => {
            const yy = T + i * rowH + rowH / 2;
            const lab = el('text', { x: W - 4, y: yy + 4, 'text-anchor': 'start', direction: 'rtl', class: 'label-strong' }, svg);
            lab.textContent = c.chain;
            el('line', { x1: x(c.regular), x2: x(c.effective), y1: yy, y2: yy, stroke: '#c9d0d8', 'stroke-width': 2 }, svg);
            el('circle', { cx: x(c.regular), cy: yy, r: 6, fill: SERIES[0], stroke: '#fff', 'stroke-width': 2 }, svg);
            el('circle', { cx: x(c.effective), cy: yy, r: 6, fill: SERIES[1], stroke: '#fff', 'stroke-width': 2 }, svg);
            const hit = el('rect', { x: 0, y: yy - rowH / 2, width: W, height: rowH, fill: 'transparent' }, svg);
            hit.addEventListener('mousemove', e => showTip(`<div class="t-head">${esc(c.chain)} <span class="muted">(${nf(c.stores)} סניפים)</span></div>` +
                `<span class="legend"><span class="sw" style="background:${SERIES[0]}"></span></span>מחיר מדף: ${pct(c.regular)}<br>` +
                `<span class="legend"><span class="sw" style="background:${SERIES[1]}"></span></span>מחיר אפקטיבי: ${pct(c.effective)}`, e));
            hit.addEventListener('mouseleave', hideTip);
        });
        document.getElementById('l-chains').innerHTML =
            `<span><span class="sw" style="background:${SERIES[0]};border-radius:50%"></span>מחיר מדף</span>` +
            `<span><span class="sw" style="background:${SERIES[1]};border-radius:50%"></span>מחיר אפקטיבי</span>`;
    }

    // ---------- stage 9: the price list ----------
    function priceList() {
        const P = J.price_list, s = J.stores.find(x => x.code === P.store);
        document.getElementById('pl-title').textContent = `דוגמה: ${SHORT[P.store]}, ${P.rows.length} מתוך ${nf(P.n)} המוצרים בציון`;
        let h = '<thead><tr><th>מוצר</th><th class="n">מחיר בסניף</th><th class="n">מחיר ייחוס</th><th class="n">הפרש</th></tr></thead><tbody>';
        for (const r of P.rows) h += `<tr><td>${esc(r.name)}</td><td class="n">${nf(r.price, 2)}</td><td class="n">${nf(r.ref, 2)}</td><td class="n">${signed((r.price / r.ref - 1) * 100, 1)}%</td></tr>`;
        document.getElementById('t-pl').innerHTML = h + '</tbody>';
        document.getElementById('pl-identity').innerHTML =
            `על כל ${nf(P.n)} המוצרים של הסניף, הממוצע הגאומטרי המשוקלל של היחסים בין מחיר הסניף למחיר הייחוס יוצא ${pct(P.identity, 2)}: ` +
            `בדיוק הציון של הסניף במפה (${pct(s.score, 2)}). ${nf(P.below_ref_pct, 1)}% מהמוצרים בסניף זולים ממחיר הייחוס שלהם.`;
    }

    function drawCharts() {
        if (!J || !document.getElementById('c-weights').clientWidth) return;
        weightsChart();
        convChart();
        histChart();
        chainChart();
    }

    function init(data) {
        J = data;
        fillText();
        dayTables();
        dayRule();
        bandLegend();
        priceList();
        setupDemo();
        document.querySelectorAll('#hist-switch button').forEach(b => b.addEventListener('click', () => {
            document.querySelectorAll('#hist-switch button').forEach(x => x.classList.toggle('on', x === b));
            histView = b.dataset.v;
            histChart();
            bandLegend();
        }));
        drawCharts();
        let t;
        window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(drawCharts, 80); });
    }

    fetch('data/methodology.json?v=2026-12-12a').then(r => r.json()).then(init)
        .catch(err => { console.error('methodology data', err); });
})();
