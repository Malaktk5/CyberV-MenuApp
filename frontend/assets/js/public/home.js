import { $, da, esc, safeUrl } from '../shared/utils.js';
import { addToCart, initCart, syncWithMenu } from './cart.js';

let menu = [];
let selectedCategory = 'all';
let searchQuery = '';

function normalize(text) {
    return String(text ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

function dishCard(dish) {
    const unavailable = !dish.disponible;
    const photoUrl = safeUrl(dish.photo_url);

    return `
        <article class="card ${unavailable ? 'off' : ''}">
            ${unavailable ? '<span class="badge">Épuisé</span>' : ''}

            <div class="card-image ${photoUrl ? '' : 'empty'}">
                ${photoUrl
                    ? `<img src="${esc(photoUrl)}" alt="${esc(dish.nom)}" loading="lazy">`
                    : ''}
            </div>

            <div class="card-content">
                <h2 class="card-title">${esc(dish.nom)}</h2>
                <p class="card-description">${esc(dish.description)}</p>
                <small class="muted">${dish.temps_preparation} min${dish.options?.length ? ` · ${dish.options.length} supplément${dish.options.length > 1 ? 's' : ''} dispo` : ''}</small>

                <div class="card-footer">
                    <span class="price">${da(dish.prix)}</span>
                    ${dish.disponible
                        ? `<button class="add-to-cart" data-add="${dish.id}" aria-label="Ajouter ${esc(dish.nom)} au panier">
                               <span class="add-label">${dish.options?.length ? 'Personnaliser' : 'Ajouter au panier'}</span>
                               <svg class="add-short" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                                   <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
                               </svg>
                           </button>`
                        : ''}
                </div>
            </div>
        </article>
    `;
}

function drawMenu() {
    const categoryFilter = $('#category-filter');

    if (categoryFilter.options.length === 1) {
        menu.forEach((category) => {
            categoryFilter.add(new Option(category.nom, category.id));
        });
    }

    const visibleCategories = menu
        .filter((category) => (
            selectedCategory === 'all'
            || String(category.id) === selectedCategory
        ))
        .map((category) => ({
            ...category,
            plats: category.plats.filter((dish) => (
                !searchQuery
                || normalize(`${dish.nom} ${dish.description}`).includes(searchQuery)
            )),
        }))
        .filter((category) => category.plats.length);

    const dailySpecials = selectedCategory === 'all'
        ? visibleCategories
            .flatMap((c) => c.plats)
            .filter((dish) => dish.menu_du_jour && dish.disponible)
        : [];

    const dailyHtml = dailySpecials.length
        ? `
            <div class="category">
                <h2 class="category-title">Menu du jour</h2>
                <div class="title-line"></div>

                <div class="card-container">
                    ${dailySpecials.map(dishCard).join('')}
                </div>
            </div>
        `
        : '';

    $('#menuList').innerHTML = dailyHtml + visibleCategories
        .map((category) => `
            <div class="category">
                <h2 class="category-title">${esc(category.nom)}</h2>
                <div class="title-line"></div>

                <div class="card-container">
                    ${category.plats.map(dishCard).join('')}
                </div>
            </div>
        `)
        .join('');

    $('#no-results').style.display = visibleCategories.length ? 'none' : 'block';

    const dishesById = new Map(
        menu
            .flatMap((category) => category.plats)
            .map((dish) => [dish.id, dish]),
    );

    document.querySelectorAll('[data-add]').forEach((button) => {
        button.onclick = () => {
            const dish = dishesById.get(Number(button.dataset.add));
            if (dish?.options?.length) {
                openSupplementsPicker(dish);
            } else {
                addToCart(dish);
            }
        };
    });
}

function openSupplementsPicker(dish) {
    let dialog = document.getElementById('suppl-dlg');
    if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.id = 'suppl-dlg';
        dialog.style.cssText = 'border:1px solid var(--line);border-radius:16px;padding:0;max-width:420px;width:92vw;box-shadow:var(--shadow-lg);';
        document.body.append(dialog);
    }

    dialog.innerHTML = `
        <form method="dialog" style="padding:1.35rem;display:flex;flex-direction:column;gap:0.9rem;">
            <div>
                <h3 style="margin:0;font-size:1.15rem;">${esc(dish.nom)}</h3>
                <small class="muted">Choisissez vos suppléments (optionnel)</small>
            </div>

            <div style="display:flex;flex-direction:column;gap:0.45rem;max-height:240px;overflow-y:auto;">
                ${dish.options.map((opt) => `
                    <label style="display:flex;align-items:center;justify-content:space-between;gap:0.65rem;padding:0.55rem 0.75rem;border:1px solid var(--line);border-radius:10px;cursor:pointer;">
                        <span style="display:flex;align-items:center;gap:0.5rem;">
                            <input type="checkbox" name="opt" value="${opt.id}">
                            <b>${esc(opt.nom)}</b>
                        </span>
                        <span style="color:var(--gold-d);font-weight:700;white-space:nowrap;">${opt.prix > 0 ? `+${da(opt.prix)}` : 'Inclus'}</span>
                    </label>
                `).join('')}
            </div>

            <div style="display:flex;justify-content:flex-end;gap:0.6rem;margin-top:0.25rem;">
                <button type="button" class="ghost" id="suppl-cancel">Annuler</button>
                <button type="submit">Ajouter au panier</button>
            </div>
        </form>
    `;

    dialog.querySelector('#suppl-cancel').onclick = () => dialog.close();
    dialog.querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        const checkedIds = new Set(
            [...dialog.querySelectorAll('input[name="opt"]:checked')].map((el) => Number(el.value)),
        );
        const selected = dish.options.filter((o) => checkedIds.has(o.id));
        addToCart(dish, selected);
        dialog.close();
    };
    dialog.showModal();
}

$('#category-filter').onchange = (event) => {
    selectedCategory = event.target.value;
    drawMenu();
};

function applySearch(value) {
    searchQuery = normalize(value.trim());
    drawMenu();
}

$('#search').oninput = (event) => {
    const mobileSearch = $('#mobileSearch');
    if (mobileSearch) mobileSearch.value = event.target.value;
    applySearch(event.target.value);
};

const mobileSearch = $('#mobileSearch');
if (mobileSearch) {
    mobileSearch.oninput = (event) => {
        $('#search').value = event.target.value;
        applySearch(event.target.value);
    };
}

const mobileMenuBtn = $('#mobileMenuBtn');
const mobileDrawer = $('#mobileDrawer');
if (mobileMenuBtn && mobileDrawer) {
    mobileMenuBtn.onclick = () => {
        const opening = mobileDrawer.hidden;
        mobileDrawer.hidden = !opening;
        mobileMenuBtn.setAttribute('aria-expanded', String(opening));
    };

    mobileDrawer.querySelectorAll('a').forEach((link) => {
        link.onclick = () => {
            mobileDrawer.hidden = true;
            mobileMenuBtn.setAttribute('aria-expanded', 'false');
        };
    });
}

initCart();

const FINAL_STATUSES = new Set(['servie', 'annulee', 'remboursee']);

async function refreshActiveOrderBar() {
    const bar = $('#activeOrderBar');
    const link = $('#activeOrderLink');
    const num = $('#activeOrderNum');
    const mobileLink = $('#mobileTrackLink');

    let saved = null;
    try {
        saved = JSON.parse(localStorage.getItem('yummy_last_order') || 'null');
    } catch {
        saved = null;
    }

    if (!saved?.suivi_token) {
        if (bar) bar.hidden = true;
        if (mobileLink) mobileLink.hidden = true;
        return;
    }

    try {
        const res = await fetch(`/api/commandes/suivi/${encodeURIComponent(saved.suivi_token)}`);
        if (!res.ok) throw new Error('not found');
        const order = await res.json();
        if (FINAL_STATUSES.has(order.statut)) {
            localStorage.removeItem('yummy_last_order');
            if (bar) bar.hidden = true;
            if (mobileLink) mobileLink.hidden = true;
            return;
        }

        const trackUrl = `/suivi.html?t=${encodeURIComponent(saved.suivi_token)}`;
        if (bar && link && num) {
            num.textContent = order.numero || saved.numero || '';
            link.href = trackUrl;
            bar.hidden = false;
        }
        if (mobileLink) {
            mobileLink.href = trackUrl;
            mobileLink.hidden = false;
        }
    } catch {
        localStorage.removeItem('yummy_last_order');
        if (bar) bar.hidden = true;
        if (mobileLink) mobileLink.hidden = true;
    }
}

refreshActiveOrderBar();
window.addEventListener('pageshow', refreshActiveOrderBar);

fetch('/api/menu')
    .then((response) => response.json())
    .then((loadedMenu) => {
        menu = loadedMenu;
        drawMenu();
        syncWithMenu(loadedMenu);
    })
    .catch(() => {
        $('#menuList').innerHTML = `
            <p class="err menu-loading-error">Impossible de charger le menu.</p>
        `;
    });
