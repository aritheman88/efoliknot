// Runs once the page is shown (used to run after the password; the password is off since 2026-12-21).
// A separate file rather than an inline <script>, so the Content-Security-Policy can forbid inline scripts.
setTimeout(function () {
    if (window.map) {
        window.map.invalidateSize();
        if (window.centerMapOnUserLocation) window.centerMapOnUserLocation();   // main and pharm maps
        else if (window.fitAll) window.fitAll();                               // fruit page
    }
    window.dispatchEvent(new Event('resize'));                                  // methodology charts
}, 100);
