import { connect } from '@here-io/studio';
import './styles.css';

/** @typedef {{ symbol: string, price: number, currency: string, source: string }} Quote */

const SYMBOL = 'MSFT';
const app = document.querySelector('#app');
if (!(app instanceof HTMLElement)) throw new Error('Widget root is unavailable.');

const card = document.createElement('main');
card.className = 'quote-widget';

const header = document.createElement('header');
header.className = 'widget-header';
const title = document.createElement('h1');
title.textContent = 'Stock quote';
const refreshButton = document.createElement('button');
refreshButton.type = 'button';
refreshButton.className = 'refresh-button';
refreshButton.textContent = 'Refresh';
refreshButton.setAttribute('aria-label', 'Refresh MSFT stock quote');
header.append(title, refreshButton);

const quote = document.createElement('p');
quote.id = 'quote';
quote.className = 'quote-value';
quote.setAttribute('role', 'status');
quote.setAttribute('aria-live', 'polite');
quote.setAttribute('aria-atomic', 'true');

card.append(header, quote);
app.replaceChildren(card);

/** Keep state visibility and status text in one place. @param {'empty'|'loading'|'data'|'error'} state @param {string} text */
function showState(state, text) {
    quote.dataset.state = state;
    quote.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
    quote.textContent = text;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validate/filter the connector result before it reaches the UI. @param {unknown} value @returns {Quote} */
function sanitizeQuote(value) {
    if (!isRecord(value)) throw codedError('INVALID_QUOTE_RESPONSE', 'The quote response was not an object.');
    const { symbol, price, currency, source } = value;
    if (typeof symbol !== 'string' || symbol.trim() === '') throw codedError('INVALID_QUOTE_RESPONSE', 'Quote symbol is missing.');
    if (typeof price !== 'number' || !Number.isFinite(price)) throw codedError('INVALID_QUOTE_RESPONSE', 'Quote price is invalid.');
    if (typeof currency !== 'string' || currency.trim() === '') throw codedError('INVALID_QUOTE_RESPONSE', 'Quote currency is missing.');
    if (typeof source !== 'string' || source.trim() === '') throw codedError('INVALID_QUOTE_RESPONSE', 'Quote source is missing.');
    return { symbol: symbol.trim(), price, currency: currency.trim(), source: source.trim() };
}

/** @param {string} code @param {string} message @returns {Error & {code: string}} */
function codedError(code, message) {
    return Object.assign(new Error(message), { code });
}

/** Return user-facing copy without exposing connector payloads. @param {unknown} error @returns {string} */
function friendlyError(error) {
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : '';
    if (code === 'ERROR_STUDIO_CONNECTORS_UNAVAILABLE' || code === 'ERROR_STUDIO_CONNECTORS_CALLER_UNKNOWN') {
        return 'Open this widget in HERE Enterprise Browser to load a quote.';
    }
    if (code === 'ERROR_STUDIO_CONNECTORS_NOT_ENABLED') return 'This widget is not set up to use connectors.';
    if (code === 'ERROR_STUDIO_CONNECTOR_USER_NOT_AUTHORIZED') return 'Connect HERE Studio Connector in Manage Connectors, then try again.';
    if (code === 'ERROR_STUDIO_CONNECTOR_NOT_ASSIGNED') return "You don't have access to the quote connector.";
    if (code === 'ERROR_STUDIO_CONNECTOR_RESPONSE_TOO_LARGE') return 'The quote response was too large. Please try again.';
    if (code.startsWith('HTTP_')) return 'The quote service is temporarily unavailable. Please try again.';
    if (code === 'ERROR_STUDIO_CONNECTOR_NOT_FOUND') return 'The quote connector is unavailable. Please try again later.';
    return 'Could not load the quote. Please try again.';
}

let requestSequence = 0;

async function refreshQuote() {
    const requestId = ++requestSequence;
    quote.textContent = '';
    quote.removeAttribute('data-error-code');
    showState('loading', 'Loading quote…');
    broadcastInstrument(SYMBOL);

    try {
        const connectors = await connect();
        const available = await connectors.list();
        const connector = available.find((item) => item.kind === 'rest' && item.name === 'HERE Studio Connector');
        if (!connector) throw codedError('ERROR_STUDIO_CONNECTOR_NOT_FOUND', 'Quote connector not found.');

        const response = await connectors.fetch(connector.connectorId, 'quote', { query: { symbol: 'MSFT' } });
        if (!response.ok) throw codedError(`HTTP_${response.status}`, `Quote request failed with status ${response.status}.`);

        const result = sanitizeQuote(await response.json());
        if (requestId !== requestSequence) return;
        showState('data', `${result.symbol} ${String(result.price)} ${result.currency} ${result.source}`);
    } catch (error) {
        if (requestId !== requestSequence) return;
        showState('error', friendlyError(error));
        const code = isRecord(error) && typeof error.code === 'string' ? error.code : '';
        quote.setAttribute('data-error-code', code);
    }
}

refreshButton.addEventListener('click', () => {
    void refreshQuote();
});

function broadcastInstrument(ticker) {
    if (typeof window.fdc3 === 'undefined') return;
    try {
        window.fdc3.broadcast({ type: 'fdc3.instrument', id: { ticker } });
    } catch {
        // Interop is optional; quote refresh remains usable without it.
    }
}

function initFdc3() {
    if (typeof window.fdc3 === 'undefined') return;
    try {
        window.fdc3.addContextListener('fdc3.instrument', (context) => {
            try {
                const ticker = context?.id?.ticker;
                // The quote symbol is deliberately fixed to MSFT; incoming contexts do not change the request.
                if (typeof ticker !== 'string' || ticker.trim().toUpperCase() === SYMBOL) return;
            } catch {
                // Ignore malformed context while keeping the widget available.
            }
        });
    } catch {
        // Listener registration may be unavailable in preview.
    }
}

function applyTheme() {
    const root = document.documentElement;
    const explicitTheme = root.getAttribute('data-theme');
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
    root.style.colorScheme = explicitTheme === 'dark' || (!explicitTheme && prefersDark) ? 'dark' : 'light';
}

initFdc3();
showState('empty', 'Press Refresh to load the MSFT quote.');
applyTheme();
const colorSchemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
colorSchemeQuery?.addEventListener?.('change', applyTheme);
const themeObserver = new MutationObserver(applyTheme);
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
