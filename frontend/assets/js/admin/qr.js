import { api } from '../shared/api.js';
import { esc, modal, toast } from '../shared/utils.js';

export async function render(root) {
    const tables = await api('/api/admin/qr/tables');

    root.innerHTML = `
        <div class="page-head">
            <div>
                <h2>Tables &amp; QR Codes</h2>
                <p class="page-sub muted">Gérez vos tables et téléchargez leurs QR codes pointant vers le menu.</p>
            </div>
            <div class="page-head-actions">
                <button class="ghost" id="printQr" type="button">
                    <span class="food-ico sm" style="--ico:url('/assets/img/icons/printer.svg')" aria-hidden="true"></span>
                    Tout imprimer
                </button>
                <button class="sp" id="newTable" type="button">+ Nouvelle table</button>
            </div>
        </div>

        <div class="qr-grid">
            ${tables.map((t) => `
                <article class="card qr-card ${t.active ? '' : 'off'}" data-tid="${t.id}">
                    <div class="qr-card-head">
                        <div>
                            <h3>Table ${t.numero}</h3>
                            <small class="muted">${t.capacite} place${t.capacite > 1 ? 's' : ''}</small>
                        </div>
                        <label class="qr-active-toggle" title="Table active">
                            <input type="checkbox" data-t-active ${t.active ? 'checked' : ''}>
                            <span>Active</span>
                        </label>
                    </div>

                    <div class="qr-img-box">
                        ${t.active ? `
                            <img
                                class="qr-img"
                                src="${t.qr_url}?v=${t.numero}"
                                alt="QR Code Table ${t.numero}"
                                loading="lazy"
                            >
                        ` : '<div class="qr-inactive-msg muted">Table désactivée</div>'}
                    </div>

                    <a class="qr-url" href="/?table=${t.numero}" target="_blank" rel="noopener">
                        ${esc(`/?table=${t.numero}`)}
                    </a>

                    <div class="qr-actions">
                        ${t.active ? `
                            <a class="btn ghost sm qr-dl-btn" href="${t.qr_url}?download=true" download="table-${t.numero}-qr.png">
                                <span class="food-ico sm" style="--ico:url('/assets/img/icons/download.svg')" aria-hidden="true"></span>
                                PNG
                            </a>
                        ` : ''}
                        <button type="button" class="ghost sm" data-t-edit>Modifier</button>
                        <button type="button" class="danger sm" data-t-del>Supprimer</button>
                    </div>
                </article>
            `).join('') || '<div class="card"><p class="muted">Aucune table configurée.</p></div>'}
        </div>
    `;

    root.querySelector('#printQr').onclick = () => window.print();
    root.querySelector('#newTable').onclick = () => openTableForm(root, null, tables);

    root.querySelectorAll('.qr-card[data-tid]').forEach((card) => {
        const table = tables.find((t) => t.id === Number(card.dataset.tid));

        card.querySelector('[data-t-active]').onchange = async (event) => {
            try {
                await api(`/api/admin/qr/tables/${table.id}`, 'PATCH', {
                    active: event.target.checked,
                });
                toast(event.target.checked ? 'Table activée' : 'Table désactivée');
                render(root);
            } catch {
                event.target.checked = !event.target.checked;
            }
        };

        card.querySelector('[data-t-edit]').onclick = () => {
            openTableForm(root, table, tables);
        };

        card.querySelector('[data-t-del]').onclick = async () => {
            if (!confirm(`Supprimer la table ${table.numero} ?`)) return;
            try {
                await api(`/api/admin/qr/tables/${table.id}`, 'DELETE');
                toast('Table supprimée');
                render(root);
            } catch {
                // api() displays error.
            }
        };
    });
}

function showCreatedQrModal(table) {
    const dialog = document.querySelector('#dlg');
    dialog.innerHTML = `
        <div class="dlg-form qr-created-modal">
            <div class="dlg-head">
                <h3>Table ${table.numero} créée</h3>
                <button type="button" class="ghost sm" id="qr-close">Fermer</button>
            </div>
            <p class="muted" style="margin:0;">${table.capacite} place${table.capacite > 1 ? 's' : ''} · Redirection vers <b>/?table=${table.numero}</b></p>
            <div class="qr-img-box" style="margin:0 auto;">
                ${table.active
                    ? `<img class="qr-img" src="${table.qr_url}?v=${Date.now()}" alt="QR Code Table ${table.numero}">`
                    : '<div class="qr-inactive-msg muted">Table désactivée</div>'}
            </div>
            <div class="dlg-act" style="justify-content:center;">
                ${table.active ? `
                    <a class="btn" href="${table.qr_url}?download=true" download="table-${table.numero}-qr.png">
                        Télécharger PNG
                    </a>
                ` : ''}
                <button type="button" class="ghost" id="qr-ok">Terminer</button>
            </div>
        </div>
    `;
    dialog.querySelector('#qr-close').onclick = () => dialog.close();
    dialog.querySelector('#qr-ok').onclick = () => dialog.close();
    dialog.showModal();
}

function openTableForm(root, table = null, existingTables = []) {
    const usedNums = new Set(
        existingTables.filter((t) => t.id !== table?.id).map((t) => t.numero),
    );
    let nextNum = 1;
    while (usedNums.has(nextNum)) nextNum += 1;

    modal(
        table ? `Modifier la table ${table.numero}` : 'Nouvelle table',
        `
            <div class="two">
                <label>
                    Numéro de table (1–200)
                    <input
                        name="numero"
                        type="number"
                        min="1"
                        max="200"
                        required
                        value="${table?.numero ?? nextNum}"
                    >
                </label>
                <label>
                    Nombre de places (1–20)
                    <input
                        name="capacite"
                        type="number"
                        min="1"
                        max="20"
                        required
                        value="${table?.capacite ?? 4}"
                    >
                </label>
            </div>
            <label class="row">
                <input type="checkbox" name="active" ${table?.active === false ? '' : 'checked'}>
                Table active (QR code utilisable)
            </label>
        `,
        async (form) => {
            const numero = Number(form.numero.value);
            const capacite = Number(form.capacite.value);

            if (!Number.isInteger(numero) || numero < 1 || numero > 200) {
                toast('Numéro de table invalide (entre 1 et 200)', 'err');
                return false;
            }
            if (usedNums.has(numero)) {
                toast(`La table ${numero} existe déjà`, 'err');
                return false;
            }
            if (!Number.isInteger(capacite) || capacite < 1 || capacite > 20) {
                toast('Le nombre de places doit être entre 1 et 20', 'err');
                return false;
            }

            const body = {
                numero,
                capacite,
                active: form.active.checked,
            };
            try {
                const saved = await api(
                    table ? `/api/admin/qr/tables/${table.id}` : '/api/admin/qr/tables',
                    table ? 'PATCH' : 'POST',
                    body,
                );
                toast(table ? 'Table modifiée' : 'Table créée');
                await render(root);
                if (!table) {
                    setTimeout(() => showCreatedQrModal(saved), 0);
                }
            } catch {
                return false;
            }
        },
    );
}
