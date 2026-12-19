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
                <small class="muted">${dish.temps_preparation} min</small>

                <div class="card-footer">
                    <span class="price">${da(dish.prix)}</span>
                    ${dish.disponible
                        ? `<button class="add-to-cart" data-add="${dish.id}" aria-label="Ajouter ${esc(dish.nom)} au panier">
                               <span class="add-label">Ajouter au panier</span>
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

    $('#menuList').innerHTML = visibleCategories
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
        button.onclick = () => addToCart(dishesById.get(Number(button.dataset.add)));
    });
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
