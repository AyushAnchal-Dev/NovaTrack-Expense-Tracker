/* NovaTrack Expense Tracker*/
(() => {
    const els = {
        balanceValue: document.getElementById('balanceValue'),
        incomeTotal: document.getElementById('incomeTotal'),
        expenseTotal: document.getElementById('expenseTotal'),
        txCount: document.getElementById('txCount'),
        biggestCategory: document.getElementById('biggestCategory'),
        thisMonthNet: document.getElementById('thisMonthNet'),
        avgDaily: document.getElementById('avgDaily'),
        trendCanvas: document.getElementById('trendChart'),
        txForm: document.getElementById('txForm'),
        nameInput: document.getElementById('txName'),
        amountInput: document.getElementById('txAmount'),
        typeSelect: document.getElementById('txType'),
        catSelect: document.getElementById('txCategory'),
        dateInput: document.getElementById('txDate'),
        list: document.getElementById('txList'),
        typeFilter: document.getElementById('typeFilter'),
        searchInput: document.getElementById('searchInput'),
        themeToggle: document.getElementById('themeToggle'),
        exportBtn: document.getElementById('exportBtn'),
        modal: document.getElementById('confirmModal'),
        modalCancel: document.getElementById('cancelDelete'),
        modalConfirm: document.getElementById('confirmDelete'),
        nameError: document.getElementById('nameError'),
        amountError: document.getElementById('amountError'),
    };

    // --- State & Persistence ---
    const STORAGE_KEY = 'novatrack_transactions_v1';
    const THEME_KEY = 'novatrack_theme';
    let transactions = load();
    let pendingDeleteId = null;

    function load() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch {
            return [];
        }
    }
    function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions)); }
    function saveTheme(theme) { localStorage.setItem(THEME_KEY, theme); }
    function loadTheme() { return localStorage.getItem(THEME_KEY); }

    // --- Utilities ---
    const fmt = (n) => `₹${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    const today = () => new Date().toISOString().slice(0, 10);
    const uid = () => Math.random().toString(36).slice(2, 9);

    // Animated counter for balance
    function animateValue(el, start, end, duration = 650) {
        const startTs = performance.now();
        function frame(now) {
            const p = Math.min((now - startTs) / duration, 1);
            const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
            const current = start + (end - start) * eased;
            el.textContent = Math.round(current).toLocaleString();
            if (p < 1) requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    }

    // --- Transactions CRUD ---
    function addTransaction({ name, amount, type, category, date }) {
        const tx = { id: uid(), name, amount: Number(amount), type, category, date: date || today() };
        transactions.unshift(tx);
        save();
        render();
    }
    function deleteTransaction(id) {
        transactions = transactions.filter(t => t.id !== id);
        save();
        render();
    }

    // --- Filters ---
    function getFiltered() {
        const type = els.typeFilter.value;
        const q = els.searchInput.value.trim().toLowerCase();
        return transactions.filter(t => {
            const typeMatch = type === 'all' || t.type === type;
            const qMatch = !q || t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q);
            return typeMatch && qMatch;
        });
    }

    // --- Rendering ---
    function render() {
        renderList();
        renderTotals();
        renderInsights();
    }

    function renderList() {
        const items = getFiltered();
        els.list.innerHTML = '';
        if (!items.length) {
            const li = document.createElement('li');
            li.className = 'tx-item';
            li.innerHTML = '<div class="tx-main"><div class="tx-meta"><div class="tx-name">No transactions</div><div class="tx-sub">Start by adding one above.</div></div></div>';
            els.list.appendChild(li);
            return;
        }
        for (const t of items) {
            const li = document.createElement('li');
            li.className = 'tx-item appear';
            const badgeColor = t.type === 'income' ? 'var(--green)' : 'var(--red)';
            li.innerHTML = `
        <div class="tx-main">
          <div class="tx-badge" style="background:${badgeColor}"></div>
          <div class="tx-meta">
            <div class="tx-name">${escapeHtml(t.name)}</div>
            <div class="tx-sub">
              <span class="tag ${t.type}">${t.type === 'income' ? 'Income' : 'Expense'}</span>
              <span class="tag">${escapeHtml(t.category)}</span>
              <span>${escapeHtml(t.date)}</span>
            </div>
          </div>
        </div>
        <div class="tx-actions">
          <div class="amount ${t.type === 'income' ? 'positive' : 'negative'}">${t.type === 'income' ? '+' : '-'}${fmt(Math.abs(t.amount)).slice(1)}</div>
          <button class="icon-btn" aria-label="Delete transaction" data-id="${t.id}">🗑</button>
        </div>
      `;
            li.querySelector('.icon-btn').addEventListener('click', () => askDelete(t.id));
            els.list.appendChild(li);
        }
    }

    // Totals, balance
    function renderTotals() {
        const income = sum(transactions.filter(t => t.type === 'income').map(t => t.amount));
        const expense = sum(transactions.filter(t => t.type === 'expense').map(t => t.amount));
        const balance = income - expense;

        // Animate balance
        const prev = Number(els.balanceValue.textContent.replace(/,/g, '')) || 0;
        animateValue(els.balanceValue, prev, balance);

        els.incomeTotal.textContent = fmt(income);
        els.expenseTotal.textContent = fmt(expense);
        els.txCount.textContent = transactions.length;
    }

    // Insights: biggest category, this month net, avg daily, chart
    function renderInsights() {
        // Biggest expense category
        const byCat = {};
        for (const t of transactions) {
            if (t.type === 'expense') {
                byCat[t.category] = (byCat[t.category] || 0) + t.amount;
            }
        }
        const biggest = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
        els.biggestCategory.textContent = biggest ? `${biggest[0]} (${fmt(biggest[1])})` : '—';

        // This month net & average daily over last 30 days
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();
        const monthStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

        let thisMonthIncome = 0, thisMonthExpense = 0, last30Expense = 0;
        const thirtyAgo = new Date(now.getTime() - 29 * 24 * 3600 * 1000);

        for (const t of transactions) {
            const d = new Date(t.date);
            if (d.getFullYear() === year && d.getMonth() === month) {
                if (t.type === 'income') thisMonthIncome += t.amount; else thisMonthExpense += t.amount;
            }
            if (d >= thirtyAgo && t.type === 'expense') last30Expense += t.amount;
        }
        const net = thisMonthIncome - thisMonthExpense;
        els.thisMonthNet.textContent = fmt(net);
        els.avgDaily.textContent = fmt(last30Expense / 30 || 0);

        // Chart data: last 6 months income & expense
        const labels = [];
        const incomeSeries = [];
        const expenseSeries = [];
        for (let i = 5; i >= 0; i--) {
            const d = new Date(year, month - i, 1);
            const key = monthStr(d);
            labels.push(`${d.toLocaleString(undefined, { month: 'short' })} ${String(d.getFullYear()).slice(2)}`);
            incomeSeries.push(sum(transactions.filter(t => t.type === 'income' && t.date.startsWith(key)).map(t => t.amount)));
            expenseSeries.push(sum(transactions.filter(t => t.type === 'expense' && t.date.startsWith(key)).map(t => t.amount)));
        }
        drawTrendChart(els.trendCanvas, labels, incomeSeries, expenseSeries);
    }

    // --- Chart (Canvas 2D) ---
    function drawTrendChart(canvas, labels, incomeData, expenseData) {
        const ctx = canvas.getContext('2d');
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        // Padding
        const p = { t: 20, r: 20, b: 40, l: 40 };

        // Grid
        const maxY = Math.max(1, ...incomeData, ...expenseData);
        const steps = 4;
        ctx.font = '12px Inter, sans-serif';
        ctx.fillStyle = getCss('--muted');
        ctx.strokeStyle = mix(getCss('--bg-soft'), '#000', 0.2);
        ctx.lineWidth = 1;
        for (let i = 0; i <= steps; i++) {
            const y = p.t + (h - p.t - p.b) * (i / steps);
            ctx.beginPath(); ctx.moveTo(p.l, y); ctx.lineTo(w - p.r, y); ctx.stroke();
            const val = Math.round(maxY * (1 - i / steps));
            ctx.fillText(val.toString(), 6, y - 2);
        }

        // X labels
        ctx.textAlign = 'center';
        for (let i = 0; i < labels.length; i++) {
            const x = p.l + (w - p.l - p.r) * (i / (labels.length - 1));
            ctx.fillText(labels[i], x, h - 10);
        }

        // Lines
        function plotLine(data, color) {
            ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.beginPath();
            data.forEach((v, i) => {
                const x = p.l + (w - p.l - p.r) * (i / (data.length - 1));
                const y = p.t + (h - p.t - p.b) * (1 - (v / maxY));
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.stroke();
            // Nodes
            ctx.fillStyle = color;
            data.forEach((v, i) => {
                const x = p.l + (w - p.l - p.r) * (i / (data.length - 1));
                const y = p.t + (h - p.t - p.b) * (1 - (v / maxY));
                ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
            });
        }
        plotLine(incomeData, getCss('--green'));
        plotLine(expenseData, getCss('--red'));
    }

    // --- Event Handlers ---
    els.txForm.addEventListener('submit', (e) => {
        e.preventDefault();
        clearErrors();
        const name = els.nameInput.value.trim();
        const amount = Number(els.amountInput.value);
        const type = els.typeSelect.value;
        const category = els.catSelect.value;
        const date = els.dateInput.value || today();

        let valid = true;
        if (!name) { els.nameError.textContent = 'Please enter a name.'; valid = false; }
        if (!amount || amount <= 0) { els.amountError.textContent = 'Amount must be greater than 0.'; valid = false; }
        if (!valid) return;

        addTransaction({ name, amount, type, category, date });
        els.txForm.reset();
        els.typeSelect.value = 'expense';
    });

    els.typeFilter.addEventListener('change', renderList);
    els.searchInput.addEventListener('input', debounce(renderList, 120));

    // Theme toggle
    els.themeToggle.addEventListener('click', () => {
        const html = document.documentElement;
        const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        html.setAttribute('data-theme', next);
        saveTheme(next);
    });

    // CSV Export
    els.exportBtn.addEventListener('click', () => {
        const rows = [['ID', 'Name', 'Amount', 'Type', 'Category', 'Date']]
            .concat(transactions.map(t => [t.id, t.name, t.amount, t.type, t.category, t.date]));
        const csv = rows.map(r => r.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `novatrack-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    });

    // Modal delete flow
    function askDelete(id) {
        pendingDeleteId = id;
        showModal(true);
    }
    els.modalCancel.addEventListener('click', () => showModal(false));
    els.modalConfirm.addEventListener('click', () => {
        if (pendingDeleteId) deleteTransaction(pendingDeleteId);
        pendingDeleteId = null; showModal(false);
    });
    function showModal(show) {
        els.modal.classList.toggle('show', !!show);
        els.modal.setAttribute('aria-hidden', show ? 'false' : 'true');
    }

    // Helpers
    function sum(arr) { return arr.reduce((a, b) => a + Number(b || 0), 0); }
    function debounce(fn, d) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), d); }; }
    function clearErrors() { els.nameError.textContent = ''; els.amountError.textContent = ''; }
    function escapeHtml(s) { return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c])); }

    function getCss(varName) {
        return getComputedStyle(document.documentElement).getPropertyValue(varName).trim() || '#888';
    }
    function mix(a, b, t) { // not used heavily, kept for potential tweaks
        return a;
    }

    // Initialize
    (function init() {
        // Default date = today
        els.dateInput.value = today();
        // Theme
        const savedTheme = loadTheme();
        if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);

        // Seed example data if empty
        if (transactions.length === 0) {
            const seed = [
                { name: 'Salary', amount: 55000, type: 'income', category: 'Salary', date: today() },
                { name: 'Groceries', amount: 2200, type: 'expense', category: 'Groceries', date: today() },
                { name: 'Electricity Bill', amount: 1350, type: 'expense', category: 'Bills', date: today() },
                { name: 'Movie Night', amount: 450, type: 'expense', category: 'Entertainment', date: today() },
            ];
            seed.reverse().forEach(addTransaction);
        } else {
            render();
        }

        // Resize chart for HiDPI clarity
        const dpr = window.devicePixelRatio || 1;
        const rect = els.trendCanvas.getBoundingClientRect();
        els.trendCanvas.width = Math.floor(rect.width * dpr);
        els.trendCanvas.height = Math.floor(300 * dpr);
        els.trendCanvas.style.width = rect.width + 'px';
        els.trendCanvas.style.height = '300px';
        renderInsights();

        window.addEventListener('resize', debounce(() => {
            const rect = els.trendCanvas.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            els.trendCanvas.width = Math.floor(rect.width * dpr);
            els.trendCanvas.height = Math.floor(300 * dpr);
            els.trendCanvas.style.width = rect.width + 'px';
            els.trendCanvas.style.height = '300px';
            renderInsights();
        }, 200));
    })();
})();