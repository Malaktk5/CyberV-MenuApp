import { api } from '../shared/api.js';
import { da, esc } from '../shared/utils.js';

const filters = {
    statut: 'toutes',
    q: '',
    range: 'all',
    dateFrom: '',
    dateTo: '',
};

const MODES = {
    sur_place: 'Sur place',
    a_emporter: 'À emporter',
};

const STATUSES = {
    recue: 'Reçue',
    en_preparation: 'En préparation',
    prete: 'Prête',
    servie: 'Servie',
    annulee: 'Annulée',
    remboursee: 'Remboursée',
};

function isoLocal(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function applyRange(rangeKey) {
    filters.range = rangeKey;
    const now = new Date();
    if (rangeKey === 'today') {
        const d = isoLocal(now);
        filters.dateFrom = d;
        filters.dateTo = d;
    } else if (rangeKey === 'week') {
        const start = new Date(now);
        start.setDate(now.getDate() - 6);
        filters.dateFrom = isoLocal(start);
        filters.dateTo = isoLocal(now);
    } else if (rangeKey === 'month') {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        filters.dateFrom = isoLocal(start);
        filters.dateTo = isoLocal(now);
    } else if (rangeKey === 'all') {
        filters.dateFrom = '';
        filters.dateTo = '';
    }
}

function formatDate(isoDate) {
    return new Date(isoDate).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function paymentLabel(order) {
    if (order.paiement_mode === 'en_ligne') {
        return order.paiement_statut === 'rembourse'
            ? '<span class="tag red">Carte · remboursée</span>'
            : '<span class="tag green">Carte · payée</span>';
    }

    return order.paiement_statut === 'paye'
        ? '<span class="tag green">Espèces · payée</span>'
        : '<span class="tag">Espèces · en attente</span>';
}

function orderLocation(order) {
    if (order.mode === 'sur_place') {
        return `Table ${order.table_numero ?? '—'}`;
    }

    const parts = [order.client_nom, order.client_telephone].filter(Boolean);
    return parts.map(esc).join(' · ') || 'À emporter';
}

function orderCard(order) {
    return `
        <article class="oc s-${order.statut}">
            <div class="oh">
                <b>${esc(order.numero)}</b>
                <span class="tag status-${order.statut}">${STATUSES[order.statut] || esc(order.statut)}</span>
            </div>

            <div class="ometa">
                <span class="tag">${MODES[order.mode] || esc(order.mode)}</span>
                <b>${orderLocation(order)}</b>
                <small class="muted">· ${formatDate(order.created_at)}</small>
            </div>

            <ul>
                ${order.lignes.map((line) => `
                    <li>
                        <span>
                            <b>${line.quantite}×</b>
                            ${esc(line.nom)}
                            ${line.commentaire
                                ? `<br><small>${esc(line.commentaire)}</small>`
                                : ''}
                        </span>
                        <span>${da(line.total)}</span>
                    </li>
                `).join('')}
            </ul>

            ${order.note
                ? `<div class="onote"><b>Note :</b> ${esc(order.note)}</div>`
                : ''}

            <div class="ofoot">
                <div>
                    ${paymentLabel(order)}
                </div>
                <b class="order-total">${da(order.total)}</b>
            </div>
        </article>
    `;
}

async function loadOrders(root) {
    const list = root.querySelector('#olist');
    const summary = root.querySelector('#osum');
    if (!list) return;

    const params = new URLSearchParams({
        statut: filters.statut,
        q: filters.q,
    });
    if (filters.dateFrom) params.set('date_from', filters.dateFrom);
    if (filters.dateTo) params.set('date_to', filters.dateTo);

    const orders = await api(
        `/api/admin/commandes?${params.toString()}`,
        'GET',
        undefined,
        { quiet: true },
    ).catch(() => null);

    if (!orders) {
        list.innerHTML = '<p class="muted">Impossible de charger l’historique.</p>';
        return;
    }

    const validTotal = orders
        .filter((order) => order.statut !== 'annulee' && order.statut !== 'remboursee')
        .reduce((acc, order) => acc + Number(order.total || 0), 0);

    if (summary) {
        summary.innerHTML = `
            <span>${orders.length} commande${orders.length > 1 ? 's' : ''}</span>
            <span class="sep">·</span>
            <b>Total : ${da(validTotal)}</b>
        `;
    }

    list.innerHTML = orders.map(orderCard).join('')
        || '<p class="muted">Aucune commande sur cette période.</p>';
}

export async function render(root) {
    const statuses = [
        ['toutes', 'Tous les statuts'],
        ['terminees', 'Terminées'],
        ['annulees', 'Annulées'],
        ['encours', 'En cours'],
    ];

    const ranges = [
        ['all', 'Toutes les dates'],
        ['today', "Aujourd'hui"],
        ['week', '7 derniers jours'],
        ['month', 'Ce mois'],
        ['custom', 'Période personnalisée'],
    ];

    root.innerHTML = `
        <div class="page-head">
            <div>
                <h2>Historique des commandes</h2>
                <p class="page-sub muted" id="osum"></p>
            </div>
            <button class="ghost sm" id="orefresh" type="button">Actualiser</button>
        </div>

        <div class="toolbar unified-filter-bar">
            <input
                id="oq"
                class="order-num-search"
                placeholder="N° de commande…"
                value="${esc(filters.q)}"
            >

            <select id="oStatut" aria-label="Filtrer par statut">
                ${statuses.map(([val, label]) => `
                    <option value="${val}" ${filters.statut === val ? 'selected' : ''}>${label}</option>
                `).join('')}
            </select>

            <select id="oRange" aria-label="Filtrer par période">
                ${ranges.map(([val, label]) => `
                    <option value="${val}" ${filters.range === val ? 'selected' : ''}>${label}</option>
                `).join('')}
            </select>

            <div class="date-inputs" id="customDates" ${filters.range === 'custom' ? '' : 'hidden'}>
                <label class="date-field">
                    <span>Du</span>
                    <input type="date" id="dFrom" value="${esc(filters.dateFrom)}">
                </label>
                <label class="date-field">
                    <span>Au</span>
                    <input type="date" id="dTo" value="${esc(filters.dateTo)}">
                </label>
            </div>
        </div>

        <div class="ocards" id="olist">
            <p class="muted">Chargement…</p>
        </div>
    `;

    root.querySelector('#oStatut').onchange = (event) => {
        filters.statut = event.target.value;
        loadOrders(root);
    };

    root.querySelector('#oRange').onchange = (event) => {
        applyRange(event.target.value);
        const box = root.querySelector('#customDates');
        if (box) box.hidden = filters.range !== 'custom';
        loadOrders(root);
    };

    root.querySelector('#dFrom').onchange = (event) => {
        filters.range = 'custom';
        filters.dateFrom = event.target.value;
        loadOrders(root);
    };

    root.querySelector('#dTo').onchange = (event) => {
        filters.range = 'custom';
        filters.dateTo = event.target.value;
        loadOrders(root);
    };

    root.querySelector('#orefresh').onclick = () => loadOrders(root);

    let searchTimer;

    root.querySelector('#oq').oninput = (event) => {
        filters.q = event.target.value;
        clearTimeout(searchTimer);

        searchTimer = setTimeout(() => {
            loadOrders(root);
        }, 250);
    };

    await loadOrders(root);
}
