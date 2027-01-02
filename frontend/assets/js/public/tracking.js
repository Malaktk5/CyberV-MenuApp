import { da, esc } from '../shared/utils.js';
import { subscribeEvents } from '../shared/ws.js';

const trackingToken = new URLSearchParams(location.search).get('t') || '';
const trackingBox = document.getElementById('box');

const FLOW = [
    ['recue', 'Commande reçue'],
    ['en_preparation', 'En préparation'],
    ['prete', 'Prête'],
    ['servie', 'Servie'],
];

const FINAL_MESSAGES = {
    annulee: 'Cette commande a été annulée.',
    remboursee: 'Cette commande a été annulée et remboursée.',
};

const FINAL_STATUSES = new Set(['servie', 'annulee', 'remboursee']);
let refreshTimer = null;
let loading = false;
let cancelInProgress = false;
let finished = false;
let cancelError = '';
let stopEvents = null;

// Format the order mode and table information for display.
function orderModeLabel(order) {
    if (order.mode === 'sur_place') {
        return `Sur place · table ${order.table_numero}`;
    }

    return 'À emporter';
}

// Return the customer-facing payment status label.
function paymentLabel(order) {
    if (order.paiement_statut === 'rembourse') {
        return 'Paiement en ligne remboursé';
    }

    if (order.statut === 'annulee') {
        return 'Aucun paiement à effectuer';
    }

    if (order.paiement_mode === 'en_ligne') {
        return 'Payé par carte';
    }

    if (order.paiement_statut === 'paye') {
        return 'Payé en espèces';
    }

    return 'À régler en espèces';
}

// Render the order progress steps and current status.
function renderStatusFlow(flow, currentStatus) {
    const currentIndex = flow.findIndex(([status]) => status === currentStatus);

    return flow
        .map(([status, label], index) => {
            const state = index < currentIndex
                ? 'done'
                : index === currentIndex
                    ? 'done now'
                    : '';

            const marker = index <= currentIndex ? '✓' : index + 1;

            return `<li class="${state}"><i>${marker}</i>${label}</li>`;
        })
        .join('');
}

// Render the items belonging to the tracked order.
function renderOrderLines(order) {
    return order.lignes
        .map((line) => `
            <div class="line">
                <span>
                    ${line.quantite}× ${esc(line.nom)}
                    ${line.commentaire
                        ? `<br><small class="muted">${esc(line.commentaire)}</small>`
                        : ''}
                </span>
                <b>${da(line.total)}</b>
            </div>
        `)
        .join('');
}

// Send an HTTP request and return its JSON response or raise an error.
async function requestJson(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => null);

    if (!response.ok) {
        const error = new Error(data?.detail || `Erreur ${response.status}`);
        error.status = response.status;
        throw error;
    }

    return data;
}

// Fetch the customer-visible preparation-time estimate.
async function loadWaitTime() {
    if (!trackingToken) {
        return null;
    }

    try {
        const result = await requestJson(
            `/api/suivi/${encodeURIComponent(trackingToken)}/temps-attente`,
        );
        return result.visible ? result.temps_attente_minutes : null;
    } catch {
        return null;
    }
}

// Submit a customer cancellation and refresh the tracking page.
async function cancelOrder(button) {
    if (cancelInProgress) {
        return;
    }

    if (!window.confirm('Voulez-vous vraiment annuler cette commande ?')) {
        return;
    }

    cancelInProgress = true;
    button.disabled = true;
    cancelError = '';

    try {
        await requestJson(
            `/api/suivi/${encodeURIComponent(trackingToken)}/annuler`,
            { method: 'POST' },
        );
        await loadTrackingPage();
    } catch (error) {
        // Kept in a variable so that the next redraws do not erase it.
        cancelError = error.message;
        button.disabled = false;
        window.clearTimeout(refreshTimer);
        await loadTrackingPage();
    } finally {
        cancelInProgress = false;
    }
}

// Fetch and render order tracking, then schedule polling when needed.
async function loadTrackingPage() {
    if (loading || finished) {
        return;
    }

    loading = true;

    try {
        const order = await requestJson(
            `/api/commandes/suivi/${encodeURIComponent(trackingToken)}`,
        );
        const finalMessage = FINAL_MESSAGES[order.statut];
        const waitTime = order.statut === 'en_preparation'
            ? await loadWaitTime()
            : null;

        const waitTimeMarkup = order.statut === 'en_preparation'
            ? `<div class="wait-time" role="status">
                    <b>Temps de préparation estimé</b>
                    <span>${waitTime === null
                        ? 'Estimation indisponible pour le moment.'
                        : `Environ ${esc(waitTime)} min`}</span>
                </div>`
            : order.statut === 'recue'
                ? `<div class="wait-time" role="status">
                        <b>Temps de préparation estimé</b>
                        <span>Disponible dès que la cuisine commence la préparation.</span>
                    </div>`
                : '';

        const cancelMarkup = order.statut === 'recue'
            ? `<div class="tracking-actions">
                    <button class="danger" id="cancel-order" type="button">
                        Annuler ma commande
                    </button>
                    <p class="muted" id="cancel-feedback" aria-live="polite"></p>
                </div>`
            : '';

        finished = FINAL_STATUSES.has(order.statut);

        try {
            if (finished) {
                localStorage.removeItem('yummy_last_order');
            } else {
                localStorage.setItem('yummy_last_order', JSON.stringify({
                    numero: order.numero,
                    suivi_token: trackingToken,
                }));
            }
        } catch {
            // Ignore storage errors.
        }

        const footerMarkup = `
            <div class="tracking-footer">
                ${finished
                    ? ''
                    : `<button class="ghost sm" id="copy-tracking-link" type="button">
                           Copier le lien de suivi
                       </button>`}
                <a class="btn sm" href="/">← Retour au menu</a>
            </div>
        `;

        trackingBox.innerHTML = `
            <h2>Commande ${esc(order.numero)}</h2>
            <p class="muted">${esc(orderModeLabel(order))}</p>

            ${finalMessage
                ? `<div class="banner">${finalMessage}</div>`
                : `<ul class="steps">${renderStatusFlow(FLOW, order.statut)}</ul>`}

            ${waitTimeMarkup}
            ${renderOrderLines(order)}

            <div class="line tracking-total">
                <b>Total</b>
                <b>${da(order.total)}</b>
            </div>

            <p class="muted tracking-payment">${paymentLabel(order)}</p>

            ${order.note
                ? `<div class="note"><b>Votre note :</b> ${esc(order.note)}</div>`
                : ''}

            ${cancelMarkup}
            ${cancelError ? `<p class="muted" role="alert">${esc(cancelError)}</p>` : ''}
            ${footerMarkup}
        `;

        trackingBox.setAttribute('aria-busy', 'false');
        const cancelButton = trackingBox.querySelector('#cancel-order');
        cancelButton?.addEventListener('click', () => cancelOrder(cancelButton));

        const copyButton = trackingBox.querySelector('#copy-tracking-link');
        copyButton?.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(location.href);
                copyButton.textContent = 'Lien copié ✓';
                window.setTimeout(() => {
                    copyButton.textContent = 'Copier le lien de suivi';
                }, 2000);
            } catch {
                copyButton.textContent = 'Copiez l’URL ci-dessus';
            }
        });
    } catch (error) {
        trackingBox.setAttribute('aria-busy', 'false');

        // Temporary failure (network, server restarting): keep polling.
        if (error.status !== 404 && error.status !== 422) {
            if (!trackingBox.querySelector('h2')) {
                trackingBox.innerHTML = '<p class="muted">Connexion impossible. Nouvelle tentative…</p>';
            }
            return;
        }

        trackingBox.innerHTML = `
            <h2>Commande introuvable</h2>
            <p class="muted">${esc(error.message || 'Vérifiez le lien de suivi.')}</p>
            <a class="btn" href="/">Retour à l'accueil</a>
        `;
        finished = true;
    } finally {
        loading = false;

        if (!finished) {
            refreshTimer = window.setTimeout(loadTrackingPage, 5000);
        } else {
            if (refreshTimer) {
                window.clearTimeout(refreshTimer);
                refreshTimer = null;
            }

            stopEvents?.();
        }
    }
}

loadTrackingPage();

if (trackingToken) {
    stopEvents = subscribeEvents((ev) => {
        if (
            ['order_status_changed', 'order_paid'].includes(ev.type)
            && !finished
        ) {
            if (refreshTimer) {
                window.clearTimeout(refreshTimer);
                refreshTimer = null;
            }

            loadTrackingPage();
        }

        if (finished) {
            stopEvents?.();
        }
    }, { token: trackingToken });

    // Handle the case where tracking finished before the subscription was created.
    if (finished) {
        stopEvents();
    }
}