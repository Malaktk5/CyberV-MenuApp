import { api } from '../shared/api.js';
import { staffPage } from '../shared/staff.js';

const { main } = await staffPage('serveur', 'Salle');

const tables = await api('/api/staff/qr/tables', 'GET', undefined, { quiet: true }).catch(() => []);

main.innerHTML = `
    <div class="panel placeholder">
        <h2>Écran salle</h2>
        <p class="muted">En construction (F3) · QR codes des tables disponibles ci-dessous pour vos clients.</p>
    </div>

    <div style="margin-top:1.25rem;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:1rem;">
        ${tables.map((t) => `
            <div class="panel" style="padding:1rem;text-align:center;display:flex;flex-direction:column;align-items:center;gap:0.55rem;">
                <b>Table ${t.numero}</b>
                <small class="muted">${t.capacite} places</small>
                <img src="${t.qr_url}" alt="QR Table ${t.numero}" style="width:135px;height:135px;border-radius:8px;border:1px solid var(--line);background:#fff;padding:6px;">
                <a class="btn ghost sm" href="${t.qr_url}?download=true" download="table-${t.numero}-qr.png" style="width:100%;">Télécharger PNG</a>
            </div>
        `).join('') || ''}
    </div>
`;
