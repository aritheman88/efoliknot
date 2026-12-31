// Visit statistics with GoatCounter (since 2026-12-31): no cookies, nothing stored in the browser.
// The privacy page (privacy/index.html) describes exactly what is sent: update it with any change here.
// The site code also appears in connect-src of the Content-Security-Policy, in every page and in _headers.
// Turn off: set ENDPOINT to ''. Local copies (localhost) are not counted.
(function () {
    const ENDPOINT = 'https://efoliknot.goatcounter.com/count';
    if (!ENDPOINT) return;

    // Campaign tags are the only query parameters sent. Others, such as Facebook's click id (fbclid), are dropped.
    const KEEP = ['utm_campaign', 'utm_source'];

    const src = new URL('../vendor/goatcounter/count.js', document.currentScript.src).href;   // our own copy
    window.goatcounter = {
        endpoint: ENDPOINT,
        no_onload: true,    // counted below, after the query is cleaned
        path: function () { return location.pathname.replace(/index\.html$/, ''); }
    };

    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = function () {
        const getData = window.goatcounter.get_data;
        window.goatcounter.get_data = function (vars) {
            const data = getData(vars);
            const all = new URLSearchParams(location.search), kept = new URLSearchParams();
            KEEP.forEach(function (k) { if (all.has(k)) kept.set(k, all.get(k)); });
            data.q = kept.toString() ? '?' + kept : '';
            return data;
        };
        // A page opened in a background tab counts when it is first looked at.
        if (document.visibilityState === 'visible') return window.goatcounter.count();
        document.addEventListener('visibilitychange', function seen() {
            if (document.visibilityState !== 'visible') return;
            document.removeEventListener('visibilitychange', seen);
            window.goatcounter.count();
        });
    };
    document.head.appendChild(s);
})();
