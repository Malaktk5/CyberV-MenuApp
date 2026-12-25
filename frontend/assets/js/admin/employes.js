import { api } from '../shared/api.js';
import { esc, modal, toast } from '../shared/utils.js';

const ROLES = {
    gerant: 'Gérant',
    cuisinier: 'Cuisinier',
    serveur: 'Serveur',
    caissier: 'Caissier',
};

const filters = {
    query: '',
    role: '',
};

function renderRows(root, data) {
    const tbody = root.querySelector('#empBody');
    if (!tbody) return;

    const q = filters.query.trim().toLowerCase();
    const visible = data.employes.filter((emp) => {
        const matchesRole = !filters.role || emp.role === filters.role;
        const fullName = `${emp.prenom} ${emp.nom}`.toLowerCase();
        const matchesQuery = !q
            || fullName.includes(q)
            || (emp.email || '').toLowerCase().includes(q)
            || (ROLES[emp.role] || '').toLowerCase().includes(q);
        return matchesRole && matchesQuery;
    });

    tbody.innerHTML = visible.map((employee) => `
        <tr data-id="${employee.id}">
            <td><b>${esc(employee.prenom)} ${esc(employee.nom)}</b></td>
            <td>${esc(employee.email)}</td>
            <td><span class="tag">${ROLES[employee.role] || esc(employee.role)}</span></td>
            <td>
                <input
                    type="checkbox"
                    data-act
                    ${employee.actif ? 'checked' : ''}
                >
            </td>
            <td class="table-actions">
                <button class="ghost sm" data-pw>
                    Nouveau mot de passe
                </button>
            </td>
        </tr>
    `).join('') || `
        <tr>
            <td colspan="5" class="muted">Aucun employé ne correspond à votre recherche.</td>
        </tr>
    `;

    tbody.querySelectorAll('tr[data-id]').forEach((row) => {
        const employeeId = row.dataset.id;

        row.querySelector('[data-act]').onchange = async (event) => {
            try {
                await api(`/api/admin/employes/${employeeId}`, 'PATCH', {
                    actif: event.target.checked,
                });
                toast('Statut mis à jour');
                render(root);
            } catch {
                event.target.checked = !event.target.checked;
            }
        };

        row.querySelector('[data-pw]').onclick = () => {
            modal(
                'Nouveau mot de passe',
                `
                    <label>
                        Mot de passe (8 caractères min.)
                        <input name="pw" type="password" minlength="8" required>
                    </label>
                `,
                async (form) => {
                    try {
                        await api(`/api/admin/employes/${employeeId}`, 'PATCH', {
                            mot_de_passe: form.pw.value,
                        });
                        toast('Mot de passe modifié');
                    } catch {
                        return false;
                    }
                },
            );
        };
    });
}

export async function render(root) {
    const data = await api('/api/admin/employes');

    root.innerHTML = `
        <div class="page-head">
            <div>
                <h2>Employés</h2>
                <p class="page-sub muted">${data.total} compte${data.total > 1 ? 's' : ''} actif${data.total > 1 ? 's' : ''}</p>
            </div>
            <button class="sp" id="new">+ Nouveau compte</button>
        </div>

        <div class="toolbar">
            <input
                id="empSearch"
                class="toolbar-search"
                placeholder="Rechercher un employé (nom, prénom, email)…"
                value="${esc(filters.query)}"
            >

            <div class="role-pills">
                <button type="button" data-role="" class="${filters.role === '' ? 'on' : ''}">
                    Tous (${data.employes.length})
                </button>
                ${Object.entries(data.par_role).map(([role, count]) => `
                    <button type="button" data-role="${role}" class="${filters.role === role ? 'on' : ''}">
                        ${ROLES[role]} (${count})
                    </button>
                `).join('')}
            </div>
        </div>

        <div class="tbl">
            <table>
                <thead>
                    <tr>
                        <th>Nom</th>
                        <th>Email</th>
                        <th>Rôle</th>
                        <th>Actif</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody id="empBody"></tbody>
            </table>
        </div>
    `;

    renderRows(root, data);

    root.querySelector('#new').onclick = () => openCreateForm(root);

    root.querySelector('#empSearch').oninput = (event) => {
        filters.query = event.target.value;
        renderRows(root, data);
    };

    root.querySelectorAll('[data-role]').forEach((btn) => {
        btn.onclick = () => {
            filters.role = btn.dataset.role;
            root.querySelectorAll('[data-role]').forEach((b) => {
                b.classList.toggle('on', b.dataset.role === filters.role);
            });
            renderRows(root, data);
        };
    });
}

function openCreateForm(root) {
    modal(
        'Nouveau compte employé',
        `
            <div class="two">
                <label>
                    Prénom
                    <input name="prenom" required>
                </label>

                <label>
                    Nom
                    <input name="nom" required>
                </label>
            </div>

            <label>
                Email
                <input name="email" type="email" required>
            </label>

            <div class="two">
                <label>
                    Téléphone
                    <input name="telephone">
                </label>

                <label>
                    Rôle
                    <select name="role">
                        ${Object.entries(ROLES).map(([value, label]) => `
                            <option value="${value}">${label}</option>
                        `).join('')}
                    </select>
                </label>
            </div>

            <label>
                Mot de passe (8 caractères min.)
                <input name="mot_de_passe" type="password" minlength="8" required>
            </label>
        `,
        async (form) => {
            const payload = Object.fromEntries(new FormData(form));

            if (!payload.telephone) {
                delete payload.telephone;
            }

            try {
                await api('/api/admin/employes', 'POST', payload);
                toast('Compte créé');
                render(root);
            } catch {
                return false;
            }
        },
    );
}
