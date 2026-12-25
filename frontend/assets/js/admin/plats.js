import { api } from '../shared/api.js';
import { attrUrl, da, esc, modal, toast } from '../shared/utils.js';

const filters = {
    category: '',
    query: '',
    archives: false,
    menuDuJour: false,
};

function renderOptionPills(options = []) {
    if (!options.length) {
        return '<div class="opt-empty muted">Aucun supplément</div>';
    }

    return `
        <div class="opt-pills">
            ${options.map((opt) => `
                <span class="opt-pill ${opt.actif ? '' : 'inactive'}">
                    ${opt.groupe ? `<small>${esc(opt.groupe)} :</small> ` : ''}${esc(opt.nom)}
                    ${opt.prix > 0 ? `<b>+${da(opt.prix)}</b>` : ''}
                </span>
            `).join('')}
        </div>
    `;
}

export async function render(root) {
    const requestedCat = sessionStorage.getItem('admin_plats_cat');
    if (requestedCat !== null) {
        filters.category = requestedCat;
        sessionStorage.removeItem('admin_plats_cat');
    }

    const [categories, dishes] = await Promise.all([
        api('/api/admin/categories'),
        api(`/api/admin/plats?archives=${filters.archives}`),
    ]);

    const visibleDishes = dishes.filter((dish) => (
        (!filters.category || String(dish.categorie_id) === filters.category)
        && (!filters.menuDuJour || dish.menu_du_jour)
        && (!filters.query
            || dish.nom.toLowerCase().includes(filters.query.toLowerCase()))
    ));

    root.innerHTML = `
        <div class="page-head">
            <div>
                <h2>Plats &amp; Suppléments</h2>
            </div>
            <button class="sp" id="new">+ Nouveau plat</button>
        </div>

        <div class="toolbar">
            <input
                id="q"
                class="toolbar-search"
                placeholder="Rechercher un plat…"
                value="${esc(filters.query)}"
            >

            <select id="fc">
                <option value="">Toutes les catégories</option>
                ${categories.map((category) => `
                    <option
                        value="${category.id}"
                        ${String(category.id) === filters.category ? 'selected' : ''}
                    >${esc(category.nom)}</option>
                `).join('')}
            </select>

            <label class="toolbar-check">
                <input type="checkbox" id="fmj" ${filters.menuDuJour ? 'checked' : ''}>
                Menu du jour
            </label>

            <label class="toolbar-check">
                <input type="checkbox" id="fa" ${filters.archives ? 'checked' : ''}>
                Afficher les archivés
            </label>
        </div>

        <div class="pgrid">
            ${visibleDishes.map((dish) => `
                <div
                    class="pcard ${dish.disponible ? '' : 'off'} ${dish.archive ? 'arch' : ''}"
                    data-id="${dish.id}"
                >
                    <div
                        class="pimg ${attrUrl(dish.photo_url) ? 'has' : ''}"
                        ${attrUrl(dish.photo_url)
                            ? `style="background-image:url('${attrUrl(dish.photo_url)}')"`
                            : ''}
                    >
                        ${dish.archive ? '<span class="tag">Archivé</span>' : ''}
                        ${dish.menu_du_jour && !dish.archive ? '<span class="tag green">Menu du jour</span>' : ''}
                        ${!dish.disponible && !dish.archive
                            ? '<span class="tag red">Épuisé</span>'
                            : ''}
                    </div>

                    <div class="pmain">
                        <div class="ptop">
                            <h3>${esc(dish.nom)}</h3>
                            <b>${da(dish.prix)}</b>
                        </div>

                        <small class="muted">
                            ${esc(dish.categorie)} · ${dish.temps_preparation} min
                        </small>
                        <p>${esc(dish.description)}</p>

                        ${renderOptionPills(dish.options)}
                    </div>

                    <div class="pact">
                        <label>
                            <input
                                type="checkbox"
                                data-av
                                ${dish.disponible ? 'checked' : ''}
                                ${dish.archive ? 'disabled' : ''}
                            >
                            Disponible
                        </label>
                        <label>
                            <input
                                type="checkbox"
                                data-mj
                                ${dish.menu_du_jour ? 'checked' : ''}
                                ${dish.archive ? 'disabled' : ''}
                            >
                            Menu du jour
                        </label>

                        <button class="ghost sm" data-opts>
                            Suppléments (${(dish.options || []).length})
                        </button>
                        <button class="ghost sm" data-edit>Modifier</button>
                        <button class="ghost sm" data-arch>
                            ${dish.archive ? 'Restaurer' : 'Archiver'}
                        </button>
                        <button class="danger sm" data-del>Supprimer</button>
                    </div>
                </div>
            `).join('') || '<p class="muted">Aucun plat trouvé.</p>'}
        </div>
    `;

    root.querySelector('#q').oninput = (event) => {
        filters.query = event.target.value;

        clearTimeout(render.searchTimer);
        render.searchTimer = setTimeout(() => render(root), 250);
    };

    root.querySelector('#fc').onchange = (event) => {
        filters.category = event.target.value;
        render(root);
    };

    root.querySelector('#fmj').onchange = (event) => {
        filters.menuDuJour = event.target.checked;
        render(root);
    };

    root.querySelector('#fa').onchange = (event) => {
        filters.archives = event.target.checked;
        render(root);
    };

    root.querySelector('#new').onclick = () => openDishForm(root, categories);

    root.querySelectorAll('.pcard').forEach((card) => {
        const dish = dishes.find((item) => item.id === Number(card.dataset.id));

        card.querySelector('[data-av]').onchange = async (event) => {
            card.classList.toggle('off', !event.target.checked);

            try {
                await api(
                    `/api/staff/plats/${dish.id}/disponibilite`,
                    'PATCH',
                    { disponible: event.target.checked },
                );
            } catch {
                event.target.checked = !event.target.checked;
                card.classList.toggle('off', !event.target.checked);
            }
        };

        card.querySelector('[data-mj]').onchange = async (event) => {
            try {
                await api(
                    `/api/admin/plats/${dish.id}/menu-du-jour`,
                    'PATCH',
                    { menu_du_jour: event.target.checked },
                );
                toast(event.target.checked ? 'Ajouté au Menu du jour' : 'Retiré du Menu du jour');
                render(root);
            } catch {
                event.target.checked = !event.target.checked;
            }
        };

        card.querySelector('[data-opts]').onclick = () => {
            openOptionsModal(root, dish);
        };

        card.querySelector('[data-edit]').onclick = () => {
            openDishForm(root, categories, dish);
        };

        card.querySelector('[data-arch]').onclick = async () => {
            await api(
                `/api/admin/plats/${dish.id}/${dish.archive ? 'restaurer' : 'archiver'}`,
                'POST',
            );

            toast(dish.archive ? 'Plat restauré' : 'Plat archivé');
            render(root);
        };

        card.querySelector('[data-del]').onclick = async () => {
            if (!confirm(`Supprimer définitivement « ${dish.nom} » ?`)) {
                return;
            }

            try {
                await api(`/api/admin/plats/${dish.id}`, 'DELETE');
                toast('Plat supprimé');
                render(root);
            } catch {
                // api() displays the error.
            }
        };
    });
}

async function openOptionsModal(root, dish) {
    const dialog = document.querySelector('#dlg');

    async function draw() {
        const options = await api(`/api/admin/plats/${dish.id}/options`);

        dialog.innerHTML = `
            <form method="dialog" class="dlg-form">
                <div class="dlg-head">
                    <h3>Suppléments &amp; options · ${esc(dish.nom)}</h3>
                    <button type="button" class="ghost sm" id="opt-close">Fermer</button>
                </div>

                <div class="opt-list">
                    ${options.map((opt) => `
                        <div class="opt-row" data-oid="${opt.id}">
                            <label class="opt-toggle">
                                <input type="checkbox" data-opt-active ${opt.actif ? 'checked' : ''} title="Actif">
                            </label>
                            <input class="opt-edit-nom" type="text" maxlength="100" value="${esc(opt.nom)}" aria-label="Nom du supplément">
                            <input class="opt-edit-prix" type="number" min="0" step="any" value="${opt.prix}" aria-label="Prix (DA)">
                            <button type="button" class="ghost sm" data-opt-save>Enregistrer</button>
                            <button type="button" class="danger sm" data-opt-del>×</button>
                        </div>
                    `).join('') || '<p class="muted">Aucun supplément configuré pour ce plat.</p>'}
                </div>

                <div class="opt-add-box">
                    <h4>Ajouter un supplément</h4>
                    <div class="opt-inline-add">
                        <input id="opt-nom" maxlength="100" placeholder="Nom (ex : Fromage en plus)">
                        <input id="opt-prix" type="number" min="0" step="any" value="0" placeholder="Prix (DA)">
                        <button type="button" class="sp" id="opt-add">+ Ajouter</button>
                    </div>
                </div>
            </form>
        `;

        dialog.querySelector('#opt-close').onclick = () => {
            dialog.close();
            render(root);
        };

        dialog.querySelectorAll('.opt-row[data-oid]').forEach((row) => {
            const oid = Number(row.dataset.oid);

            row.querySelector('[data-opt-active]').onchange = async (event) => {
                try {
                    await api(`/api/admin/options/${oid}`, 'PATCH', {
                        actif: event.target.checked,
                    });
                    toast('Supplément mis à jour');
                } catch {
                    event.target.checked = !event.target.checked;
                }
            };

            row.querySelector('[data-opt-save]').onclick = async () => {
                const nom = row.querySelector('.opt-edit-nom').value.trim();
                const prix = Math.max(0, Number(row.querySelector('.opt-edit-prix').value) || 0);
                if (!nom) {
                    toast('Indiquez le nom du supplément', 'err');
                    return;
                }
                try {
                    await api(`/api/admin/options/${oid}`, 'PATCH', { nom, prix });
                    toast('Supplément enregistré');
                } catch {
                    // api() displays error.
                }
            };

            row.querySelector('[data-opt-del]').onclick = async () => {
                try {
                    await api(`/api/admin/options/${oid}`, 'DELETE');
                    toast('Supplément supprimé');
                    await draw();
                } catch {
                    // api() displays error.
                }
            };
        });

        dialog.querySelector('#opt-add').onclick = async () => {
            const nom = dialog.querySelector('#opt-nom').value.trim();
            const prix = Math.max(0, Number(dialog.querySelector('#opt-prix').value) || 0);

            if (!nom) {
                toast('Indiquez le nom du supplément', 'err');
                dialog.querySelector('#opt-nom').focus();
                return;
            }

            try {
                await api(`/api/admin/plats/${dish.id}/options`, 'POST', {
                    groupe: null,
                    nom,
                    prix,
                    actif: true,
                });
                toast('Supplément ajouté');
                await draw();
            } catch {
                // api() displays error.
            }
        };
    }

    if (!dialog.open) {
        dialog.showModal();
    }
    await draw();
}

export function openDishForm(root, categories, dish = null, onSaved = null, defaultCategoryId = null) {
    if (!categories.length) {
        toast("Créez d'abord une catégorie", 'err');
        return;
    }

    const selectedCatId = dish?.categorie_id ?? defaultCategoryId ?? categories[0].id;
    const draftOptions = (dish?.options || []).map((o) => ({
        groupe: o.groupe || '',
        nom: o.nom,
        prix: Number(o.prix) || 0,
        actif: o.actif !== false,
    }));

    const form = modal(
        dish ? 'Modifier le plat' : 'Nouveau plat',
        `
            <label>
                Nom du plat
                <input name="nom" required maxlength="150" placeholder="Ex : Burger maison, Tajine…" value="${esc(dish?.nom)}">
            </label>

            <div class="two">
                <label>
                    Catégorie
                    <select name="categorie_id">
                        ${categories.map((category) => `
                            <option
                                value="${category.id}"
                                ${selectedCatId === category.id ? 'selected' : ''}
                            >${esc(category.nom)}</option>
                        `).join('')}
                    </select>
                </label>

                <label>
                    Prix (DA)
                    <input
                        name="prix"
                        type="number"
                        min="0"
                        step="any"
                        required
                        value="${dish?.prix ?? ''}"
                    >
                </label>
            </div>

            <div class="two">
                <label>
                    Temps de préparation (min)
                    <input
                        name="temps_preparation"
                        type="number"
                        min="0"
                        value="${dish?.temps_preparation ?? 10}"
                    >
                </label>

                <label class="row dish-available-label">
                    <input
                        type="checkbox"
                        name="disponible"
                        ${dish?.disponible === false ? '' : 'checked'}
                    >
                    Disponible à la commande
                </label>
            </div>

            <label class="row">
                <input
                    type="checkbox"
                    name="menu_du_jour"
                    ${dish?.menu_du_jour ? 'checked' : ''}
                >
                Mettre en avant dans le Menu du jour
            </label>

            <label>
                Description
                <textarea name="description" placeholder="Ingrédients, préparation…">${esc(dish?.description)}</textarea>
            </label>

            <div class="two photo-row">
                <label>
                    Photo du plat
                    <input type="file" name="file" accept="image/png,image/jpeg,image/webp">
                </label>
                <div
                    class="prev"
                    id="prev"
                    style="background-image:url('${attrUrl(dish?.photo_url)}')"
                ></div>
            </div>

            <input type="hidden" name="photo_url" value="${esc(dish?.photo_url)}">

            <div class="dish-opts-builder">
                <div class="dish-opts-head">
                    <h4>Suppléments</h4>
                </div>

                <div class="opt-list compact" id="draftOptsList"></div>

                <div class="opt-inline-add">
                    <input id="dOptNom" maxlength="100" placeholder="Nom du supplément (ex : Fromage en plus)">
                    <input id="dOptPrix" type="number" min="0" step="any" value="0" placeholder="Prix (DA)">
                    <button type="button" class="ghost sm" id="dOptAdd">+ Ajouter</button>
                </div>
            </div>
        `,
        async (dialogForm) => {
            const formData = new FormData(dialogForm);

            const body = {
                nom: formData.get('nom'),
                categorie_id: Number(formData.get('categorie_id')),
                prix: Number(formData.get('prix')),
                temps_preparation: Number(formData.get('temps_preparation')) || 0,
                disponible: dialogForm.disponible.checked,
                menu_du_jour: dialogForm.menu_du_jour.checked,
                description: formData.get('description') || null,
                photo_url: formData.get('photo_url') || null,
                options: draftOptions.map((o) => ({
                    groupe: o.groupe || null,
                    nom: o.nom,
                    prix: Number(o.prix) || 0,
                    actif: Boolean(o.actif),
                })),
            };

            try {
                await api(
                    dish ? `/api/admin/plats/${dish.id}` : '/api/admin/plats',
                    dish ? 'PUT' : 'POST',
                    body,
                );

                toast(dish ? 'Plat modifié' : 'Plat créé');
                if (onSaved) {
                    onSaved();
                } else {
                    render(root);
                }
            } catch {
                return false;
            }
        },
    );

    function renderDraftOptions() {
        const box = form.querySelector('#draftOptsList');
        if (!box) return;

        if (!draftOptions.length) {
            box.innerHTML = '<p class="muted opt-empty">Aucun supplément ajouté pour ce plat.</p>';
            return;
        }

        box.innerHTML = draftOptions.map((opt, idx) => `
            <div class="opt-row" data-didx="${idx}">
                <label class="opt-toggle">
                    <input type="checkbox" data-d-active ${opt.actif ? 'checked' : ''} title="Actif">
                </label>
                <input class="opt-edit-nom" type="text" maxlength="100" value="${esc(opt.nom)}" data-d-nom aria-label="Nom">
                <input class="opt-edit-prix" type="number" min="0" step="any" value="${opt.prix}" data-d-prix aria-label="Prix (DA)">
                <button type="button" class="danger sm" data-d-del>×</button>
            </div>
        `).join('');

        box.querySelectorAll('.opt-row[data-didx]').forEach((row) => {
            const idx = Number(row.dataset.didx);
            row.querySelector('[data-d-active]').onchange = (e) => {
                draftOptions[idx].actif = e.target.checked;
            };
            row.querySelector('[data-d-nom]').oninput = (e) => {
                draftOptions[idx].nom = e.target.value;
            };
            row.querySelector('[data-d-prix]').oninput = (e) => {
                draftOptions[idx].prix = Math.max(0, Number(e.target.value) || 0);
            };
            row.querySelector('[data-d-del]').onclick = () => {
                draftOptions.splice(idx, 1);
                renderDraftOptions();
            };
        });
    }

    function addDraftOption(groupe, nom, prix) {
        const cleanNom = nom.trim();
        if (!cleanNom) {
            toast('Indiquez le nom du supplément', 'err');
            return;
        }
        if (draftOptions.some((o) => o.nom.toLowerCase() === cleanNom.toLowerCase())) {
            toast('Ce supplément est déjà dans la liste', 'err');
            return;
        }
        draftOptions.push({
            groupe: groupe.trim(),
            nom: cleanNom,
            prix: Math.max(0, Number(prix) || 0),
            actif: true,
        });
        renderDraftOptions();
    }

    renderDraftOptions();

    form.querySelector('#dOptAdd').onclick = () => {
        const nom = form.querySelector('#dOptNom');
        const prix = form.querySelector('#dOptPrix');
        addDraftOption('', nom.value, prix.value);
        nom.value = '';
        prix.value = '0';
        nom.focus();
    };

    form.file.onchange = async () => {
        const file = form.file.files[0];
        if (!file) return;

        try {
            const uploaded = await api('/api/admin/upload', 'POST', file);
            form.photo_url.value = uploaded.url;

            form.querySelector('#prev').style.backgroundImage =
                `url('${attrUrl(uploaded.url)}')`;
        } catch {
            form.file.value = '';
        }
    };
}
