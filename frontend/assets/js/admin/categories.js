import { api } from '../shared/api.js';
import { attrUrl, da, esc, modal, toast } from '../shared/utils.js';
import { openDishForm } from './plats.js';

const CATEGORY_ICONS = [
    [/entr[ée]e|salade|mezz[ée]/i, 'salad'],
    [/soupe|chorba|velout[ée]/i, 'soup'],
    [/burger|sandwich|tacos|panini|wrap/i, 'sandwich'],
    [/pizza|calzone/i, 'pizza'],
    [/grill|viande|steak|poulet|brochette|kebab/i, 'beef'],
    [/poisson|mer|crevette|sushi|saumon/i, 'fish'],
    [/dessert|g[âa]teau|tarte|p[âa]tisserie/i, 'cake-slice'],
    [/glace|sorbet/i, 'ice-cream-cone'],
    [/caf[ée]|expresso|cappuccino|latte|th[ée]/i, 'coffee'],
    [/boisson|jus|smoothie|soda/i, 'cup-soda'],
    [/petit[- ]d[ée]j|brunch|viennoiserie/i, 'croissant'],
];

const uiState = {
    showPreview: false,
    expanded: new Set(),
};

function categoryIconName(name) {
    const match = CATEGORY_ICONS.find(([pattern]) => pattern.test(name || ''));
    return match ? match[1] : 'utensils';
}

function foodIcon(name, extraClass = '') {
    const icon = categoryIconName(name);
    return `<span class="food-ico ${extraClass}" style="--ico:url('/assets/img/icons/${icon}.svg')" aria-hidden="true"></span>`;
}

function renderClientPreview() {
    return `
        <aside class="menu-preview-col">
            <div class="phone-wrap">
                <div class="phone-toolbar">
                    <div class="phone-label">
                        <span class="food-ico sm" style="--ico:url('/assets/img/icons/smartphone.svg')" aria-hidden="true"></span>
                        <b>Vue client (interactive)</b>
                    </div>
                    <a class="btn ghost sm" href="/" target="_blank" rel="noopener">
                        <span class="food-ico sm" style="--ico:url('/assets/img/icons/eye.svg')" aria-hidden="true"></span>
                        Plein écran
                    </a>
                </div>
                <div class="phone-frame">
                    <div class="phone-notch"></div>
                    <iframe class="client-iframe" src="/" title="Aperçu client"></iframe>
                </div>
            </div>
        </aside>
    `;
}

export async function render(root) {
    const [categories, dishes] = await Promise.all([
        api('/api/admin/categories'),
        api('/api/admin/plats?archives=false'),
    ]);

    const byCat = new Map();
    dishes.forEach((d) => {
        if (!byCat.has(d.categorie_id)) byCat.set(d.categorie_id, []);
        byCat.get(d.categorie_id).push(d);
    });

    root.innerHTML = `
        <div class="page-head">
            <div>
                <h2>Catégories &amp; Carte</h2>
                <p class="page-sub muted">Glissez les catégories ou les plats pour organiser votre menu.</p>
            </div>
            <div class="page-head-actions">
                <button class="ghost" id="togglePreview" type="button">
                    <span class="food-ico sm" style="--ico:url('/assets/img/icons/smartphone.svg')" aria-hidden="true"></span>
                    ${uiState.showPreview ? 'Masquer aperçu client' : 'Aperçu client'}
                </button>
                <button class="sp" id="new" type="button">+ Nouvelle catégorie</button>
            </div>
        </div>

        <div class="${uiState.showPreview ? 'menu-builder' : ''}">
            <div class="cat-list" id="catList">
                ${categories.map((category, index) => {
                    const catDishes = byCat.get(category.id) || [];
                    const isExpanded = uiState.expanded.has(category.id);

                    return `
                        <article
                            class="card cat-section"
                            data-id="${category.id}"
                            draggable="true"
                        >
                            <div class="cat-row">
                                <div class="cat-row-left">
                                    <span class="cat-grip" aria-hidden="true">
                                        <span class="food-ico sm" style="--ico:url('/assets/img/icons/grip-vertical.svg')"></span>
                                    </span>
                                    <span class="cat-num" title="Ordre d'affichage">${index + 1}</span>
                                    <div class="cat-icon">${foodIcon(category.nom)}</div>
                                    <div class="cat-info">
                                        <h3>${esc(category.nom)}</h3>
                                        <button type="button" class="cat-count" data-toggle-dishes>
                                            ${isExpanded ? '▾' : '▸'} ${catDishes.length} plat${catDishes.length > 1 ? 's' : ''}
                                        </button>
                                    </div>
                                </div>

                                <div class="cat-row-right">
                                    <div class="cat-move">
                                        <button
                                            type="button"
                                            class="ghost sm icon-btn"
                                            data-up
                                            ${index === 0 ? 'disabled' : ''}
                                            aria-label="Monter"
                                        >↑</button>
                                        <button
                                            type="button"
                                            class="ghost sm icon-btn"
                                            data-down
                                            ${index === categories.length - 1 ? 'disabled' : ''}
                                            aria-label="Descendre"
                                        >↓</button>
                                    </div>
                                    <button type="button" class="ghost sm" data-add-dish>+ Plat</button>
                                    <button type="button" class="ghost sm" data-edit>Renommer</button>
                                    <button type="button" class="danger sm" data-del>Supprimer</button>
                                </div>
                            </div>

                            ${isExpanded ? `
                                <div class="cat-dishes" data-cat-drop="${category.id}">
                                    ${catDishes.map((dish, dIdx) => `
                                        <div
                                            class="cat-dish-row ${dish.disponible ? '' : 'off'}"
                                            data-did="${dish.id}"
                                            draggable="true"
                                        >
                                            <div class="cat-dish-info">
                                                <span class="cat-grip" aria-hidden="true">
                                                    <span class="food-ico sm" style="--ico:url('/assets/img/icons/grip-vertical.svg')"></span>
                                                </span>
                                                <div
                                                    class="cat-dish-thumb ${attrUrl(dish.photo_url) ? 'has' : ''}"
                                                    ${attrUrl(dish.photo_url)
                                                        ? `style="background-image:url('${attrUrl(dish.photo_url)}')"`
                                                        : ''}
                                                ></div>
                                                <div>
                                                    <b>${esc(dish.nom)}</b>
                                                    <small class="muted">
                                                        ${da(dish.prix)}
                                                        ${(dish.options || []).length
                                                            ? ` · ${dish.options.length} supplément${dish.options.length > 1 ? 's' : ''}`
                                                            : ''}
                                                    </small>
                                                </div>
                                            </div>

                                            <div class="cat-dish-actions">
                                                <button
                                                    type="button"
                                                    class="ghost sm icon-btn"
                                                    data-dish-up
                                                    ${dIdx === 0 ? 'disabled' : ''}
                                                    aria-label="Monter le plat"
                                                >↑</button>
                                                <button
                                                    type="button"
                                                    class="ghost sm icon-btn"
                                                    data-dish-down
                                                    ${dIdx === catDishes.length - 1 ? 'disabled' : ''}
                                                    aria-label="Descendre le plat"
                                                >↓</button>

                                                <label class="cat-dish-avail" title="Disponible">
                                                    <input type="checkbox" data-dish-av ${dish.disponible ? 'checked' : ''}>
                                                    <span>Dispo</span>
                                                </label>

                                                <select class="cat-move-select" data-move-cat aria-label="Déplacer vers une catégorie">
                                                    ${categories.map((c) => `
                                                        <option value="${c.id}" ${c.id === dish.categorie_id ? 'selected' : ''}>
                                                            ${esc(c.nom)}
                                                        </option>
                                                    `).join('')}
                                                </select>

                                                <button type="button" class="ghost sm" data-edit-dish>Modifier</button>
                                            </div>
                                        </div>
                                    `).join('') || '<p class="muted cat-dishes-empty">Aucun plat dans cette catégorie. Cliquez sur « + Plat » pour en ajouter un.</p>'}
                                </div>
                            ` : ''}
                        </article>
                    `;
                }).join('') || `
                    <div class="card">
                        <p class="muted">Aucune catégorie pour le moment. Créez-en une (ex : Entrées, Plats, Desserts, Boissons).</p>
                    </div>
                `}
            </div>

            ${uiState.showPreview ? renderClientPreview() : ''}
        </div>
    `;

    root.querySelector('#togglePreview').onclick = () => {
        uiState.showPreview = !uiState.showPreview;
        render(root);
    };

    root.querySelector('#new').onclick = () => openCategoryForm(root);

    async function saveCategoryOrder(ids) {
        await api('/api/admin/categories/reorder', 'POST', { ids });
        toast('Ordre du menu mis à jour');
        render(root);
    }

    async function saveDishOrder(categorieId, ids) {
        await api('/api/admin/plats/reorder', 'POST', { categorie_id: categorieId, ids });
        toast('Ordre des plats mis à jour');
        render(root);
    }

    let draggedCatId = null;
    let draggedDish = null;

    root.querySelectorAll('.cat-section[data-id]').forEach((card, idx) => {
        const category = categories.find(
            (item) => item.id === Number(card.dataset.id),
        );
        const catDishes = byCat.get(category.id) || [];

        card.ondragstart = (event) => {
            if (event.target.closest('.cat-dish-row')) return;
            draggedCatId = category.id;
            card.classList.add('dragging');
        };

        card.ondragend = () => {
            draggedCatId = null;
            card.classList.remove('dragging');
            root.querySelectorAll('.cat-section').forEach((c) => c.classList.remove('drag-over'));
        };

        card.ondragover = (event) => {
            if (draggedCatId && draggedCatId !== category.id) {
                event.preventDefault();
                card.classList.add('drag-over');
            } else if (draggedDish && draggedDish.categorie_id !== category.id) {
                event.preventDefault();
                card.classList.add('drag-over');
            }
        };

        card.ondragleave = () => {
            card.classList.remove('drag-over');
        };

        card.ondrop = async (event) => {
            card.classList.remove('drag-over');
            if (draggedDish && draggedDish.categorie_id !== category.id) {
                event.preventDefault();
                const targetIds = [...catDishes.map((d) => d.id), draggedDish.id];
                draggedDish = null;
                uiState.expanded.add(category.id);
                await saveDishOrder(category.id, targetIds);
                return;
            }
            if (!draggedCatId || draggedCatId === category.id) return;
            event.preventDefault();

            const ids = categories.map((c) => c.id);
            const fromIdx = ids.indexOf(draggedCatId);
            const toIdx = ids.indexOf(category.id);
            ids.splice(fromIdx, 1);
            ids.splice(toIdx, 0, draggedCatId);
            await saveCategoryOrder(ids);
        };

        card.querySelector('[data-up]').onclick = async () => {
            if (idx === 0) return;
            const ids = categories.map((c) => c.id);
            [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
            await saveCategoryOrder(ids);
        };

        card.querySelector('[data-down]').onclick = async () => {
            if (idx === categories.length - 1) return;
            const ids = categories.map((c) => c.id);
            [ids[idx], ids[idx + 1]] = [ids[idx + 1], ids[idx]];
            await saveCategoryOrder(ids);
        };

        card.querySelector('[data-toggle-dishes]').onclick = () => {
            if (uiState.expanded.has(category.id)) {
                uiState.expanded.delete(category.id);
            } else {
                uiState.expanded.add(category.id);
            }
            render(root);
        };

        card.querySelector('[data-add-dish]').onclick = () => {
            uiState.expanded.add(category.id);
            openDishForm(root, categories, null, () => render(root), category.id);
        };

        card.querySelector('[data-edit]').onclick = () => {
            openCategoryForm(root, category);
        };

        card.querySelector('[data-del]').onclick = async () => {
            if (!confirm(`Supprimer la catégorie « ${category.nom} » ?`)) {
                return;
            }

            try {
                await api(`/api/admin/categories/${category.id}`, 'DELETE');
                toast('Catégorie supprimée');
                render(root);
            } catch {
                // api() shows the error message.
            }
        };

        card.querySelectorAll('.cat-dish-row[data-did]').forEach((dishRow, dIdx) => {
            const dish = catDishes.find((d) => d.id === Number(dishRow.dataset.did));

            dishRow.ondragstart = (event) => {
                event.stopPropagation();
                draggedDish = dish;
                dishRow.classList.add('dragging');
            };

            dishRow.ondragend = () => {
                draggedDish = null;
                dishRow.classList.remove('dragging');
                root.querySelectorAll('.cat-dish-row').forEach((r) => r.classList.remove('drag-over'));
            };

            dishRow.ondragover = (event) => {
                if (draggedDish && draggedDish.id !== dish.id) {
                    event.preventDefault();
                    event.stopPropagation();
                    dishRow.classList.add('drag-over');
                }
            };

            dishRow.ondragleave = () => {
                dishRow.classList.remove('drag-over');
            };

            dishRow.ondrop = async (event) => {
                if (!draggedDish || draggedDish.id === dish.id) return;
                event.preventDefault();
                event.stopPropagation();
                dishRow.classList.remove('drag-over');

                const ids = catDishes.map((d) => d.id).filter((id) => id !== draggedDish.id);
                const toIdx = ids.indexOf(dish.id);
                ids.splice(toIdx, 0, draggedDish.id);
                draggedDish = null;
                await saveDishOrder(category.id, ids);
            };

            dishRow.querySelector('[data-dish-up]').onclick = async () => {
                if (dIdx === 0) return;
                const ids = catDishes.map((d) => d.id);
                [ids[dIdx - 1], ids[dIdx]] = [ids[dIdx], ids[dIdx - 1]];
                await saveDishOrder(category.id, ids);
            };

            dishRow.querySelector('[data-dish-down]').onclick = async () => {
                if (dIdx === catDishes.length - 1) return;
                const ids = catDishes.map((d) => d.id);
                [ids[dIdx], ids[dIdx + 1]] = [ids[dIdx + 1], ids[dIdx]];
                await saveDishOrder(category.id, ids);
            };

            dishRow.querySelector('[data-dish-av]').onchange = async (event) => {
                dishRow.classList.toggle('off', !event.target.checked);
                try {
                    await api(
                        `/api/staff/plats/${dish.id}/disponibilite`,
                        'PATCH',
                        { disponible: event.target.checked },
                    );
                    dish.disponible = event.target.checked;
                    if (uiState.showPreview) render(root);
                } catch {
                    event.target.checked = !event.target.checked;
                    dishRow.classList.toggle('off', !event.target.checked);
                }
            };

            dishRow.querySelector('[data-move-cat]').onchange = async (event) => {
                const nextCatId = Number(event.target.value);
                try {
                    await api(`/api/admin/plats/${dish.id}`, 'PUT', {
                        categorie_id: nextCatId,
                        nom: dish.nom,
                        description: dish.description,
                        prix: dish.prix,
                        photo_url: dish.photo_url,
                        temps_preparation: dish.temps_preparation,
                        disponible: dish.disponible,
                    });
                    uiState.expanded.add(nextCatId);
                    toast('Plat déplacé');
                    render(root);
                } catch {
                    event.target.value = String(dish.categorie_id);
                }
            };

            dishRow.querySelector('[data-edit-dish]').onclick = () => {
                openDishForm(root, categories, dish, () => render(root));
            };
        });
    });
}

function openCategoryForm(root, category = null) {
    const form = modal(
        category ? 'Renommer la catégorie' : 'Nouvelle catégorie',
        `
            <label>
                Nom de la catégorie
                <input
                    name="nom"
                    required
                    maxlength="100"
                    placeholder="Ex : Entrées, Burgers, Pizzas, Desserts, Boissons…"
                    value="${esc(category?.nom)}"
                >
            </label>

            ${!category ? `
                <div class="preset-chips">
                    ${['Entrées', 'Burgers', 'Pizzas', 'Grillades', 'Pâtes', 'Desserts', 'Boissons'].map((preset) => `
                        <button type="button" class="ghost sm preset-chip" data-preset="${preset}">
                            ${foodIcon(preset, 'sm')} ${preset}
                        </button>
                    `).join('')}
                </div>
            ` : ''}
        `,
        async (dialogForm) => {
            try {
                await api(
                    category
                        ? `/api/admin/categories/${category.id}`
                        : '/api/admin/categories',
                    category ? 'PUT' : 'POST',
                    {
                        nom: dialogForm.nom.value,
                    },
                );

                toast(category ? 'Catégorie renommée' : 'Catégorie ajoutée à la carte');
                render(root);
            } catch {
                return false;
            }
        },
    );

    form.querySelectorAll('[data-preset]').forEach((btn) => {
        btn.onclick = () => {
            form.nom.value = btn.dataset.preset;
            form.nom.focus();
        };
    });
}
