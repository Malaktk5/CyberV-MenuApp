import { api } from '../shared/api.js';
import { staffPage } from '../shared/staff.js';
import { da, esc, toast } from '../shared/utils.js';
import { subscribeEvents } from '../shared/ws.js';

const { main, actions } = await staffPage('caissier', 'Caisse');

actions.innerHTML = `<button class="ghost sm" id="crefresh">Actualiser</button>`;

main.innerHTML = `
    <div id="corders"></div>
    <details class="panel" style="margin-top:1.35rem;">
        <summary style="cursor:pointer;font-weight:700;">QR codes des tables</summary>
        <div id="cqr" style="margin-top:1rem;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:1rem;"></div>
    </details>
`;

const board = document.getElementById('corders');

const STATUTS = {
    recue: 'Reçue',
    en_preparation: 'En préparation',
    prete: 'Prête',
    servie: 'Servie',
};

let orders = [];

// Build the HTML for one order card.
function renderOrder(order) {
    const unpaid = order.paiement_statut === 'en_attente';
    const where = order.mode === 'sur_place'
        ? `Sur place · Table ${order.table_numero}`
        : `À emporter · ${order.client_nom || ''}`;
    const time = new Date(order.created_at).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
    });
    const paidLabel = order.paiement_mode === 'en_ligne' ? 'Payé en ligne' : 'Payé en espèces';

    const lines = order.lignes
        .map((l) => `
            <li>
                <span class="kticket-qty">${l.quantite}×</span>
                <strong>${esc(l.nom_plat)}</strong>
                <span style="margin-left:auto;white-space:nowrap;">${da(l.total)}</span>
            </li>`)
        .join('');

    const buttons = [
        unpaid ? `<button data-action="paiement" data-id="${order.id}">Valider paiement espèces</button>` : '',
        order.statut === 'recue' ? `<button class="danger" data-action="annuler" data-id="${order.id}">Annuler la commande</button>` : '',
    ].join('');

    return `
        <article class="kticket is-new">
            <div class="kticket-head">
                <span class="kticket-num">${esc(order.numero)}</span>
                <span class="kticket-badge">${esc(STATUTS[order.statut] || order.statut)}</span>
            </div>
            <div class="kticket-meta">${esc(where)} · ${esc(time)}</div>
            <ul class="kticket-items">${lines}</ul>
            <div style="display:flex;justify-content:space-between;align-items:baseline;padding:0 1.1rem;">
                <span>${unpaid ? 'Montant dû' : `<b style="color:#15803d;">${paidLabel}</b>`}</span>
                <strong style="font-size:1.35rem;">${da(order.total)}</strong>
            </div>
            <div class="kticket-foot" style="display:grid;gap:0.5rem;">${buttons}</div>
        </article>
    `;
}

// Build a column containing a list of orders.
function renderColumn(title, list, emptyText) {
    return `
        <section class="kcol">
            <div class="kcol-head">
                <h2>${title}</h2>
                <span class="kcol-count">${list.length}</span>
            </div>
            <div class="kcol-list">
                ${list.length ? list.map(renderOrder).join('') : `<div class="kcol-empty">${emptyText}</div>`}
            </div>
        </section>
    `;
}

// Fetch the latest orders and refresh the screen.
async function loadOrders() {
    try {
        const data = await api('/api/caisse/commandes');
        orders = [...data.a_encaisser, ...data.payees];
        const due = data.a_encaisser.reduce((sum, o) => sum + o.total, 0);

        board.innerHTML = `
            <div class="kstats">
                <div class="kstat-pill"><span class="kdot new"></span> Total à encaisser : ${da(due)}</div>
            </div>
            <div class="kboard">
                ${renderColumn('À encaisser en espèces', data.a_encaisser, 'Aucun paiement en attente')}
                ${renderColumn('Déjà payées', data.payees, 'Aucune commande payée')}
            </div>
        `;
    } catch (err) {
        board.innerHTML = `<div class="panel"><p>Erreur de chargement : ${esc(err.message)}</p></div>`;
    }
}

// Return the confirmation message for the selected action.
function confirmationText(action, order) {
    if (action === 'paiement') {
        return `Confirmer l'encaissement de ${da(order.total)} pour ${order.numero} ?`;
    }

    let refund = '';
    if (order.paiement_statut === 'paye') {
        refund = order.paiement_mode === 'especes'
            ? ` Rendez ${da(order.total)} au client.`
            : ' Le paiement en ligne sera marqué comme remboursé.';
    }

    return `Annuler la commande ${order.numero} ?${refund}`;
}

board.addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;

    const { action, id } = btn.dataset;
    const order = orders.find((o) => String(o.id) === id);
    if (!order || !confirm(confirmationText(action, order))) return;

    btn.disabled = true;
    try {
        await api(`/api/caisse/commandes/${id}/${action}`, 'POST');
        toast(action === 'paiement' ? 'Paiement validé' : 'Commande annulée');
    } catch {
        // api() already shows the error; the reload below shows the current state.
    }
    await loadOrders();
});

// Fetch and render the current restaurant tables.
async function loadTables() {
    const tables = await api('/api/staff/qr/tables', 'GET', undefined, { quiet: true }).catch(() => []);

    document.getElementById('cqr').innerHTML = tables.map((t) => `
        <div class="panel" style="padding:1rem;text-align:center;display:flex;flex-direction:column;align-items:center;gap:0.55rem;">
            <b>Table ${t.numero}</b>
            <small class="muted">${t.capacite} places</small>
            <img src="${t.qr_url}" alt="QR Table ${t.numero}" style="width:135px;height:135px;border-radius:8px;border:1px solid var(--line);background:#fff;padding:6px;">
            <a class="btn ghost sm" href="${t.qr_url}?download=true" download="table-${t.numero}-qr.png" style="width:100%;">Télécharger PNG</a>
        </div>
    `).join('');
}

document.getElementById('crefresh').onclick = loadOrders;

loadOrders();
loadTables();

const stopEvents = subscribeEvents((ev) => {
    if (['order_created', 'order_status_changed', 'order_paid'].includes(ev.type)) {
        loadOrders();
    }
});

// Fallback: refresh every 5 seconds if the WebSocket is unavailable.
setInterval(loadOrders, 5000);