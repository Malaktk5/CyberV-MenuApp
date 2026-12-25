import { api } from '../shared/api.js';
import { $, esc } from '../shared/utils.js';

import * as dashboard from './dashboard.js';
import * as plats from './plats.js';
import * as categories from './categories.js';
import * as employes from './employes.js';
import * as commandes from './commandes.js';
import * as qr from './qr.js';

const routes = {
    dashboard,
    commandes,
    plats,
    categories,
    employes,
    qr,
};

async function route() {
    const name = (location.hash.match(/^#\/(\w+)/) || [])[1];
    const key = routes[name] ? name : 'dashboard';

    document.querySelectorAll('.side .nav').forEach((link) => {
        link.classList.toggle('on', link.getAttribute('href') === `#/${key}`);
    });

    await routes[key].render($('#view'));
}

const me = await api('/api/auth/me');

if (me.role !== 'gerant') {
    location.href = '/admin/login.html';
}

$('#who').innerHTML = `
    <b>${esc(me.prenom)} ${esc(me.nom)}</b>
    <br>
    <small>Gérant</small>
`;

$('#out').onclick = async () => {
    await api('/api/auth/logout', 'POST');
    location.href = '/admin/login.html';
};

const adminSide = $('#adminSide');
const sideToggle = $('#sideToggle');
if (adminSide && sideToggle) {
    sideToggle.onclick = () => {
        const open = adminSide.classList.toggle('open');
        sideToggle.setAttribute('aria-expanded', String(open));
    };

    document.querySelectorAll('.side .nav').forEach((link) => {
        link.addEventListener('click', () => {
            adminSide.classList.remove('open');
            sideToggle.setAttribute('aria-expanded', 'false');
        });
    });
}

window.addEventListener('hashchange', route);
route();
