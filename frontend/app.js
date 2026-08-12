const { useState, useEffect, useRef } = React;

const API = 'http://localhost:8001';

const formatPct = (val) => val != null ? `${val.toFixed(2)}%` : '---';
const formatRatioPct = (val) => val != null ? `${Math.round(val * 100)}%` : '---';
const formatNum = (val) => val != null ? val.toFixed(2) : '---';

// --- Color system ---

const COLOR_PALETTE = [
    '#66fcf1', '#f97316', '#a78bfa', '#34d399', '#fb7185',
    '#fbbf24', '#60a5fa', '#4ade80', '#f472b6', '#38bdf8',
    '#a3e635', '#c084fc', '#2dd4bf', '#facc15', '#818cf8',
    '#f87171', '#e879f9', '#fb923c', '#6ee7b7', '#7dd3fc',
    '#bef264', '#d946ef', '#06b6d4', '#10b981', '#f59e0b',
    '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#84cc16',
    '#6366f1', '#ef4444', '#22c55e', '#eab308', '#0ea5e9',
    '#a855f7', '#f43f5e', '#22d3ee', '#4f46e5', '#d97706',
];

// Themes assigned by index → all unique (palette has 40 colors, themes ~40).
// Subthemes assigned sequentially across all subthemes; colors cycle when > 40.
function buildColorMaps(themes) {
    const themeColors = {};
    const subthemeColors = {};
    let subIdx = 0;
    themes.forEach((theme, i) => {
        themeColors[theme.name] = COLOR_PALETTE[i % COLOR_PALETTE.length];
        theme.subthemes.forEach(sub => {
            subthemeColors[sub.name] = COLOR_PALETTE[subIdx % COLOR_PALETTE.length];
            subIdx++;
        });
    });
    return { themeColors, subthemeColors };
}

// Module-level cache, populated the first time any view loads themes.
let COLOR_MAPS = { themeColors: {}, subthemeColors: {} };

const themeColor    = (name) => COLOR_MAPS.themeColors[name]    || '#c5c6c7';
const subthemeColor = (name) => COLOR_MAPS.subthemeColors[name] || '#c5c6c7';

// User themes use a shifted palette (offset by 20) to stay visually distinct from FV colors.
const USER_COLOR_PALETTE = [
    ...COLOR_PALETTE.slice(20),
    ...COLOR_PALETTE.slice(0, 20),
];

let USER_COLOR_MAPS = { themeColors: {}, subthemeColors: {} };

function buildUserColorMaps(userThemes) {
    const themeColors = {};
    const subthemeColors = {};
    let subIdx = 0;
    userThemes.forEach((theme, i) => {
        themeColors[theme.name] = USER_COLOR_PALETTE[i % USER_COLOR_PALETTE.length];
        theme.subthemes.forEach(sub => {
            subthemeColors[sub.name] = USER_COLOR_PALETTE[subIdx % USER_COLOR_PALETTE.length];
            subIdx++;
        });
    });
    return { themeColors, subthemeColors };
}

const userThemeColor    = (name) => USER_COLOR_MAPS.themeColors[name]    || '#c5c6c7';
const userSubthemeColor = (name) => USER_COLOR_MAPS.subthemeColors[name] || '#c5c6c7';

function colorStyle(hex, bgAlpha = 0.12, borderAlpha = 0.35) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return {
        color: hex,
        background: `rgba(${r},${g},${b},${bgAlpha})`,
        borderColor: `rgba(${r},${g},${b},${borderAlpha})`,
    };
}

// --- Navigation ---

function Nav({ activeView, onNavigate }) {
    return (
        <nav className="nav">
            <button
                className={`nav-btn${activeView === 'watchlist' ? ' active' : ''}`}
                onClick={() => onNavigate('watchlist')}
            >
                Watchlist
            </button>
            <button
                className={`nav-btn${activeView === 'themes' ? ' active' : ''}`}
                onClick={() => onNavigate('themes')}
            >
                FV Themes
            </button>
            <button
                className={`nav-btn${activeView === 'myThemes' ? ' active' : ''}`}
                onClick={() => onNavigate('myThemes')}
            >
                My Themes
            </button>
            <button
                className={`nav-btn${activeView === 'treemap' ? ' active' : ''}`}
                onClick={() => onNavigate('treemap')}
            >
                Themes Map
            </button>
            <button
                className={`nav-btn${activeView === 'bulklist' ? ' active' : ''}`}
                onClick={() => onNavigate('bulklist')}
            >
                Bulklist
            </button>
            <button
                className={`nav-btn${activeView === 'cvr' ? ' active' : ''}`}
                onClick={() => onNavigate('cvr')}
            >
                CVR Detail
            </button>
            <button
                className={`nav-btn${activeView === 'customlist' ? ' active' : ''}`}
                onClick={() => onNavigate('customlist')}
            >
                Custom List
            </button>
            <button
                className={`nav-btn${activeView === 'news' ? ' active' : ''}`}
                onClick={() => onNavigate('news')}
            >
                News
            </button>
            <button
                className={`nav-btn${activeView === 'assessed' ? ' active' : ''}`}
                onClick={() => onNavigate('assessed')}
            >
                Assessed News
            </button>
        </nav>
    );
}

// --- Watchlist View ---

function buildTickerThemeMap(themes) {
    const map = {};
    themes.forEach(theme => {
        theme.subthemes.forEach(sub => {
            sub.tickers.forEach(ticker => {
                if (!map[ticker]) map[ticker] = { themes: new Set(), subthemes: [] };
                map[ticker].themes.add(theme.name);
                map[ticker].subthemes.push(sub.name);
            });
        });
    });
    return map;
}

function TickerTooltip({ text, x, y }) {
    return ReactDOM.createPortal(
        <div className="ticker-tooltip" style={{ left: x, top: y }}>
            {text}
        </div>,
        document.body
    );
}

// --- Ticker chart popup ---

// { ticker: { id, name, sector, price, daily_change } } — populated by App on startup
let TICKER_INFO_MAP = {};
// { ticker: { candles, volume, sma10, sma20, sma50 } } — cached after first fetch
const CHART_CACHE = {};
let _setChartPopup = null;
let _chartDebounceTimer = null;

function _registerChartSetter(fn) { _setChartPopup = fn; }

function showTickerChart(ticker, x, y) {
    clearTimeout(_chartDebounceTimer);
    _chartDebounceTimer = setTimeout(() => { _setChartPopup?.({ ticker, x, y }); }, 220);
}

function hideTickerChart() {
    clearTimeout(_chartDebounceTimer);
    _setChartPopup?.(null);
}


const TCP_W = 240;
const TCP_CHART_H = 160;

function TickerChartPopup({ ticker, x, y }) {
    const chartContainerRef = useRef(null);
    const [loading, setLoading] = useState(!CHART_CACHE[ticker]);

    const info = TICKER_INFO_MAP[ticker] || {};
    const pct = info.daily_change != null
        ? `${info.daily_change >= 0 ? '+' : ''}${info.daily_change.toFixed(2)}%`
        : null;
    const pctColor = info.daily_change > 0 ? '#26a69a' : info.daily_change < 0 ? '#ef5350' : '#94a3b8';

    // Clamp to viewport
    const left = x + TCP_W + 8 > window.innerWidth ? x - TCP_W - 8 : x + 8;
    const top  = Math.max(8, Math.min(y, window.innerHeight - TCP_CHART_H - 100));

    useEffect(() => {
        let chart = null;

        function init(data) {
            if (!chartContainerRef.current) return;
            chart = LightweightCharts.createChart(chartContainerRef.current, {
                width: TCP_W,
                height: TCP_CHART_H,
                layout: { background: { type: 'solid', color: '#0d1117' }, textColor: '#94a3b8' },
                grid: { vertLines: { color: '#1a2030' }, horzLines: { color: '#1a2030' } },
                rightPriceScale: { borderColor: '#1a2030', scaleMargins: { top: 0.05, bottom: 0.25 } },
                timeScale: { borderColor: '#1a2030', timeVisible: false },
                handleScroll: false,
                handleScale: false,
            });

            const candle = chart.addCandlestickSeries({
                upColor: '#26a69a', downColor: '#ef5350',
                borderVisible: false,
                wickUpColor: '#26a69a', wickDownColor: '#ef5350',
            });
            candle.setData(data.candles);

            const vol = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol' });
            vol.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
            vol.setData(data.volume);

            const s10 = chart.addLineSeries({ color: '#f97316', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
            const s20 = chart.addLineSeries({ color: '#66fcf1', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
            const s50 = chart.addLineSeries({ color: '#a78bfa', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
            s10.setData(data.sma10);
            s20.setData(data.sma20);
            s50.setData(data.sma50);

            chart.timeScale().fitContent();
        }

        async function load() {
            if (CHART_CACHE[ticker]) {
                setLoading(false);
                init(CHART_CACHE[ticker]);
                return;
            }
            const stockInfo = TICKER_INFO_MAP[ticker];
            if (!stockInfo?.id) { setLoading(false); return; }

            try {
                const raw = await fetch(`${API}/api/stocks/${stockInfo.id}/history?skip=0&limit=80`).then(r => r.json());
                const all = [...raw].reverse().filter(h => h.open != null && h.close != null);
                const visible = all.slice(-25);
                const visibleDates = new Set(visible.map(h => h.date));
                const candles = visible.map(h => ({ time: h.date, open: h.open, high: h.high, low: h.low, close: h.close }));
                const volume  = visible.map(h => ({ time: h.date, value: h.volume || 0, color: h.close >= h.open ? '#26a69a55' : '#ef535055' }));
                function calcSMA(arr, period) {
                    return arr.map((h, i) => {
                        if (i < period - 1) return null;
                        const avg = arr.slice(i - period + 1, i + 1).reduce((s, x) => s + x.close, 0) / period;
                        return visibleDates.has(h.date) ? { time: h.date, value: avg } : null;
                    }).filter(Boolean);
                }
                const data = { candles, volume, sma10: calcSMA(all, 10), sma20: calcSMA(all, 20), sma50: calcSMA(all, 50) };
                CHART_CACHE[ticker] = data;
                setLoading(false);
                init(data);
            } catch (_) {
                setLoading(false);
            }
        }

        load();
        return () => { if (chart) chart.remove(); };
    }, [ticker]);

    return ReactDOM.createPortal(
        <div className="tcp-popup" style={{ left, top }}>
            <div className="tcp-header">
                <span className="tcp-ticker">{ticker}</span>
                {info.price != null && <span className="tcp-price">${info.price.toFixed(2)}</span>}
                {pct && <span className="tcp-pct" style={{ color: pctColor }}>{pct}</span>}
            </div>
            <div className="tcp-chart-area">
                {loading && <div className="tcp-loading">Loading…</div>}
                <div ref={chartContainerRef} />
            </div>
            {(info.name || info.sector) && (
                <div className="tcp-footer">
                    {info.name   && <div className="tcp-name">{info.name}</div>}
                    {info.sector && <div className="tcp-sector">{info.sector}</div>}
                </div>
            )}
        </div>,
        document.body
    );
}

function buildUserTickerMap(userThemes) {
    const map = {};
    userThemes.forEach(theme => {
        // Theme-level tickers (no subtheme)
        theme.tickers.forEach(t => {
            if (!map[t.ticker]) map[t.ticker] = { themes: new Set(), subthemes: [] };
            map[t.ticker].themes.add(theme.name);
        });
        // Subtheme tickers
        theme.subthemes.forEach(sub => {
            sub.tickers.forEach(t => {
                if (!map[t.ticker]) map[t.ticker] = { themes: new Set(), subthemes: [] };
                map[t.ticker].themes.add(theme.name);
                map[t.ticker].subthemes.push(sub.name);
            });
        });
    });
    return map;
}

const ALL_WATCHLIST_COLUMNS = [
    // Core
    { key: 'ticker',          label: 'Ticker',       filterType: 'text',    placeholder: 'Type...',  group: 'core',           defaultVisible: true  },
    { key: 'name',            label: 'Name',         filterType: 'text',    placeholder: 'Type...',  group: 'core',           defaultVisible: false },
    // Price & Movement
    { key: 'price',           label: 'Price',        filterType: 'number',                           group: 'price',          defaultVisible: true  },
    { key: 'daily_change',    label: 'Daily Chg',    filterType: 'number',                           group: 'price',          defaultVisible: true  },
    { key: 'move',            label: 'Move',         filterType: 'number',                           group: 'price',          defaultVisible: false },
    // Classification
    { key: 'industry_sector', label: 'Sector',       filterType: 'text',    placeholder: 'Type...',  group: 'classification', defaultVisible: true  },
    { key: 'industry',        label: 'Industry',     filterType: 'text',    placeholder: 'Type...',  group: 'classification', defaultVisible: true  },
    // Volatility
    { key: 'atr_multiples',   label: 'ATR Mult',     filterType: 'number',                           group: 'volatility',     defaultVisible: true  },
    { key: 'atr_14',          label: 'ATR 14',       filterType: 'number',                           group: 'volatility',     defaultVisible: false },
    { key: 'adr_20',          label: 'ADR 20',       filterType: 'number',                           group: 'volatility',     defaultVisible: true  },
    // Moving Averages
    { key: 'sma_10',          label: 'SMA 10',       filterType: 'number',                           group: 'ma',             defaultVisible: false },
    { key: 'sma_20',          label: 'SMA 20',       filterType: 'number',                           group: 'ma',             defaultVisible: false },
    { key: 'sma_50',          label: 'SMA 50',       filterType: 'number',                           group: 'ma',             defaultVisible: false },
    { key: 'ema8',            label: 'EMA 8',        filterType: 'number',                           group: 'ma',             defaultVisible: false },
    { key: 'rate_ema8',       label: 'Rate EMA8',    filterType: 'number',                           group: 'ma',             defaultVisible: false },
    // Volume
    { key: 'sma10v',          label: 'SMA 10V',      filterType: 'number',                           group: 'volume',         defaultVisible: false },
    { key: 'sma20v',          label: 'SMA 20V',      filterType: 'number',                           group: 'volume',         defaultVisible: false },
    { key: 'sma50v',          label: 'SMA 50V',      filterType: 'number',                           group: 'volume',         defaultVisible: false },
    { key: 'vol_ratio',       label: 'Vol Ratio',    filterType: 'number',                           group: 'volume',         defaultVisible: false },
    // Themes
    { key: 'fvThemes',        label: 'FV Themes',    filterType: 'text',    placeholder: 'Theme...',  group: 'themes',         defaultVisible: true  },
    { key: 'fvSubthemes',     label: 'FV Subthemes', filterType: 'text',    placeholder: 'Theme...',  group: 'themes',         defaultVisible: true  },
    { key: 'myThemes',        label: 'My Themes',    filterType: 'text',    placeholder: 'Theme...',  group: 'themes',         defaultVisible: false },
    { key: 'mySubthemes',     label: 'My Subthemes', filterType: 'text',    placeholder: 'Theme...',  group: 'themes',         defaultVisible: false },
    // Revenue QoY (toggled as unit)
    { key: 'rev_growth_q1',   label: 'Q1',           filterType: 'number',                           group: 'revenue',        defaultVisible: true,  groupRev: true, filterPct: true },
    { key: 'rev_growth_q2',   label: 'Q2',           filterType: 'number',                           group: 'revenue',        defaultVisible: true,  groupRev: true, filterPct: true },
    { key: 'rev_growth_q3',   label: 'Q3',           filterType: 'number',                           group: 'revenue',        defaultVisible: true,  groupRev: true, filterPct: true },
    { key: 'rev_growth_q4',   label: 'Q4',           filterType: 'number',                           group: 'revenue',        defaultVisible: true,  groupRev: true, filterPct: true },
    // EPS QoY (filter-only — rendered stacked inside revenue cells)
    { key: 'eps_growth_q1',   label: 'Q1',           filterType: 'number',                           group: 'revenue',        defaultVisible: false, groupEps: true, filterPct: true },
    { key: 'eps_growth_q2',   label: 'Q2',           filterType: 'number',                           group: 'revenue',        defaultVisible: false, groupEps: true, filterPct: true },
    { key: 'eps_growth_q3',   label: 'Q3',           filterType: 'number',                           group: 'revenue',        defaultVisible: false, groupEps: true, filterPct: true },
    { key: 'eps_growth_q4',   label: 'Q4',           filterType: 'number',                           group: 'revenue',        defaultVisible: false, groupEps: true, filterPct: true },
    // CVR Signals
    { key: 'c1',              label: 'C1',           filterType: 'boolean',                          group: 'cvr',            defaultVisible: false },
    { key: 'c2',              label: 'C2',           filterType: 'boolean',                          group: 'cvr',            defaultVisible: false },
    { key: 'c3',              label: 'C3',           filterType: 'boolean',                          group: 'cvr',            defaultVisible: false },
    { key: 'c4',              label: 'C4',           filterType: 'boolean',                          group: 'cvr',            defaultVisible: false },
    { key: 'v1',              label: 'V1',           filterType: 'boolean',                          group: 'cvr',            defaultVisible: false },
    { key: 'v2',              label: 'V2',           filterType: 'boolean',                          group: 'cvr',            defaultVisible: false },
    { key: 'r1',              label: 'R1',           filterType: 'boolean',                          group: 'cvr',            defaultVisible: false },
];

const COLUMN_GROUPS = [
    { key: 'core',           label: 'Core' },
    { key: 'price',          label: 'Price & Movement' },
    { key: 'classification', label: 'Classification' },
    { key: 'volatility',     label: 'Volatility' },
    { key: 'ma',             label: 'Moving Averages' },
    { key: 'volume',         label: 'Volume' },
    { key: 'themes',         label: 'Themes' },
    { key: 'revenue',        label: 'Revenue QoY' },
    { key: 'cvr',            label: 'CVR Signals' },
];

function getWatchlistValue(stock, key) {
    switch (key) {
        case 'fvThemes':
            return stock.fvThemes.join(', ');
        case 'fvSubthemes':
            return stock.fvSubthemes.join(', ');
        case 'myThemes':
            return stock.myThemes.join(', ');
        case 'mySubthemes':
            return stock.mySubthemes.join(', ');
        case 'rev_growth_q1': return stock.rev_growth_q1;
        case 'rev_growth_q2': return stock.rev_growth_q2;
        case 'rev_growth_q3': return stock.rev_growth_q3;
        case 'rev_growth_q4': return stock.rev_growth_q4;
        case 'eps_growth_q1': return stock.eps_growth_q1;
        case 'eps_growth_q2': return stock.eps_growth_q2;
        case 'eps_growth_q3': return stock.eps_growth_q3;
        case 'eps_growth_q4': return stock.eps_growth_q4;
        default:
            return stock[key];
    }
}

function compareWatchlistValues(a, b, key, direction) {
    const multiplier = direction === 'asc' ? 1 : -1;
    const aValue = getWatchlistValue(a, key);
    const bValue = getWatchlistValue(b, key);

    if (typeof aValue === 'number' || typeof bValue === 'number') {
        const aNum = aValue == null ? Number.NEGATIVE_INFINITY : aValue;
        const bNum = bValue == null ? Number.NEGATIVE_INFINITY : bValue;
        return (aNum - bNum) * multiplier;
    }

    const aText = (aValue || '').toString().toLowerCase();
    const bText = (bValue || '').toString().toLowerCase();
    return aText.localeCompare(bText) * multiplier;
}

function createInitialFilters() {
    return Object.fromEntries(
        ALL_WATCHLIST_COLUMNS.map(column => [
            column.key,
            column.filterType === 'number' ? { min: '', max: '' } :
            column.filterType === 'boolean' ? 'all' : ''
        ])
    );
}

function matchesWatchlistFilter(stock, column, filterValue) {
    if (filterValue === undefined || filterValue === null) return true;
    const value = getWatchlistValue(stock, column.key);

    if (column.filterType === 'number') {
        const numericValue = typeof value === 'number' ? value : Number(value);
        if (Number.isNaN(numericValue)) return true;
        const scale = column.filterPct ? 0.01 : 1;
        const minValue = filterValue.min.trim();
        const maxValue = filterValue.max.trim();
        if (minValue) { const min = Number(minValue) * scale; if (Number.isNaN(min) || numericValue < min) return false; }
        if (maxValue) { const max = Number(maxValue) * scale; if (Number.isNaN(max) || numericValue > max) return false; }
        return true;
    }

    if (column.filterType === 'boolean') {
        if (filterValue === 'all') return true;
        if (filterValue === 'yes') return value === true;
        if (filterValue === 'no')  return value !== true;
        return true;
    }

    const text = filterValue.trim().toLowerCase();
    if (!text) return true;
    return (value || '').toString().toLowerCase().includes(text);
}

function createInitialVisibility() {
    return Object.fromEntries(ALL_WATCHLIST_COLUMNS.map(c => [c.key, c.defaultVisible]));
}

const CUSTOM_LIST_VISIBILITY = {
    ticker: true, name: false,
    price: true, daily_change: true, move: false,
    industry_sector: true, industry: true,
    atr_multiples: true, atr_14: false, adr_20: true,
    sma_10: false, sma_20: false, sma_50: false, ema8: false, rate_ema8: false,
    sma10v: false, sma20v: false, sma50v: false, vol_ratio: false,
    fvThemes: true, fvSubthemes: true, myThemes: false, mySubthemes: false,
    rev_growth_q1: true, rev_growth_q2: true, rev_growth_q3: true, rev_growth_q4: true,
    eps_growth_q1: false, eps_growth_q2: false, eps_growth_q3: false, eps_growth_q4: false,
    c1: false, c2: false, c3: false, c4: false, v1: false, v2: false, r1: false,
};

function renderWatchlistCell(stock, col, visibleColumns, setTooltip) {
    const chgClass = stock.daily_change > 0 ? 'positive' : stock.daily_change < 0 ? 'negative' : '';
    switch (col.key) {
        case 'ticker':
            return (
                <td key={col.key} className="ticker-cell">
                    <div className="ticker-cell-wrapper">
                        {stock.description
                            ? <span className="info-icon" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); setTooltip({ text: stock.description, x: r.left, y: r.bottom + 8 }); }} onMouseLeave={() => setTooltip(null)} onClick={() => navigator.clipboard.writeText(stock.description)}>i</span>
                            : <span className="info-icon-placeholder"></span>}
                        <span className="ticker-label" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(stock.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{stock.ticker}</span>
                    </div>
                </td>
            );
        case 'name':           return <td key={col.key} className="watchlist-cell--name">{stock.name || '—'}</td>;
        case 'price':          return <td key={col.key}>${formatNum(stock.price)}</td>;
        case 'daily_change':   return <td key={col.key} className={chgClass}>{formatPct(stock.daily_change)}</td>;
        case 'move':           return <td key={col.key} className={stock.move > 0 ? 'positive' : stock.move < 0 ? 'negative' : ''}>{stock.move != null ? (stock.move >= 0 ? '+' : '') + stock.move.toFixed(4) : '—'}</td>;
        case 'industry_sector': return <td key={col.key} className="watchlist-cell--compact">{stock.industry_sector || 'N/A'}</td>;
        case 'industry':       return <td key={col.key} className="watchlist-cell--compact">{stock.industry || 'N/A'}</td>;
        case 'atr_multiples':  return <td key={col.key}>{formatNum(stock.atr_multiples)}</td>;
        case 'atr_14':         return <td key={col.key}>{formatNum(stock.atr_14)}</td>;
        case 'adr_20':         return <td key={col.key}>{formatPct(stock.adr_20)}</td>;
        case 'sma_10':         return <td key={col.key}>{formatNum(stock.sma_10)}</td>;
        case 'sma_20':         return <td key={col.key}>{formatNum(stock.sma_20)}</td>;
        case 'sma_50':         return <td key={col.key}>{formatNum(stock.sma_50)}</td>;
        case 'ema8':           return <td key={col.key}>{formatNum(stock.ema8)}</td>;
        case 'rate_ema8':      return <td key={col.key}>{stock.rate_ema8 != null ? stock.rate_ema8.toFixed(2) : '—'}</td>;
        case 'sma10v':         return <td key={col.key}>{stock.sma10v != null ? Math.round(stock.sma10v / 1000) + 'K' : '—'}</td>;
        case 'sma20v':         return <td key={col.key}>{stock.sma20v != null ? Math.round(stock.sma20v / 1000) + 'K' : '—'}</td>;
        case 'sma50v':         return <td key={col.key}>{stock.sma50v != null ? Math.round(stock.sma50v / 1000) + 'K' : '—'}</td>;
        case 'vol_ratio':      return <td key={col.key}>{stock.vol_ratio != null ? stock.vol_ratio.toFixed(1) : '—'}</td>;
        case 'fvThemes':
            return (
                <td key={col.key} className="tags-cell tags-cell--fv-themes">
                    <div className="tag-list tag-list--stacked-compact">
                        {stock.fvThemes.length > 0 ? stock.fvThemes.map(t => <span key={t} className="tag tag--compact" style={colorStyle(themeColor(t))}>{t}</span>) : <span className="tag-empty">—</span>}
                    </div>
                </td>
            );
        case 'fvSubthemes':
            return (
                <td key={col.key} className="tags-cell tags-cell--fv-themes">
                    <div className="tag-list tag-list--stacked-compact">
                        {stock.fvSubthemes.length > 0 ? stock.fvSubthemes.map((s, i) => <span key={i} className="tag tag--compact" style={colorStyle(subthemeColor(s))}>{s}</span>) : <span className="tag-empty">—</span>}
                    </div>
                </td>
            );
        case 'myThemes':
            return (
                <td key={col.key} className="tags-cell">
                    <div className="tag-list">
                        {stock.myThemes.length > 0 ? stock.myThemes.map(t => <span key={t} className="tag" style={colorStyle(userThemeColor(t))}>{t}</span>) : <span className="tag-empty">—</span>}
                    </div>
                </td>
            );
        case 'mySubthemes':
            return (
                <td key={col.key} className="tags-cell">
                    <div className="tag-list">
                        {stock.mySubthemes.length > 0 ? stock.mySubthemes.map((s, i) => <span key={i} className="tag" style={colorStyle(userSubthemeColor(s))}>{s}</span>) : <span className="tag-empty">—</span>}
                    </div>
                </td>
            );
        case 'rev_growth_q1':
        case 'rev_growth_q2':
        case 'rev_growth_q3':
        case 'rev_growth_q4': {
            const visRevKeys = visibleColumns.filter(c => c.groupRev).map(c => c.key);
            const posInVis = visRevKeys.indexOf(col.key);
            const isFirst = posInVis === 0;
            const isLast  = posInVis === visRevKeys.length - 1;
            const isOnly  = visRevKeys.length === 1;
            const cls = isOnly ? 'rev-group-first rev-group-last' : isFirst ? 'rev-group-first' : isLast ? 'rev-group-last' : 'rev-group-mid';
            const value = stock[col.key];
            const epsKey = col.key.replace('rev_growth', 'eps_growth');
            const epsValue = stock[epsKey];
            return (
                <td key={col.key} className={`rev-group-cell ${cls}`}>
                    <span className={`revenue-growth-pill${value > 0 ? ' positive' : value < 0 ? ' negative' : ''}`}>
                        {formatRatioPct(value)}
                    </span>
                    <span className={`revenue-growth-pill${epsValue > 0 ? ' positive' : epsValue < 0 ? ' negative' : ''}`} style={{ marginTop: '3px' }}>
                        {formatRatioPct(epsValue)}
                    </span>
                </td>
            );
        }
        case 'c1': case 'c2': case 'c3': case 'c4':
        case 'v1': case 'v2': case 'r1': {
            const val = stock[col.key];
            return <td key={col.key} className={val === true ? 'positive' : ''}>{val === true ? '✓' : val === false ? '—' : '·'}</td>;
        }
        default:
            return <td key={col.key}>{stock[col.key] != null ? stock[col.key] : '—'}</td>;
    }
}

function WatchlistView() {
    const [allStocks, setAllStocks]         = useState([]);
    const [tickerMap, setTickerMap]         = useState({});
    const [userTickerMap, setUserTickerMap] = useState({});
    const [loading, setLoading]             = useState(true);
    const [error, setError]                 = useState(null);
    const [tooltip, setTooltip]             = useState(null);
    const [sortConfig, setSortConfig]       = useState({ key: 'ticker', direction: 'asc' });
    const [filters, setFilters]             = useState(createInitialFilters);
    const [showCount, setShowCount]         = useState(50);
    const [page, setPage]                   = useState(0);
    const [globalFilter, setGlobalFilter]   = useState('');
    const [copied, setCopied]               = useState(false);
    const [colVis, setColVis]               = useState(createInitialVisibility);
    const [showPicker, setShowPicker]       = useState(false);
    const [freshnessFilter, setFreshnessFilter] = useState(false);
    const [freshMap, setFreshMap]           = useState({});

    useEffect(() => {
        setLoading(true);
        Promise.all([
            fetch(`${API}/api/stocks?skip=0&limit=10000`).then(r => { if (!r.ok) throw new Error('Failed to load stocks'); return r.json(); }),
            fetch(`${API}/api/themes`).then(r => { if (!r.ok) throw new Error('Failed to load themes'); return r.json(); }),
            fetch(`${API}/api/user-themes`).then(r => { if (!r.ok) throw new Error('Failed to load user themes'); return r.json(); }),
            fetch(`${API}/api/cvr`).then(r => r.ok ? r.json() : []).catch(() => []),
        ])
            .then(([stocks, themes, userThemes, cvrRows]) => {
                COLOR_MAPS = buildColorMaps(themes);
                USER_COLOR_MAPS = buildUserColorMaps(userThemes);
                setAllStocks(stocks);
                setTickerMap(buildTickerThemeMap(themes));
                setUserTickerMap(buildUserTickerMap(userThemes));
                const fm = {};
                cvrRows.forEach(r => { if (r.fresh != null) fm[r.ticker] = r.fresh; });
                setFreshMap(fm);
                setLoading(false);
            })
            .catch(err => { setError(err.message); setLoading(false); });
    }, []);

    if (loading) return <div className="loading">Initializing Watchlist Connections...</div>;
    if (error)   return <div className="error">System Error: {error}</div>;
    if (allStocks.length === 0) return <div className="loading">No stocks in database. Run the Seed Database job in the Manager tab first.</div>;

    const rows = allStocks.map(stock => {
        const info     = tickerMap[stock.ticker];
        const userInfo = userTickerMap[stock.ticker];
        return {
            ...stock,
            fvThemes:    info     ? [...info.themes]     : [],
            fvSubthemes: info     ? info.subthemes       : [],
            myThemes:    userInfo ? [...userInfo.themes] : [],
            mySubthemes: userInfo ? userInfo.subthemes   : [],
        };
    });

    const visibleColumns = ALL_WATCHLIST_COLUMNS.filter(c => colVis[c.key] && !c.groupEps);

    const baseFiltered = rows
        .filter(stock => {
            if (globalFilter && !stock.ticker.toLowerCase().includes(globalFilter.toLowerCase())) return false;
            return ALL_WATCHLIST_COLUMNS.every(col =>
                col.key === 'ticker' ? true : matchesWatchlistFilter(stock, col, filters[col.key])
            );
        })
        .sort((a, b) => compareWatchlistValues(a, b, sortConfig.key, sortConfig.direction));

    const filteredSorted = (() => {
        if (!freshnessFilter) return baseFiltered;
        const withFresh = baseFiltered.filter(r => freshMap[r.ticker] != null);
        const cutoff = Math.max(1, Math.ceil(baseFiltered.length * 0.01));
        const topTickers = new Set(
            [...withFresh].sort((a, b) => (freshMap[b.ticker] ?? 0) - (freshMap[a.ticker] ?? 0))
                          .slice(0, cutoff)
                          .map(r => r.ticker)
        );
        return baseFiltered.filter(r => topTickers.has(r.ticker));
    })();

    const totalPages  = Math.max(1, Math.ceil(filteredSorted.length / showCount));
    const safePage    = Math.min(page, totalPages - 1);
    const visibleRows = filteredSorted.slice(safePage * showCount, (safePage + 1) * showCount);

    function toggleSort(key) {
        setSortConfig(cur =>
            cur.key === key
                ? { key, direction: cur.direction === 'asc' ? 'desc' : 'asc' }
                : { key, direction: 'asc' }
        );
        setPage(0);
    }

    function sortArrow(key) {
        if (sortConfig.key !== key) return '';
        return sortConfig.direction === 'asc' ? ' ▲' : ' ▼';
    }

    function updateTextFilter(key, value) {
        setFilters(cur => ({ ...cur, [key]: value }));
        setPage(0);
    }

    function updateNumberFilter(key, bound, value) {
        setFilters(cur => ({ ...cur, [key]: { ...cur[key], [bound]: value } }));
        setPage(0);
    }

    function updateGlobalFilter(value) {
        setGlobalFilter(value);
        setPage(0);
    }

    function copyTickers() {
        const tickers = filteredSorted.map(r => r.ticker).join(',');
        navigator.clipboard.writeText(tickers).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
    }

    function renderCell(stock, col) {
        return renderWatchlistCell(stock, col, visibleColumns, setTooltip);
    }

    function renderHeader(col) {
        if (col.groupRev) {
            const visRevCols = visibleColumns.filter(c => c.groupRev);
            const posInVis = visRevCols.indexOf(col);
            const isFirst = posInVis === 0;
            const isLast  = posInVis === visRevCols.length - 1;
            const isOnly  = visRevCols.length === 1;
            const cls = isOnly ? 'rev-group-first rev-group-last' : isFirst ? 'rev-group-first' : isLast ? 'rev-group-last' : 'rev-group-mid';
            const epsKey = col.key.replace('rev_growth', 'eps_growth');
            return (
                <th key={col.key} className={`watchlist-header-cell watchlist-header-cell--rev ${cls}`}>
                    <div className="watchlist-header-stack">
                        {isFirst ? <div className="rev-group-label">Rev QoY</div> : <div style={{ height: '14px' }} />}
                        <div className="column-filter-range">
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[col.key].min} onChange={e => updateNumberFilter(col.key, 'min', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Min" />
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[col.key].max} onChange={e => updateNumberFilter(col.key, 'max', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Max" />
                        </div>
                        <button type="button" className={`sort-header-btn${sortConfig.key === col.key ? ' active' : ''}`} onClick={() => toggleSort(col.key)}>
                            {col.label}{sortArrow(col.key)}
                        </button>
                        {isFirst ? <div className="rev-group-label" style={{ marginTop: '4px' }}>EPS QoY</div> : <div style={{ height: '18px' }} />}
                        <div className="column-filter-range">
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[epsKey].min} onChange={e => updateNumberFilter(epsKey, 'min', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Min" />
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[epsKey].max} onChange={e => updateNumberFilter(epsKey, 'max', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Max" />
                        </div>
                        <button type="button" className={`sort-header-btn${sortConfig.key === epsKey ? ' active' : ''}`} onClick={() => toggleSort(epsKey)}>
                            {col.label}{sortArrow(epsKey)}
                        </button>
                    </div>
                </th>
            );
        }
        return (
            <th key={col.key} className={`watchlist-header-cell${col.key === 'industry_sector' || col.key === 'industry' ? ' watchlist-header-cell--compact' : ''}`}>
                <div className="watchlist-header-stack">
                    {col.key === 'ticker' ? (
                        <input className="column-filter-input" type="text" value={globalFilter} onChange={e => updateGlobalFilter(e.target.value)} onClick={e => e.stopPropagation()} placeholder="Filter..." />
                    ) : col.filterType === 'number' ? (
                        <div className="column-filter-range">
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[col.key].min} onChange={e => updateNumberFilter(col.key, 'min', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Min" />
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[col.key].max} onChange={e => updateNumberFilter(col.key, 'max', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Max" />
                        </div>
                    ) : col.filterType === 'boolean' ? (
                        <select className="column-filter-input column-filter-input--bool" value={filters[col.key]} onChange={e => { setFilters(cur => ({ ...cur, [col.key]: e.target.value })); setPage(0); }} onClick={e => e.stopPropagation()}>
                            <option value="all">All</option>
                            <option value="yes">Yes</option>
                            <option value="no">No</option>
                        </select>
                    ) : (
                        <input className="column-filter-input" type="text" value={filters[col.key]} onChange={e => updateTextFilter(col.key, e.target.value)} onClick={e => e.stopPropagation()} placeholder={col.placeholder} />
                    )}
                    <button type="button" className={`sort-header-btn${sortConfig.key === col.key ? ' active' : ''}`} onClick={() => toggleSort(col.key)}>
                        {col.label}{sortArrow(col.key)}
                    </button>
                </div>
            </th>
        );
    }

    return (
        <div className="glass-panel">
            {tooltip && <TickerTooltip text={tooltip.text} x={tooltip.x} y={tooltip.y} />}
            <div className="cvr-header">
                <div className="cvr-header-left">
                    <div className="cvr-title">Watchlist</div>
                </div>
                <button className="cvr-copy-btn" onClick={copyTickers}>
                    {copied ? '✓ Copied!' : '📋 Copy Tickers'}
                </button>
            </div>
            <div className="cvr-toolbar">
                <div className="cvr-show">
                    Show&nbsp;
                    <select className="cvr-show-select" value={showCount} onChange={e => { setShowCount(Number(e.target.value)); setPage(0); }}>
                        {[25, 50, 100, 200].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                </div>
                <button
                    className={`freshness-filter-btn${freshnessFilter ? ' active' : ''}`}
                    onClick={() => { setFreshnessFilter(v => !v); setPage(0); }}
                    title="Show top 20% by Freshness score"
                >
                    Freshness
                </button>
                <span className="cvr-count">{filteredSorted.length} tickers</span>
                <div className="cvr-pagination">
                    <button className="page-nav-btn" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={safePage === 0}>&#8249;</button>
                    <span className="page-indicator">{safePage + 1} / {totalPages}</span>
                    <button className="page-nav-btn" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={safePage >= totalPages - 1}>&#8250;</button>
                </div>
                <div className="cvr-global-filter">
                    <span className="cvr-global-label">Ticker:</span>
                    <input className="column-filter-input cvr-global-input" type="text" value={globalFilter} onChange={e => updateGlobalFilter(e.target.value)} placeholder="Search..." />
                </div>
                <div style={{ position: 'relative' }}>
                    <button className="col-picker-btn" onClick={() => setShowPicker(p => !p)}>⚙ Columns</button>
                    {showPicker && (
                        <div className="col-picker-panel">
                            {COLUMN_GROUPS.map(group => {
                                const groupCols = ALL_WATCHLIST_COLUMNS.filter(c => c.group === group.key);
                                const isRevGroup = group.key === 'revenue';
                                // Revenue + EPS toggle as a unit
                                if (isRevGroup) {
                                    const revCols = groupCols.filter(c => c.groupRev);
                                    const allRevOn = revCols.every(c => colVis[c.key]);
                                    return (
                                        <div key={group.key} className="col-picker-group">
                                            <div className="col-picker-group-label">{group.label}</div>
                                            <label className="col-picker-row">
                                                <input type="checkbox" checked={allRevOn} onChange={e => setColVis(v => Object.fromEntries(revCols.map(c => [c.key, e.target.checked]).concat(Object.entries(v).filter(([k]) => !revCols.find(c => c.key === k)))))} />
                                                <span>Rev + EPS QoY (Q1–Q4)</span>
                                            </label>
                                        </div>
                                    );
                                }
                                return (
                                    <div key={group.key} className="col-picker-group">
                                        <div className="col-picker-group-label">{group.label}</div>
                                        {groupCols.map(col => (
                                            <label key={col.key} className="col-picker-row">
                                                <input
                                                    type="checkbox"
                                                    checked={!!colVis[col.key]}
                                                    disabled={col.key === 'ticker'}
                                                    onChange={e => setColVis(v => ({ ...v, [col.key]: e.target.checked }))}
                                                />
                                                <span>{col.label}</span>
                                            </label>
                                        ))}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
            <div className="table-wrapper">
                <table>
                    <thead>
                        <tr>
                            {visibleColumns.map(col => renderHeader(col))}
                            <th className="padding-cell"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {visibleRows.map(stock => (
                            <tr key={stock.id}>
                                {visibleColumns.map(col => renderCell(stock, col))}
                                <td className="padding-cell"></td>
                            </tr>
                        ))}
                        {visibleRows.length === 0 && (
                            <tr>
                                <td colSpan={visibleColumns.length + 1} className="watchlist-empty">No stocks match the current filter.</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// --- FV Themes View ---

function TickerBadge({ membership }) {
    const [show, setShow] = React.useState(false);
    if (!membership || membership.length === 0) return null;
    return (
        <span
            className="ticker-membership-wrapper"
            onMouseEnter={() => setShow(true)}
            onMouseLeave={() => setShow(false)}
        >
            <span className="ticker-membership-badge">{membership.length}</span>
            {show && (
                <div className="ticker-membership-tooltip">
                    {membership.map((m, i) => (
                        <div key={i} className="ticker-membership-item">
                            <span className="ticker-membership-theme">{m.theme}</span>
                            <span className="ticker-membership-sub"> › {m.subtheme}</span>
                        </div>
                    ))}
                </div>
            )}
        </span>
    );
}

function ThemeCard({ theme, rank, allTickers = [], avgMove, sortBy, tickerMoveMap, onThemeSelect, tickerMembership = {} }) {
    const positive = theme.avg_change >= 0;
    const movePos  = avgMove != null ? avgMove >= 0 : positive;
    const [copied, setCopied] = React.useState(false);

    function copyTickers() {
        navigator.clipboard.writeText(allTickers.join(' ')).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    }

    // Sort gainers/losers by move when in move mode
    const gainers = sortBy === 'move'
        ? theme.gainers.slice().sort((a, b) => (tickerMoveMap[b.ticker] ?? 0) - (tickerMoveMap[a.ticker] ?? 0))
        : theme.gainers;
    const losers = sortBy === 'move'
        ? theme.losers.slice().sort((a, b) => (tickerMoveMap[a.ticker] ?? 0) - (tickerMoveMap[b.ticker] ?? 0))
        : theme.losers;

    function moverValue(ticker, change, isGainer) {
        if (sortBy === 'move') {
            const mv = tickerMoveMap[ticker];
            if (mv != null) {
                const sign = mv >= 0 ? '+' : '';
                return <span className={`mover-pct ${mv >= 0 ? 'pos' : 'neg'}`}>{sign}{mv.toFixed(4)}</span>;
            }
        }
        const sign = isGainer ? '+' : '';
        return <span className={`mover-pct ${isGainer ? 'pos' : 'neg'}`}>{sign}{change.toFixed(2)}%</span>;
    }

    return (
        <div className="perf-card">
            <div className="perf-card-header">
                {rank != null && <span className="perf-card-rank">#{rank}</span>}
                <span className="perf-card-title perf-card-title--clickable" onClick={() => onThemeSelect && onThemeSelect(theme.name)}>{theme.name}</span>
                <span className="perf-card-count">{theme.stock_count} stocks</span>
                {allTickers.length > 0 && (
                    <button className={`perf-card-copy-btn${copied ? ' copied' : ''}`} onClick={copyTickers} title="Copy tickers">
                        {copied ? '✓' : '⎘'}
                    </button>
                )}
            </div>

            <div className="perf-card-metrics">
                <div className={`perf-card-avg ${positive ? 'pos' : 'neg'}`}>
                    <span className="perf-card-metric-label">% Day</span>
                    {positive ? '▲' : '▼'} {positive ? '+' : ''}{theme.avg_change.toFixed(2)}%
                </div>
                {avgMove != null && (
                    <div className={`perf-card-avg perf-card-avg--move ${movePos ? 'pos' : 'neg'}`}>
                        <span className="perf-card-metric-label">Move</span>
                        {movePos ? '+' : ''}{avgMove.toFixed(4)}
                        {sortBy === 'move' && <span className="perf-card-sort-indicator">▲</span>}
                    </div>
                )}
            </div>

            <div className="movers-area">
                <div>
                    <div className="mover-col-header pos">▲ GAINERS{sortBy === 'move' ? ' (move)' : ''}</div>
                    {gainers.length > 0
                        ? gainers.map(g => (
                            <div key={g.ticker} className="mover-row">
                                <span className="mover-ticker" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(g.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{g.ticker}</span>
                                <TickerBadge membership={tickerMembership[g.ticker]} />
                                {moverValue(g.ticker, g.change, true)}
                            </div>
                        ))
                        : <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>—</div>
                    }
                </div>
                <div>
                    <div className="mover-col-header neg">▼ LOSERS{sortBy === 'move' ? ' (move)' : ''}</div>
                    {losers.length > 0
                        ? losers.map(l => (
                            <div key={l.ticker} className="mover-row">
                                <span className="mover-ticker" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(l.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{l.ticker}</span>
                                <TickerBadge membership={tickerMembership[l.ticker]} />
                                {moverValue(l.ticker, l.change, false)}
                            </div>
                        ))
                        : <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>—</div>
                    }
                </div>
            </div>
        </div>
    );
}

function RankSparkline({ data, color }) {
    if (!data || data.length < 2) return null;
    const W = 72, H = 26;
    const ranks = data.map(d => d.rank);
    const minR = Math.min(...ranks);
    const maxR = Math.max(...ranks);
    const range = maxR - minR || 1;
    const pts = data.map((d, i) => {
        const x = (i / (data.length - 1)) * (W - 4) + 2;
        // rank 1 = top (y=2), higher rank = lower (y=H-2)
        const y = ((d.rank - minR) / range) * (H - 6) + 3;
        return [x, y];
    });
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const first = data[0].rank, last = data[data.length - 1].rank;
    const stroke = last < first ? '#4caf7a' : last > first ? '#e05252' : (color || '#888');
    const [cx, cy] = pts[pts.length - 1];
    return (
        <svg width={W} height={H} className="rank-sparkline" title={`Rank ${last} (was ${first})`}>
            <path d={d} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" opacity="0.85" />
            <circle cx={cx.toFixed(1)} cy={cy.toFixed(1)} r="2.2" fill={stroke} />
        </svg>
    );
}

function ThemeRankChart({ data, onThemeSelect }) {
    const [hovered, setHovered] = React.useState(null);
    const [tooltip, setTooltip] = React.useState(null); // {x, y, name, rank, date}

    if (!data || Object.keys(data).length === 0) {
        return (
            <div className="theme-rank-chart-empty">
                No rank history yet — run <strong>Backfill Theme Rank History</strong> from Jobs.
            </div>
        );
    }

    const themes = Object.keys(data);
    const allDates = [...new Set(themes.flatMap(t => data[t].map(d => d.date)))].sort();
    const dates = allDates.slice(-20);
    if (dates.length < 2) return null;

    const maxRank = themes.length;
    const W = 1000, H = 260;
    const PAD = { top: 14, right: 130, bottom: 28, left: 36 };
    const cW = W - PAD.left - PAD.right;
    const cH = H - PAD.top - PAD.bottom;

    const xOf = d => PAD.left + (dates.indexOf(d) / (dates.length - 1)) * cW;
    const yOf = r => PAD.top + ((r - 1) / (maxRank - 1)) * cH;

    // Y grid ticks: every ~5 ranks
    const step = maxRank <= 15 ? 1 : maxRank <= 30 ? 5 : 10;
    const yTicks = [];
    for (let r = 1; r <= maxRank; r += step) yTicks.push(r);
    if (yTicks[yTicks.length - 1] !== maxRank) yTicks.push(maxRank);

    // X date ticks: ~5 labels
    const xStep = Math.max(1, Math.floor(dates.length / 5));
    const xTicks = dates.filter((_, i) => i % xStep === 0 || i === dates.length - 1);

    return (
        <div className="theme-rank-chart-wrap">
            <svg viewBox={`0 0 ${W} ${H}`} className="theme-rank-chart-svg"
                onMouseLeave={() => { setHovered(null); setTooltip(null); }}>

                {/* Subtle grid */}
                {yTicks.map(r => (
                    <line key={r} x1={PAD.left} x2={W - PAD.right}
                        y1={yOf(r)} y2={yOf(r)} stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                ))}
                {xTicks.map(d => (
                    <line key={d} x1={xOf(d)} x2={xOf(d)}
                        y1={PAD.top} y2={H - PAD.bottom} stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
                ))}

                {/* Theme lines — dimmed ones first, hovered on top */}
                {[false, true].map(isHoveredPass =>
                    themes.map(name => {
                        const isH = hovered === name;
                        if (isH !== isHoveredPass) return null;
                        const pts = data[name]
                            .filter(d => dates.includes(d.date))
                            .map(d => ({ x: xOf(d.date), y: yOf(d.rank), ...d }));
                        if (pts.length < 2) return null;
                        const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                        const color = themeColor(name);
                        return (
                            <g key={name}>
                                {/* Fat invisible hit area */}
                                <path d={pathD} fill="none" stroke="transparent" strokeWidth="12"
                                    style={{ cursor: 'pointer' }}
                                    onMouseEnter={() => setHovered(name)}
                                    onMouseMove={e => {
                                        const svg = e.currentTarget.closest('svg');
                                        const rect = svg.getBoundingClientRect();
                                        const mx = (e.clientX - rect.left) / rect.width * W;
                                        // Find closest date
                                        let closest = pts[0];
                                        pts.forEach(p => { if (Math.abs(p.x - mx) < Math.abs(closest.x - mx)) closest = p; });
                                        setTooltip({ x: closest.x, y: closest.y, name, rank: closest.rank, date: closest.date });
                                    }}
                                />
                                {/* Visible line */}
                                <path d={pathD} fill="none" stroke={color}
                                    strokeWidth={isH ? 2.5 : 1}
                                    opacity={hovered ? (isH ? 1 : 0.12) : 0.55}
                                    strokeLinejoin="round" strokeLinecap="round"
                                    style={{ pointerEvents: 'none', transition: 'opacity 0.15s, stroke-width 0.1s' }}
                                />
                                {/* End dot when hovered */}
                                {isH && pts.length > 0 && (() => {
                                    const last = pts[pts.length - 1];
                                    return <circle cx={last.x} cy={last.y} r="3.5" fill={color} style={{ pointerEvents: 'none' }} />;
                                })()}
                                {/* End label */}
                                {pts.length > 0 && (() => {
                                    const last = pts[pts.length - 1];
                                    const tailEndX = PAD.left + cW + 6;
                                    const labelX = tailEndX + 5;
                                    const shortName = name.length > 14 ? name.slice(0, 13) + '…' : name;
                                    return (
                                        <g style={{ opacity: hovered ? (isH ? 1 : 0.07) : 0.65, transition: 'opacity 0.15s' }}>
                                            <line x1={last.x} y1={last.y} x2={tailEndX} y2={last.y}
                                                stroke={color} strokeWidth={isH ? 1.5 : 0.8} strokeDasharray="3,2"
                                                style={{ pointerEvents: 'none' }} />
                                            <text x={labelX} y={last.y + 3.5}
                                                fill={color} fontSize="4.5" fontFamily="sans-serif"
                                                style={{ cursor: onThemeSelect ? 'pointer' : 'default', userSelect: 'none' }}
                                                onMouseEnter={() => setHovered(name)}
                                                onClick={() => onThemeSelect && onThemeSelect(name)}>
                                                {shortName} #{last.rank}
                                            </text>
                                        </g>
                                    );
                                })()}
                            </g>
                        );
                    })
                )}

                {/* Tooltip dot + crosshair */}
                {tooltip && (() => {
                    const color = themeColor(tooltip.name);
                    return (
                        <g style={{ pointerEvents: 'none' }}>
                            <line x1={tooltip.x} x2={tooltip.x} y1={PAD.top} y2={H - PAD.bottom}
                                stroke="rgba(255,255,255,0.15)" strokeWidth="1" strokeDasharray="3,3" />
                            <circle cx={tooltip.x} cy={tooltip.y} r="4" fill={color} />
                        </g>
                    );
                })()}

                {/* Y axis labels */}
                {yTicks.map(r => (
                    <text key={r} x={PAD.left - 5} y={yOf(r) + 3.5} textAnchor="end"
                        fill="rgba(255,255,255,0.25)" fontSize="9" fontFamily="monospace">#{r}</text>
                ))}

                {/* X axis labels */}
                {xTicks.map(d => (
                    <text key={d} x={xOf(d)} y={H - 8} textAnchor="middle"
                        fill="rgba(255,255,255,0.25)" fontSize="9" fontFamily="monospace">
                        {d.slice(5).replace('-', '/')}
                    </text>
                ))}
            </svg>

            {/* Floating tooltip */}
            {tooltip && (
                <div className="theme-rank-chart-tooltip" style={{
                    left: `${(tooltip.x / W * 100).toFixed(1)}%`,
                    top: `${(tooltip.y / H * 100).toFixed(1)}%`,
                }}>
                    <span className="trc-tooltip-name" style={{ color: themeColor(tooltip.name) }}>{tooltip.name}</span>
                    <span className="trc-tooltip-rank">#{tooltip.rank}</span>
                    <span className="trc-tooltip-date">{tooltip.date.slice(5).replace('-', '/')}</span>
                </div>
            )}
        </div>
    );
}

function SubthemeBox({ sub, color, sortBy, rankHistory, onTickerEnter, onTickerLeave }) {
    const [copied, setCopied] = React.useState(false);

    function copyTickers() {
        navigator.clipboard.writeText(sub.tickers.join(' ')).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    }

    return (
        <div className="subtheme-box" style={{ borderColor: color }}>
            <div className="subtheme-box-title" style={{ color }}>
                {sub.name}
                {sortBy === 'move'
                    ? sub.avg_move != null && (
                        <span className={`subtheme-avg-change ${sub.avg_move >= 0 ? 'pos' : 'neg'}`}>
                            {sub.avg_move >= 0 ? '+' : ''}{sub.avg_move.toFixed(4)}
                        </span>
                    )
                    : sub.avg_change != null && (
                        <span className={`subtheme-avg-change ${sub.avg_change >= 0 ? 'pos' : 'neg'}`}>
                            {sub.avg_change >= 0 ? '+' : ''}{sub.avg_change.toFixed(2)}%
                        </span>
                    )
                }
            </div>
            {rankHistory && (
                <div className="subtheme-rank-chart">
                    <RankSparkline data={rankHistory} color={color} />
                    {rankHistory.length > 0 && (
                        <span className="rank-sparkline-label">
                            #{rankHistory[rankHistory.length - 1].rank}
                        </span>
                    )}
                </div>
            )}
            <div className="subtheme-tickers">
                {sub.tickers.map(ticker => (
                    <span key={ticker} className="subtheme-ticker"
                        onMouseEnter={e => onTickerEnter(ticker, e)}
                        onMouseLeave={onTickerLeave}
                    >{ticker}</span>
                ))}
            </div>
            {sub.tickers.length > 0 && (
                <button className={`subtheme-copy-btn${copied ? ' copied' : ''}`} onClick={copyTickers}>
                    {copied ? '✓ copied' : '⎘ copy tickers'}
                </button>
            )}
        </div>
    );
}

const ACCUM_COLS = [
    { key: 'd3',  label: '3D'  },
    { key: 'd5',  label: '5D'  },
    { key: 'd10', label: '10D' },
    { key: 'd20', label: '20D' },
];

function AccumReturnsTable({ data, onThemeSelect }) {
    const [sortCol, setSortCol] = React.useState('d5');
    const [sortDir, setSortDir] = React.useState(-1); // -1 desc, 1 asc

    if (!data || data.length === 0) return null;

    const sorted = [...data].sort((a, b) => {
        const av = a[sortCol] ?? -Infinity;
        const bv = b[sortCol] ?? -Infinity;
        return (bv - av) * sortDir;
    });

    function handleSort(key) {
        if (sortCol === key) setSortDir(d => -d);
        else { setSortCol(key); setSortDir(-1); }
    }

    function fmt(v) {
        if (v == null) return '—';
        return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
    }

    return (
        <div className="accum-returns-wrap">
            <table className="accum-returns-table">
                <thead>
                    <tr>
                        <th className="accum-th-name">Theme</th>
                        {ACCUM_COLS.map(c => (
                            <th key={c.key}
                                className={`accum-th-val sortable${sortCol === c.key ? ' sorted' : ''}`}
                                onClick={() => handleSort(c.key)}>
                                {c.label}{sortCol === c.key ? (sortDir === -1 ? ' ▼' : ' ▲') : ''}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {sorted.map(row => (
                        <tr key={row.name}>
                            <td className="accum-td-name">
                                {onThemeSelect
                                    ? <span className="accum-theme-link" onClick={() => onThemeSelect(row.name)}>{row.name}</span>
                                    : row.name}
                            </td>
                            {ACCUM_COLS.map(c => (
                                <td key={c.key} className={`accum-td-val ${row[c.key] == null ? '' : row[c.key] >= 0 ? 'pos' : 'neg'}`}>
                                    {fmt(row[c.key])}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function SubthemeGridHeader({ tickers, themeName }) {
    const [copied, setCopied] = React.useState(false);

    function copyAll() {
        navigator.clipboard.writeText(tickers.join(' ')).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    }

    return (
        <div className="subthemes-grid-header">
            <span className="subthemes-grid-header-label">{themeName}</span>
            {tickers.length > 0 && (
                <button className={`subtheme-copy-btn subtheme-copy-btn--all${copied ? ' copied' : ''}`} onClick={copyAll}>
                    {copied ? '✓ copied' : `⎘ copy all ${tickers.length} tickers`}
                </button>
            )}
        </div>
    );
}

function FVThemesView() {
    const [themesData, setThemesData] = useState([]);
    const [perfData, setPerfData]     = useState([]);
    const [moveMap, setMoveMap]           = useState({});
    const [tickerMoveMap, setTickerMoveMap] = useState({});
    const [loading, setLoading]             = useState(true);
    const [error, setError]                 = useState(null);
    const [rankHistories, setRankHistories] = useState({});  // subtheme_code → [{date,rank,avg_change}]
    const [themeRankData, setThemeRankData] = useState({});  // theme_name → [{date,rank,avg_change}]
    const [chartExpanded, setChartExpanded]   = useState(false);
    const [tableExpanded, setTableExpanded]   = useState(false);
    const [accumReturns, setAccumReturns]     = useState([]);
    const [selectedTheme, setSelectedTheme] = useState(null);
    const [sortBy, setSortBy]               = useState('pct'); // 'pct' | 'move'
    const tabsRef = React.useRef(null);

    // Build ticker → [{theme, subtheme}] membership map
    const tickerMembership = React.useMemo(() => {
        const map = {};
        themesData.forEach(theme => {
            theme.subthemes.forEach(sub => {
                sub.tickers.forEach(ticker => {
                    if (!map[ticker]) map[ticker] = [];
                    map[ticker].push({ theme: theme.name, subtheme: sub.name });
                });
            });
        });
        return map;
    }, [themesData]);

    // theme name → deduplicated ticker array
    const themeAllTickers = React.useMemo(() => {
        const map = {};
        themesData.forEach(theme => {
            const seen = new Set();
            theme.subthemes.forEach(sub => sub.tickers.forEach(t => seen.add(t)));
            map[theme.name] = [...seen];
        });
        return map;
    }, [themesData]);

    useEffect(() => {
        Promise.all([
            fetch(`${API}/api/themes`).then(r => { if (!r.ok) throw new Error('Failed to load themes'); return r.json(); }),
            fetch(`${API}/api/themes/performance`).then(r => { if (!r.ok) throw new Error('Failed to load performance'); return r.json(); }),
            fetch(`${API}/api/themes/treemap`).then(r => r.ok ? r.json() : null).catch(() => null),
            fetch(`${API}/api/themes/theme-rank-history`).then(r => r.ok ? r.json() : {}).catch(() => ({})),
            fetch(`${API}/api/themes/accumulated-returns`).then(r => r.ok ? r.json() : []).catch(() => []),
        ])
            .then(([themes, perf, treemap, rankHistory, accum]) => {
                COLOR_MAPS = buildColorMaps(themes);
                setThemesData(themes);
                setPerfData(perf);
                setThemeRankData(rankHistory);
                setAccumReturns(accum);
                // Build theme name → avg_move map from treemap data
                if (treemap && treemap.data) {
                    const mm = {};
                    const tm = {};
                    treemap.data.forEach(theme => {
                        mm[theme.name] = theme.avg_move;
                        theme.children.forEach(sub =>
                            sub.tickers.forEach(t => { tm[t.ticker] = t.move; })
                        );
                    });
                    setMoveMap(mm);
                    setTickerMoveMap(tm);
                }
                if (themes.length > 0) setSelectedTheme(themes[0].name);
                setLoading(false);
            })
            .catch(err => { setError(err.message); setLoading(false); });
    }, []);

    // Fetch rank histories whenever the selected theme changes
    useEffect(() => {
        if (!selectedTheme) return;
        fetch(`${API}/api/themes/${encodeURIComponent(selectedTheme)}/subtheme-rank-histories`)
            .then(r => r.ok ? r.json() : {})
            .then(data => setRankHistories(prev => ({ ...prev, ...data })))
            .catch(() => {});
    }, [selectedTheme]);

    if (loading) return <div className="loading">Loading FV Themes...</div>;
    if (error) return <div className="error">System Error: {error}</div>;

    // Sort perfData by selected metric
    const sortedPerf = perfData.slice().sort((a, b) => {
        if (sortBy === 'move') {
            return (moveMap[b.name] ?? 0) - (moveMap[a.name] ?? 0);
        }
        return b.avg_change - a.avg_change;
    });

    const activeTheme = themesData.find(t => t.name === selectedTheme);
    const up    = perfData.filter(t => t.avg_change >= 0).length;
    const down  = perfData.filter(t => t.avg_change < 0).length;
    const top5   = sortedPerf.slice(0, 5);
    const worst5 = sortedPerf.slice(-5).reverse();

    function themeLabel(theme, isGainer) {
        if (!theme) return '—';
        if (sortBy === 'move') {
            const v = moveMap[theme.name];
            return v != null ? `${v >= 0 ? '+' : ''}${v.toFixed(4)}` : '—';
        }
        const sign = isGainer ? '+' : '';
        return `${sign}${theme.avg_change.toFixed(2)}%`;
    }

    function handleSelectFromCard(name) {
        setSelectedTheme(name);
        tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    return (
        <div>
            {/* Theme pill tabs */}
            <div className="theme-tabs-container" ref={tabsRef}>
                {themesData.map(theme => {
                    const active = selectedTheme === theme.name;
                    return (
                        <div
                            key={theme.name}
                            className={`theme-tab-pill${active ? ' active' : ''}`}
                            onClick={() => setSelectedTheme(theme.name)}
                        >
                            {theme.name}
                            <span className="theme-tab-count">{theme.subthemes.length}</span>
                        </div>
                    );
                })}
            </div>

            {activeTheme && (
                <>
                    <SubthemeGridHeader tickers={themeAllTickers[activeTheme.name] || []} themeName={activeTheme.name} />
                    <div className="subthemes-grid">
                        {activeTheme.subthemes.map(sub => {
                            const color = subthemeColor(sub.name);
                            return (
                                <SubthemeBox
                                    key={sub.code}
                                    sub={sub}
                                    color={color}
                                    sortBy={sortBy}
                                    rankHistory={rankHistories[sub.code]}
                                    onTickerEnter={(ticker, e) => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(ticker, r.right, r.top); }}
                                    onTickerLeave={hideTickerChart}
                                />
                            );
                        })}
                    </div>
                </>
            )}

            {/* Performance banner */}
            <div className="perf-summary-banner">
                <div className="perf-summary-label">THEME PERFORMANCE</div>
                <div className="perf-summary-grid">
                    <div className="perf-stat">
                        <span className="perf-stat-label">Themes Up</span>
                        <span className="perf-stat-val-main pos">{up}</span>
                    </div>
                    <div className="perf-stat">
                        <span className="perf-stat-label">Themes Down</span>
                        <span className="perf-stat-val-main neg">{down}</span>
                    </div>
                    <div className="perf-rank-col">
                        <div className="perf-rank-header pos">▲ TOP 5 ({sortBy === 'move' ? 'Move' : '% Day'})</div>
                        {top5.map((t, i) => (
                            <div key={t.name} className="perf-rank-row">
                                <span className="perf-rank-n">{i + 1}</span>
                                <span className="perf-rank-name">{t.name}</span>
                                <span className="perf-rank-val pos">{themeLabel(t, true)}</span>
                            </div>
                        ))}
                    </div>
                    <div className="perf-rank-col">
                        <div className="perf-rank-header neg">▼ WORST 5 ({sortBy === 'move' ? 'Move' : '% Day'})</div>
                        {worst5.map((t, i) => (
                            <div key={t.name} className="perf-rank-row">
                                <span className="perf-rank-n">{i + 1}</span>
                                <span className="perf-rank-name">{t.name}</span>
                                <span className="perf-rank-val neg">{themeLabel(t, false)}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Theme rank evolution chart */}
            <div className="theme-rank-chart-section">
                <button className="theme-rank-chart-toggle" onClick={() => setChartExpanded(v => !v)}>
                    {chartExpanded ? '▲' : '▼'} Rank Evolution
                </button>
                {chartExpanded && <ThemeRankChart data={themeRankData} onThemeSelect={handleSelectFromCard} />}
            </div>

            {/* Accumulated returns table */}
            <div className="theme-rank-chart-section">
                <button className="theme-rank-chart-toggle" onClick={() => setTableExpanded(v => !v)}>
                    {tableExpanded ? '▲' : '▼'} Accumulated Returns
                </button>
                {tableExpanded && <AccumReturnsTable data={accumReturns} onThemeSelect={handleSelectFromCard} />}
            </div>

            {/* Sort toggle + performance cards */}
            <div className="fv-perf-header">
                <div className="tm-sort-toggle">
                    <span className="tm-sort-label">Sort</span>
                    <button
                        className={`tm-sort-btn${sortBy === 'pct' ? ' tm-sort-btn--active' : ''}`}
                        onClick={() => setSortBy('pct')}
                    >% Day</button>
                    <button
                        className={`tm-sort-btn${sortBy === 'move' ? ' tm-sort-btn--active' : ''}`}
                        onClick={() => setSortBy('move')}
                    >Move</button>
                </div>
            </div>

            <div className="perf-cards-grid">
                {sortedPerf.map((theme, i) => (
                    <ThemeCard
                        key={theme.name}
                        theme={theme}
                        rank={i + 1}
                        allTickers={themeAllTickers[theme.name] || []}
                        avgMove={moveMap[theme.name]}
                        sortBy={sortBy}
                        tickerMoveMap={tickerMoveMap}
                        onThemeSelect={handleSelectFromCard}
                        tickerMembership={tickerMembership}
                    />
                ))}
            </div>
        </div>
    );
}

// --- Manager View ---

function JobCard({ job, onRun, onResume }) {
    const [expanded, setExpanded] = React.useState(false);
    const outputRef = React.useRef(null);

    const statusLabel = { idle: 'Idle', running: 'Running', success: 'Done', error: 'Error' };

    React.useEffect(() => {
        if (job.status === 'running') setExpanded(true);
    }, [job.status]);

    React.useEffect(() => {
        if (expanded && outputRef.current) {
            outputRef.current.scrollTop = outputRef.current.scrollHeight;
        }
    }, [job.output, expanded]);

    function handleRun() {
        if (job.has_checkpoints) {
            const startFresh = window.confirm(
                `There is an incomplete run saved.\n\nClick OK to start fresh (previous progress will be lost).\nClick Cancel to resume from the last checkpoint.`
            );
            if (startFresh) {
                onRun(job.id);
            } else {
                onResume(job.id);
            }
            return;
        }
        if (job.warning) {
            if (!window.confirm(`${job.warning}\n\nProceed?`)) return;
        }
        onRun(job.id);
    }

    function handleResume() {
        onResume(job.id);
    }

    function formatDuration(s) {
        if (s == null) return null;
        if (s < 60) return `${s}s`;
        return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
    }

    function formatDate(iso) {
        if (!iso) return null;
        const d = new Date(iso);
        return d.toLocaleString();
    }

    const borderStatus = job.status !== 'idle' ? job.status : (job.last_status || 'idle');
    const runningStyle = borderStatus === 'running'
        ? { borderLeft: '3px solid #fbbf24', paddingLeft: '14px' }
        : {};

    return (
        <div className="job-card" style={runningStyle}>
            <div className="job-card-header">
                <span className="job-title">{job.name}</span>
                <div className="job-badges">
                    {job.warning && <span className="job-badge destructive">Destructive</span>}
                    <span className={`job-badge ${job.status}`}>
                        {job.status === 'running' && (
                            <span style={{
                                display: 'inline-block', width: '8px', height: '8px',
                                border: '1.5px solid rgba(251,191,36,0.3)', borderTopColor: '#fbbf24',
                                borderRadius: '50%', animation: 'pulse 0.7s infinite',
                            }} />
                        )}
                        {statusLabel[job.status]}
                    </span>
                </div>
            </div>

            <div className="job-desc">{job.description}</div>

            {job.progress && (
                <div className="job-progress-container">
                    {job.progress.stage && (
                        <span className="job-progress-label">{job.progress.stage}</span>
                    )}
                    <div className="job-progress-bar-bg">
                        <div className="job-progress-bar-fill" style={{ width: `${job.progress.pct}%` }} />
                    </div>
                    <span className="job-progress-text">
                        {job.progress.current} / {job.progress.total} &nbsp;·&nbsp; {job.progress.pct}%
                    </span>
                </div>
            )}

            <div className="job-footer">
                <div className="job-meta">
                    {job.last_run && (
                        <span>Last run: {formatDate(job.last_run)}</span>
                    )}
                    {job.duration_s != null && (
                        <span>Duration: {formatDuration(job.duration_s)}</span>
                    )}
                </div>
                <div className="job-actions">
                    {job.last_run && (
                        <button className="btn-action" onClick={() => setExpanded(e => !e)}>
                            {expanded ? 'Hide Log' : 'Show Log'}
                        </button>
                    )}
                    {job.has_checkpoints && job.status !== 'running' && (
                        <button className="btn-action resume" onClick={handleResume}>
                            Resume
                        </button>
                    )}
                    <button
                        className="btn-action primary"
                        onClick={handleRun}
                        disabled={job.status === 'running'}
                    >
                        {job.status === 'running' ? 'Running…' : 'Run Now'}
                    </button>
                </div>
            </div>

            {expanded && (
                <div className="job-log" ref={outputRef}>{job.output || '(no output captured)'}</div>
            )}
        </div>
    );
}

function FinvizSettings() {
    const [token, setToken]   = useState('');
    const [status, setStatus] = useState(null);
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        fetch(`${API}/api/settings`)
            .then(r => r.json())
            .then(d => { setToken(d.finviz_auth || ''); setLoaded(true); })
            .catch(() => setLoaded(true));
    }, []);

    function save() {
        fetch(`${API}/api/settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ finviz_auth: token.trim() }),
        })
            .then(r => r.json())
            .then(() => setStatus({ type: 'ok', msg: 'Token saved.' }))
            .catch(() => setStatus({ type: 'err', msg: 'Save failed.' }));
    }

    if (!loaded) return null;

    return (
        <div className="settings-panel">
            <div className="settings-title">Finviz Settings</div>
            <div className="settings-desc">
                Paste your Finviz Elite API token to enable Pre-Market News.
                Find it at <em>finviz.com → API → Add Authentication</em>.
            </div>
            <input
                className="settings-input"
                type="text"
                value={token}
                onChange={e => { setToken(e.target.value); setStatus(null); }}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            />
            <div className="settings-actions">
                <button className="btn-action primary" onClick={save}>
                    Save Token
                </button>
            </div>
            {status && (
                <div className={`settings-status ${status.type}`}>
                    {status.msg}
                </div>
            )}
        </div>
    );
}

function BulklistManager() {
    const [tickerInput, setTickerInput] = useState('');
    const [status, setStatus] = useState(null); // { type: 'ok'|'err', msg }
    const [loadingExport, setLoadingExport] = useState(false);
    const [confirmClear, setConfirmClear] = useState(false);

    function loadCurrentList() {
        setLoadingExport(true);
        fetch(`${API}/api/bulklist`)
            .then(r => r.json())
            .then(rows => {
                setTickerInput(rows.map(r => r.ticker).join(','));
                setStatus({ type: 'ok', msg: `${rows.length} tickers loaded.` });
            })
            .catch(() => setStatus({ type: 'err', msg: 'Could not load bulklist.' }))
            .finally(() => setLoadingExport(false));
    }

    function importTickers() {
        // Strip TC2000 export header ("Symbols from TC2000") if present
        const cleaned = tickerInput.replace(/^[^\n]*Symbols\s+from\s+TC\s*2000[^\n]*\n?/i, '');
        const tickers = cleaned
            .split(/[\s,;]+/)
            .map(t => t.trim().toUpperCase())
            .filter(Boolean);
        if (!tickers.length) { setStatus({ type: 'err', msg: 'No tickers found in input.' }); return; }
        fetch(`${API}/api/bulklist/import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers }),
        })
            .then(r => r.json())
            .then(res => setStatus({ type: 'ok', msg: `Added ${res.added} new tickers. Total: ${res.total}.` }))
            .catch(() => setStatus({ type: 'err', msg: 'Import failed.' }));
    }

    function clearBulklist() {
        fetch(`${API}/api/bulklist`, { method: 'DELETE' })
            .then(r => r.json())
            .then(res => {
                setTickerInput('');
                setStatus({ type: 'ok', msg: `Bulklist cleared. ${res.deleted} ticker${res.deleted !== 1 ? 's' : ''} removed.` });
            })
            .catch(() => setStatus({ type: 'err', msg: 'Could not clear bulklist.' }))
            .finally(() => setConfirmClear(false));
    }

    return (
        <div className="settings-panel">
            <div className="settings-title">Bulklist Manager</div>
            <div className="settings-desc">
                Paste a comma-separated list of tickers to add to the Bulklist. Use <strong>Load Current</strong> to export the existing list into the box.
            </div>
            <textarea
                className="settings-textarea"
                value={tickerInput}
                onChange={e => setTickerInput(e.target.value)}
                placeholder="AAPL, MSFT, NVDA, TSLA, ... or paste TC2000 export directly"
                rows={6}
            />
            <div className="settings-actions">
                <button className="btn-action primary" onClick={importTickers}>
                    Import Tickers
                </button>
                <button className="btn-action" onClick={loadCurrentList} disabled={loadingExport}>
                    {loadingExport ? 'Loading...' : 'Load Current List'}
                </button>
                {!confirmClear ? (
                    <button className="btn-action danger" onClick={() => setConfirmClear(true)}>
                        Clear Bulklist
                    </button>
                ) : (
                    <span className="settings-confirm-inline">
                        <span className="settings-confirm-label">Remove all tickers?</span>
                        <button className="btn-action danger" onClick={clearBulklist}>Yes, clear</button>
                        <button className="btn-action" onClick={() => setConfirmClear(false)}>Cancel</button>
                    </span>
                )}
            </div>
            {status && (
                <div className={`settings-status ${status.type}`}>
                    {status.msg}
                </div>
            )}
        </div>
    );
}

function ManagerView() {
    const [jobs, setJobs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const fetchJobs = () => {
        fetch(`${API}/api/jobs`)
            .then(r => { if (!r.ok) throw new Error('Failed to load jobs'); return r.json(); })
            .then(data => { setJobs(data); setLoading(false); })
            .catch(err => { setError(err.message); setLoading(false); });
    };

    useEffect(() => {
        fetchJobs();
    }, []);

    useEffect(() => {
        const anyRunning = jobs.some(j => j.status === 'running');
        const interval = setInterval(fetchJobs, anyRunning ? 1000 : 4000);
        return () => clearInterval(interval);
    }, [jobs]);

    function runJob(jobId) {
        fetch(`${API}/api/jobs/${jobId}/run`, { method: 'POST' })
            .then(() => fetchJobs())
            .catch(err => console.error(err));
    }

    function resumeJob(jobId) {
        fetch(`${API}/api/jobs/${jobId}/run?resume=true`, { method: 'POST' })
            .then(() => fetchJobs())
            .catch(err => console.error(err));
    }

    if (loading) return <div className="loading">Loading Manager...</div>;
    if (error) return <div className="error">System Error: {error}</div>;

    const anyRunning = jobs.some(j => j.status === 'running');

    return (
        <div>
            <div className="manager-header-info">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span className="manager-header-title">Data Manager</span>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                        <span className="manager-header-subtitle">Run maintenance tasks to keep the database up to date.</span>
                        {anyRunning && <span className="manager-task-running">Task running</span>}
                    </div>
                </div>
            </div>
            <div className="job-grid">
                {jobs.map(job => (
                    <JobCard key={job.id} job={job} onRun={runJob} onResume={resumeJob} />
                ))}
            </div>
            <FinvizSettings />
            <BulklistManager />
        </div>
    );
}

// --- My Themes View ---

function MyThemesView() {
    const [mode, setMode] = useState('browse'); // 'browse' | 'manage'
    const [themes, setThemes] = useState([]);
    const [perfData, setPerfData] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Browse state
    const [selectedTheme, setSelectedTheme] = useState(null);

    // Manage state
    const [newThemeName, setNewThemeName] = useState('');
    const [expandedThemes, setExpandedThemes] = useState({});
    const [renamingTheme, setRenamingTheme] = useState(null);
    const [renamingSubtheme, setRenamingSubtheme] = useState(null);
    const [renameValue, setRenameValue] = useState('');
    const [newSubthemeName, setNewSubthemeName] = useState({});
    const [newSubthemeTickerInput, setNewSubthemeTickerInput] = useState({});
    const [newThemeTickerInput, setNewThemeTickerInput] = useState({});
    const [bulkOpen, setBulkOpen] = useState({});        // key -> bool
    const [bulkInput, setBulkInput] = useState({});      // key -> string
    const [bulkResult, setBulkResult] = useState({});    // key -> {added, skipped}

    const fetchAll = () =>
        Promise.all([
            fetch(`${API}/api/user-themes`).then(r => { if (!r.ok) throw new Error('Failed to load themes'); return r.json(); }),
            fetch(`${API}/api/user-themes/performance`).then(r => r.ok ? r.json() : []),
        ]).then(([data, perf]) => {
            USER_COLOR_MAPS = buildUserColorMaps(data);
            setThemes(data);
            setPerfData(perf);
            if (data.length > 0 && !selectedTheme) setSelectedTheme(data[0].name);
            setLoading(false);
        }).catch(err => { setError(err.message); setLoading(false); });

    useEffect(() => { fetchAll(); }, []);

    // ---- Manage helpers ----

    function toggleExpand(themeId) {
        setExpandedThemes(prev => ({ ...prev, [themeId]: !prev[themeId] }));
    }

    function createTheme() {
        const name = newThemeName.trim();
        if (!name) return;
        fetch(`${API}/api/user-themes`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
        }).then(r => { if (!r.ok) throw new Error(); return r.json(); })
          .then(theme => {
              setNewThemeName('');
              setExpandedThemes(prev => ({ ...prev, [theme.id]: true }));
              fetchAll();
          })
          .catch(() => alert('Could not create theme (name may already exist).'));
    }

    function deleteTheme(themeId) {
        if (!confirm('Delete this theme and all its subthemes?')) return;
        fetch(`${API}/api/user-themes/${themeId}`, { method: 'DELETE' }).then(() => fetchAll());
    }

    function startRenameTheme(theme) { setRenamingTheme(theme.id); setRenameValue(theme.name); }
    function submitRenameTheme(themeId) {
        const name = renameValue.trim();
        if (!name) return;
        fetch(`${API}/api/user-themes/${themeId}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
        }).then(() => { setRenamingTheme(null); fetchAll(); })
          .catch(() => alert('Could not rename theme.'));
    }

    function addThemeTicker(themeId) {
        const ticker = (newThemeTickerInput[themeId] || '').trim().toUpperCase();
        if (!ticker) return;
        fetch(`${API}/api/user-themes/${themeId}/tickers`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticker }),
        }).then(r => { if (!r.ok) throw new Error(); return r.json(); })
          .then(() => { setNewThemeTickerInput(prev => ({ ...prev, [themeId]: '' })); fetchAll(); })
          .catch(() => alert(`"${ticker}" already in theme or could not be added.`));
    }

    function removeThemeTicker(themeId, ticker) {
        hideTickerChart();
        fetch(`${API}/api/user-themes/${themeId}/tickers/${ticker}`, { method: 'DELETE' })
            .then(() => fetchAll());
    }

    function addSubtheme(themeId) {
        const name = (newSubthemeName[themeId] || '').trim();
        if (!name) return;
        fetch(`${API}/api/user-themes/${themeId}/subthemes`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
        }).then(r => { if (!r.ok) throw new Error(); return r.json(); })
          .then(() => { setNewSubthemeName(prev => ({ ...prev, [themeId]: '' })); fetchAll(); })
          .catch(() => alert('Could not add subtheme.'));
    }

    function deleteSubtheme(themeId, subId) {
        if (!confirm('Delete this subtheme?')) return;
        fetch(`${API}/api/user-themes/${themeId}/subthemes/${subId}`, { method: 'DELETE' }).then(() => fetchAll());
    }

    function startRenameSubtheme(sub) { setRenamingSubtheme(sub.id); setRenameValue(sub.name); }
    function submitRenameSubtheme(themeId, subId) {
        const name = renameValue.trim();
        if (!name) return;
        fetch(`${API}/api/user-themes/${themeId}/subthemes/${subId}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
        }).then(() => { setRenamingSubtheme(null); fetchAll(); })
          .catch(() => alert('Could not rename subtheme.'));
    }

    function addSubthemeTicker(themeId, subId) {
        const key = `${themeId}-${subId}`;
        const ticker = (newSubthemeTickerInput[key] || '').trim().toUpperCase();
        if (!ticker) return;
        fetch(`${API}/api/user-themes/${themeId}/subthemes/${subId}/tickers`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticker }),
        }).then(r => { if (!r.ok) throw new Error(); return r.json(); })
          .then(() => { setNewSubthemeTickerInput(prev => ({ ...prev, [key]: '' })); fetchAll(); })
          .catch(() => alert(`"${ticker}" already in subtheme or could not be added.`));
    }

    function removeSubthemeTicker(themeId, subId, ticker) {
        hideTickerChart();
        fetch(`${API}/api/user-themes/${themeId}/subthemes/${subId}/tickers/${ticker}`, { method: 'DELETE' })
            .then(() => fetchAll());
    }

    function parseBulkTickers(text) {
        return text.split(/[\s,;\t\n]+/).map(t => t.trim().toUpperCase()).filter(Boolean);
    }

    function bulkAddThemeTickers(themeId) {
        const key = `t-${themeId}`;
        const tickers = parseBulkTickers(bulkInput[key] || '');
        if (!tickers.length) return;
        fetch(`${API}/api/user-themes/${themeId}/tickers/bulk`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers }),
        }).then(r => r.json()).then(res => {
            setBulkResult(prev => ({ ...prev, [key]: res }));
            setBulkInput(prev => ({ ...prev, [key]: '' }));
            fetchAll();
        });
    }

    function bulkAddSubthemeTickers(themeId, subId) {
        const key = `s-${themeId}-${subId}`;
        const tickers = parseBulkTickers(bulkInput[key] || '');
        if (!tickers.length) return;
        fetch(`${API}/api/user-themes/${themeId}/subthemes/${subId}/tickers/bulk`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers }),
        }).then(r => r.json()).then(res => {
            setBulkResult(prev => ({ ...prev, [key]: res }));
            setBulkInput(prev => ({ ...prev, [key]: '' }));
            fetchAll();
        });
    }

    function toggleBulk(key) {
        setBulkOpen(prev => ({ ...prev, [key]: !prev[key] }));
        setBulkResult(prev => ({ ...prev, [key]: null }));
    }

    if (loading) return <div className="loading">Loading My Themes...</div>;
    if (error) return <div className="error">System Error: {error}</div>;

    // ---- Browse render ----
    const activeThemeData = themes.find(t => t.name === selectedTheme);
    const up   = perfData.filter(t => t.avg_change >= 0).length;
    const down = perfData.filter(t => t.avg_change < 0).length;
    const best  = perfData[0];
    const worst = perfData[perfData.length - 1];

    return (
        <div>
            {/* Mode toggle */}
            <div className="ut-mode-toggle glass-panel">
                <button className={`ut-mode-btn${mode === 'browse' ? ' active' : ''}`} onClick={() => setMode('browse')}>Browse</button>
                <button className={`ut-mode-btn${mode === 'manage' ? ' active' : ''}`} onClick={() => setMode('manage')}>Manage</button>
            </div>

            {/* ======== BROWSE MODE ======== */}
            {mode === 'browse' && (
                <div>
                    {themes.length === 0 ? (
                        <div className="glass-panel" style={{ color: 'var(--text-primary)', opacity: 0.5, textAlign: 'center', padding: '2rem' }}>
                            No themes yet. Go to Manage to create one.
                        </div>
                    ) : (
                        <>
                            {/* Theme pill tabs */}
                            <div className="theme-tabs-container">
                                {themes.map(theme => {
                                    const active = selectedTheme === theme.name;
                                    const totalTickers = theme.tickers.length + theme.subthemes.reduce((s, sub) => s + sub.tickers.length, 0);
                                    return (
                                        <div
                                            key={theme.name}
                                            className={`theme-tab-pill${active ? ' active' : ''}`}
                                            onClick={() => setSelectedTheme(theme.name)}
                                        >
                                            {theme.name}
                                            <span className="theme-tab-count">{totalTickers}</span>
                                        </div>
                                    );
                                })}
                            </div>

                            {activeThemeData && (
                                <div className="subthemes-grid">
                                    {/* Theme-level tickers */}
                                    {activeThemeData.tickers.length > 0 && (
                                        <div className="subtheme-box" style={{ borderColor: userThemeColor(activeThemeData.name) }}>
                                            <div className="subtheme-box-title" style={{ color: userThemeColor(activeThemeData.name) }}>General</div>
                                            <div className="subtheme-tickers">
                                                {activeThemeData.tickers.map(t => (
                                                    <span key={t.id} className="subtheme-ticker" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(t.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{t.ticker}</span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    {/* Subtheme boxes */}
                                    {activeThemeData.subthemes.map(sub => {
                                        const color = userSubthemeColor(sub.name);
                                        return (
                                            <div key={sub.id} className="subtheme-box" style={{ borderColor: color }}>
                                                <div className="subtheme-box-title" style={{ color }}>{sub.name}</div>
                                                <div className="subtheme-tickers">
                                                    {sub.tickers.map(t => (
                                                        <span key={t.id} className="subtheme-ticker" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(t.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{t.ticker}</span>
                                                    ))}
                                                    {sub.tickers.length === 0 && <span style={{ opacity: 0.4, fontSize: '10px' }}>No tickers</span>}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Performance section */}
                            {perfData.length > 0 && (
                                <>
                                    <div className="perf-summary-banner">
                                        <div className="perf-summary-label">THEME PERFORMANCE</div>
                                        <div className="perf-summary-grid">
                                            <div className="perf-stat">
                                                <span className="perf-stat-label">Themes Up</span>
                                                <span className="perf-stat-val-main pos">{up}</span>
                                            </div>
                                            <div className="perf-stat">
                                                <span className="perf-stat-label">Themes Down</span>
                                                <span className="perf-stat-val-main neg">{down}</span>
                                            </div>
                                            <div className="perf-rank-col">
                                                <div className="perf-rank-header pos">▲ TOP 5 (% Day)</div>
                                                {perfData.slice(0, 5).map((t, i) => (
                                                    <div key={t.name} className="perf-rank-row">
                                                        <span className="perf-rank-n">{i + 1}</span>
                                                        <span className="perf-rank-name">{t.name}</span>
                                                        <span className="perf-rank-val pos">+{t.avg_change.toFixed(2)}%</span>
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="perf-rank-col">
                                                <div className="perf-rank-header neg">▼ WORST 5 (% Day)</div>
                                                {perfData.slice(-5).reverse().map((t, i) => (
                                                    <div key={t.name} className="perf-rank-row">
                                                        <span className="perf-rank-n">{i + 1}</span>
                                                        <span className="perf-rank-name">{t.name}</span>
                                                        <span className="perf-rank-val neg">{t.avg_change.toFixed(2)}%</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="perf-cards-grid">
                                        {perfData.map(theme => (
                                            <ThemeCard key={theme.name} theme={theme} />
                                        ))}
                                    </div>
                                </>
                            )}
                        </>
                    )}
                </div>
            )}

            {/* ======== MANAGE MODE ======== */}
            {mode === 'manage' && (
                <div>
                    <div className="glass-panel" style={{ marginBottom: '1rem', padding: '1rem 1.25rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <input
                                className="ut-input"
                                placeholder="New theme name…"
                                value={newThemeName}
                                onChange={e => setNewThemeName(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && createTheme()}
                            />
                            <button className="ut-btn ut-btn--primary" onClick={createTheme}>+ New Theme</button>
                        </div>
                    </div>

                    {themes.length === 0 && (
                        <div className="glass-panel" style={{ color: 'var(--text-primary)', opacity: 0.5, textAlign: 'center', padding: '2rem' }}>
                            No themes yet. Create one above.
                        </div>
                    )}

                    {themes.map(theme => {
                        const expanded = !!expandedThemes[theme.id];
                        const color = userThemeColor(theme.name);
                        return (
                            <div key={theme.id} className="glass-panel ut-theme-block" style={{ borderLeftColor: color, borderLeftWidth: '3px', borderLeftStyle: 'solid', marginBottom: '0.75rem' }}>
                                {/* Theme header */}
                                <div className="ut-theme-header">
                                    <button className="ut-expand-btn" onClick={() => toggleExpand(theme.id)}>
                                        {expanded ? '▾' : '▸'}
                                    </button>
                                    {renamingTheme === theme.id ? (
                                        <input
                                            className="ut-input ut-rename-input" value={renameValue} autoFocus
                                            onChange={e => setRenameValue(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') submitRenameTheme(theme.id); if (e.key === 'Escape') setRenamingTheme(null); }}
                                            onBlur={() => submitRenameTheme(theme.id)}
                                        />
                                    ) : (
                                        <span className="ut-theme-name" style={{ color }}>{theme.name}</span>
                                    )}
                                    <span className="ut-theme-count">{theme.subthemes.length} subtheme{theme.subthemes.length !== 1 ? 's' : ''}</span>
                                    <div className="ut-theme-actions">
                                        <button className="ut-btn ut-btn--ghost" onClick={() => startRenameTheme(theme)}>Rename</button>
                                        <button className="ut-btn ut-btn--danger" onClick={() => deleteTheme(theme.id)}>Delete</button>
                                    </div>
                                </div>

                                {expanded && (
                                    <div className="ut-subthemes">
                                        {/* Theme-level tickers */}
                                        <div className="ut-subtheme-row" style={{ borderColor: `${color}44` }}>
                                            <div className="ut-subtheme-header">
                                                <span className="ut-subtheme-name" style={{ color }}>General stocks</span>
                                                <span style={{ fontSize: '0.7rem', opacity: 0.45, marginLeft: '0.5rem' }}>assigned directly to theme</span>
                                            </div>
                                            <div className="ut-ticker-area">
                                                {theme.tickers.map(t => (
                                                    <span key={t.id} className="ut-ticker-tag" style={colorStyle(color, 0.12, 0.35)} onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(t.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>
                                                        {t.ticker}
                                                        <button className="ut-ticker-remove" onClick={() => removeThemeTicker(theme.id, t.ticker)}>×</button>
                                                    </span>
                                                ))}
                                                <span className="ut-ticker-add-inline">
                                                    <input
                                                        className="ut-input ut-ticker-input"
                                                        placeholder="Add ticker…"
                                                        value={newThemeTickerInput[theme.id] || ''}
                                                        onChange={e => setNewThemeTickerInput(prev => ({ ...prev, [theme.id]: e.target.value }))}
                                                        onKeyDown={e => e.key === 'Enter' && addThemeTicker(theme.id)}
                                                    />
                                                    <button className="ut-btn ut-btn--ghost ut-btn--sm" onClick={() => addThemeTicker(theme.id)}>Add</button>
                                                    <button className="ut-btn ut-btn--ghost ut-btn--sm" style={{ marginLeft: '0.25rem' }} onClick={() => toggleBulk(`t-${theme.id}`)}>Paste bulk</button>
                                                </span>
                                            </div>
                                            {bulkOpen[`t-${theme.id}`] && (
                                                <div className="ut-bulk-area">
                                                    <textarea
                                                        className="ut-bulk-textarea"
                                                        placeholder="Cole tickers separados por espaço, tab, vírgula ou newline (ex: TC2000 ou CSV)…"
                                                        rows={4}
                                                        value={bulkInput[`t-${theme.id}`] || ''}
                                                        onChange={e => setBulkInput(prev => ({ ...prev, [`t-${theme.id}`]: e.target.value }))}
                                                    />
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.4rem' }}>
                                                        <button className="ut-btn ut-btn--primary ut-btn--sm" onClick={() => bulkAddThemeTickers(theme.id)}>Add All</button>
                                                        <button className="ut-btn ut-btn--ghost ut-btn--sm" onClick={() => toggleBulk(`t-${theme.id}`)}>Cancel</button>
                                                        {bulkResult[`t-${theme.id}`] && (
                                                            <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>
                                                                ✓ {bulkResult[`t-${theme.id}`].added} added, {bulkResult[`t-${theme.id}`].skipped} skipped
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Subthemes */}
                                        {theme.subthemes.map(sub => {
                                            const subColor = userSubthemeColor(sub.name);
                                            const tickerKey = `${theme.id}-${sub.id}`;
                                            return (
                                                <div key={sub.id} className="ut-subtheme-row">
                                                    <div className="ut-subtheme-header">
                                                        {renamingSubtheme === sub.id ? (
                                                            <input
                                                                className="ut-input ut-rename-input" value={renameValue} autoFocus
                                                                onChange={e => setRenameValue(e.target.value)}
                                                                onKeyDown={e => { if (e.key === 'Enter') submitRenameSubtheme(theme.id, sub.id); if (e.key === 'Escape') setRenamingSubtheme(null); }}
                                                                onBlur={() => submitRenameSubtheme(theme.id, sub.id)}
                                                            />
                                                        ) : (
                                                            <span className="ut-subtheme-name" style={{ color: subColor }}>{sub.name}</span>
                                                        )}
                                                        <div className="ut-theme-actions">
                                                            <button className="ut-btn ut-btn--ghost ut-btn--sm" onClick={() => startRenameSubtheme(sub)}>Rename</button>
                                                            <button className="ut-btn ut-btn--danger ut-btn--sm" onClick={() => deleteSubtheme(theme.id, sub.id)}>Delete</button>
                                                        </div>
                                                    </div>
                                                    <div className="ut-ticker-area">
                                                        {sub.tickers.map(t => (
                                                            <span key={t.id} className="ut-ticker-tag" style={colorStyle(subColor, 0.12, 0.35)} onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(t.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>
                                                                {t.ticker}
                                                                <button className="ut-ticker-remove" onClick={() => removeSubthemeTicker(theme.id, sub.id, t.ticker)}>×</button>
                                                            </span>
                                                        ))}
                                                        <span className="ut-ticker-add-inline">
                                                            <input
                                                                className="ut-input ut-ticker-input"
                                                                placeholder="Add ticker…"
                                                                value={newSubthemeTickerInput[tickerKey] || ''}
                                                                onChange={e => setNewSubthemeTickerInput(prev => ({ ...prev, [tickerKey]: e.target.value }))}
                                                                onKeyDown={e => e.key === 'Enter' && addSubthemeTicker(theme.id, sub.id)}
                                                            />
                                                            <button className="ut-btn ut-btn--ghost ut-btn--sm" onClick={() => addSubthemeTicker(theme.id, sub.id)}>Add</button>
                                                            <button className="ut-btn ut-btn--ghost ut-btn--sm" style={{ marginLeft: '0.25rem' }} onClick={() => toggleBulk(`s-${theme.id}-${sub.id}`)}>Paste bulk</button>
                                                        </span>
                                                    </div>
                                                    {bulkOpen[`s-${theme.id}-${sub.id}`] && (
                                                        <div className="ut-bulk-area">
                                                            <textarea
                                                                className="ut-bulk-textarea"
                                                                placeholder="Cole tickers separados por espaço, tab, vírgula ou newline (ex: TC2000 ou CSV)…"
                                                                rows={4}
                                                                value={bulkInput[`s-${theme.id}-${sub.id}`] || ''}
                                                                onChange={e => setBulkInput(prev => ({ ...prev, [`s-${theme.id}-${sub.id}`]: e.target.value }))}
                                                            />
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.4rem' }}>
                                                                <button className="ut-btn ut-btn--primary ut-btn--sm" onClick={() => bulkAddSubthemeTickers(theme.id, sub.id)}>Add All</button>
                                                                <button className="ut-btn ut-btn--ghost ut-btn--sm" onClick={() => toggleBulk(`s-${theme.id}-${sub.id}`)}>Cancel</button>
                                                                {bulkResult[`s-${theme.id}-${sub.id}`] && (
                                                                    <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>
                                                                        ✓ {bulkResult[`s-${theme.id}-${sub.id}`].added} added, {bulkResult[`s-${theme.id}-${sub.id}`].skipped} skipped
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}

                                        {/* Add subtheme row */}
                                        <div className="ut-add-subtheme-row">
                                            <input
                                                className="ut-input"
                                                placeholder="New subtheme name…"
                                                value={newSubthemeName[theme.id] || ''}
                                                onChange={e => setNewSubthemeName(prev => ({ ...prev, [theme.id]: e.target.value }))}
                                                onKeyDown={e => e.key === 'Enter' && addSubtheme(theme.id)}
                                            />
                                            <button className="ut-btn ut-btn--ghost" onClick={() => addSubtheme(theme.id)}>+ Add Subtheme</button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

// --- Treemap ---


// --- CVR Detail View ---

const CVR_C_COLS = ['C1', 'C2', 'C3', 'C4', 'C5'];
const CVR_V_COLS = ['V1', 'V2', 'V3', 'V4'];
const CVR_R_COLS = ['R1', 'R2', 'R3'];
const CVR_BOOL_COLS = [...CVR_C_COLS, ...CVR_V_COLS, ...CVR_R_COLS];

const CVR_NUM_COLS = [
    { key: 'cvr_int',   label: 'CVR INT.' },
    { key: 'raw_count', label: 'RAW COUNT' },
    { key: 'hi_conf',   label: 'HI-CONF' },
    { key: 'fresh',     label: 'FRESH' },
    { key: 'c',         label: 'C' },
    { key: 'v',         label: 'V' },
    { key: 'r',         label: 'R' },
];

const CVR_COL_HINTS = {
    'cvr_int':   'Composite CVR intensity score',
    'raw_count': 'Total number of true CVR component flags',
    'hi_conf':   'Count of high-confidence signals',
    'fresh':     'Recency score of CVR breakout signals',
    'c':         'Change-of-Character component count',
    'v':         'Volume alignment component count',
    'r':         'Resilience component count',
    'C1':        'Any of the last 10 closes equals the max close of the prior 50 bars',
    'C2':        'Max Rate-of-EMA8 over last 5 bars ≥ 25',
    'C3':        'ATR Multiples above 3 — stock is in high extended range',
    'C4':        'In any of last 5 bars: ATR(14) >= 110% of max ATR(14) of prior 5 bars AND Rate-EMA8 > 0',
    'C5':        'Not yet implemented',
    'V1':        'Volume MAs bullish-aligned: SMA10V > SMA20V > SMA50V',
    'V2':        'Volume ratio (100 × SMA20V / SMA50V) in top 35th percentile',
    'V3':        'Not yet implemented',
    'V4':        'Not yet implemented',
    'R1':        'On >=3 of last 5 bars: move > avg(SPY,QQQ) and > max(SPY,QQQ,IWM,MDY)',
    'R2':        'Not yet implemented',
    'R3':        'Not yet implemented',
};


function freshClass(val) {
    if (val >= 9) return 'cvr-fresh--hot';
    if (val >= 6) return 'cvr-fresh--warm';
    return '';
}

function CVRDetailView() {
    const [data, setData]               = useState([]);
    const [loading, setLoading]         = useState(true);
    const [error, setError]             = useState(null);
    const [sortConfig, setSortConfig]   = useState({ key: 'ticker', direction: 'asc' });
    const [globalFilter, setGlobalFilter] = useState('');
    const [showCount, setShowCount]     = useState(50);
    const [page, setPage]               = useState(0);
    const [copied, setCopied]           = useState(false);
    const [numFilters, setNumFilters]   = useState(
        Object.fromEntries(CVR_NUM_COLS.map(c => [c.key, { min: '', max: '' }]))
    );

    useEffect(() => {
        fetch(`${API}/api/cvr`)
            .then(r => { if (!r.ok) throw new Error('Failed to load CVR data'); return r.json(); })
            .then(rows => { setData(rows); setLoading(false); })
            .catch(err => { setError(err.message); setLoading(false); });
    }, []);

    if (loading) return <div className="loading">Loading CVR data...</div>;
    if (error)   return <div className="error">Error: {error}</div>;

    function toggleSort(key) {
        setSortConfig(cur =>
            cur.key === key
                ? { key, direction: cur.direction === 'asc' ? 'desc' : 'asc' }
                : { key, direction: 'desc' }
        );
        setPage(0);
    }

    function sortArrow(key) {
        if (sortConfig.key !== key) return '';
        return sortConfig.direction === 'asc' ? ' ^' : ' v';
    }

    function updateNumFilter(key, bound, val) {
        setNumFilters(cur => ({ ...cur, [key]: { ...cur[key], [bound]: val } }));
        setPage(0);
    }

    function updateGlobalFilter(val) {
        setGlobalFilter(val);
        setPage(0);
    }

    function updateShowCount(val) {
        setShowCount(val);
        setPage(0);
    }

    function matchesNumFilter(row, key) {
        const { min, max } = numFilters[key];
        const val = row[key];
        if (min !== '' && val < Number(min)) return false;
        if (max !== '' && val > Number(max)) return false;
        return true;
    }

    const filteredSorted = data
        .filter(row => {
            if (globalFilter && !row.ticker.toLowerCase().includes(globalFilter.toLowerCase())) return false;
            return CVR_NUM_COLS.every(c => matchesNumFilter(row, c.key));
        })
        .sort((a, b) => {
            const mul = sortConfig.direction === 'asc' ? 1 : -1;
            const key = sortConfig.key;
            if (key === 'ticker') return a.ticker.localeCompare(b.ticker) * mul;
            return ((a[key] ?? -Infinity) - (b[key] ?? -Infinity)) * mul;
        });

    const totalPages  = Math.max(1, Math.ceil(filteredSorted.length / showCount));
    const safePage    = Math.min(page, totalPages - 1);
    const visibleRows = filteredSorted.slice(safePage * showCount, (safePage + 1) * showCount);

    function copyTickers() {
        const tickers = filteredSorted.map(r => r.ticker).join(',');
        navigator.clipboard.writeText(tickers).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
    }

    return (
        <div className="glass-panel">
            <div className="cvr-header">
                <div className="cvr-header-left">
                    <div className="cvr-title">CVR Component Detail</div>
                    <div className="cvr-subtitle">
                        Per-ticker breakdown of 12 active CVR components (C1–C5, V1–V4, R1–R3). Fresh = fired in last 3 days.
                    </div>
                </div>
                <button className="cvr-copy-btn" onClick={copyTickers}>
                    {copied ? '✓ Copied!' : '📋 Copy Tickers'}
                </button>
            </div>

            <div className="cvr-toolbar">
                <div className="cvr-show">
                    Show&nbsp;
                    <select
                        className="cvr-show-select"
                        value={showCount}
                        onChange={e => updateShowCount(Number(e.target.value))}
                    >
                        {[25, 50, 100, 200].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                </div>
                <span className="cvr-count">{filteredSorted.length} tickers</span>
                <div className="cvr-pagination">
                    <button
                        className="page-nav-btn"
                        onClick={() => setPage(p => Math.max(0, p - 1))}
                        disabled={safePage === 0}
                    >&#8249;</button>
                    <span className="page-indicator">{safePage + 1} / {totalPages}</span>
                    <button
                        className="page-nav-btn"
                        onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                        disabled={safePage >= totalPages - 1}
                    >&#8250;</button>
                </div>
                <div className="cvr-global-filter">
                    <span className="cvr-global-label">Global:</span>
                    <input
                        className="column-filter-input cvr-global-input"
                        type="text"
                        value={globalFilter}
                        onChange={e => updateGlobalFilter(e.target.value)}
                        placeholder="Ticker..."
                    />
                </div>
            </div>

            <div className="table-wrapper">
                <table>
                    <thead>
                        <tr>
                            {/* TICKER */}
                            <th className="watchlist-header-cell">
                                <div className="watchlist-header-stack">
                                    <div style={{ height: '20px' }} />
                                    <button className={`sort-header-btn${sortConfig.key === 'ticker' ? ' active' : ''}`} onClick={() => toggleSort('ticker')}>
                                        TICKER{sortArrow('ticker')}
                                    </button>
                                </div>
                            </th>
                            {/* Numeric columns */}
                            {CVR_NUM_COLS.map(col => (
                                <th key={col.key} className="watchlist-header-cell">
                                    <div className="watchlist-header-stack">
                                        <div className="column-filter-range">
                                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal"
                                                value={numFilters[col.key].min} onChange={e => updateNumFilter(col.key, 'min', e.target.value)}
                                                onClick={e => e.stopPropagation()} placeholder="Min" />
                                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal"
                                                value={numFilters[col.key].max} onChange={e => updateNumFilter(col.key, 'max', e.target.value)}
                                                onClick={e => e.stopPropagation()} placeholder="Max" />
                                        </div>
                                        <span className="cvr-col-hint" data-tooltip={CVR_COL_HINTS[col.key]}>
                                            <button className={`sort-header-btn${sortConfig.key === col.key ? ' active' : ''}`} onClick={() => toggleSort(col.key)}>
                                                {col.label}{sortArrow(col.key)}
                                            </button>
                                        </span>
                                    </div>
                                </th>
                            ))}
                            {/* Boolean columns */}
                            {CVR_BOOL_COLS.map(col => (
                                <th key={col} className="watchlist-header-cell cvr-bool-header">
                                    <div className="watchlist-header-stack" style={{ alignItems: 'center' }}>
                                        <div style={{ height: '20px' }} />
                                        <span className="cvr-col-hint" data-tooltip={CVR_COL_HINTS[col]}>
                                            <button className={`sort-header-btn${sortConfig.key === col ? ' active' : ''}`} onClick={() => toggleSort(col)}>
                                                {col}{sortArrow(col)}
                                            </button>
                                        </span>
                                    </div>
                                </th>
                            ))}
                            <th className="padding-cell"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {visibleRows.map(row => (
                            <tr key={row.ticker}>
                                <td className="ticker-cell" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(row.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{row.ticker}</td>
                                <td>{formatNum(row.cvr_int)}</td>
                                <td>{row.raw_count ?? '—'}</td>
                                <td>{row.hi_conf ?? '—'}</td>
                                <td className={`cvr-fresh ${freshClass(row.fresh)}`}>{row.fresh ?? '—'}</td>
                                <td>{row.c ?? '—'}</td>
                                <td>{row.v ?? '—'}</td>
                                <td>{row.r ?? '—'}</td>
                                {CVR_BOOL_COLS.map(col => (
                                    <td key={col} className="cvr-bool-cell">
                                        {row[col] === true ? <span className="cvr-check">&#10003;</span> : null}
                                    </td>
                                ))}
                                <td className="padding-cell"></td>
                            </tr>
                        ))}
                        {filteredSorted.length === 0 && (
                            <tr>
                                <td colSpan={9 + CVR_BOOL_COLS.length} className="watchlist-empty">
                                    No tickers match the current filter.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// --- Pre-Market News View ---

function NewsView() {
    // period: 'full' | 'premarket'   context: 'all' | 'bulklist'
    const [period, setPeriod]           = useState('premarket');
    const [context, setContext]         = useState('all');
    const [selectedDate, setSelectedDate] = useState(() => {
        // Default to today in Eastern time (UTC-4 approximation)
        const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
        return now.toISOString().slice(0, 10);
    });
    const [news, setNews]               = useState([]);
    const [loading, setLoading]         = useState(true);
    const [error, setError]             = useState(null);
    const [authMissing, setAuthMissing] = useState(false);
    const [tickerFilter, setTickerFilter] = useState('');
    const [sourceFilter, setSourceFilter] = useState('');
    const [copied, setCopied]           = useState(false);
    const [pollStatus, setPollStatus]   = useState(null);
    const [polling, setPolling]         = useState(false);
    const [exporting, setExporting]     = useState(false);
    const [exportMsg, setExportMsg]     = useState(null); // {ok, text}

    // Compute window label from a date string "YYYY-MM-DD"
    function windowFromDate(dateStr) {
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const close = new Date(dateStr + 'T12:00:00');  // noon so no TZ edge case
        const prev  = new Date(close);
        prev.setDate(prev.getDate() - 1);
        while (prev.getDay() === 0 || prev.getDay() === 6) prev.setDate(prev.getDate() - 1);
        return {
            start: `${dayNames[prev.getDay()]} 4:00 PM ET`,
            end:   `${dayNames[close.getDay()]} 9:00 AM ET`,
            label: `${dateStr}`,
        };
    }

    function fetchPollStatus() {
        fetch(`${API}/api/news-poll-status`)
            .then(r => r.json())
            .then(s => setPollStatus(s))
            .catch(() => {});
    }

    function fetchNews(p = period, c = context, refresh = false, d = selectedDate) {
        setLoading(true);
        setError(null);
        const params = new URLSearchParams({ period: p, context: c });
        if (p === 'premarket' && d) params.set('date', d);
        if (refresh) params.set('refresh', 'true');
        fetch(`${API}/api/news?${params}`)
            .then(r => {
                if (r.status === 400) { setAuthMissing(true); setLoading(false); return null; }
                if (!r.ok) throw new Error(`Server error ${r.status}`);
                return r.json();
            })
            .then(data => { if (data) { setNews(data); setLoading(false); fetchPollStatus(); } })
            .catch(err => { setError(err.message); setLoading(false); });
    }

    function setPeriodAndFetch(p) { setPeriod(p); fetchNews(p, context, false, selectedDate); }
    function setContextAndFetch(c) { setContext(c); fetchNews(period, c, false, selectedDate); }
    function setDateAndFetch(d) { setSelectedDate(d); fetchNews(period, context, false, d); }

    function pollNow() {
        setPolling(true);
        fetch(`${API}/api/news-poll-now`, { method: 'POST' })
            .then(() => setTimeout(() => { fetchNews(period, context, true, selectedDate); setPolling(false); }, 12000))
            .catch(() => setPolling(false));
    }

    useEffect(() => {
        fetchPollStatus();
        fetchNews();
    }, []);

    async function exportTitles() {
        const rows = applyFilters(news);
        const text = rows.map(n => `${n.ticker} | ${n.source} | ${n.time} | ${n.title}`).join('\n');
        setExporting(true);
        setExportMsg(null);
        try {
            const params = new URLSearchParams({ date: selectedDate });
            const res = await fetch(`${API}/api/news-files/export-titles?${params}`, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: text,
            });
            if (!res.ok) throw new Error('Export failed');
            const data = await res.json();
            setExportMsg({ ok: true, text: `✓ Saved to ${data.filename}` });
        } catch (err) {
            setExportMsg({ ok: false, text: err.message });
        } finally {
            setExporting(false);
            setTimeout(() => setExportMsg(null), 3000);
        }
    }

    function copyTickers() {
        const tickers = [...new Set(applyFilters(news).map(n => n.ticker))].join(',');
        navigator.clipboard.writeText(tickers)
            .then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })
            .catch(() => {});
    }

    function applyFilters(rows) {
        return rows.filter(n => {
            if (tickerFilter && !n.ticker.toLowerCase().includes(tickerFilter.toLowerCase())) return false;
            if (sourceFilter && !n.source.toLowerCase().includes(sourceFilter.toLowerCase())) return false;
            return true;
        });
    }

    if (authMissing) return (
        <div className="glass-panel news-auth-missing">
            <div className="news-auth-title">Finviz Auth Token Required</div>
            <div className="news-auth-desc">
                Go to <strong>Manager</strong> → Finviz Settings, paste your API token, and save.
            </div>
        </div>
    );

    if (loading) return <div className="loading">Loading News…</div>;
    if (error) return (
        <div className="glass-panel news-auth-missing">
            <div className="news-auth-title">Failed to load news</div>
            <div className="news-auth-desc">{error}</div>
            <button className="news-action-btn" onClick={() => fetchNews(period, context, true)} style={{ marginTop: '12px' }}>Retry</button>
        </div>
    );

    const filtered = applyFilters(news);
    const sources  = [...new Set(news.map(n => n.source).filter(Boolean))].sort();

    const emptyMsg = period === 'premarket'
        ? 'No pre-market news stored yet for this window. The poller runs every 20 min — use ⚡ Poll Now to force an immediate fetch.'
        : 'No news found.';

    return (
        <div className="glass-panel">

            {/* ── Title + actions row ── */}
            <div className="news-header">
                <div className="news-header-left">
                    <div className="news-title">News</div>
                    <div className="news-subtitle">
                        {period === 'premarket'
                            ? (() => { const w = windowFromDate(selectedDate); return <>{w.start} → {w.end}</>; })()
                            : <>Full feed — latest 100 articles from Finviz</>
                        }
                        &nbsp;·&nbsp; {filtered.length} shown
                        {pollStatus && period === 'premarket' && (
                            <span className="news-poll-meta">
                                &nbsp;·&nbsp; DB: {pollStatus.total_stored} stored
                                {pollStatus.last_polled && <> · last polled {pollStatus.last_polled}</>}
                                {pollStatus.error && <span className="news-poll-error"> ⚠ {pollStatus.error}</span>}
                            </span>
                        )}
                    </div>
                </div>
                <div className="news-header-actions">
                    {period === 'premarket' && (
                        <button className="news-action-btn" onClick={pollNow} disabled={polling}
                            title="Fetch now and store into DB">
                            {polling ? '⏳ Polling…' : '⚡ Poll Now'}
                        </button>
                    )}
                    <button className="news-action-btn" onClick={() => fetchNews(period, context, true)}>&#8635; Refresh</button>
                    <button className="news-action-btn" onClick={copyTickers}>{copied ? '✓ Copied!' : '📋 Copy Tickers'}</button>
                    <button
                        className={`news-action-btn${exportMsg?.ok === true ? ' copied' : exportMsg?.ok === false ? ' err' : ''}`}
                        onClick={exportTitles}
                        disabled={exporting}
                        title="Creates today's YYYYMMDD folder in news_files/ if needed and saves the exported titles there"
                    >
                        {exporting ? '⏳ Exporting…' : exportMsg ? exportMsg.text : <>&#8595; Export</>}
                    </button>
                </div>
            </div>

            {/* ── Segmented controls ── */}
            <div className="news-controls">
                <div className="news-seg-group">
                    <span className="news-seg-label">Context</span>
                    <div className="news-seg">
                        <button className={`news-seg-btn${context === 'all' ? ' news-seg-btn--active' : ''}`}
                            onClick={() => setContextAndFetch('all')}>All Stocks</button>
                        <button className={`news-seg-btn${context === 'bulklist' ? ' news-seg-btn--active' : ''}`}
                            onClick={() => setContextAndFetch('bulklist')}>Bulklist</button>
                    </div>
                </div>
                <div className="news-seg-group">
                    <span className="news-seg-label">Period</span>
                    <div className="news-seg">
                        <button className={`news-seg-btn${period === 'full' ? ' news-seg-btn--active' : ''}`}
                            onClick={() => setPeriodAndFetch('full')}>Full Feed</button>
                        <button className={`news-seg-btn${period === 'premarket' ? ' news-seg-btn--active' : ''}`}
                            onClick={() => setPeriodAndFetch('premarket')}>Pre-Market</button>
                    </div>
                </div>
                {period === 'premarket' && (
                    <div className="news-seg-group">
                        <span className="news-seg-label">Session</span>
                        <input
                            type="date"
                            className="news-date-picker"
                            value={selectedDate}
                            max={new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })).toISOString().slice(0, 10)}
                            onChange={e => setDateAndFetch(e.target.value)}
                            title="Select the market close day — shows news from the previous close (4 PM ET) to that morning (9 AM ET)"
                        />
                    </div>
                )}
            </div>

            {/* ── Search filters ── */}
            <div className="news-filters">
                <div className="news-filter-group">
                    <label className="news-filter-label">Ticker</label>
                    <input className="news-filter-input" type="text" value={tickerFilter}
                        onChange={e => setTickerFilter(e.target.value)} placeholder="e.g. NVDA" />
                </div>
                <div className="news-filter-group">
                    <label className="news-filter-label">Source</label>
                    <input className="news-filter-input" type="text" value={sourceFilter}
                        onChange={e => setSourceFilter(e.target.value)}
                        placeholder="e.g. Reuters" list="news-sources-list" />
                    <datalist id="news-sources-list">
                        {sources.map(s => <option key={s} value={s} />)}
                    </datalist>
                </div>
            </div>

            {/* ── Table ── */}
            <div className="table-wrapper">
                <table className="news-table">
                    <thead>
                        <tr>
                            <th className="news-th news-th--ticker">Ticker</th>
                            <th className="news-th news-th--source">Source</th>
                            <th className="news-th news-th--time">Time</th>
                            <th className="news-th news-th--title">Title</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map((item, i) => (
                            <tr key={i} className="news-row">
                                <td className="news-td news-td--ticker" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(item.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{item.ticker}</td>
                                <td className="news-td news-td--source">{item.source}</td>
                                <td className="news-td news-td--time">
                                    <span className="news-date">{item.date}</span>
                                    <span className="news-time">{item.time}</span>
                                </td>
                                <td className="news-td news-td--title">
                                    <a href={item.url} target="_blank" rel="noopener noreferrer"
                                        className="news-link">{item.title}</a>
                                </td>
                            </tr>
                        ))}
                        {filtered.length === 0 && (
                            <tr><td colSpan={4} className="watchlist-empty">{emptyMsg}</td></tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// --- Bulklist View ---

function BulklistView() {
    const [data, setData]             = useState([]);
    const [loading, setLoading]       = useState(true);
    const [error, setError]           = useState(null);
    const [sortConfig, setSortConfig] = useState({ key: 'raw_count', direction: 'desc' });
    const [globalFilter, setGlobalFilter] = useState('');
    const [showCount, setShowCount]   = useState(50);
    const [page, setPage]             = useState(0);
    const [copied, setCopied]         = useState(false);
    const [removing, setRemoving]     = useState(null);
    const [freshnessFilter, setFreshnessFilter] = useState(false);

    const fetchData = () => {
        fetch(`${API}/api/bulklist/cvr`)
            .then(r => { if (!r.ok) throw new Error('Failed to load bulklist'); return r.json(); })
            .then(rows => { setData(rows); setLoading(false); })
            .catch(err => { setError(err.message); setLoading(false); });
    };

    useEffect(() => { fetchData(); }, []);

    if (loading) return <div className="loading">Loading Bulklist...</div>;
    if (error)   return <div className="error">Error: {error}</div>;

    function toggleSort(key) {
        setSortConfig(cur =>
            cur.key === key
                ? { key, direction: cur.direction === 'asc' ? 'desc' : 'asc' }
                : { key, direction: 'desc' }
        );
        setPage(0);
    }

    function sortArrow(key) {
        if (sortConfig.key !== key) return '';
        return sortConfig.direction === 'asc' ? ' ^' : ' v';
    }

    function updateGlobalFilter(val) { setGlobalFilter(val); setPage(0); }
    function updateShowCount(val)    { setShowCount(val); setPage(0); }

    function removeTicker(ticker) {
        setRemoving(ticker);
        fetch(`${API}/api/bulklist/${ticker}`, { method: 'DELETE' })
            .then(() => { setData(prev => prev.filter(r => r.ticker !== ticker)); })
            .catch(() => alert(`Could not remove ${ticker}.`))
            .finally(() => setRemoving(null));
    }

    function copyTickers() {
        const tickers = filteredSorted.map(r => r.ticker).join(',');
        navigator.clipboard.writeText(tickers).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
    }

    const baseFiltered = data
        .filter(row => !globalFilter || row.ticker.toLowerCase().includes(globalFilter.toLowerCase()))
        .sort((a, b) => {
            const mul = sortConfig.direction === 'asc' ? 1 : -1;
            const key = sortConfig.key;
            if (key === 'ticker') return a.ticker.localeCompare(b.ticker) * mul;
            return ((a[key] ?? -Infinity) - (b[key] ?? -Infinity)) * mul;
        });

    const filteredSorted = (() => {
        if (!freshnessFilter) return baseFiltered;
        const withFresh = baseFiltered.filter(r => r.fresh != null);
        const cutoff = Math.max(1, Math.ceil(baseFiltered.length * 0.01));
        const topTickers = new Set(
            [...withFresh].sort((a, b) => (b.fresh ?? 0) - (a.fresh ?? 0))
                          .slice(0, cutoff)
                          .map(r => r.ticker)
        );
        return baseFiltered.filter(r => topTickers.has(r.ticker));
    })();

    const totalPages  = Math.max(1, Math.ceil(filteredSorted.length / showCount));
    const safePage    = Math.min(page, totalPages - 1);
    const visibleRows = filteredSorted.slice(safePage * showCount, (safePage + 1) * showCount);

    return (
        <div className="glass-panel">
            <div className="cvr-header">
                <div className="cvr-header-left">
                    <div className="cvr-title">Bulklist</div>
                    <div className="cvr-subtitle">
                        Trade candidates with CVR (Change of Character, Volume & Relative Strength) footprints. Manage tickers in the Manager tab.
                    </div>
                </div>
                <button className="cvr-copy-btn" onClick={copyTickers}>
                    {copied ? '✓ Copied!' : '📋 Copy Tickers'}
                </button>
            </div>

            <div className="cvr-toolbar">
                <div className="cvr-show">
                    Show&nbsp;
                    <select className="cvr-show-select" value={showCount} onChange={e => updateShowCount(Number(e.target.value))}>
                        {[25, 50, 100, 200].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                </div>
                <button
                    className={`freshness-filter-btn${freshnessFilter ? ' active' : ''}`}
                    onClick={() => { setFreshnessFilter(v => !v); setPage(0); }}
                    title="Show top 20% by Freshness score"
                >
                    Freshness
                </button>
                <span className="cvr-count">{filteredSorted.length} tickers</span>
                <div className="cvr-pagination">
                    <button className="page-nav-btn" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={safePage === 0}>&#8249;</button>
                    <span className="page-indicator">{safePage + 1} / {totalPages}</span>
                    <button className="page-nav-btn" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={safePage >= totalPages - 1}>&#8250;</button>
                </div>
                <div className="cvr-global-filter">
                    <span className="cvr-global-label">Global:</span>
                    <input className="column-filter-input cvr-global-input" type="text" value={globalFilter}
                        onChange={e => updateGlobalFilter(e.target.value)} placeholder="Ticker..." />
                </div>
            </div>

            <div className="table-wrapper">
                <table>
                    <thead>
                        <tr>
                            <th className="watchlist-header-cell">
                                <div className="watchlist-header-stack">
                                    <div style={{ height: '20px' }} />
                                    <button className={`sort-header-btn${sortConfig.key === 'ticker' ? ' active' : ''}`} onClick={() => toggleSort('ticker')}>
                                        TICKER{sortArrow('ticker')}
                                    </button>
                                </div>
                            </th>
                            {CVR_NUM_COLS.map(col => (
                                <th key={col.key} className="watchlist-header-cell">
                                    <div className="watchlist-header-stack">
                                        <div style={{ height: '20px' }} />
                                        <span className="cvr-col-hint" data-tooltip={CVR_COL_HINTS[col.key]}>
                                            <button className={`sort-header-btn${sortConfig.key === col.key ? ' active' : ''}`} onClick={() => toggleSort(col.key)}>
                                                {col.label}{sortArrow(col.key)}
                                            </button>
                                        </span>
                                    </div>
                                </th>
                            ))}
                            {CVR_BOOL_COLS.map(col => (
                                <th key={col} className="watchlist-header-cell cvr-bool-header">
                                    <div className="watchlist-header-stack" style={{ alignItems: 'center' }}>
                                        <div style={{ height: '20px' }} />
                                        <span className="cvr-col-hint" data-tooltip={CVR_COL_HINTS[col]}>
                                            <button className={`sort-header-btn${sortConfig.key === col ? ' active' : ''}`} onClick={() => toggleSort(col)}>
                                                {col}{sortArrow(col)}
                                            </button>
                                        </span>
                                    </div>
                                </th>
                            ))}
                            <th className="watchlist-header-cell" style={{ width: '60px' }}>
                                <div className="watchlist-header-stack">
                                    <div style={{ height: '20px' }} />
                                    <span style={{ fontSize: '0.7rem', opacity: 0.5 }}>REMOVE</span>
                                </div>
                            </th>
                            <th className="padding-cell"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {visibleRows.map(row => (
                            <tr key={row.ticker}>
                                <td className="ticker-cell" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(row.ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{row.ticker}</td>
                                <td>{row.cvr_int ?? '—'}</td>
                                <td>{row.raw_count ?? '—'}</td>
                                <td>{row.hi_conf ?? '—'}</td>
                                <td className={`cvr-fresh ${row.fresh ? 'cvr-fresh--yes' : ''}`}>{row.fresh ?? '—'}</td>
                                <td>{row.c ?? '—'}</td>
                                <td>{row.v ?? '—'}</td>
                                <td>{row.r ?? '—'}</td>
                                {CVR_BOOL_COLS.map(col => (
                                    <td key={col} className="cvr-bool-cell">
                                        {row[col] === true ? <span className="cvr-check">&#10003;</span> : null}
                                    </td>
                                ))}
                                <td style={{ textAlign: 'center' }}>
                                    <button
                                        className="bulklist-remove-btn"
                                        onClick={() => removeTicker(row.ticker)}
                                        disabled={removing === row.ticker}
                                        title={`Remove ${row.ticker}`}
                                    >✕</button>
                                </td>
                                <td className="padding-cell"></td>
                            </tr>
                        ))}
                        {filteredSorted.length === 0 && (
                            <tr>
                                <td colSpan={10 + CVR_BOOL_COLS.length} className="watchlist-empty">
                                    Bulklist is empty. Paste tickers in the Manager tab to add stocks.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// --- Assessed News Files View ---

const RATING_COLORS = {
    'Game Changing':  { bg: 'rgba(251,191,36,0.18)',  border: 'rgba(251,191,36,0.6)',  text: '#fbbf24' },
    'Huge':           { bg: 'rgba(249,115,22,0.18)',  border: 'rgba(249,115,22,0.6)',  text: '#f97316' },
    'Moderate':       { bg: 'rgba(96,165,250,0.15)',  border: 'rgba(96,165,250,0.5)',  text: '#60a5fa' },
    'Less Relevant':  { bg: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.15)',text: '#9ca3af' },
};
const AMPLIFY_COLORS = {
    'Hugely Amplified':    { text: '#f97316' },
    'Moderately Amplified':{ text: '#fbbf24' },
    'Neutral':             { text: '#6b7280' },
};
const SURPRISE_COLORS = {
    'Big Surprise':               { text: '#f97316' },
    'Surprise':                   { text: '#60a5fa' },
    'Not Surprising – Expected':  { text: '#6b7280' },
    'Not Surprising \u2013 Expected': { text: '#6b7280' },
    'Not Surprising ￿d Expected': { text: '#6b7280' },
};
const VALUATION_COLORS = {
    'Yes, a lot':              { text: '#4ade80' },
    'Yes, but not sure how much': { text: '#86efac' },
    'Not sure':                { text: '#fbbf24' },
    'Probably not':            { text: '#9ca3af' },
    'For sure, no':            { text: '#6b7280' },
};

function MultiSelectFilter({ options, selected, onChange, placeholder = 'All' }) {
    const [open, setOpen]     = useState(false);
    const [pos, setPos]       = useState({ top: 0, left: 0, width: 0 });
    const btnRef              = useRef(null);
    const dropRef             = useRef(null);

    // Close on outside click
    useEffect(() => {
        if (!open) return;
        function onDown(e) {
            if (
                btnRef.current  && !btnRef.current.contains(e.target) &&
                dropRef.current && !dropRef.current.contains(e.target)
            ) setOpen(false);
        }
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [open]);

    function handleToggle() {
        if (!open && btnRef.current) {
            const r = btnRef.current.getBoundingClientRect();
            setPos({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 170) });
        }
        setOpen(o => !o);
    }

    function toggle(val) {
        onChange(selected.includes(val) ? selected.filter(v => v !== val) : [...selected, val]);
    }

    const label = selected.length === 0
        ? <span style={{ opacity: 0.45 }}>{placeholder}</span>
        : selected.length === 1
            ? <span style={{ color: 'var(--accent)' }}>{selected[0]}</span>
            : <span style={{ color: 'var(--accent)' }}>{selected.length} selected</span>;

    const dropdown = open && ReactDOM.createPortal(
        <div
            ref={dropRef}
            className="msf-dropdown"
            style={{ position: 'fixed', top: pos.top, left: pos.left, minWidth: pos.width }}
        >
            {options.map(opt => (
                <label key={opt} className="msf-option">
                    <input
                        type="checkbox"
                        className="msf-checkbox"
                        checked={selected.includes(opt)}
                        onChange={() => toggle(opt)}
                    />
                    <span className="msf-option-text">{opt}</span>
                </label>
            ))}
            {selected.length > 0 && (
                <button className="msf-clear" onClick={() => onChange([])}>Clear</button>
            )}
        </div>,
        document.body
    );

    return (
        <div className="msf">
            <button ref={btnRef} className="msf-btn" onClick={handleToggle}>
                <span className="msf-btn-label">{label}</span>
                <span className="msf-arrow">{open ? '\u25b2' : '\u25bc'}</span>
            </button>
            {dropdown}
        </div>
    );
}


function RatingBadge({ value, colorMap, style = {} }) {
    const c = colorMap[value] || { bg: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.15)', text: '#9ca3af' };
    return (
        <span style={{
            background: c.bg || 'transparent',
            border: c.border ? `1px solid ${c.border}` : 'none',
            color: c.text,
            borderRadius: 4, padding: '2px 7px',
            fontSize: '0.7rem', fontWeight: 600,
            whiteSpace: 'nowrap', letterSpacing: '0.3px',
            ...style,
        }}>{value}</span>
    );
}

function AssessedNewsView() {
    const [files, setFiles]           = useState([]);
    const [activeFile, setActiveFile] = useState(null);
    const [rows, setRows]             = useState([]);
    const [loading, setLoading]       = useState(false);
    const [error, setError]           = useState(null);
    const [expandedId, setExpandedId] = useState(null);
    const [sortKey, setSortKey]       = useState('Institutional_Packed_Score');
    const [sortDir, setSortDir]       = useState('desc');
    const [filters, setFilters]       = useState({
        ticker: '', title: '', theme: '',
        rating: [], amplify: [], surprise: [], valuation: [],
        bmv: [], institutional: [], bl: [],
    });
    const [uploading, setUploading]   = useState(false);
    const [pasteModal, setPasteModal] = useState(false);
    const [pasteText, setPasteText]   = useState('');
    const [pasteDate, setPasteDate]   = useState(() => new Date().toISOString().slice(0, 10));
    const [pasteMsg, setPasteMsg]     = useState(null); // {ok, text}
    const [copyMsg, setCopyMsg]       = useState(null); // {key, ok}
    const [tickerColWidth, setTickerColWidth] = useState(68);
    const [tickersCopied, setTickersCopied]   = useState(false);

    function startTickerResize(e) {
        e.preventDefault();
        const startX = e.clientX;
        const startW = tickerColWidth;
        function onMove(ev) { setTickerColWidth(Math.max(40, startW + ev.clientX - startX)); }
        function onUp() { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); }
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }

    function copyAllTickers() {
        const tickers = [...new Set(displayed.map(r => r.Ticker).filter(Boolean))].join(', ');
        navigator.clipboard.writeText(tickers).then(() => {
            setTickersCopied(true);
            setTimeout(() => setTickersCopied(false), 2000);
        });
    }

    // Load file list on mount
    useEffect(() => {
        fetch(`${API}/api/news-files`)
            .then(r => r.json())
            .then(data => {
                setFiles(data);
                if (data.length > 0) loadFile(data[data.length - 1].filename);
            })
            .catch(() => setError('Failed to load file list'));
    }, []);

    function loadFile(filename) {
        setActiveFile(filename);
        setLoading(true);
        setError(null);
        setExpandedId(null);
        fetch(`${API}/api/news-files/${filename.split('/').map(encodeURIComponent).join('/')}`)
            .then(r => { if (!r.ok) throw new Error('Failed to load file'); return r.json(); })
            .then(data => { setRows(data.rows); setLoading(false); })
            .catch(e => { setError(e.message); setLoading(false); });
    }

    async function pasteJson(overwrite = false) {
        let records;
        try {
            records = JSON.parse(pasteText.trim());
        } catch {
            setPasteMsg({ ok: false, text: 'Invalid JSON — please check your input.' });
            return;
        }
        if (!Array.isArray(records) || records.length === 0) {
            setPasteMsg({ ok: false, text: 'JSON must be a non-empty array.' });
            return;
        }
        setUploading(true);
        setPasteMsg(null);
        try {
            const params = new URLSearchParams({ date: pasteDate });
            if (overwrite) params.set('overwrite', 'true');
            let res = await fetch(`${API}/api/news-files/paste-json?${params}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(records),
            });
            if (res.status === 409) {
                if (!window.confirm('A file for this date already exists. Overwrite?')) {
                    setUploading(false);
                    return;
                }
                return pasteJson(true);
            }
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.detail || 'Save failed');
            }
            const data = await res.json();
            setPasteMsg({ ok: true, text: `Saved ${data.size} records → ${data.filename}` });
            // Refresh file list and auto-select the new file
            const listRes = await fetch(`${API}/api/news-files`);
            const listData = await listRes.json();
            setFiles(listData);
            loadFile(data.filename);
            setTimeout(() => { setPasteModal(false); setPasteText(''); setPasteMsg(null); }, 1800);
        } catch (err) {
            setPasteMsg({ ok: false, text: err.message });
        } finally {
            setUploading(false);
        }
    }

    async function copyPrompt(key, label) {
        setCopyMsg({ key, ok: null }); // loading state
        try {
            const res = await fetch(`${API}/api/prompts/${encodeURIComponent(key)}`);
            if (!res.ok) throw new Error('Failed to load prompt');
            const text = await res.text();
            await navigator.clipboard.writeText(text);
            setCopyMsg({ key, ok: true });
        } catch (err) {
            setCopyMsg({ key, ok: false });
        } finally {
            setTimeout(() => setCopyMsg(null), 2500);
        }
    }

    function toggleSort(key) {
        if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
        else { setSortKey(key); setSortDir('desc'); }
    }

    function arrow(key) {
        if (sortKey !== key) return <span style={{ opacity: 0.2 }}> ⇅</span>;
        return sortDir === 'asc' ? ' ▲' : ' ▼';
    }

    // Unique option helpers
    function uniq(field) {
        return [...new Set(rows.map(r => r[field]).filter(Boolean))].sort();
    }

    const displayed = rows
        .filter(r => {
            if (filters.ticker && !r.Ticker?.toLowerCase().includes(filters.ticker.toLowerCase())) return false;
            if (filters.title  && !r.News_Title?.toLowerCase().includes(filters.title.toLowerCase())) return false;
            if (filters.theme  && !r.theme?.toLowerCase().includes(filters.theme.toLowerCase())) return false;
            if (filters.bl.length) {
                const isYes = filters.bl.includes('Yes');
                const isNo  = filters.bl.includes('No');
                if (isYes && !isNo  && !r.in_bulklist) return false;
                if (isNo  && !isYes &&  r.in_bulklist) return false;
            }
            if (filters.rating.length && !filters.rating.includes(r.Rating_Magnitude_Relevance)) return false;
            if (filters.amplify.length && !filters.amplify.includes(r.Amplifying_Factor_Level)) return false;
            if (filters.surprise.length && !filters.surprise.some(s => r.Surprise_Factor_Level?.includes(s))) return false;
            if (filters.valuation.length && !filters.valuation.includes(r.Valuation_Change_Classification)) return false;
            if (filters.bmv.length && !filters.bmv.includes(r.Business_Model_Validation_Flag)) return false;
            if (filters.institutional.length && !filters.institutional.includes(r.Institutional_Classification)) return false;
            return true;
        })
        .sort((a, b) => {
            const av = sortKey === 'Institutional_Packed_Score'
                ? (parseFloat(a[sortKey]) || 0)
                : (a[sortKey] || '');
            const bv = sortKey === 'Institutional_Packed_Score'
                ? (parseFloat(b[sortKey]) || 0)
                : (b[sortKey] || '');
            if (typeof av === 'number') return sortDir === 'asc' ? av - bv : bv - av;
            return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
        });

    function setFilter(k, v) { setFilters(f => ({ ...f, [k]: v })); }
    function clearFilters() { setFilters({ ticker:'', title:'', theme:'', rating:[], amplify:[], surprise:[], valuation:[], bmv:[], institutional:[], bl:[] }); }
    const hasFilters = filters.ticker || filters.title || filters.theme || [filters.rating, filters.amplify, filters.surprise, filters.valuation, filters.bmv, filters.institutional, filters.bl].some(a => a.length > 0);

    const ScoreBar = ({ score }) => {
        const pct = Math.min(100, Math.max(0, parseFloat(score) || 0));
        const color = pct >= 70 ? '#4ade80' : pct >= 40 ? '#fbbf24' : '#9ca3af';
        return (
            <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                <div style={{ width:50, height:5, background:'rgba(255,255,255,0.08)', borderRadius:3, overflow:'hidden' }}>
                    <div style={{ width:`${pct}%`, height:'100%', background:color, borderRadius:3 }} />
                </div>
                <span style={{ fontSize:'0.75rem', fontWeight:700, color }}>{Math.round(pct)}</span>
            </div>
        );
    };

    return (
        <div className="glass-panel">
            {/* Header */}
            <div className="cvr-header" style={{ marginBottom: 14 }}>
                <div className="cvr-header-left">
                    <div className="cvr-title">Assessed News</div>
                    <div className="news-subtitle">{displayed.length} of {rows.length} items</div>
                </div>
                <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                    {hasFilters && (
                        <button className="news-action-btn" onClick={clearFilters}>✕ Clear filters</button>
                    )}
                    {/* Prompt copy buttons */}
                    {[{key:'Prompt_top20', label:'Copy: Top 20 Prompt'}, {key:'Prompt_Json_19factors', label:'Copy: JSON 19 Factors'}].map(({key, label}) => {
                        const state = copyMsg?.key === key ? copyMsg.ok : null;
                        return (
                            <button
                                key={key}
                                className={`news-action-btn news-prompt-btn${state === true ? ' copied' : state === false ? ' err' : ''}`}
                                onClick={() => copyPrompt(key, label)}
                                disabled={copyMsg?.key === key && copyMsg.ok === null}
                                title={label}
                            >
                                {state === null && copyMsg?.key === key ? '⧗ Copying…'
                                    : state === true ? '✓ Copied!'
                                    : state === false ? '✗ Error'
                                    : label}
                            </button>
                        );
                    })}
                    {/* Copy all tickers button */}
                    <button
                        className={`news-action-btn${tickersCopied ? ' copied' : ''}`}
                        onClick={copyAllTickers}
                        title="Copy all visible tickers to clipboard"
                        disabled={displayed.length === 0}
                    >
                        {tickersCopied ? '✓ Tickers copied!' : '⧉ Copy tickers'}
                    </button>
                    {/* Paste JSON button */}
                    <button
                        className="news-action-btn news-upload-btn"
                        onClick={() => { setPasteModal(true); setPasteMsg(null); }}
                        title="Paste a JSON array of assessed news records"
                    >
                        📋 Paste JSON
                    </button>
                    {/* File picker — all supported files, newest first */}
                    {files.length > 0 && (() => {
                        function fileLabel(filename) {
                            // Try to extract a date from the filename for a nicer label
                            const m = filename.match(/(\d{4})(\d{2})(\d{2})/);
                            if (m) {
                                const d = new Date(+m[1], +m[2] - 1, +m[3]);
                                const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                                return `${dateStr}  (${filename})`;
                            }
                            return filename;
                        }
                        // Sort newest first
                        const sorted = [...files].sort((a, b) => b.filename.localeCompare(a.filename));
                        return (
                            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                                <span style={{ fontSize:'0.68rem', fontWeight:700, letterSpacing:'0.8px', textTransform:'uppercase', opacity:0.45 }}>Session</span>
                                <select
                                    className="news-date-picker"
                                    value={activeFile || ''}
                                    onChange={e => e.target.value && loadFile(e.target.value)}
                                    style={{ cursor:'pointer' }}
                                >
                                    {sorted.map(f => (
                                        <option key={f.filename} value={f.filename}>
                                            {fileLabel(f.filename)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        );
                    })()}
                </div>
            </div>

            {loading && <div className="loading">Loading file…</div>}
            {error  && <div className="error">{error}</div>}

            {!loading && !error && (
            <div className="table-wrapper">
                <table className="news-table assessed-table">
                    <colgroup>
                        <col style={{width: 28}} />   {/* BL */}
                        <col style={{width: tickerColWidth}} />   {/* Ticker */}
                        <col />                        {/* Title - takes remaining space */}
                        <col style={{width: 32}} />   {/* Link */}
                        <col style={{width: 115}} />  {/* Rating */}
                        <col style={{width: 145}} />  {/* Amplify */}
                        <col style={{width: 120}} />  {/* Surprise */}
                        <col style={{width: 90}} />   {/* Score */}
                        <col style={{width: 170}} />  {/* Institutional */}
                        <col style={{width: 52}} />   {/* BMV */}
                        <col style={{width: 165}} />  {/* Valuation */}
                        <col style={{width: 120}} />  {/* Theme */}
                        <col style={{width: 28}} />   {/* Expand */}
                    </colgroup>
                    <thead>
                        <tr>
                            {/* Filter row */}
                            <th><MultiSelectFilter options={['Yes','No']} selected={filters.bl} onChange={v => setFilter('bl', v)} placeholder="BL" /></th>
                            <th><input className="news-filter-input" style={{width:'100%', boxSizing:'border-box'}} placeholder="Ticker"
                                value={filters.ticker} onChange={e => setFilter('ticker', e.target.value)} /></th>
                            <th><input className="news-filter-input" style={{width:'100%', boxSizing:'border-box'}} placeholder="Title"
                                value={filters.title} onChange={e => setFilter('title', e.target.value)} /></th>
                            <th />{/* link */}
                            <th><MultiSelectFilter options={uniq('Rating_Magnitude_Relevance')} selected={filters.rating} onChange={v => setFilter('rating', v)} placeholder="Rating" /></th>
                            <th><MultiSelectFilter options={uniq('Amplifying_Factor_Level')} selected={filters.amplify} onChange={v => setFilter('amplify', v)} placeholder="Amplify" /></th>
                            <th><MultiSelectFilter options={uniq('Surprise_Factor_Level')} selected={filters.surprise} onChange={v => setFilter('surprise', v)} placeholder="Surprise" /></th>
                            <th />{/* score */}
                            <th><MultiSelectFilter options={uniq('Institutional_Classification')} selected={filters.institutional} onChange={v => setFilter('institutional', v)} placeholder="Institutional" /></th>
                            <th><MultiSelectFilter options={uniq('Business_Model_Validation_Flag')} selected={filters.bmv} onChange={v => setFilter('bmv', v)} placeholder="BMV" /></th>
                            <th><MultiSelectFilter options={uniq('Valuation_Change_Classification')} selected={filters.valuation} onChange={v => setFilter('valuation', v)} placeholder="Valuation" /></th>
                            <th><input className="news-filter-input" style={{width:'100%', boxSizing:'border-box'}} placeholder="Theme"
                                value={filters.theme} onChange={e => setFilter('theme', e.target.value)} /></th>
                            <th />{/* expand */}
                        </tr>
                        <tr>
                            <th className="news-th assessed-th" style={{width:28, textAlign:'center'}} title="In Bulklist — whether this ticker is on your active watchlist">BL</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Ticker')} style={{cursor:'pointer', position:'relative', userSelect:'none'}} title="Ticker — stock symbol of the company mentioned in the news">
                                Ticker{arrow('Ticker')}
                                <span onMouseDown={e => { e.stopPropagation(); startTickerResize(e); }} style={{position:'absolute', right:0, top:0, bottom:0, width:6, cursor:'col-resize', zIndex:1}} onClick={e => e.stopPropagation()} />
                            </th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('News_Title')} style={{cursor:'pointer'}} title="Title — headline of the news article">Title{arrow('News_Title')}</th>
                            <th className="news-th assessed-th" style={{width:32, textAlign:'center'}} title="Link — open the original news article">🔗</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Rating_Magnitude_Relevance')} style={{cursor:'pointer'}} title="Rating — magnitude and relevance of the news impact on the stock (e.g. Game Changing, Moderate, Minor)">Rating{arrow('Rating_Magnitude_Relevance')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Amplifying_Factor_Level')} style={{cursor:'pointer'}} title="Amplifying Factor — how much the current market context amplifies the news impact (e.g. Hugely Amplified, Neutral, Dampened)">Amplify{arrow('Amplifying_Factor_Level')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Surprise_Factor_Level')} style={{cursor:'pointer'}} title="Surprise Factor — how unexpected the news was relative to market expectations (e.g. Big Surprise, Expected, Anticipated)">Surprise{arrow('Surprise_Factor_Level')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Institutional_Packed_Score')} style={{cursor:'pointer', width:90}} title="Score — composite institutional relevance score (0–100); higher means more likely to drive institutional flow">Score{arrow('Institutional_Packed_Score')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Institutional_Classification')} style={{cursor:'pointer'}} title="Institutional — classification of how relevant this news is to institutional investors (e.g. Highly Inst., Moderately Inst., Retail-Driven)">Institutional{arrow('Institutional_Classification')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Business_Model_Validation_Flag')} style={{cursor:'pointer', width:55}} title="BMV — Business Model Validation; Yes means the news structurally validates the company's long-term business model">BMV{arrow('Business_Model_Validation_Flag')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Valuation_Change_Classification')} style={{cursor:'pointer'}} title="Valuation — direction and magnitude of implied valuation change triggered by the news (e.g. Significant Re-rating, Minor Adjustment)">Valuation{arrow('Valuation_Change_Classification')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('theme')} style={{cursor:'pointer'}} title="Theme — macro or sector theme this news belongs to (e.g. AI Infrastructure, Rates, Energy Transition)">Theme{arrow('theme')}</th>
                            <th className="news-th assessed-th" style={{width:28}} />
                        </tr>
                    </thead>
                    <tbody>
                        {displayed.map((row, i) => {
                            const id = row.Input_News_ID || i;
                            const expanded = expandedId === id;
                            const bmvYes = row.Business_Model_Validation_Flag === 'Yes';
                            return (
                                <React.Fragment key={id}>
                                    <tr
                                        className={`news-row assessed-row${expanded ? ' assessed-row--expanded' : ''}`}
                                        onClick={() => setExpandedId(expanded ? null : id)}
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <td className="news-td" style={{textAlign:'center', verticalAlign:'middle'}}>
                                            {row.in_bulklist
                                                ? <span className="assessed-bl-badge">✓</span>
                                                : <span style={{color:'#1f2937', fontSize:'0.7rem'}}>—</span>}
                                        </td>
                                        <td className="news-td news-td--ticker" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(row.Ticker, r.right, r.top); }} onMouseLeave={hideTickerChart}>{row.Ticker}</td>
                                        <td className="news-td assessed-title">{row.News_Title}</td>
                                        <td className="news-td" style={{textAlign:'center', verticalAlign:'middle'}} onClick={e => e.stopPropagation()}>
                                            {row.url
                                                ? <a href={row.url} target="_blank" rel="noopener noreferrer" className="assessed-link-btn" title={row.url}>↗</a>
                                                : <span style={{color:'#374151', fontSize:'0.7rem'}}>—</span>}
                                        </td>
                                        <td className="news-td assessed-badge-cell">
                                            <RatingBadge value={row.Rating_Magnitude_Relevance} colorMap={RATING_COLORS} />
                                        </td>
                                        <td className="news-td assessed-badge-cell">
                                            <RatingBadge value={row.Amplifying_Factor_Level} colorMap={AMPLIFY_COLORS} />
                                        </td>
                                        <td className="news-td assessed-badge-cell">
                                            <RatingBadge value={row.Surprise_Factor_Level} colorMap={SURPRISE_COLORS} />
                                        </td>
                                        <td className="news-td"><ScoreBar score={row.Institutional_Packed_Score} /></td>
                                        <td className="news-td assessed-inst-cell">{row.Institutional_Classification}</td>
                                        <td className="news-td" style={{textAlign:'center'}}>
                                            {bmvYes
                                                ? <span style={{color:'#4ade80', fontWeight:700, fontSize:'0.78rem'}}>✓ Yes</span>
                                                : <span style={{color:'#4b5563', fontSize:'0.72rem'}}>No</span>}
                                        </td>
                                        <td className="news-td assessed-badge-cell">
                                            <RatingBadge value={row.Valuation_Change_Classification} colorMap={VALUATION_COLORS} />
                                        </td>
                                        <td className="news-td">
                                            {row.theme
                                                ? <span className="assessed-theme-pill">{row.theme}</span>
                                                : <span style={{color:'#374151', fontSize:'0.68rem'}}>—</span>}
                                        </td>
                                        <td className="news-td" style={{textAlign:'center', color:'#6b7280', fontSize:'0.8rem'}}>
                                            {expanded ? '▲' : '▼'}
                                        </td>
                                    </tr>
                                    {expanded && (
                                        <tr className="assessed-detail-row">
                                            <td colSpan={13}>
                                                <div className="assessed-detail">
                                                    {row.Rating_Explanation && (
                                                        <div className="assessed-detail-section">
                                                            <div className="assessed-detail-label">Rating Explanation</div>
                                                            <div className="assessed-detail-text">{row.Rating_Explanation}</div>
                                                        </div>
                                                    )}
                                                    {row.Amplifying_Factor_Explanation && (
                                                        <div className="assessed-detail-section">
                                                            <div className="assessed-detail-label">Amplifying Factor</div>
                                                            <div className="assessed-detail-text">{row.Amplifying_Factor_Explanation}</div>
                                                        </div>
                                                    )}
                                                    {row.Surprise_Factor_Explanation && (
                                                        <div className="assessed-detail-section">
                                                            <div className="assessed-detail-label">Surprise Factor</div>
                                                            <div className="assessed-detail-text">{row.Surprise_Factor_Explanation}</div>
                                                        </div>
                                                    )}
                                                    {row.Institutional_Key_Reasons && (
                                                        <div className="assessed-detail-section">
                                                            <div className="assessed-detail-label">Institutional Key Reasons</div>
                                                            <div className="assessed-detail-text">{row.Institutional_Key_Reasons}</div>
                                                        </div>
                                                    )}
                                                    {row.Valuation_Change_Explanation && (
                                                        <div className="assessed-detail-section">
                                                            <div className="assessed-detail-label">Valuation Explanation</div>
                                                            <div className="assessed-detail-text">{row.Valuation_Change_Explanation}</div>
                                                        </div>
                                                    )}
                                                    {bmvYes && row.Business_Model_Validation_Thesis && row.Business_Model_Validation_Thesis !== 'N/A' && (
                                                        <div className="assessed-detail-section">
                                                            <div className="assessed-detail-label" style={{color:'#4ade80'}}>Business Model Validation Thesis</div>
                                                            <div className="assessed-detail-text">{row.Business_Model_Validation_Thesis}</div>
                                                        </div>
                                                    )}
                                                    {row.Articulable_Thesis_Summary && (
                                                        <div className="assessed-detail-section assessed-detail-section--thesis">
                                                            <div className="assessed-detail-label">📌 Articulable Thesis</div>
                                                            <div className="assessed-detail-text assessed-detail-text--thesis">{row.Articulable_Thesis_Summary}</div>
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            );
                        })}
                        {displayed.length === 0 && (
                            <tr><td colSpan={10} className="watchlist-empty">No rows match the current filters.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>
            )}

            {/* Paste JSON Modal */}
            {pasteModal && ReactDOM.createPortal(
                <div className="paste-modal-overlay" onClick={e => { if (e.target === e.currentTarget) setPasteModal(false); }}>
                    <div className="paste-modal">
                        <div className="paste-modal-header">
                            <span className="paste-modal-title">📋 Paste Assessed News JSON</span>
                            <button className="paste-modal-close" onClick={() => setPasteModal(false)}>✕</button>
                        </div>
                        <p className="paste-modal-hint">
                            Paste a JSON array of assessed-news records. Choose the session date — the file will be saved in the matching <code>YYYYMMDD/</code> folder.
                        </p>
                        <div className="paste-modal-date-row">
                            <label className="paste-modal-date-label" htmlFor="paste-date-input">Session Date</label>
                            <input
                                id="paste-date-input"
                                type="date"
                                className="paste-modal-date-input"
                                value={pasteDate}
                                onChange={e => setPasteDate(e.target.value)}
                            />
                        </div>
                        <textarea
                            className="paste-modal-textarea"
                            placeholder='[{ "Input_News_ID": "1", "Date": "2026-04-02", "Ticker": "AAPL", ... }]'
                            value={pasteText}
                            onChange={e => setPasteText(e.target.value)}
                            spellCheck={false}
                            autoFocus
                        />
                        {pasteMsg && (
                            <div className={`paste-modal-msg ${pasteMsg.ok ? 'ok' : 'err'}`}>
                                {pasteMsg.ok ? '✓' : '✗'} {pasteMsg.text}
                            </div>
                        )}
                        <div className="paste-modal-footer">
                            <button className="paste-modal-cancel" onClick={() => setPasteModal(false)}>Cancel</button>
                            <button
                                className="paste-modal-clear"
                                onClick={() => { setPasteText(''); setPasteMsg(null); }}
                                disabled={!pasteText.trim()}
                            >
                                Clear
                            </button>
                            <button
                                className="paste-modal-submit"
                                onClick={() => pasteJson()}
                                disabled={uploading || !pasteText.trim()}
                            >
                                {uploading ? '⏳ Saving…' : '✓ Load & Save'}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}

// --- Themes Map (replaces Treemap) ---

function moveToColor(value, minMove, maxMove) {
    const BASE   = [26,  26,  46 ];
    const BLUE   = [0,   153, 255];
    const VIOLET = [170, 0,   255];
    if (value >= 0) {
        const t = maxMove > 0 ? Math.min(1, value / maxMove) : 0;
        return `rgb(${Math.round(BASE[0]+(BLUE[0]-BASE[0])*t)},${Math.round(BASE[1]+(BLUE[1]-BASE[1])*t)},${Math.round(BASE[2]+(BLUE[2]-BASE[2])*t)})`;
    } else {
        const t = minMove < 0 ? Math.min(1, value / minMove) : 0;
        return `rgb(${Math.round(BASE[0]+(VIOLET[0]-BASE[0])*t)},${Math.round(BASE[1]+(VIOLET[1]-BASE[1])*t)},${Math.round(BASE[2]+(VIOLET[2]-BASE[2])*t)})`;
    }
}

function moveToTextColor(value) {
    if (value > 0.05)  return '#60c8ff';
    if (value < -0.05) return '#c87dff';
    return 'var(--text-primary)';
}

function TreemapView() {
    const [payload, setPayload]         = React.useState(null);
    const [error, setError]             = React.useState(null);
    const [expandedKey, setExpandedKey] = React.useState(null);
    const [search, setSearch]           = React.useState('');
    const [sortBy, setSortBy]           = React.useState('move'); // 'move' | 'pct'

    React.useEffect(() => {
        fetch(`${API}/api/themes/treemap`)
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .then(setPayload)
            .catch(e => setError(e.message));
    }, []);

    if (error)    return <div className="error-msg">Failed to load: {error}</div>;
    if (!payload) return <div className="loading">Loading themes…</div>;

    const { min_move, max_move, stock_min, stock_max, data } = payload;

    function subAvgPct(sub) {
        const vals = sub.tickers.map(t => t.daily_change).filter(v => v != null);
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    }

    function themeAvgPct(theme) {
        const vals = theme.children.flatMap(sub =>
            sub.tickers.map(t => t.daily_change).filter(v => v != null)
        );
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    }

    function themeSort(theme) { return sortBy === 'pct' ? themeAvgPct(theme) : theme.avg_move; }
    function subSort(sub)     { return sortBy === 'pct' ? subAvgPct(sub)     : sub.avg_move; }

    const q = search.trim().toLowerCase();
    const filtered = (q
        ? data.map(theme => ({
            ...theme,
            children: theme.children.filter(sub =>
                sub.name.toLowerCase().includes(q) ||
                sub.tickers.some(t => t.ticker.toLowerCase().includes(q))
            ),
          })).filter(theme => theme.children.length > 0 || theme.name.toLowerCase().includes(q))
        : data
    )
    .slice()
    .sort((a, b) => themeSort(b) - themeSort(a))
    .map(theme => ({
        ...theme,
        children: theme.children.slice().sort((a, b) => subSort(b) - subSort(a)),
    }));

    const allSubVals = filtered.flatMap(t => t.children.map(sub => subSort(sub)));
    const dispMin = allSubVals.length ? Math.min(...allSubVals) : min_move;
    const dispMax = allSubVals.length ? Math.max(...allSubVals) : max_move;

    function toggleSub(key) {
        setExpandedKey(prev => prev === key ? null : key);
    }

    return (
        <div className="tm-wrapper">
            <div className="tm-header">
                <div className="tm-legend">
                    <span className="tm-legend-label">{sortBy === 'move' ? 'Avg Move' : 'Avg Day %'}</span>
                    <div className="tm-gradient" />
                    <div className="tm-legend-ticks">
                        <span style={{ color: '#c87dff' }}>{dispMin.toFixed(2)}{sortBy === 'pct' ? '%' : ''}</span>
                        <span style={{ opacity: 0.45 }}>0</span>
                        <span style={{ color: '#60c8ff' }}>+{dispMax.toFixed(2)}{sortBy === 'pct' ? '%' : ''}</span>
                    </div>
                </div>

                <div className="tm-sort-toggle">
                    <span className="tm-sort-label">Sort</span>
                    <button
                        className={`tm-sort-btn${sortBy === 'move' ? ' tm-sort-btn--active' : ''}`}
                        onClick={() => { setSortBy('move'); setExpandedKey(null); }}
                    >Move</button>
                    <button
                        className={`tm-sort-btn${sortBy === 'pct' ? ' tm-sort-btn--active' : ''}`}
                        onClick={() => { setSortBy('pct'); setExpandedKey(null); }}
                    >% Day</button>
                </div>

                <input
                    className="tm-search"
                    placeholder="Search themes or tickers…"
                    value={search}
                    onChange={e => { setSearch(e.target.value); setExpandedKey(null); }}
                />
            </div>

            <div className="tm-scroll">
                {filtered.map((theme, ti) => {
                    const themeVal      = sortBy === 'pct' ? themeAvgPct(theme) : theme.avg_move;
                    const themeColor    = moveToColor(themeVal, dispMin, dispMax);
                    const themeTxtColor = moveToTextColor(themeVal);
                    const themeSign     = themeVal >= 0 ? '+' : '';
                    const themeLabel    = sortBy === 'pct'
                        ? `${themeSign}${themeVal.toFixed(2)}%`
                        : `${themeSign}${themeVal.toFixed(4)}`;
                    return (
                        <div key={ti} className="tm-theme-block">
                            <div className="tm-theme-header" style={{ borderLeftColor: themeColor }}>
                                <span className="tm-theme-name">{theme.name}</span>
                                <span className="tm-theme-move" style={{ color: themeTxtColor }}>{themeLabel}</span>
                                <span className="tm-theme-count">{theme.children.length} subtemas</span>
                            </div>

                            <div className="tm-subs">
                                {theme.children.map((sub, si) => {
                                    const key      = `${ti}:${si}`;
                                    const isOpen   = expandedKey === key;
                                    const subVal   = sortBy === 'pct' ? subAvgPct(sub) : sub.avg_move;
                                    const bgColor  = moveToColor(subVal, dispMin, dispMax);
                                    const subSign  = subVal >= 0 ? '+' : '';
                                    const subLabel = sortBy === 'pct'
                                        ? `${subSign}${subVal.toFixed(2)}%`
                                        : `${subSign}${subVal.toFixed(4)}`;
                                    return (
                                        <React.Fragment key={si}>
                                            <button
                                                className={`tm-sub-pill${isOpen ? ' tm-sub-pill--open' : ''}`}
                                                style={{
                                                    borderColor: isOpen ? bgColor : 'rgba(255,255,255,0.1)',
                                                    background:  isOpen ? `${bgColor}22` : `${bgColor}11`,
                                                }}
                                                onClick={() => toggleSub(key)}
                                            >
                                                <span className="tm-sub-dot" style={{ background: bgColor }} />
                                                <span className="tm-sub-name">{sub.name}</span>
                                                <span className="tm-sub-move" style={{ color: moveToTextColor(subVal) }}>
                                                    {subLabel}
                                                </span>
                                                <span className="tm-sub-count">{sub.ticker_count}</span>
                                                <span className="tm-sub-chevron">{isOpen ? '▲' : '▼'}</span>
                                            </button>

                                            {isOpen && (
                                                <div className="tm-ticker-panel" style={{ borderColor: `${bgColor}44` }}>
                                                    <div className="tm-ticker-grid">
                                                        {sub.tickers
                                                            .slice()
                                                            .sort((a, b) => {
                                                                const av = sortBy === 'pct' ? (a.daily_change ?? 0) : (a.move ?? 0);
                                                                const bv = sortBy === 'pct' ? (b.daily_change ?? 0) : (b.move ?? 0);
                                                                return bv - av;
                                                            })
                                                            .map(t => {
                                                                const tc  = moveToColor(t.move ?? 0, stock_min, stock_max);
                                                                const ms  = t.move != null ? `${t.move >= 0 ? '+' : ''}${t.move.toFixed(4)}` : '—';
                                                                const ds  = t.daily_change != null ? `${t.daily_change >= 0 ? '+' : ''}${t.daily_change.toFixed(2)}%` : '—';
                                                                return (
                                                                    <div
                                                                        key={t.ticker}
                                                                        className="tm-ticker-chip"
                                                                        style={{ borderColor: `${tc}55`, background: `${tc}14` }}
                                                                        onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); showTickerChart(t.ticker, r.right, r.top); }}
                                                                        onMouseLeave={hideTickerChart}
                                                                    >
                                                                        <span className="tm-ticker-sym">{t.ticker}</span>
                                                                        <span className="tm-ticker-move" style={{ color: moveToTextColor(t.move ?? 0) }}>{ms}</span>
                                                                        <span className="tm-ticker-day"  style={{ color: moveToTextColor(t.daily_change ?? 0) }}>{ds}</span>
                                                                    </div>
                                                                );
                                                            })}
                                                    </div>
                                                </div>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
                {filtered.length === 0 && (
                    <div style={{ textAlign: 'center', opacity: 0.4, padding: '3rem', fontSize: '0.9rem' }}>
                        Nenhum tema/subtema encontrado para "{search}".
                    </div>
                )}
            </div>
        </div>
    );
}

// --- App ---

function App() {
    const [view, setView] = useState('themes');
    const [chartPopup, setChartPopup] = useState(null);

    useEffect(() => {
        _registerChartSetter(setChartPopup);
        fetch(`${API}/api/stocks?skip=0&limit=10000`)
            .then(r => r.json())
            .then(stocks => {
                TICKER_INFO_MAP = {};
                stocks.forEach(s => {
                    TICKER_INFO_MAP[s.ticker] = { id: s.id, name: s.name, sector: s.industry_sector, price: s.price, daily_change: s.daily_change };
                });
            })
            .catch(() => {});
        return () => _registerChartSetter(null);
    }, []);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
            <div className="app-header">
                <span className="app-title"><img src="favicon.png" alt="" style={{ width: 20, height: 20, marginRight: 8, verticalAlign: 'middle', position: 'relative', top: -1 }} />Phenomena — Terminal</span>
                <Nav activeView={view} onNavigate={setView} />
                <button
                    className={`gear-btn${view === 'manager' ? ' active' : ''}`}
                    onClick={() => setView('manager')}
                    title="Manager"
                >
                    ⚙
                </button>
            </div>
            <div className="app-content">
                <div className="view-wrapper">
                    {view === 'watchlist' && <WatchlistView />}
                    {view === 'themes' && <FVThemesView />}
                    {view === 'myThemes' && <MyThemesView />}
                    {view === 'manager' && <ManagerView />}
                    {view === 'treemap' && <TreemapView />}
                    {view === 'news' && <NewsView />}
                    {view === 'bulklist' && <BulklistView />}
                    {view === 'cvr' && <CVRDetailView />}
                    {view === 'assessed' && <AssessedNewsView />}
                    {view === 'customlist' && <CustomListView />}
                </div>
            </div>
            {chartPopup && <TickerChartPopup ticker={chartPopup.ticker} x={chartPopup.x} y={chartPopup.y} />}
        </div>
    );
}

// --- Custom List View ---

function CustomListView() {
    const [pasteText, setPasteText]         = useState('');
    const [stocks, setStocks]               = useState([]);
    const [tickerMap, setTickerMap]         = useState({});
    const [userTickerMap, setUserTickerMap] = useState({});
    const [themesLoaded, setThemesLoaded]   = useState(false);
    const [loading, setLoading]             = useState(false);
    const [error, setError]                 = useState(null);
    const [tooltip, setTooltip]             = useState(null);
    const [sortConfig, setSortConfig]       = useState({ key: 'ticker', direction: 'asc' });
    const [filters, setFilters]             = useState(createInitialFilters);
    const [showCount, setShowCount]         = useState(50);
    const [page, setPage]                   = useState(0);
    const [globalFilter, setGlobalFilter]   = useState('');
    const [copied, setCopied]               = useState(false);
    const [colVis, setColVis]               = useState(() => ({ ...CUSTOM_LIST_VISIBILITY }));
    const [showPicker, setShowPicker]       = useState(false);
    const [collapsed, setCollapsed]         = useState(false);
    const [notFound, setNotFound]           = useState([]);

    // Load themes once on mount for color maps
    useEffect(() => {
        Promise.all([
            fetch(`${API}/api/themes`).then(r => r.ok ? r.json() : []).catch(() => []),
            fetch(`${API}/api/user-themes`).then(r => r.ok ? r.json() : []).catch(() => []),
        ]).then(([themes, userThemes]) => {
            COLOR_MAPS = buildColorMaps(themes);
            USER_COLOR_MAPS = buildUserColorMaps(userThemes);
            setTickerMap(buildTickerThemeMap(themes));
            setUserTickerMap(buildUserTickerMap(userThemes));
            setThemesLoaded(true);
        });
    }, []);

    function parseTickers(text) {
        return [...new Set(
            text.split(/[\s,;\n\r]+/)
                .map(t => t.trim().toUpperCase())
                .filter(t => t.length > 0)
        )];
    }

    function loadTickers() {
        const tickers = parseTickers(pasteText);
        if (tickers.length === 0) return;
        setLoading(true);
        setError(null);
        fetch(`${API}/api/stocks/by-tickers`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers }),
        })
            .then(r => { if (!r.ok) throw new Error('Failed to load stocks'); return r.json(); })
            .then(data => {
                const found = new Set(data.map(s => s.ticker));
                setNotFound(tickers.filter(t => !found.has(t)));
                setStocks(data);
                setLoading(false);
                setCollapsed(true);
                setPage(0);
            })
            .catch(err => { setError(err.message); setLoading(false); });
    }

    function clearAll() {
        setStocks([]);
        setPasteText('');
        setNotFound([]);
        setCollapsed(false);
        setPage(0);
    }

    const rows = stocks.map(stock => {
        const info     = tickerMap[stock.ticker];
        const userInfo = userTickerMap[stock.ticker];
        return {
            ...stock,
            fvThemes:    info     ? [...info.themes]     : [],
            fvSubthemes: info     ? info.subthemes       : [],
            myThemes:    userInfo ? [...userInfo.themes] : [],
            mySubthemes: userInfo ? userInfo.subthemes   : [],
        };
    });

    const visibleColumns = ALL_WATCHLIST_COLUMNS.filter(c => colVis[c.key] && !c.groupEps);

    const filteredSorted = rows
        .filter(stock => {
            if (globalFilter && !stock.ticker.toLowerCase().includes(globalFilter.toLowerCase())) return false;
            return ALL_WATCHLIST_COLUMNS.every(col =>
                col.key === 'ticker' ? true : matchesWatchlistFilter(stock, col, filters[col.key])
            );
        })
        .sort((a, b) => compareWatchlistValues(a, b, sortConfig.key, sortConfig.direction));

    const totalPages  = Math.max(1, Math.ceil(filteredSorted.length / showCount));
    const safePage    = Math.min(page, totalPages - 1);
    const visibleRows = filteredSorted.slice(safePage * showCount, (safePage + 1) * showCount);

    function toggleSort(key) {
        setSortConfig(cur =>
            cur.key === key
                ? { key, direction: cur.direction === 'asc' ? 'desc' : 'asc' }
                : { key, direction: 'asc' }
        );
        setPage(0);
    }

    function sortArrow(key) {
        if (sortConfig.key !== key) return '';
        return sortConfig.direction === 'asc' ? ' ▲' : ' ▼';
    }

    function updateTextFilter(key, value) { setFilters(cur => ({ ...cur, [key]: value })); setPage(0); }
    function updateNumberFilter(key, bound, value) { setFilters(cur => ({ ...cur, [key]: { ...cur[key], [bound]: value } })); setPage(0); }
    function updateGlobalFilter(value) { setGlobalFilter(value); setPage(0); }

    function copyTickers() {
        const tickers = filteredSorted.map(r => r.ticker).join(',');
        navigator.clipboard.writeText(tickers).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
    }

    function renderHeader(col) {
        if (col.groupRev) {
            const visRevCols = visibleColumns.filter(c => c.groupRev);
            const posInVis = visRevCols.indexOf(col);
            const isFirst = posInVis === 0;
            const isLast  = posInVis === visRevCols.length - 1;
            const isOnly  = visRevCols.length === 1;
            const cls = isOnly ? 'rev-group-first rev-group-last' : isFirst ? 'rev-group-first' : isLast ? 'rev-group-last' : 'rev-group-mid';
            const epsKey = col.key.replace('rev_growth', 'eps_growth');
            return (
                <th key={col.key} className={`watchlist-header-cell watchlist-header-cell--rev ${cls}`}>
                    <div className="watchlist-header-stack">
                        {isFirst ? <div className="rev-group-label">Rev QoY</div> : <div style={{ height: '14px' }} />}
                        <div className="column-filter-range">
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[col.key].min} onChange={e => updateNumberFilter(col.key, 'min', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Min" />
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[col.key].max} onChange={e => updateNumberFilter(col.key, 'max', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Max" />
                        </div>
                        <button type="button" className={`sort-header-btn${sortConfig.key === col.key ? ' active' : ''}`} onClick={() => toggleSort(col.key)}>
                            {col.label}{sortArrow(col.key)}
                        </button>
                        {isFirst ? <div className="rev-group-label" style={{ marginTop: '4px' }}>EPS QoY</div> : <div style={{ height: '18px' }} />}
                        <div className="column-filter-range">
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[epsKey].min} onChange={e => updateNumberFilter(epsKey, 'min', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Min" />
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal" value={filters[epsKey].max} onChange={e => updateNumberFilter(epsKey, 'max', e.target.value)} onClick={e => e.stopPropagation()} placeholder="Max" />
                        </div>
                        <button type="button" className={`sort-header-btn${sortConfig.key === epsKey ? ' active' : ''}`} onClick={() => toggleSort(epsKey)}>
                            {col.label}{sortArrow(epsKey)}
                        </button>
                    </div>
                </th>
            );
        }
        return (
            <th key={col.key} className={`watchlist-header-cell${col.key === 'industry_sector' || col.key === 'industry' ? ' watchlist-header-cell--compact' : ''}`}>
                <div className="watchlist-header-stack">
                    {col.key === 'ticker' ? (
                        <div style={{ height: '20px' }} />
                    ) : col.filterType === 'number' ? (
                        <div className="column-filter-range">
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal"
                                value={filters[col.key].min} onChange={e => updateNumberFilter(col.key, 'min', e.target.value)}
                                onClick={e => e.stopPropagation()} placeholder="Min" />
                            <input className="column-filter-input column-filter-input--number" type="text" inputMode="decimal"
                                value={filters[col.key].max} onChange={e => updateNumberFilter(col.key, 'max', e.target.value)}
                                onClick={e => e.stopPropagation()} placeholder="Max" />
                        </div>
                    ) : col.filterType === 'boolean' ? (
                        <select className="column-filter-input column-filter-input--bool" value={filters[col.key]} onChange={e => { setFilters(cur => ({ ...cur, [col.key]: e.target.value })); setPage(0); }} onClick={e => e.stopPropagation()}>
                            <option value="all">All</option>
                            <option value="yes">Yes</option>
                            <option value="no">No</option>
                        </select>
                    ) : (
                        <input className="column-filter-input" type="text" value={filters[col.key]} onChange={e => updateTextFilter(col.key, e.target.value)} onClick={e => e.stopPropagation()} placeholder={col.placeholder} />
                    )}
                    <button type="button" className={`sort-header-btn${sortConfig.key === col.key ? ' active' : ''}`} onClick={() => toggleSort(col.key)}>
                        {col.label}{sortArrow(col.key)}
                    </button>
                </div>
            </th>
        );
    }

    return (
        <div className="glass-panel">
            {tooltip && <TickerTooltip text={tooltip.text} x={tooltip.x} y={tooltip.y} />}
            <div className="cvr-header">
                <div className="cvr-header-left">
                    <div className="cvr-title">Custom List</div>
                    <div className="cvr-subtitle">Paste a list of tickers to view them as a watchlist.</div>
                </div>
                {stocks.length > 0 && (
                    <button className="cvr-copy-btn" onClick={copyTickers}>
                        {copied ? '✓ Copied!' : '📋 Copy Tickers'}
                    </button>
                )}
            </div>

            {/* Paste panel */}
            <div className="custom-list-paste-panel">
                {!collapsed ? (
                    <>
                        <textarea
                            className="custom-list-textarea"
                            value={pasteText}
                            onChange={e => setPasteText(e.target.value)}
                            placeholder="Paste tickers separated by commas, spaces, or newlines&#10;e.g. AAPL, MSFT, TSLA"
                            rows={4}
                        />
                        <div className="custom-list-paste-actions">
                            <button className="custom-list-load-btn" onClick={loadTickers} disabled={loading || !pasteText.trim()}>
                                {loading ? 'Loading...' : 'Load'}
                            </button>
                            {stocks.length > 0 && (
                                <button className="custom-list-clear-btn" onClick={clearAll}>Clear</button>
                            )}
                        </div>
                    </>
                ) : (
                    <div className="custom-list-collapsed-bar">
                        <span className="custom-list-collapsed-info">
                            {stocks.length} ticker{stocks.length !== 1 ? 's' : ''} loaded
                            {notFound.length > 0 && <span className="custom-list-not-found"> · {notFound.length} not found: {notFound.join(', ')}</span>}
                        </span>
                        <div style={{ display: 'flex', gap: 8 }}>
                            <button className="custom-list-clear-btn" onClick={() => setCollapsed(false)}>Edit</button>
                            <button className="custom-list-clear-btn" onClick={clearAll}>Clear</button>
                        </div>
                    </div>
                )}
                {error && <div className="custom-list-error">{error}</div>}
                {!collapsed && notFound.length > 0 && (
                    <div className="custom-list-not-found-msg">Not in DB: {notFound.join(', ')}</div>
                )}
            </div>

            {stocks.length > 0 && (
                <>
                    <div className="cvr-toolbar">
                        <div className="cvr-show">
                            Show&nbsp;
                            <select className="cvr-show-select" value={showCount} onChange={e => { setShowCount(Number(e.target.value)); setPage(0); }}>
                                {[25, 50, 100, 200].map(n => <option key={n} value={n}>{n}</option>)}
                            </select>
                        </div>
                        <span className="cvr-count">{filteredSorted.length} tickers</span>
                        <div className="cvr-pagination">
                            <button className="page-nav-btn" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={safePage === 0}>&#8249;</button>
                            <span className="page-indicator">{safePage + 1} / {totalPages}</span>
                            <button className="page-nav-btn" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={safePage >= totalPages - 1}>&#8250;</button>
                        </div>
                        <div className="cvr-global-filter">
                            <span className="cvr-global-label">Ticker:</span>
                            <input className="column-filter-input cvr-global-input" type="text" value={globalFilter} onChange={e => updateGlobalFilter(e.target.value)} placeholder="Search..." />
                        </div>
                        <div style={{ position: 'relative' }}>
                            <button className="col-picker-btn" onClick={() => setShowPicker(p => !p)}>⚙ Columns</button>
                            {showPicker && (
                                <div className="col-picker-panel">
                                    {COLUMN_GROUPS.map(group => {
                                        const groupCols = ALL_WATCHLIST_COLUMNS.filter(c => c.group === group.key);
                                        const isRevGroup = group.key === 'revenue';
                                        if (isRevGroup) {
                                            const revCols = groupCols.filter(c => c.groupRev);
                                            const allRevOn = revCols.every(c => colVis[c.key]);
                                            return (
                                                <div key={group.key} className="col-picker-group">
                                                    <div className="col-picker-group-label">{group.label}</div>
                                                    <label className="col-picker-row">
                                                        <input type="checkbox" checked={allRevOn} onChange={e => setColVis(v => Object.fromEntries(revCols.map(c => [c.key, e.target.checked]).concat(Object.entries(v).filter(([k]) => !revCols.find(c => c.key === k)))))} />
                                                        <span>Rev + EPS QoY (Q1–Q4)</span>
                                                    </label>
                                                </div>
                                            );
                                        }
                                        return (
                                            <div key={group.key} className="col-picker-group">
                                                <div className="col-picker-group-label">{group.label}</div>
                                                {groupCols.map(col => (
                                                    <label key={col.key} className="col-picker-row">
                                                        <input type="checkbox" checked={!!colVis[col.key]} disabled={col.key === 'ticker'}
                                                            onChange={e => setColVis(v => ({ ...v, [col.key]: e.target.checked }))} />
                                                        <span>{col.label}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="table-wrapper">
                        <table>
                            <thead>
                                <tr>
                                    {visibleColumns.map(col => renderHeader(col))}
                                    <th className="padding-cell"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {visibleRows.map(stock => (
                                    <tr key={stock.id}>
                                        {visibleColumns.map(col => renderWatchlistCell(stock, col, visibleColumns, setTooltip))}
                                        <td className="padding-cell"></td>
                                    </tr>
                                ))}
                                {visibleRows.length === 0 && (
                                    <tr>
                                        <td colSpan={visibleColumns.length + 1} className="watchlist-empty">No stocks match the current filter.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
