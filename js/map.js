// efoliknot.net main map: one map, two price views.
//   regular   - data/stores.geojson            (shelf prices)
//   effective - data/stores_effective.geojson  (lower of shelf / promo price)
// Switching views only recolours the existing markers and refreshes their
// popups; it never refits or recentres the map, so users can flip back and
// forth on the same area.
document.addEventListener('DOMContentLoaded', function () {

    // ── Disclaimer ────────────────────────────────────────────────────────────
    const disclaimerModal = document.getElementById('disclaimer-modal');
    const acceptBtn = document.getElementById('accept-disclaimer');
    const mapElement = document.getElementById('map');

    if (localStorage.getItem('disclaimerAccepted_2026-12') === 'true') {
        disclaimerModal.style.display = 'none';
    } else {
        disclaimerModal.style.display = 'block';
        if (mapElement) mapElement.style.pointerEvents = 'none';
        A11y.open(disclaimerModal, { focus: acceptBtn });   // no Escape: it closes only by accepting
    }
    acceptBtn.addEventListener('click', function () {
        localStorage.setItem('disclaimerAccepted_2026-12', 'true');
        disclaimerModal.style.display = 'none';
        if (mapElement) mapElement.style.pointerEvents = 'auto';
        A11y.close(disclaimerModal);
    });

    // Page settings: pharm/index.html sets window.EFOLIKNOT_MAP to point at its
    // own data and at the shared images one folder up.
    // colorBreaks: upper bounds (%) of dark green, light green, yellow, orange; above the last = red
    const CFG = Object.assign({ dataDir: 'data/', imgDir: 'img/', logos: {}, colorBreaks: [-8, -3, 3, 8] },
                              window.EFOLIKNOT_MAP || {});

    // ── Views ─────────────────────────────────────────────────────────────────
    const VIEWS = {
        regular: {
            file: CFG.dataDir + 'stores.geojson',
            label: 'מחירים רגילים',
            badge: 'מחירי מדף, ללא מבצעים'
        },
        effective: {
            file: CFG.dataDir + 'stores_effective.geojson',
            label: 'מחיר אפקטיבי',
            badge: 'כולל מבצעים'
        }
    };

    function initialView() {
        const fromUrl = new URLSearchParams(window.location.search).get('view');
        if (fromUrl && VIEWS[fromUrl]) return fromUrl;
        return 'regular';
    }

    let view = initialView();
    let iconMode = 'price';   // 'price' | 'logo'

    // ── Map ───────────────────────────────────────────────────────────────────
    const map = L.map('map').setView([31.7683, 35.2137], 8);
    window.map = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19
    }).addTo(map);

    // View switch lives on the map itself, so it is visible on mobile too.
    const viewSwitchEl = document.getElementById('view-switch');
    if (viewSwitchEl) {
        const viewControl = L.control({ position: 'topright' });
        viewControl.onAdd = function () {
            L.DomEvent.disableClickPropagation(viewSwitchEl);
            L.DomEvent.disableScrollPropagation(viewSwitchEl);
            viewSwitchEl.hidden = false;
            return viewSwitchEl;
        };
        viewControl.addTo(map);
    }

    // The initial fit to all stores must not override a view the user (or
    // geolocation) has already chosen.
    let viewportSet = false;
    mapElement.addEventListener('pointerdown', () => { viewportSet = true; });
    mapElement.addEventListener('wheel', () => { viewportSet = true; }, { passive: true });

    // ── Chain logos ───────────────────────────────────────────────────────────
    const chainLogos = {
        'רמי לוי': 'ramiLevi.png',
        'שופרסל': 'shufersal.png',
        'ויקטורי': 'victory.png',
        'יוחננוף': 'yohananof.png',
        'מחסני השוק': 'mahsaneiHashuk.png',
        'טיב טעם': 'tivTaam.png',
        'יינות ביתן': 'yenotBitan.png',
        'אושר עד': 'osherAd.png',
        'חצי חינם': 'haziHinam.png',
        'סטופ מרקט': 'stop.png',
        'Am-pm': 'ampm.png',
        'ampm': 'ampm.png',
        'זול ובגדול': 'zol.png',
        'יודה': 'yuda.png',
        'כל בו חצי חינם': 'haziHinam.png',
        'מעיין 2000': 'maayan.png',
        'מעיין אלפיים': 'maayan.png',
        'נתיב החסד': 'nativ.png',
        'קרפור': 'carrefour.png',
        'שפע ברכת השם': 'shefa.png',
        'שפע שוק': 'shefa.png',
        'אלמשהדאוי קינג סטור בע"מ': 'kingstore.png',
        'קשת טעמים': 'keshet.png',
        'דבאח': 'dabah.png',
        'פרש מרקט': 'freshmarket.png',
        'שוק העיר': 'shuk.png',
        'סופר ספיר': 'sapir.png',
        'סיטי מרקט': 'cityMarket.png',
        'סופר ברקת': 'bareket.png',
        'פוליצר': 'politzer.png',
        'היפר כהן': 'hyperCohen.png',
        'קיטי מרקט': 'ktMarket.png'
    };
    Object.assign(chainLogos, CFG.logos);
    const defaultLogo = 'lobby99 water.png';

    function getChainLogo(chainname) {
        if (chainname && chainLogos[chainname]) return chainLogos[chainname];
        if (chainname) {
            for (const [key, value] of Object.entries(chainLogos)) {
                if (chainname.includes(key)) return value;
            }
        }
        return defaultLogo;
    }

    function escapeHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // ── Price colour helpers ──────────────────────────────────────────────────
    function getPriceColor(d) {
        const b = CFG.colorBreaks;
        if (d <= b[0]) return '#006400';
        if (d <= b[1]) return '#32CD32';
        if (d <= b[2]) return '#FFFF00';
        if (d <= b[3]) return '#FF8C00';
        return '#FF0000';
    }
    function getPriceClass(d) {
        if (d <= -8) return 'price-dark-green';
        if (d <= -3) return 'price-light-green';
        if (d <= 3)  return 'price-neutral';
        if (d <= 8)  return 'price-orange';
        return 'price-higher';
    }
    function getClusterClass(d) {
        if (d <= -8) return 'marker-cluster-dark-green';
        if (d <= -3) return 'marker-cluster-light-green';
        if (d <= 3)  return 'marker-cluster-yellow';
        if (d <= 8)  return 'marker-cluster-orange';
        return 'marker-cluster-red';
    }
    function formatDiff(d) {
        const abs = Math.abs(d).toFixed(1);
        return (d < 0 ? '-' : d > 0 ? '+' : '') + abs + '%';
    }
    // The legend's words for each colour (same breaks as getPriceColor), so the
    // rating never depends on colour alone.
    function getPriceLabel(d) {
        if (d === null || d === undefined || isNaN(d)) return 'אין נתון';
        const b = CFG.colorBreaks;
        if (d <= b[0]) return 'זול ביותר';
        if (d <= b[1]) return 'זול';
        if (d <= b[2]) return 'ממוצע';
        if (d <= b[3]) return 'יקר';
        return 'יקר ביותר';
    }
    // "-5.2%" read aloud as words: "5.2% מתחת לממוצע"
    function spokenDiff(d) {
        if (d === null || d === undefined || isNaN(d)) return 'אין נתון';
        const abs = Math.abs(d).toFixed(1) + '%';
        return d < 0 ? abs + ' מתחת לממוצע' : d > 0 ? abs + ' מעל הממוצע' : 'בדיוק בממוצע';
    }
    function markerLabel(s) {
        const p = s.props, d = s.diff[view];
        return `${p.store_name || 'חנות'}, ${p.chainname || ''}, ${p.city || ''}: ${getPriceLabel(d)}, ${spokenDiff(d)}`;
    }

    // ── Marker cluster group ──────────────────────────────────────────────────
    const markers = L.markerClusterGroup({
        disableClusteringAtZoom: 15,
        spiderfyOnMaxZoom: true,
        showCoverageOnHover: false,
        zoomToBoundsOnClick: true,
        iconCreateFunction: function (cluster) {
            const count = cluster.getChildCount();
            if (iconMode === 'logo') {
                return new L.DivIcon({
                    html: '<div><span aria-hidden="true">' + count + '</span><span class="sr-only">קבוצה של ' + count + ' סניפים, לחצו להתקרבות</span></div>',
                    className: 'marker-cluster marker-cluster-logo',
                    iconSize: new L.Point(40, 40)
                });
            }
            let total = 0, n = 0;
            cluster.getAllChildMarkers().forEach(function (m) {
                const d = m.store && m.store.diff[view];
                if (d !== null && d !== undefined && !isNaN(d)) { total += d; n++; }
            });
            const avg = n > 0 ? total / n : 0;
            return new L.DivIcon({
                html: '<div><span aria-hidden="true">' + count + '</span><span class="sr-only">קבוצה של ' + count +
                      ' סניפים, ממוצע הקבוצה: ' + getPriceLabel(avg) + ', ' + spokenDiff(avg) + '. לחצו להתקרבות</span></div>',
                className: 'marker-cluster ' + getClusterClass(avg),
                iconSize: new L.Point(40, 40)
            });
        }
    });
    window.markers = markers;
    map.addLayer(markers);

    // ── Geolocation ───────────────────────────────────────────────────────────
    window.centerMapOnUserLocation = function () {
        if (!('geolocation' in navigator)) { fitAll(); return; }
        navigator.geolocation.getCurrentPosition(
            function (pos) {
                viewportSet = true;
                map.setView([pos.coords.latitude, pos.coords.longitude], 12);
                const icon = L.divIcon({
                    className: 'user-location-marker',
                    html: '<div style="background:#4285F4;width:16px;height:16px;border-radius:50%;border:3px solid white;box-shadow:0 0 4px rgba(0,0,0,.3)"></div>',
                    iconSize: [16, 16], iconAnchor: [8, 8]
                });
                L.marker([pos.coords.latitude, pos.coords.longitude], { icon })
                    .addTo(map).bindPopup('המיקום שלך').openPopup();
            },
            function () { fitAll(); },
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
        );
    };

    function fitAll() {
        if (markers.getLayers().length > 0)
            map.fitBounds(markers.getBounds(), { padding: [50, 50] });
    }

    // ── State ─────────────────────────────────────────────────────────────────
    const stores = [];               // {code, props, diff:{regular, effective}, marker, shown}
    let activeChains = new Set();
    let activeSubchains = new Set();
    let chainMap = {};
    let priceDiffMax = 20;
    let storesTable = null;          // the "all stores" table dialog, set up near the end

    // ── Load both views ───────────────────────────────────────────────────────
    function loadGeojson(file) {
        return fetch(file, { cache: 'no-cache' }).then(r => {
            if (!r.ok) throw new Error(file + ': ' + r.status);
            return r.json();
        });
    }

    Promise.allSettled([loadGeojson(VIEWS.regular.file), loadGeojson(VIEWS.effective.file)])
        .then(([reg, eff]) => {
            if (reg.status !== 'fulfilled' && eff.status !== 'fulfilled') throw reg.reason;
            const byCode = new Map();
            const add = (result, key) => {
                if (result.status !== 'fulfilled') {
                    console.error('Could not load the ' + key + ' view:', result.reason);
                    return;
                }
                result.value.features.forEach(f => {
                    const p = f.properties;
                    const code = p.store_code;
                    if (!code || !f.geometry) return;
                    // Some subchain names are numeric in the GeoJSON; filters sort them as text.
                    ['chainname', 'subchainname'].forEach(k => {
                        if (p[k] !== null && p[k] !== undefined) p[k] = String(p[k]).trim();
                    });
                    let s = byCode.get(code);
                    if (!s) {
                        s = { code, props: p, coords: f.geometry.coordinates,
                              diff: { regular: null, effective: null }, shown: false };
                        byCode.set(code, s);
                    }
                    const d = parseFloat(p.average_price_diff);
                    s.diff[key] = isNaN(d) ? null : d;
                });
            };
            add(reg, 'regular');
            add(eff, 'effective');
            byCode.forEach(s => stores.push(s));

            stores.forEach(s => { s.marker = createMarker(s); });
            buildFilters();
            applyView();
            if (!viewportSet) fitAll();
        })
        .catch(err => {
            console.error('Error loading map data:', err);
            const msg = document.createElement('div');
            msg.className = 'map-error';
            msg.textContent = 'שגיאה בטעינת נתוני המפה. אנא נסה שוב מאוחר יותר.';
            mapElement.appendChild(msg);
        });

    // ── Markers ───────────────────────────────────────────────────────────────
    function makeIcon(s) {
        if (iconMode === 'logo') {
            return L.divIcon({
                className: 'logo-marker',
                html: `<div class="logo-marker-inner"><img src="${CFG.imgDir}${getChainLogo(s.props.chainname)}" alt=""></div><span class="sr-only">${escapeHtml(markerLabel(s))}</span>`,
                iconSize: [36, 36],
                iconAnchor: [18, 18]
            });
        }
        const d = s.diff[view];
        return L.divIcon({
            className: 'custom-marker',
            html: `<div style="background-color:${getPriceColor(d)};width:20px;height:20px;border-radius:50%;border:2px solid #fff;"></div><span class="sr-only">${escapeHtml(markerLabel(s))}</span>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        });
    }

    function diffRow(s, key) {
        const d = s.diff[key];
        const value = (d === null || d === undefined)
            ? '<span class="popup-na">אין נתון</span>'
            : `<span class="price-indicator ${getPriceClass(d)}"><span class="number-wrapper">${formatDiff(d)}</span></span> <span class="popup-price-label">${getPriceLabel(d)}</span>`;
        return `<tr class="${key === view ? 'active' : ''}">
                    <td>${VIEWS[key].label}</td><td>${value}</td>
                </tr>`;
    }

    function popupHtml(s) {
        const p = s.props;
        const logoPath = `${CFG.imgDir}${getChainLogo(p.chainname)}`;
        return `
            <div class="popup-header">${escapeHtml(p.store_name || 'חנות')}</div>
            <div class="popup-content">
                <p class="chain-name">
                    <img src="${logoPath}" alt="" class="chain-logo-small">
                    ${escapeHtml(p.chainname || '')} ${p.subchainname ? '- ' + escapeHtml(p.subchainname) : ''}
                </p>
                <p>${escapeHtml(p.address || '')}, ${escapeHtml(p.city || '')}</p>
                <p class="popup-diffs-title">הפרש מחירים ממוצע:</p>
                <table class="popup-diffs">
                    ${diffRow(s, 'regular')}
                    ${diffRow(s, 'effective')}
                </table>
                ${s.diff.regular !== null ? `
                <button class="btn popup-price-btn" data-store-code="${escapeHtml(s.code)}">טבלת מחירים</button>` : ''}
            </div>`;
    }

    function createMarker(s) {
        const marker = L.marker([s.coords[1], s.coords[0]], {
            icon: makeIcon(s),
            riseOnHover: true,
            title: s.props.store_name
        });
        marker.store = s;
        marker.bindPopup(() => popupHtml(s));
        return marker;
    }

    // Show/hide markers for the current view and filters (no refit).
    function applyFilters() {
        const toAdd = [], toRemove = [];
        stores.forEach(s => {
            const d = s.diff[view];
            const p = s.props;
            const show = d !== null && d !== undefined
                && (priceDiffMax >= 20 || d <= priceDiffMax)   // slider at max = no upper limit
                && activeChains.has(p.chainname)
                && (!p.subchainname || activeSubchains.has(p.subchainname));
            if (show && !s.shown) toAdd.push(s.marker);
            if (!show && s.shown) toRemove.push(s.marker);
            s.shown = show;
        });
        if (toRemove.length) markers.removeLayers(toRemove);
        if (toAdd.length) markers.addLayers(toAdd);
        // screen readers hear how many stores the filters leave (role="status")
        const status = document.getElementById('map-status');
        if (status && stores.length) {
            const n = stores.filter(s => s.shown).length;
            status.textContent = `מוצגים במפה ${n.toLocaleString('he-IL')} סניפים מתוך ${stores.length.toLocaleString('he-IL')}`;
        }
        if (storesTable && storesTable.isOpen()) storesTable.render();
    }

    // Recolour every marker for the current view/icon mode and refresh clusters.
    function restyle() {
        stores.forEach(s => s.marker.setIcon(makeIcon(s)));
        markers.refreshClusters();
        // An open popup shows both numbers; re-render it to move the highlight.
        stores.forEach(s => {
            if (s.marker.isPopupOpen()) s.marker.getPopup().setContent(popupHtml(s));
        });
    }

    // ── View switch ───────────────────────────────────────────────────────────
    const viewButtons = document.querySelectorAll('.view-switch-btn');
    const viewBadge = document.getElementById('view-badge');

    function applyView() {
        viewButtons.forEach(b => {
            const on = b.dataset.view === view;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (viewBadge) {
            viewBadge.textContent = `${VIEWS[view].label} — ${VIEWS[view].badge}`;
            viewBadge.classList.toggle('effective', view === 'effective');
        }
        document.body.dataset.view = view;
        applyFilters();
        restyle();
    }

    function setView(next) {
        if (!VIEWS[next] || next === view) return;
        view = next;
        try {
            const url = new URL(window.location.href);
            if (view === 'regular') url.searchParams.delete('view');
            else url.searchParams.set('view', view);
            history.replaceState(null, '', url);
        } catch (e) { /* ignore */ }
        if (typeof gtag === 'function') gtag('event', 'price_view', { view: view });
        applyView();
    }

    viewButtons.forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

    // ── Chain / subchain filters ──────────────────────────────────────────────
    function buildFilters() {
        chainMap = {};
        stores.forEach(s => {
            const c = s.props.chainname, sc = s.props.subchainname;
            if (!c) return;
            if (!chainMap[c]) chainMap[c] = new Set();
            if (sc) chainMap[c].add(sc);
        });
        activeChains = new Set(Object.keys(chainMap));
        Object.values(chainMap).forEach(set => set.forEach(sc => activeSubchains.add(sc)));

        const chainContainer = document.getElementById('chain-filters');
        chainContainer.innerHTML = '';

        const toggleRow = document.createElement('div');
        toggleRow.className = 'select-all-row';
        toggleRow.innerHTML = `
            <button class="select-all-btn" id="chain-select-all">בחר הכל</button>
            <button class="select-all-btn" id="chain-deselect-all">נקה הכל</button>`;
        chainContainer.appendChild(toggleRow);

        const setAll = checked => {
            chainContainer.querySelectorAll('input[type=checkbox]').forEach(cb => {
                cb.checked = checked;
                if (checked) activeChains.add(cb.value); else activeChains.delete(cb.value);
            });
            rebuildSubchainOptions();
            applyFilters();
        };
        document.getElementById('chain-select-all').addEventListener('click', () => setAll(true));
        document.getElementById('chain-deselect-all').addEventListener('click', () => setAll(false));

        Object.keys(chainMap).sort((a, b) => a.localeCompare(b, 'he')).forEach(chain => {
            const label = document.createElement('label');
            label.className = 'filter-checkbox';
            label.innerHTML = `
                <input type="checkbox" checked>
                <img src="${CFG.imgDir}${getChainLogo(chain)}" alt="" class="filter-logo">
                <span></span>`;
            const cb = label.querySelector('input');
            cb.value = chain;
            label.querySelector('span').textContent = chain;
            cb.addEventListener('change', function () {
                if (this.checked) activeChains.add(chain); else activeChains.delete(chain);
                rebuildSubchainOptions();
                applyFilters();
            });
            chainContainer.appendChild(label);
        });

        rebuildSubchainOptions();
    }

    function rebuildSubchainOptions() {
        const container = document.getElementById('subchain-filters');
        container.innerHTML = '';
        const relevant = new Set();
        activeChains.forEach(c => { if (chainMap[c]) chainMap[c].forEach(sc => relevant.add(sc)); });
        activeSubchains.forEach(sc => { if (!relevant.has(sc)) activeSubchains.delete(sc); });
        relevant.forEach(sc => activeSubchains.add(sc));

        if (relevant.size === 0) {
            container.innerHTML = '<p class="no-subchains">אין תת-רשתות</p>';
            return;
        }
        [...relevant].sort((a, b) => a.localeCompare(b, 'he')).forEach(sc => {
            const label = document.createElement('label');
            label.className = 'filter-checkbox subchain-checkbox';
            label.innerHTML = '<input type="checkbox"><span></span>';
            const cb = label.querySelector('input');
            cb.value = sc;
            cb.checked = activeSubchains.has(sc);
            label.querySelector('span').textContent = sc;
            cb.addEventListener('change', function () {
                if (this.checked) activeSubchains.add(sc); else activeSubchains.delete(sc);
                applyFilters();
            });
            container.appendChild(label);
        });
    }

    // ── Price range slider / reset ────────────────────────────────────────────
    const priceDiffFilter = document.getElementById('price-diff-filter');
    const resetFiltersBtn = document.getElementById('reset-filters');
    let sliderTimeout;

    // What the slider value means, in words (aria-valuetext)
    function sliderText(v) {
        if (v >= 20) return 'כל הסניפים, כולל היקרים';
        if (v > 0) return `סניפים שיקרים מהממוצע לכל היותר ב-${v}%`;
        if (v === 0) return 'רק סניפים בממוצע או זולים ממנו';
        return `רק סניפים שזולים מהממוצע לפחות ב-${-v}%`;
    }
    function updateSliderText() {
        priceDiffFilter.setAttribute('aria-valuetext', sliderText(parseInt(priceDiffFilter.value, 10)));
    }
    updateSliderText();

    priceDiffFilter.addEventListener('input', function () {
        priceDiffMax = parseInt(this.value, 10);
        updateSliderText();
        clearTimeout(sliderTimeout);
        sliderTimeout = setTimeout(applyFilters, 300);
    });
    priceDiffFilter.addEventListener('change', function () {
        priceDiffMax = parseInt(this.value, 10);
        updateSliderText();
        applyFilters();
    });

    resetFiltersBtn.addEventListener('click', function () {
        priceDiffMax = 20;
        priceDiffFilter.value = 20;
        updateSliderText();
        document.querySelectorAll('#chain-filters input[type=checkbox]').forEach(cb => {
            cb.checked = true;
            activeChains.add(cb.value);
        });
        rebuildSubchainOptions();
        document.querySelectorAll('#subchain-filters input[type=checkbox]').forEach(cb => {
            cb.checked = true;
            activeSubchains.add(cb.value);
        });
        applyFilters();
    });

    // ── Price colours / chain logos toggle ────────────────────────────────────
    const toggleIconsBtn = document.getElementById('toggle-icons-btn');
    toggleIconsBtn.addEventListener('click', function () {
        iconMode = iconMode === 'price' ? 'logo' : 'price';
        this.textContent = iconMode === 'price' ? 'הצג לוגו רשת' : 'הצג לפי מחיר';
        const legend = document.getElementById('map-legend');
        if (legend) legend.style.display = iconMode === 'price' ? '' : 'none';
        restyle();
    });

    // ── Legend toggle ─────────────────────────────────────────────────────────
    const toggleLegendBtn = document.getElementById('toggle-legend');
    const legendContent = document.getElementById('legend-content');
    if (toggleLegendBtn && legendContent) {
        const icon = toggleLegendBtn.querySelector('i');
        toggleLegendBtn.setAttribute('aria-controls', 'legend-content');
        toggleLegendBtn.setAttribute('aria-expanded', 'true');
        toggleLegendBtn.addEventListener('click', function () {
            const hidden = legendContent.style.display === 'none';
            legendContent.style.display = hidden ? 'block' : 'none';
            toggleLegendBtn.setAttribute('aria-expanded', hidden ? 'true' : 'false');
            icon.classList.replace(hidden ? 'fa-chevron-up' : 'fa-chevron-down',
                                   hidden ? 'fa-chevron-down' : 'fa-chevron-up');
            localStorage.setItem('legendVisible', hidden ? 'true' : 'false');
        });
        // On phones the legend starts collapsed unless the user opened it before.
        const legendPref = localStorage.getItem('legendVisible');
        if (legendPref === 'false' ||
            (legendPref === null && window.matchMedia('(max-width: 768px)').matches)) {
            legendContent.style.display = 'none';
            icon.classList.replace('fa-chevron-down', 'fa-chevron-up');
            toggleLegendBtn.setAttribute('aria-expanded', 'false');
        }
    }

    // ── Chains panel on phones (opens over the map; the map never resizes) ────
    const filtersToggle = document.getElementById('mobile-filters-toggle');
    if (filtersToggle) {
        const sidebar = filtersToggle.closest('.sidebar');
        const setFiltersOpen = open => {
            sidebar.classList.toggle('filters-open', open);
            filtersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        filtersToggle.addEventListener('click', () =>
            setFiltersOpen(!sidebar.classList.contains('filters-open')));
        map.on('click', () => setFiltersOpen(false));
    }

    // ── Info popup ────────────────────────────────────────────────────────────
    const infoButton = document.querySelector('.info-icon');
    const infoPopup = document.getElementById('info-popup');
    const closeInfo = document.querySelector('.close-info');
    const overlay = document.getElementById('popup-overlay');
    const hideInfo = () => {
        infoPopup.style.display = 'none';
        if (overlay) overlay.style.display = 'none';
        A11y.close(infoPopup);
    };
    if (infoButton && infoPopup) {
        A11y.buttonize(closeInfo, 'סגירת חלון המידע');
        infoButton.addEventListener('click', function (e) {
            e.stopPropagation();
            infoPopup.style.display = 'block';
            if (overlay) overlay.style.display = 'block';
            A11y.open(infoPopup, { onEscape: hideInfo });
        });
        closeInfo.addEventListener('click', hideInfo);
        if (overlay) overlay.addEventListener('click', hideInfo);
        infoPopup.addEventListener('click', e => e.stopPropagation());
    }

    // ── Store price table modal ───────────────────────────────────────────────
    const modal = document.getElementById('price-modal');
    const closeBtn = modal.querySelector('.close-modal');
    const hidePriceModal = () => { modal.style.display = 'none'; A11y.close(modal); };
    A11y.buttonize(closeBtn, 'סגירת טבלת המחירים');
    closeBtn.addEventListener('click', hidePriceModal);
    window.addEventListener('click', e => { if (e.target === modal) hidePriceModal(); });

    // Popup button -> price table (popups are rendered dynamically).
    document.addEventListener('click', function (e) {
        const btn = e.target.closest && e.target.closest('.popup-price-btn');
        if (btn) {
            e.preventDefault();
            window.showStorePrices(btn.dataset.storeCode);
        }
    });

    // Store files hold [[itemcode, price(, promo)], ...]; item names and national averages
    // live once in data/store_files/items.json (see export_store_files.py). No leading underscore:
    // GitHub Pages (Jekyll) does not publish files whose names start with '_'.
    let itemsDictPromise = null;
    function loadItemsDict() {
        if (!itemsDictPromise) {
            itemsDictPromise = fetch(CFG.dataDir + 'store_files/items.json', { cache: 'no-cache' })
                .then(r => {
                    if (!r.ok) throw new Error(`items dictionary: ${r.status}`);
                    return r.json();
                })
                .catch(err => { itemsDictPromise = null; throw err; });
        }
        return itemsDictPromise;
    }

    function expandStoreFile(data) {
        if (data.prices || !data.items) return data;   // old format
        return loadItemsDict().then(dict => {
            // promo (only when cheaper than the shelf price, see store_promos.py):
            // [price_per_unit, 'DD.MM.YY' end, who, min_qty?, bundle_price?]
            // multi-date files (update_multi_sample.py) may add a 4th value: the mean effective
            // price over the sample dates, when the promo was not active on every date
            data.prices = data.items.map(([code, price, promo, eff]) => {
                const it = dict.items[code] || [];
                return {
                    itemcode: code,
                    itemname: it[0] || null,
                    manufacturer: it[1] || null,
                    brand: it[2] || null,
                    category: it[3] || null,
                    price: price,
                    promo: promo || null,
                    effective: eff != null ? eff : (promo ? Math.min(price, promo[0]) : price),
                    avg_regular: it[4] || null,
                    avg_effective: it[5] || null
                };
            });
            return data;
        });
    }

    // "2 ב-₪15.90" / "₪7.95", plus who it is for and the end date
    const PROMO_WHO = { 1: 'מועדון', 2: 'כרטיס אשראי', 3: 'הטבה ללקוחות מסוימים' };
    function promoText(p) {
        const [ppu, end, who, qty, bundle] = p;
        const main = (qty && qty > 1 && Number.isInteger(qty) && bundle)
            ? `${qty} ב-₪${bundle.toFixed(2)}` : `₪${ppu.toFixed(2)}`;
        const tags = [];
        if (PROMO_WHO[who % 10]) tags.push(PROMO_WHO[who % 10]);
        if (who >= 10) tags.push('קופון');
        if (end) tags.push(`עד ${end}`);
        return `<span class="promo-main">${escapeHtml(main)}</span>` +
               (tags.length ? `<span class="promo-tags">${escapeHtml(tags.join(' · '))}</span>` : '');
    }

    // Average and difference follow the map's current view (regular / effective).
    function rowStats(item) {
        const eff = view === 'effective';
        const p = eff ? item.effective : item.price;
        const avg = eff ? item.avg_effective : item.avg_regular;
        return { p, avg, diff: avg ? (p - avg) / avg * 100 : null };
    }

    // Table state lives here so search/sort listeners are attached only once.
    const table = { data: null, sortBy: 'name', sortDir: 'asc', search: '', promoOnly: false };
    const tableContainer = document.getElementById('price-table-container');
    const searchInput = document.getElementById('price-search');
    const sortButtons = document.querySelectorAll('.sort-btn');
    const promoOnlyBox = document.getElementById('promo-only-filter');

    searchInput.addEventListener('input', function () {
        table.search = this.value;
        if (table.data) renderPriceTable();
    });
    if (promoOnlyBox) {
        promoOnlyBox.addEventListener('change', function () {
            table.promoOnly = this.checked;
            if (table.data) renderPriceTable();
        });
    }
    sortButtons.forEach(button => {
        button.addEventListener('click', function () {
            const sortBy = this.getAttribute('data-sort');
            if (sortBy === table.sortBy) table.sortDir = table.sortDir === 'asc' ? 'desc' : 'asc';
            else { table.sortBy = sortBy; table.sortDir = 'asc'; }
            sortButtons.forEach(btn => { btn.classList.remove('active'); btn.setAttribute('aria-pressed', 'false'); });
            this.classList.add('active');
            this.setAttribute('aria-pressed', 'true');
            if (table.data) renderPriceTable();
        });
    });

    window.showStorePrices = function (storeCode) {
        const modalTitle = document.getElementById('price-modal-title');
        const modalStoreInfo = document.getElementById('price-modal-store-info');
        table.data = null;
        table.search = '';
        searchInput.value = '';
        table.promoOnly = false;
        if (promoOnlyBox) promoOnlyBox.checked = false;
        const basis = document.getElementById('price-table-basis');
        if (basis) basis.textContent = view === 'effective'
            ? 'מחיר הייחוס (מחיר המוצר בסניף הממוצע) וההפרש מחושבים לפי מחירים אפקטיביים, כמו בתצוגה שנבחרה במפה.'
            : 'מחיר הייחוס (מחיר המוצר בסניף הממוצע) וההפרש מחושבים לפי מחירי מדף רגילים, כמו בתצוגה שנבחרה במפה.';
        tableContainer.innerHTML = '<p class="text-center">טוען נתונים...</p>';
        modal.style.display = 'block';
        A11y.open(modal, { onEscape: hidePriceModal });

        fetch(`${CFG.dataDir}store_files/${encodeURIComponent(storeCode)}.json`, { cache: 'no-cache' })
            .then(r => {
                if (!r.ok) throw new Error(`Network response was not ok: ${r.status}`);
                return r.json();
            })
            .then(expandStoreFile)
            .then(data => {
                modalTitle.textContent = `טבלת מחירים - ${data.store_name}`;
                modalStoreInfo.textContent = `${data.chainname}${data.subchainname ? ' - ' + data.subchainname : ''}, ${data.city}`;
                table.data = data;
                renderPriceTable();
            })
            .catch(error => {
                console.error('Error fetching store prices:', error);
                tableContainer.innerHTML = `
                    <div class="error-message">
                        <p>שגיאה בטעינת נתוני המחירים</p>
                        <p>אנא נסה שוב מאוחר יותר</p>
                    </div>`;
            });
    };

    function renderPriceTable() {
        const all = table.data.prices;
        let prices = table.promoOnly ? all.filter(item => item.promo) : [...all];
        if (table.search) {
            const term = table.search.toLowerCase();
            prices = prices.filter(item =>
                ['itemname', 'manufacturer', 'brand', 'category']
                    .some(k => item[k] && item[k].toLowerCase().includes(term)));
        }
        const stats = new Map(prices.map(item => [item, rowStats(item)]));
        const dir = table.sortDir === 'asc' ? 1 : -1;
        prices.sort((a, b) => {
            switch (table.sortBy) {
                case 'name':  return dir * (a.itemname || '').localeCompare(b.itemname || '', 'he');
                case 'price': return dir * ((stats.get(a).p || 0) - (stats.get(b).p || 0));
                case 'diff':  return dir * ((stats.get(a).diff || 0) - (stats.get(b).diff || 0));
                default:      return 0;
            }
        });

        let rows = '';
        if (prices.length === 0) {
            rows = '<tr><td colspan="9" class="text-center">לא נמצאו מוצרים</td></tr>';
        } else {
            prices.forEach(item => {
                const st = stats.get(item);
                let diffClass = 'price-neutral-cell';
                if (st.diff < -3) diffClass = 'price-lower-cell';
                else if (st.diff > 3) diffClass = 'price-higher-cell';
                const diff = st.diff === null ? '-' : formatDiff(st.diff).replace('%', '');
                rows += `
                    <tr${item.promo ? ' class="has-promo"' : ''}>
                        <td>${escapeHtml(item.itemname || '-')}</td>
                        <td>${escapeHtml(item.manufacturer || '-')}</td>
                        <td>${escapeHtml(item.brand || '-')}</td>
                        <td>${escapeHtml(item.category || '-')}</td>
                        <td>${item.price ? item.price.toFixed(2) : '-'}</td>
                        <td class="promo-cell">${item.promo ? promoText(item.promo) : ''}</td>
                        <td class="effective-cell">${item.effective ? item.effective.toFixed(2) : '-'}</td>
                        <td>${st.avg ? st.avg.toFixed(2) : '-'}</td>
                        <td class="price-diff-cell ${diffClass}"><span class="number-wrapper">${diff}</span></td>
                    </tr>`;
            });
        }
        const onPromo = all.filter(item => item.promo).length;
        const n = v => v.toLocaleString('he-IL');
        const avgLabel = view === 'effective' ? 'מחיר ייחוס אפקטיבי (₪)' : 'מחיר ייחוס רגיל (₪)';
        tableContainer.innerHTML = `
            <p class="price-table-count">${n(all.length)} מוצרים, ${n(onPromo)} מהם במבצע${prices.length !== all.length ? ` · מוצגים ${n(prices.length)}` : ''}</p>
            <table class="price-table">
                <thead>
                    <tr>
                        <th>שם המוצר</th>
                        <th>יצרן</th>
                        <th>מותג</th>
                        <th>קטגוריה</th>
                        <th><span class="th-long">מחיר רגיל (₪)</span><span class="th-short">רגיל</span></th>
                        <th>מבצע</th>
                        <th><span class="th-long">מחיר אפקטיבי (₪)</span><span class="th-short">אפקטיבי</span></th>
                        <th>${avgLabel}</th>
                        <th><span class="th-long">הפרש ממחיר הייחוס (%)</span><span class="th-short">הפרש %</span></th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>`;
    }

    // ── All stores as a table (text alternative to the colour map) ────────────
    // Name, chain, city, both scores with the legend's words, sortable and
    // searchable, and a link to each store's price table.
    storesTable = (function () {
        const dlg = document.getElementById('stores-modal');
        if (!dlg) return null;
        const container = document.getElementById('stores-table-container');
        const search = document.getElementById('stores-search');
        const shownOnly = document.getElementById('stores-shown-only');
        const count = document.getElementById('stores-count');
        const closeX = dlg.querySelector('.close-modal');
        const st = { sortBy: 'regular', dir: 1, term: '' };
        const COLS = [
            { key: 'name', label: 'סניף' },
            { key: 'chain', label: 'רשת' },
            { key: 'city', label: 'עיר' },
            { key: 'regular', label: 'ציון — מחירים רגילים' },
            { key: 'effective', label: 'ציון — מחיר אפקטיבי' }
        ];
        const val = (s, k) => k === 'name' ? (s.props.store_name || '') : k === 'chain' ? (s.props.chainname || '')
                            : k === 'city' ? (s.props.city || '') : s.diff[k];

        function scoreCell(d) {
            if (d === null || d === undefined) return '<td>אין נתון</td>';
            return `<td><span class="number-wrapper">${formatDiff(d)}</span> · ${getPriceLabel(d)}</td>`;
        }

        function render() {
            const term = st.term.trim().toLowerCase();
            let list = stores.filter(s => !shownOnly.checked || s.shown);
            if (term) list = list.filter(s => [s.props.store_name, s.props.chainname, s.props.subchainname, s.props.city]
                .some(x => x && String(x).toLowerCase().includes(term)));
            list.sort((a, b) => {
                const x = val(a, st.sortBy), y = val(b, st.sortBy);
                if (typeof x === 'string') return st.dir * x.localeCompare(y, 'he');
                if (x === null || x === undefined) return 1;      // no data last
                if (y === null || y === undefined) return -1;
                return st.dir * (x - y);
            });
            const head = COLS.map(c => {
                const on = c.key === st.sortBy;
                const sort = on ? (st.dir === 1 ? 'ascending' : 'descending') : 'none';
                return `<th scope="col" aria-sort="${sort}"><button type="button" class="th-sort" data-key="${c.key}">${c.label}${on ? (st.dir === 1 ? ' ▲' : ' ▼') : ''}</button></th>`;
            }).join('') + '<th scope="col">מחירים</th>';
            const body = list.map(s => {
                const p = s.props;
                return `<tr>
                    <th scope="row">${escapeHtml(p.store_name || 'חנות')}</th>
                    <td>${escapeHtml(p.chainname || '')}${p.subchainname && p.subchainname !== p.chainname ? ' - ' + escapeHtml(p.subchainname) : ''}</td>
                    <td>${escapeHtml(p.city || '')}</td>
                    ${scoreCell(s.diff.regular)}
                    ${scoreCell(s.diff.effective)}
                    <td>${s.diff.regular !== null ? `<button type="button" class="btn stores-price-btn" data-store-code="${escapeHtml(s.code)}">טבלת מחירים<span class="sr-only"> של ${escapeHtml(p.store_name || '')}</span></button>` : ''}</td>
                </tr>`;
            }).join('');
            count.textContent = `${list.length.toLocaleString('he-IL')} סניפים בטבלה`;
            container.innerHTML = `<table class="price-table stores-table">
                <caption class="sr-only">כל הסניפים: שם, רשת, עיר וציון המחיר. לחצו על כותרת עמודה כדי למיין.</caption>
                <thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
        }

        container.addEventListener('click', e => {
            const th = e.target.closest('.th-sort');
            if (th) {
                const k = th.dataset.key;
                if (k === st.sortBy) st.dir = -st.dir; else { st.sortBy = k; st.dir = 1; }
                render();
                const again = container.querySelector(`.th-sort[data-key="${k}"]`);
                if (again) again.focus();
                return;
            }
            const pb = e.target.closest('.stores-price-btn');
            if (pb) window.showStorePrices(pb.dataset.storeCode);
        });
        search.addEventListener('input', () => { st.term = search.value; render(); });
        shownOnly.addEventListener('change', render);

        const hide = () => { dlg.style.display = 'none'; A11y.close(dlg); };
        A11y.buttonize(closeX, 'סגירת טבלת הסניפים');
        closeX.addEventListener('click', hide);
        dlg.addEventListener('click', e => { if (e.target === dlg) hide(); });

        function show() {
            render();
            dlg.style.display = 'block';
            A11y.open(dlg, { onEscape: hide, focus: search });
        }
        document.querySelectorAll('.open-stores-table').forEach(b => b.addEventListener('click', e => {
            e.preventDefault();
            show();
        }));
        return { render, show, isOpen: () => dlg.style.display === 'block' };
    })();
});
