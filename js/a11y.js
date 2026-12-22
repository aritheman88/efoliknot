// Accessibility helpers shared by all efoliknot pages (added 2026-12-22, see /accessibility/).
//   A11y.open(el, {focus, onEscape})  - show a dialog: move focus into it, keep Tab inside it,
//                                       make the rest of the page inert, Escape calls onEscape
//   A11y.close(el)                    - undo the above and return focus to where it was
//   A11y.buttonize(el, label)         - make a clickable <span> (the "×" close marks) a keyboard button
// The pages still show and hide dialogs with style.display; these calls only add the semantics.
window.A11y = (function () {
    const stack = [];   // open dialogs, last = on top

    function focusables(el) {
        return Array.from(el.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])'))
            .filter(e => e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    }

    // inert every sibling along the path from el up to <body>
    function setInert(el, on) {
        if (!on) {
            // release everything we locked, wherever it is now (the map moves some controls
            // into its own container after the first dialog opens)
            document.querySelectorAll('[data-a11y-inert]').forEach(c => {
                c.removeAttribute('inert'); delete c.dataset.a11yInert;
            });
            return;
        }
        for (let n = el; n && n.parentElement && n !== document.body; n = n.parentElement) {
            Array.from(n.parentElement.children).forEach(c => {
                if (c === n || c.tagName === 'SCRIPT') return;
                if (!c.hasAttribute('inert')) { c.setAttribute('inert', ''); c.dataset.a11yInert = '1'; }
            });
        }
    }

    function open(el, opts) {
        opts = opts || {};
        if (stack.some(d => d.el === el)) return;
        if (stack.length) setInert(stack[stack.length - 1].el, false);
        stack.push({ el: el, prev: document.activeElement, opts: opts });
        setInert(el, true);
        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
        setTimeout(() => {
            const target = opts.focus || focusables(el)[0] || el;
            target.focus();
        }, 0);
    }

    function close(el) {
        const i = stack.findIndex(d => d.el === el);
        if (i < 0) return;
        const d = stack.splice(i, 1)[0];
        setInert(el, false);
        if (stack.length) setInert(stack[stack.length - 1].el, true);
        if (d.prev && document.contains(d.prev) && d.prev.focus) d.prev.focus();
    }

    document.addEventListener('keydown', e => {
        const top = stack[stack.length - 1];
        if (!top) return;
        if (e.key === 'Escape' && top.opts.onEscape) {
            e.preventDefault();
            e.stopPropagation();
            top.opts.onEscape();
            return;
        }
        if (e.key !== 'Tab') return;
        const f = focusables(top.el);
        if (!f.length) { e.preventDefault(); top.el.focus(); return; }
        const first = f[0], last = f[f.length - 1];
        if (!top.el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && (document.activeElement === first || document.activeElement === top.el)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }, true);

    function buttonize(el, label) {
        if (!el) return;
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '0');
        el.setAttribute('aria-label', label || 'סגירה');
        el.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
        });
    }

    return { open: open, close: close, buttonize: buttonize };
})();
