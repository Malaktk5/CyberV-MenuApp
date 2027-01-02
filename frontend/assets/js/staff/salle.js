import { api } from '../shared/api.js';
import { staffPage } from '../shared/staff.js';
import { beep, da, esc, toast } from '../shared/utils.js';
import { subscribeEvents } from '../shared/ws.js';

const { main, actions } = await staffPage('serveur', 'Salle');

actions.innerHTML = `<button class="ghost sm" id="srefresh">Actualiser</button>`;

main.innerHTML = `
    <div id="sboard"></div>
    <details class="panel" style="margin-top:1.35rem;">
        <summary style="cursor:pointer;font-weight:700;">QR codes des tables</summary>
        <div id="sqr" style="margin-top:1rem;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:1rem;"></div>
    </details>
`;

const board = document.getElementById('sboard');

const STATUTS = {
    recue: 'Reçue',
    en_preparation: 'En préparation',
    prete: 'Prête',
    servie: 'Servie',
};

const ETATS = {
    libre: { label: 'Libre', color: '#15803d' },
    occupee: { label: 'Occupée', color: '#d97706' },
    a_payer: { label: 'À payer', color: '#b91c1c' },
};

const GRID = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:1rem;align-items:start;';

let dejaPretes = null; // null = premier chargement, pas de bip
let derniereDemande = 0;

function alerter(commandes) {
    const pretes = commandes.filter((c) => c.statut === 'prete');
    const nouvelles = dejaPretes ? pretes.filter((c) => !dejaPretes.has(c.id)) : [];
    if (nouvelles.length) {
        beep();
        toast(`Commande prête : ${nouvelles.map((c) => c.numero).join(', ')}`);
    }
    dejaPretes = new Set(pretes.map((c) => c.id));
}

function renderCommande(c) {
    const prete = c.statut === 'prete';
    const client = c.mode === 'a_emporter' && c.client_nom ? ` · ${esc(c.client_nom)}` : '';
    const paiement = c.paiement_statut === 'paye' ? 'Payée' : 'Non payée';

    return `
        <div style="border-top:1px solid var(--line);padding:0.7rem 0;${prete ? 'background:#fef9c3;' : ''}">
            <div style="display:flex;justify-content:space-between;gap:0.5rem;">
                <b>${esc(c.numero)}</b>
                <span>${esc(STATUTS[c.statut] || c.statut)}</span>
            </div>
            <small class="muted">${da(c.total)} · ${paiement}${client}</small>
            ${prete ? `<button data-id="${c.id}" style="width:100%;margin-top:0.5rem;">Servie</button>` : ''}
        </div>
    `;
}

function renderTable(table) {
    const etat = ETATS[table.etat];

    return `
        <article class="panel" style="padding:1rem;border-top:5px solid ${etat.color};">
            <div style="display:flex;justify-content:space-between;margin-bottom:0.6rem;">
                <b>Table ${table.numero}</b>
                <b style="color:${etat.color};">${etat.label}</b>
            </div>
            ${table.commandes.map(renderCommande).join('')}
        </article>
    `;
}

async function loadBoard() {
    const demande = ++derniereDemande;

    try {
        const data = await api('/api/salle/tableau');
        // Une réponse plus ancienne ne doit pas écraser une plus récente.
        if (demande !== derniereDemande) return;

        alerter([...data.tables.flatMap((t) => t.commandes), ...data.a_emporter]);

        board.innerHTML = `
            <div style="${GRID}">
                ${data.tables.map(renderTable).join('')}
            </div>
            <section class="panel" style="margin-top:1.35rem;padding:1rem;">
                <h2>À emporter</h2>
                ${data.a_emporter.length
                    ? `<div style="${GRID}">${data.a_emporter.map(renderCommande).join('')}</div>`
                    : '<p class="muted">Aucune commande à emporter</p>'}
            </section>
        `;
    } catch (err) {
        if (demande !== derniereDemande) return;
        board.innerHTML = `<div class="panel"><p>Erreur de chargement : ${esc(err.message)}</p></div>`;
    }
}

board.addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-id]');
    if (!btn) return;

    btn.disabled = true;
    try {
        await api(`/api/salle/commandes/${btn.dataset.id}/servie`, 'POST');
        toast('Commande servie');
    } catch {
        // api() affiche déjà l'erreur ; le rechargement montre l'état actuel.
    }
    await loadBoard();
});

async function loadQrCodes() {
    const tables = await api('/api/staff/qr/tables', 'GET', undefined, { quiet: true }).catch(() => []);

    document.getElementById('sqr').innerHTML = tables.map((t) => `
        <div class="panel" style="padding:1rem;text-align:center;display:flex;flex-direction:column;align-items:center;gap:0.55rem;">
            <b>Table ${t.numero}</b>
            <small class="muted">${t.capacite} places</small>
            <img src="${t.qr_url}" alt="QR Table ${t.numero}" style="width:135px;height:135px;border-radius:8px;border:1px solid var(--line);background:#fff;padding:6px;">
            <a class="btn ghost sm" href="${t.qr_url}?download=true" download="table-${t.numero}-qr.png" style="width:100%;">Télécharger PNG</a>
        </div>
    `).join('');
}

document.getElementById('srefresh').onclick = loadBoard;
loadBoard();
loadQrCodes();
subscribeEvents((ev) => {
    if (['order_created', 'order_status_changed', 'order_paid'].includes(ev.type)) {
        loadBoard();
    }
});
setInterval(loadBoard, 5000); // filet de sécurité si le WebSocket est coupé