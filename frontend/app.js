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
                className={`nav-btn${activeView === 'manager' ? ' active' : ''}`}
                onClick={() => onNavigate('manager')}
            >
                Manager
            </button>
            <button
                className={`nav-btn${activeView === 'treemap' ? ' active' : ''}`}
                onClick={() => onNavigate('treemap')}
            >
                Treemap
            </button>
            <button
                className={`nav-btn${activeView === 'news' ? ' active' : ''}`}
                onClick={() => onNavigate('news')}
            >
                News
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

const WATCHLIST_SORTABLE_COLUMNS = [
    { key: 'ticker', label: 'Ticker', filterType: 'text', placeholder: 'Type...' },
    { key: 'name',   label: 'Name',   filterType: 'text', placeholder: 'Type...' },
    { key: 'price', label: 'Price', filterType: 'number' },
    { key: 'daily_change', label: 'Daily Chg', filterType: 'number' },
    { key: 'industry_sector', label: 'Sector', filterType: 'text', placeholder: 'Type...' },
    { key: 'industry', label: 'Industry', filterType: 'text', placeholder: 'Type...' },
    { key: 'atr_multiples', label: 'ATR Mult', filterType: 'number' },
    { key: 'atr_14', label: 'ATR 14', filterType: 'number' },
    { key: 'adr_20', label: 'ADR 20', filterType: 'number' },
    { key: 'sma_10', label: 'SMA 10', filterType: 'number' },
    { key: 'sma_20', label: 'SMA 20', filterType: 'number' },
    { key: 'sma_50', label: 'SMA 50', filterType: 'number' },
    { key: 'fvThemes', label: 'FV Themes', filterType: 'text', placeholder: 'Theme...' },
    { key: 'fvSubthemes', label: 'FV Subthemes', filterType: 'text', placeholder: 'Theme...' },
    { key: 'myThemes', label: 'My Themes', filterType: 'text', placeholder: 'Theme...' },
    { key: 'mySubthemes', label: 'My Subthemes', filterType: 'text', placeholder: 'Theme...' },
    { key: 'revenue_growths', label: 'Rev QoY', filterType: 'text', placeholder: 'Type...' },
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
        case 'revenue_growths':
            return [
                stock.rev_growth_q1,
                stock.rev_growth_q2,
                stock.rev_growth_q3,
                stock.rev_growth_q4,
            ].map(formatRatioPct).join(' ');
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
        WATCHLIST_SORTABLE_COLUMNS.map(column => [
            column.key,
            column.filterType === 'number' ? { min: '', max: '' } : ''
        ])
    );
}

function matchesWatchlistFilter(stock, column, filterValue) {
    const value = getWatchlistValue(stock, column.key);

    if (column.filterType === 'number') {
        const numericValue = typeof value === 'number' ? value : Number(value);
        if (Number.isNaN(numericValue)) return false;

        const minValue = filterValue.min.trim();
        const maxValue = filterValue.max.trim();

        if (minValue) {
            const min = Number(minValue);
            if (Number.isNaN(min) || numericValue < min) return false;
        }

        if (maxValue) {
            const max = Number(maxValue);
            if (Number.isNaN(max) || numericValue > max) return false;
        }

        return true;
    }

    const text = filterValue.trim().toLowerCase();
    if (!text) return true;
    return (value || '').toString().toLowerCase().includes(text);
}

function WatchlistView() {
    const [allStocks, setAllStocks]       = useState([]);
    const [tickerMap, setTickerMap]       = useState({});
    const [userTickerMap, setUserTickerMap] = useState({});
    const [loading, setLoading]           = useState(true);
    const [error, setError]               = useState(null);
    const [tooltip, setTooltip]           = useState(null);
    const [sortConfig, setSortConfig]     = useState({ key: 'ticker', direction: 'asc' });
    const [filters, setFilters]           = useState(createInitialFilters);
    const [showCount, setShowCount]       = useState(50);
    const [page, setPage]                 = useState(0);
    const [globalFilter, setGlobalFilter] = useState('');
    const [copied, setCopied]             = useState(false);

    useEffect(() => {
        setLoading(true);
        Promise.all([
            fetch(`${API}/api/stocks?skip=0&limit=10000`).then(r => { if (!r.ok) throw new Error('Failed to load stocks'); return r.json(); }),
            fetch(`${API}/api/themes`).then(r => { if (!r.ok) throw new Error('Failed to load themes'); return r.json(); }),
            fetch(`${API}/api/user-themes`).then(r => { if (!r.ok) throw new Error('Failed to load user themes'); return r.json(); }),
        ])
            .then(([stocks, themes, userThemes]) => {
                COLOR_MAPS = buildColorMaps(themes);
                USER_COLOR_MAPS = buildUserColorMaps(userThemes);
                setAllStocks(stocks);
                setTickerMap(buildTickerThemeMap(themes));
                setUserTickerMap(buildUserTickerMap(userThemes));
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

    const filteredSorted = rows
        .filter(stock => {
            if (globalFilter && !stock.ticker.toLowerCase().includes(globalFilter.toLowerCase())) return false;
            return WATCHLIST_SORTABLE_COLUMNS.every(col =>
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
                <span className="cvr-count">{filteredSorted.length} tickers</span>
                <div className="cvr-pagination">
                    <button className="page-nav-btn" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={safePage === 0}>&#8249;</button>
                    <span className="page-indicator">{safePage + 1} / {totalPages}</span>
                    <button className="page-nav-btn" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={safePage >= totalPages - 1}>&#8250;</button>
                </div>
                <div className="cvr-global-filter">
                    <span className="cvr-global-label">Ticker:</span>
                    <input
                        className="column-filter-input cvr-global-input"
                        type="text"
                        value={globalFilter}
                        onChange={e => updateGlobalFilter(e.target.value)}
                        placeholder="Search..."
                    />
                </div>
            </div>
            <div className="table-wrapper">
                <table>
                    <thead>
                        <tr>
                            {WATCHLIST_SORTABLE_COLUMNS.map(column => (
                                <th
                                    key={column.key}
                                    className={`watchlist-header-cell${column.key === 'industry_sector' || column.key === 'industry' ? ' watchlist-header-cell--compact' : ''}`}
                                >
                                    <div className="watchlist-header-stack">
                                        {column.key === 'ticker' ? (
                                            <div style={{ height: '20px' }} />
                                        ) : column.filterType === 'number' ? (
                                            <div className="column-filter-range">
                                                <input
                                                    className="column-filter-input column-filter-input--number"
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={filters[column.key].min}
                                                    onChange={e => updateNumberFilter(column.key, 'min', e.target.value)}
                                                    onClick={e => e.stopPropagation()}
                                                    placeholder="Min"
                                                />
                                                <input
                                                    className="column-filter-input column-filter-input--number"
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={filters[column.key].max}
                                                    onChange={e => updateNumberFilter(column.key, 'max', e.target.value)}
                                                    onClick={e => e.stopPropagation()}
                                                    placeholder="Max"
                                                />
                                            </div>
                                        ) : (
                                            <input
                                                className="column-filter-input"
                                                type="text"
                                                value={filters[column.key]}
                                                onChange={e => updateTextFilter(column.key, e.target.value)}
                                                onClick={e => e.stopPropagation()}
                                                placeholder={column.placeholder}
                                            />
                                        )}
                                        <button
                                            type="button"
                                            className={`sort-header-btn${sortConfig.key === column.key ? ' active' : ''}`}
                                            onClick={() => toggleSort(column.key)}
                                        >
                                            {column.label}{sortArrow(column.key)}
                                        </button>
                                    </div>
                                </th>
                            ))}
                            <th className="padding-cell"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {visibleRows.map(stock => {
                            const chgClass = stock.daily_change > 0 ? 'positive' : stock.daily_change < 0 ? 'negative' : '';
                            const themes      = stock.fvThemes;
                            const subthemes   = stock.fvSubthemes;
                            const userThemes  = stock.myThemes;
                            const userSubthemes = stock.mySubthemes;
                            const revenueGrowths = [
                                stock.rev_growth_q1,
                                stock.rev_growth_q2,
                                stock.rev_growth_q3,
                                stock.rev_growth_q4,
                            ];
                            return (
                                <tr key={stock.id}>
                                    <td className="ticker-cell">
                                        <div className="ticker-cell-wrapper">
                                            {stock.description ? (
                                                <span
                                                    className="info-icon"
                                                    onMouseEnter={e => {
                                                        const rect = e.currentTarget.getBoundingClientRect();
                                                        setTooltip({ text: stock.description, x: rect.left, y: rect.bottom + 8 });
                                                    }}
                                                    onMouseLeave={() => setTooltip(null)}
                                                >i</span>
                                            ) : <span className="info-icon-placeholder"></span>}
                                            <span className="ticker-label">{stock.ticker}</span>
                                        </div>
                                    </td>
                                    <td className="watchlist-cell--name">{stock.name || '—'}</td>
                                    <td>${formatNum(stock.price)}</td>
                                    <td className={chgClass}>{formatPct(stock.daily_change)}</td>
                                    <td className="watchlist-cell--compact">{stock.industry_sector || 'N/A'}</td>
                                    <td className="watchlist-cell--compact">{stock.industry || 'N/A'}</td>
                                    <td>{formatNum(stock.atr_multiples)}</td>
                                    <td>{formatNum(stock.atr_14)}</td>
                                    <td>{formatPct(stock.adr_20)}</td>
                                    <td>{formatNum(stock.sma_10)}</td>
                                    <td>{formatNum(stock.sma_20)}</td>
                                    <td>{formatNum(stock.sma_50)}</td>
                                    <td className="tags-cell tags-cell--fv-themes">
                                        <div className="tag-list tag-list--stacked-compact">
                                            {themes.length > 0
                                                ? themes.map(t => <span key={t} className="tag tag--compact" style={colorStyle(themeColor(t))}>{t}</span>)
                                                : <span className="tag-empty">—</span>}
                                        </div>
                                    </td>
                                    <td className="tags-cell tags-cell--fv-themes">
                                        <div className="tag-list tag-list--stacked-compact">
                                            {subthemes.length > 0
                                                ? subthemes.map((s, i) => <span key={i} className="tag tag--compact" style={colorStyle(subthemeColor(s))}>{s}</span>)
                                                : <span className="tag-empty">—</span>}
                                        </div>
                                    </td>
                                    <td className="tags-cell">
                                        <div className="tag-list">
                                            {userThemes.length > 0
                                                ? userThemes.map(t => <span key={t} className="tag" style={colorStyle(userThemeColor(t))}>{t}</span>)
                                                : <span className="tag-empty">—</span>}
                                        </div>
                                    </td>
                                    <td className="tags-cell">
                                        <div className="tag-list">
                                            {userSubthemes.length > 0
                                                ? userSubthemes.map((s, i) => <span key={i} className="tag" style={colorStyle(userSubthemeColor(s))}>{s}</span>)
                                                : <span className="tag-empty">—</span>}
                                        </div>
                                    </td>
                                    <td className="revenue-growths-cell">
                                        <div className="revenue-growths-list">
                                            {revenueGrowths.map((value, index) => (
                                                <span key={index} className={`revenue-growth-pill${value > 0 ? ' positive' : value < 0 ? ' negative' : ''}`}>
                                                    {formatRatioPct(value)}
                                                </span>
                                            ))}
                                        </div>
                                    </td>
                                    <td className="padding-cell"></td>
                                </tr>
                            );
                        })}
                        {visibleRows.length === 0 && (
                            <tr>
                                <td colSpan={18} className="watchlist-empty">No stocks match the current filter.</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// --- FV Themes View ---

function ThemeCard({ theme }) {
    const positive = theme.avg_change >= 0;

    return (
        <div className={`perf-card ${positive ? 'perf-card--up' : 'perf-card--down'}`}>
            <div className="perf-card__header">
                <span className="perf-card__name">{theme.name}</span>
                <span className="perf-card__count">{theme.stock_count} stocks</span>
            </div>

            <div className={`perf-card__change ${positive ? 'positive' : 'negative'}`}>
                {positive ? '▲' : '▼'} {positive ? '+' : ''}{theme.avg_change.toFixed(2)}%
            </div>

            <div className="perf-card__movers">
                <div className="perf-card__col">
                    <div className="perf-card__col-label positive">▲ Gainers</div>
                    {theme.gainers.length > 0
                        ? theme.gainers.map(g => (
                            <div key={g.ticker} className="perf-mover">
                                <span className="perf-mover__ticker">{g.ticker}</span>
                                <span className="perf-mover__change positive">+{g.change.toFixed(2)}%</span>
                            </div>
                        ))
                        : <div className="perf-mover__empty">—</div>
                    }
                </div>
                <div className="perf-card__col">
                    <div className="perf-card__col-label negative">▼ Losers</div>
                    {theme.losers.length > 0
                        ? theme.losers.map(l => (
                            <div key={l.ticker} className="perf-mover">
                                <span className="perf-mover__ticker">{l.ticker}</span>
                                <span className="perf-mover__change negative">{l.change.toFixed(2)}%</span>
                            </div>
                        ))
                        : <div className="perf-mover__empty">—</div>
                    }
                </div>
            </div>
        </div>
    );
}

function FVThemesView() {
    const [themesData, setThemesData] = useState([]);
    const [perfData, setPerfData] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [selectedTheme, setSelectedTheme] = useState(null);

    useEffect(() => {
        Promise.all([
            fetch(`${API}/api/themes`).then(r => { if (!r.ok) throw new Error('Failed to load themes'); return r.json(); }),
            fetch(`${API}/api/themes/performance`).then(r => { if (!r.ok) throw new Error('Failed to load performance'); return r.json(); }),
        ])
            .then(([themes, perf]) => {
                COLOR_MAPS = buildColorMaps(themes);
                setThemesData(themes);
                setPerfData(perf);
                if (themes.length > 0) setSelectedTheme(themes[0].name);
                setLoading(false);
            })
            .catch(err => { setError(err.message); setLoading(false); });
    }, []);

    if (loading) return <div className="loading">Loading FV Themes...</div>;
    if (error) return <div className="error">System Error: {error}</div>;

    const activeTheme = themesData.find(t => t.name === selectedTheme);
    const up   = perfData.filter(t => t.avg_change >= 0).length;
    const down  = perfData.filter(t => t.avg_change < 0).length;
    const best  = perfData[0];
    const worst = perfData[perfData.length - 1];

    return (
        <div>
            {/* Theme browser */}
            <div className="theme-tabs glass-panel">
                {themesData.map(theme => {
                    const color  = themeColor(theme.name);
                    const active = selectedTheme === theme.name;
                    return (
                        <button
                            key={theme.name}
                            className={`theme-tab${active ? ' active' : ''}`}
                            style={active ? colorStyle(color, 0.15, 0.6) : {}}
                            onClick={() => setSelectedTheme(theme.name)}
                        >
                            {theme.name}
                            <span className="tab-count" style={active ? { background: 'rgba(255,255,255,0.15)', color } : {}}>
                                {theme.subthemes.length}
                            </span>
                        </button>
                    );
                })}
            </div>

            {activeTheme && (
                <div className="subthemes-grid">
                    {activeTheme.subthemes.map(sub => {
                        const color = subthemeColor(sub.name);
                        return (
                            <div
                                key={sub.code}
                                className="subtheme-card glass-panel"
                                style={{ borderTopColor: color, borderTopWidth: '2px' }}
                            >
                                <h3 className="subtheme-name" style={{ color }}>{sub.name}</h3>
                                <div className="ticker-badges">
                                    {sub.tickers.map(ticker => (
                                        <span key={ticker} className="ticker-badge">{ticker}</span>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Performance section */}
            <div className="section-divider">
                <span className="section-label">Theme Performance</span>
            </div>

            <div className="perf-summary glass-panel">
                <div className="perf-summary__stat">
                    <div className="perf-summary__label">Themes Up</div>
                    <div className="perf-summary__value positive">{up}</div>
                </div>
                <div className="perf-summary__stat">
                    <div className="perf-summary__label">Themes Down</div>
                    <div className="perf-summary__value negative">{down}</div>
                </div>
                {best && (
                    <div className="perf-summary__stat">
                        <div className="perf-summary__label">Best Today</div>
                        <div className="perf-summary__value positive">{best.name}</div>
                        <div className="perf-summary__sub positive">+{best.avg_change.toFixed(2)}%</div>
                    </div>
                )}
                {worst && (
                    <div className="perf-summary__stat">
                        <div className="perf-summary__label">Worst Today</div>
                        <div className="perf-summary__value negative">{worst.name}</div>
                        <div className="perf-summary__sub negative">{worst.avg_change.toFixed(2)}%</div>
                    </div>
                )}
            </div>

            <div className="perf-grid">
                {perfData.map(theme => (
                    <ThemeCard key={theme.name} theme={theme} />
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

    return (
        <div className={`job-card job-card--${borderStatus}`}>
            <div className="job-card__header">
                <div className="job-card__meta">
                    <span className="job-card__name">{job.name}</span>
                    {job.warning && <span className="job-badge job-badge--warn">Destructive</span>}
                </div>
                <span className={`job-badge job-badge--${job.status}`}>
                    {job.status === 'running' && <span className="job-spinner" />}
                    {statusLabel[job.status]}
                </span>
            </div>

            <p className="job-card__desc">{job.description}</p>

            {job.progress && (
                <div className="job-progress">
                    {job.progress.stage && (
                        <span className="job-progress__stage">{job.progress.stage}</span>
                    )}
                    <div className="job-progress__bar">
                        <div className="job-progress__fill" style={{ width: `${job.progress.pct}%` }} />
                    </div>
                    <span className="job-progress__label">
                        {job.progress.current} / {job.progress.total} &nbsp;·&nbsp; {job.progress.pct}%
                    </span>
                </div>
            )}

            <div className="job-card__footer">
                <div className="job-card__times">
                    {job.last_run && (
                        <span className="job-meta-line">Last run: {formatDate(job.last_run)}</span>
                    )}
                    {job.duration_s != null && (
                        <span className="job-meta-line">Duration: {formatDuration(job.duration_s)}</span>
                    )}
                </div>
                <div className="job-card__actions">
                    {job.last_run && (
                        <button className="job-btn job-btn--log" onClick={() => setExpanded(e => !e)}>
                            {expanded ? 'Hide Log' : 'Show Log'}
                        </button>
                    )}
                    {job.has_checkpoints && job.status !== 'running' && (
                        <button className="job-btn job-btn--resume" onClick={handleResume}>
                            Resume
                        </button>
                    )}
                    <button
                        className="job-btn job-btn--run"
                        onClick={handleRun}
                        disabled={job.status === 'running'}
                    >
                        {job.status === 'running' ? 'Running…' : 'Run Now'}
                    </button>
                </div>
            </div>

            {expanded && (
                <pre className="job-output" ref={outputRef}>{job.output || '(no output captured)'}</pre>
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
        <div className="bulklist-manager glass-panel" style={{ marginTop: '24px' }}>
            <div className="bulklist-manager__title">Finviz Settings</div>
            <div className="bulklist-manager__desc">
                Paste your Finviz Elite API token to enable Pre-Market News.
                Find it at <em>finviz.com → API → Add Authentication</em>.
            </div>
            <input
                className="news-filter-input"
                style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: '0.82rem' }}
                type="text"
                value={token}
                onChange={e => { setToken(e.target.value); setStatus(null); }}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            />
            <div className="bulklist-manager__actions" style={{ marginTop: '10px' }}>
                <button className="bulklist-action-btn bulklist-action-btn--primary" onClick={save}>
                    Save Token
                </button>
            </div>
            {status && (
                <div className={`bulklist-status ${status.type === 'ok' ? 'bulklist-status--ok' : 'bulklist-status--err'}`}>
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
        const tickers = tickerInput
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

    return (
        <div className="bulklist-manager glass-panel">
            <div className="bulklist-manager__title">Bulklist Manager</div>
            <div className="bulklist-manager__desc">
                Paste a comma-separated list of tickers to add to the Bulklist. Use <strong>Load Current</strong> to export the existing list into the box.
            </div>
            <textarea
                className="bulklist-textarea"
                value={tickerInput}
                onChange={e => setTickerInput(e.target.value)}
                placeholder="AAPL, MSFT, NVDA, TSLA, ..."
                rows={6}
            />
            <div className="bulklist-manager__actions">
                <button className="bulklist-action-btn bulklist-action-btn--primary" onClick={importTickers}>
                    Import Tickers
                </button>
                <button className="bulklist-action-btn" onClick={loadCurrentList} disabled={loadingExport}>
                    {loadingExport ? 'Loading...' : 'Load Current List'}
                </button>
            </div>
            {status && (
                <div className={`bulklist-status ${status.type === 'ok' ? 'bulklist-status--ok' : 'bulklist-status--err'}`}>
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
            <div className="manager-header glass-panel">
                <div className="manager-header__title">Data Manager</div>
                <div className="manager-header__sub">
                    Run maintenance tasks to keep the database up to date.
                    {anyRunning && <span className="manager-running-badge">● Task running</span>}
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
        fetch(`${API}/api/user-themes/${themeId}/subthemes/${subId}/tickers/${ticker}`, { method: 'DELETE' })
            .then(() => fetchAll());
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
                            {/* Theme tab browser */}
                            <div className="theme-tabs glass-panel">
                                {themes.map(theme => {
                                    const color = userThemeColor(theme.name);
                                    const active = selectedTheme === theme.name;
                                    const totalTickers = theme.tickers.length + theme.subthemes.reduce((s, sub) => s + sub.tickers.length, 0);
                                    return (
                                        <button
                                            key={theme.name}
                                            className={`theme-tab${active ? ' active' : ''}`}
                                            style={active ? colorStyle(color, 0.15, 0.6) : {}}
                                            onClick={() => setSelectedTheme(theme.name)}
                                        >
                                            {theme.name}
                                            <span className="tab-count" style={active ? { background: 'rgba(255,255,255,0.15)', color } : {}}>
                                                {totalTickers}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>

                            {activeThemeData && (
                                <div className="subthemes-grid">
                                    {/* Theme-level tickers card */}
                                    {activeThemeData.tickers.length > 0 && (
                                        <div className="subtheme-card glass-panel" style={{ borderTopColor: userThemeColor(activeThemeData.name), borderTopWidth: '2px' }}>
                                            <h3 className="subtheme-name" style={{ color: userThemeColor(activeThemeData.name) }}>General</h3>
                                            <div className="ticker-badges">
                                                {activeThemeData.tickers.map(t => (
                                                    <span key={t.id} className="ticker-badge">{t.ticker}</span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    {/* Subtheme cards */}
                                    {activeThemeData.subthemes.map(sub => {
                                        const color = userSubthemeColor(sub.name);
                                        return (
                                            <div key={sub.id} className="subtheme-card glass-panel" style={{ borderTopColor: color, borderTopWidth: '2px' }}>
                                                <h3 className="subtheme-name" style={{ color }}>{sub.name}</h3>
                                                <div className="ticker-badges">
                                                    {sub.tickers.map(t => (
                                                        <span key={t.id} className="ticker-badge">{t.ticker}</span>
                                                    ))}
                                                    {sub.tickers.length === 0 && <span style={{ opacity: 0.4, fontSize: '0.78rem' }}>No tickers</span>}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Performance section */}
                            {perfData.length > 0 && (
                                <>
                                    <div className="section-divider">
                                        <span className="section-label">Theme Performance</span>
                                    </div>
                                    <div className="perf-summary glass-panel">
                                        <div className="perf-summary__stat">
                                            <div className="perf-summary__label">Themes Up</div>
                                            <div className="perf-summary__value positive">{up}</div>
                                        </div>
                                        <div className="perf-summary__stat">
                                            <div className="perf-summary__label">Themes Down</div>
                                            <div className="perf-summary__value negative">{down}</div>
                                        </div>
                                        {best && (
                                            <div className="perf-summary__stat">
                                                <div className="perf-summary__label">Best Today</div>
                                                <div className="perf-summary__value positive">{best.name}</div>
                                                <div className="perf-summary__sub positive">+{best.avg_change.toFixed(2)}%</div>
                                            </div>
                                        )}
                                        {worst && (
                                            <div className="perf-summary__stat">
                                                <div className="perf-summary__label">Worst Today</div>
                                                <div className="perf-summary__value negative">{worst.name}</div>
                                                <div className="perf-summary__sub negative">{worst.avg_change.toFixed(2)}%</div>
                                            </div>
                                        )}
                                    </div>
                                    <div className="perf-grid">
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
                                                    <span key={t.id} className="ut-ticker-tag" style={colorStyle(color, 0.12, 0.35)}>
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
                                                </span>
                                            </div>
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
                                                            <span key={t.id} className="ut-ticker-tag" style={colorStyle(subColor, 0.12, 0.35)}>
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
                                                        </span>
                                                    </div>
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

function moveToColor(value, minMove, maxMove) {
    // Diverging scale centred at 0:
    //   positive → vivid blue  #0099FF
    //   negative → vivid violet #AA00FF
    //   zero     → dark neutral #1a1a2e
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

function TreemapView() {
    const [payload, setPayload] = React.useState(null);
    const [error, setError]     = React.useState(null);
    const chartRef              = React.useRef(null);
    const instanceRef           = React.useRef(null);

    React.useEffect(() => {
        fetch(`${API}/api/themes/treemap`)
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .then(setPayload)
            .catch(e => setError(e.message));
    }, []);

    React.useEffect(() => {
        if (!payload || !chartRef.current) return;

        const { min_move, max_move, stock_min, stock_max, data } = payload;

        // Build 3-level ECharts data: Theme → Subtheme → Ticker
        const seriesData = data.map(theme => ({
            name:      theme.name,
            value:     theme.children.reduce((s, c) => s + c.value, 0),
            itemStyle: { color: 'transparent' },
            children:  theme.children.map(sub => ({
                name:      sub.name,
                value:     sub.value,
                avg_move:  sub.avg_move,
                tickers:   sub.ticker_count,
                itemStyle: { color: moveToColor(sub.avg_move, min_move, max_move) },
                children:  sub.tickers.map(t => ({
                    name:         t.ticker,
                    value:        1,
                    move:         t.move,
                    daily_change: t.daily_change,
                    itemStyle:    { color: moveToColor(t.move ?? 0, stock_min, stock_max) },
                })),
            })),
        }));

        const rafId = requestAnimationFrame(() => {
            if (!chartRef.current) return;

            if (!instanceRef.current) {
                instanceRef.current = echarts.init(chartRef.current, 'dark');
            }
            const chart = instanceRef.current;

            chart.setOption({
                backgroundColor: 'transparent',
                tooltip: {
                    formatter: p => {
                        const d = p.data;
                        if (d.daily_change != null || d.move != null) {
                            // Ticker level
                            const sm = d.move != null ? `Move: ${d.move >= 0 ? '+' : ''}${d.move.toFixed(4)}` : '';
                            const sd = d.daily_change != null ? `Day: ${d.daily_change >= 0 ? '+' : ''}${d.daily_change.toFixed(2)}%` : '';
                            return `<b>${p.name}</b><br/>${sm}<br/>${sd}`;
                        }
                        if (d.avg_move != null) {
                            // Subtheme level
                            const sign = d.avg_move >= 0 ? '+' : '';
                            return `<b>${p.name}</b><br/>Avg Move: ${sign}${d.avg_move.toFixed(4)}<br/>Tickers: ${d.tickers}<br/><i style="opacity:.6">Click to expand</i>`;
                        }
                        return p.name;
                    },
                },
                series: [{
                    type:           'treemap',
                    width:          '100%',
                    height:         '100%',
                    roam:           false,
                    colorMappingBy: 'index',
                    breadcrumb: {
                        show:      true,
                        bottom:    8,
                        itemStyle: { color: '#1e2030', textStyle: { color: '#cdd6f4' } },
                    },
                    label: {
                        show:      true,
                        formatter: '{b}',
                        color:     '#fff',
                        fontSize:  11,
                        overflow:  'truncate',
                    },
                    upperLabel: {
                        show:            true,
                        height:          28,
                        color:           '#fff',
                        fontSize:        12,
                        fontWeight:      600,
                        backgroundColor: 'rgba(0,0,0,0.45)',
                    },
                    levels: [
                        {
                            itemStyle:  { borderWidth: 4, borderColor: '#0b0c10', gapWidth: 4 },
                            upperLabel: { show: true },
                        },
                        {
                            itemStyle:  { borderWidth: 1, borderColor: '#0b0c10', gapWidth: 1 },
                            upperLabel: { show: false },
                        },
                        {
                            itemStyle:  { borderWidth: 1, borderColor: '#0b0c10', gapWidth: 1 },
                            label: {
                                show:      true,
                                formatter: p => {
                                    const d = p.data;
                                    const mv = d.move != null ? `${d.move >= 0 ? '+' : ''}${d.move.toFixed(2)}` : '';
                                    const dc = d.daily_change != null ? `${d.daily_change >= 0 ? '+' : ''}${d.daily_change.toFixed(1)}%` : '';
                                    return `${p.name}\n${mv}\n${dc}`;
                                },
                                fontSize:  10,
                                lineHeight: 14,
                                overflow:  'truncate',
                            },
                            upperLabel: { show: false },
                        },
                    ],
                    data: seriesData,
                }],
            });

            chart.resize();
        });

        const handleResize = () => { if (instanceRef.current) instanceRef.current.resize(); };
        window.addEventListener('resize', handleResize);
        return () => {
            cancelAnimationFrame(rafId);
            window.removeEventListener('resize', handleResize);
        };
    }, [payload]);

    // Destroy ECharts instance on unmount
    React.useEffect(() => {
        return () => { if (instanceRef.current) { instanceRef.current.dispose(); instanceRef.current = null; } };
    }, []);

    if (error) return <div className="error-msg">Failed to load treemap: {error}</div>;
    if (!payload) return <div className="loading">Loading treemap…</div>;

    const { min_move, max_move } = payload;

    return (
        <div className="treemap-wrapper">
            <div className="treemap-legend">
                <span>Subtheme avg move</span>
                <div className="treemap-gradient" />
                <div className="treemap-legend-labels">
                    <span>{min_move.toFixed(2)}</span>
                    <span>0</span>
                    <span>+{max_move.toFixed(2)}</span>
                </div>
            </div>
            <div ref={chartRef} className="treemap-container" />
        </div>
    );
}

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
                                <td className="ticker-cell">{row.ticker}</td>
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
    const [period, setPeriod]           = useState('full');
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

    function exportTitles() {
        const rows = applyFilters(news);
        const text = rows.map(n => `${n.ticker} | ${n.source} | ${n.time} | ${n.title}`).join('\n');
        const blob = new Blob([text], { type: 'text/plain' });
        const a = Object.assign(document.createElement('a'), {
            href: URL.createObjectURL(blob), download: 'news.txt',
        });
        a.click();
        URL.revokeObjectURL(a.href);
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
                    <button className="news-action-btn" onClick={exportTitles}>&#8595; Export</button>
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
                                <td className="news-td news-td--ticker">{item.ticker}</td>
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

    const filteredSorted = data
        .filter(row => !globalFilter || row.ticker.toLowerCase().includes(globalFilter.toLowerCase()))
        .sort((a, b) => {
            const mul = sortConfig.direction === 'asc' ? 1 : -1;
            const key = sortConfig.key;
            if (key === 'ticker') return a.ticker.localeCompare(b.ticker) * mul;
            return ((a[key] ?? -Infinity) - (b[key] ?? -Infinity)) * mul;
        });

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
                                <td className="ticker-cell">{row.ticker}</td>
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
        fetch(`${API}/api/news-files/${encodeURIComponent(filename)}`)
            .then(r => { if (!r.ok) throw new Error('Failed to load file'); return r.json(); })
            .then(data => { setRows(data.rows); setLoading(false); })
            .catch(e => { setError(e.message); setLoading(false); });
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
                    {/* Date-based file picker */}
                    {(() => {
                        // Parse YYYYMMDD from "newsYYYYMMDD_assessed.xlsx"
                        const xlsxFiles = files.filter(f => /\.xlsx$/i.test(f.filename));
                        if (xlsxFiles.length === 0) return null;

                        function fileToIso(filename) {
                            const m = filename.match(/(\d{4})(\d{2})(\d{2})/);
                            return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
                        }
                        function isoToFile(iso) {
                            const compact = iso.replace(/-/g, '');
                            return xlsxFiles.find(f => f.filename.includes(compact))?.filename || null;
                        }
                        function isoToLabel(iso) {
                            if (!iso) return '';
                            const [y, mo, d] = iso.split('-');
                            return new Date(+y, +mo - 1, +d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                        }

                        const validDates   = xlsxFiles.map(f => fileToIso(f.filename)).filter(Boolean).sort();
                        const selectedIso  = fileToIso(activeFile || '');
                        const minDate      = validDates[0];
                        const maxDate      = validDates[validDates.length - 1];

                        function handleDateChange(e) {
                            const iso = e.target.value;
                            if (!iso) return;
                            const fname = isoToFile(iso);
                            if (fname) loadFile(fname);
                        }

                        return (
                            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                                <span style={{ fontSize:'0.68rem', fontWeight:700, letterSpacing:'0.8px', textTransform:'uppercase', opacity:0.45 }}>Session</span>
                                <input
                                    type="date"
                                    className="news-date-picker"
                                    value={selectedIso || ''}
                                    min={minDate}
                                    max={maxDate}
                                    onChange={handleDateChange}
                                    title="Pick a session date — only dates with an assessed file are valid"
                                />
                                {selectedIso && (
                                    <span style={{ fontSize:'0.72rem', color:'var(--accent)', opacity:0.75 }}>
                                        {isoToLabel(selectedIso)}
                                    </span>
                                )}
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
                        <col style={{width: 68}} />   {/* Ticker */}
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
                            <th className="news-th assessed-th" style={{width:28, textAlign:'center'}} title="In Bulklist">BL</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Ticker')} style={{cursor:'pointer'}}>Ticker{arrow('Ticker')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('News_Title')} style={{cursor:'pointer'}}>Title{arrow('News_Title')}</th>
                            <th className="news-th assessed-th" style={{width:32, textAlign:'center'}}>🔗</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Rating_Magnitude_Relevance')} style={{cursor:'pointer'}}>Rating{arrow('Rating_Magnitude_Relevance')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Amplifying_Factor_Level')} style={{cursor:'pointer'}}>Amplify{arrow('Amplifying_Factor_Level')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Surprise_Factor_Level')} style={{cursor:'pointer'}}>Surprise{arrow('Surprise_Factor_Level')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Institutional_Packed_Score')} style={{cursor:'pointer', width:90}}>Score{arrow('Institutional_Packed_Score')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Institutional_Classification')} style={{cursor:'pointer'}}>Institutional{arrow('Institutional_Classification')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Business_Model_Validation_Flag')} style={{cursor:'pointer', width:55}}>BMV{arrow('Business_Model_Validation_Flag')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('Valuation_Change_Classification')} style={{cursor:'pointer'}}>Valuation{arrow('Valuation_Change_Classification')}</th>
                            <th className="news-th assessed-th" onClick={() => toggleSort('theme')} style={{cursor:'pointer'}}>Theme{arrow('theme')}</th>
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
                                        <td className="news-td news-td--ticker">{row.Ticker}</td>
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
        </div>
    );
}

// --- App ---

function App() {
    const [view, setView] = useState('themes');

    return (
        <div className="container">
            <header>
                <h1>Phenomena</h1>
            </header>
            <Nav activeView={view} onNavigate={setView} />
            {view === 'watchlist' && <WatchlistView />}
            {view === 'themes' && <FVThemesView />}
            {view === 'myThemes' && <MyThemesView />}
            {view === 'manager' && <ManagerView />}
            {view === 'treemap' && <TreemapView />}
            {view === 'news' && <NewsView />}
            {view === 'bulklist' && <BulklistView />}
            {view === 'cvr' && <CVRDetailView />}
            {view === 'assessed' && <AssessedNewsView />}
        </div>
    );
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
