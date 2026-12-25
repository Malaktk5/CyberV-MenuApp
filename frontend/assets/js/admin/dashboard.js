import { api } from '../shared/api.js';
import { da, esc } from '../shared/utils.js';

const filters = {
    period: 'day',
    date: new Date().toISOString().slice(0, 10),
    metric: 'ca',
};

const MODES = {
    sur_place: 'Sur place',
    a_emporter: 'À emporter',
};

function kpi(title, value, sub = '') {
    return `
        <div class="card kpi">
            <small>${title}</small>
            <b>${value}</b>
            ${sub ? `<span class="kpi-sub">${sub}</span>` : ''}
        </div>
    `;
}

function renderMainChart(serie, metric) {
    if (!serie.length) {
        return '<div class="chart-empty muted">Aucune donnée sur cette période</div>';
    }

    const values = serie.map((item) => (metric === 'ca' ? item.ca : item.commandes));
    const maxVal = Math.max(1, ...values);
    const labelStep = Math.ceil(serie.length / 10);

    const yTicks = [1, 0.5, 0].map((ratio) => {
        const val = Math.round(maxVal * ratio);
        return metric === 'ca' ? da(val) : `${val}`;
    });

    return `
        <div class="chart-wrap">
            <div class="chart-yaxis">
                ${yTicks.map((t) => `<span>${t}</span>`).join('')}
            </div>

            <div class="bars interactive-bars" id="mainBars">
                <div class="bars-grid" aria-hidden="true">
                    <span></span><span></span><span></span>
                </div>
                ${serie.map((item, index) => {
                    const val = metric === 'ca' ? item.ca : item.commandes;
                    const pct = Math.max(val > 0 ? 4 : 0, Math.round((100 * val) / maxVal));
                    return `
                        <button
                            type="button"
                            class="col bar-btn"
                            data-idx="${index}"
                            style="--bar-delay:${Math.min(index * 25, 450)}ms"
                            aria-label="${esc(item.label)} : ${da(item.ca)}, ${item.commandes} commandes"
                        >
                            <div class="bar-track">
                                <i style="height:${pct}%"></i>
                            </div>
                            <span>${index % labelStep ? '' : esc(item.label)}</span>
                        </button>
                    `;
                }).join('')}
                <div class="chart-tooltip" id="chartTip" hidden></div>
            </div>
        </div>
    `;
}

function renderDonut(modes) {
    const dineIn = Number(modes.sur_place || 0);
    const takeaway = Number(modes.a_emporter || 0);
    const total = dineIn + takeaway;

    if (!total) {
        return '<p class="muted">Aucune commande sur cette période.</p>';
    }

    const r = 42;
    const circ = 2 * Math.PI * r;
    const dineLen = (dineIn / total) * circ;
    const takeLen = (takeaway / total) * circ;
    const dinePct = Math.round((dineIn / total) * 100);
    const takePct = 100 - dinePct;

    return `
        <div class="donut-wrap" id="donutWrap">
            <svg class="donut-svg" viewBox="0 0 110 110" width="128" height="128" aria-hidden="true">
                <circle class="donut-bg" cx="55" cy="55" r="${r}" />
                <circle
                    class="donut-seg seg-dine"
                    data-seg="dine"
                    cx="55"
                    cy="55"
                    r="${r}"
                    stroke-dasharray="${dineLen} ${circ}"
                    stroke-dashoffset="0"
                    transform="rotate(-90 55 55)"
                />
                <circle
                    class="donut-seg seg-take"
                    data-seg="take"
                    cx="55"
                    cy="55"
                    r="${r}"
                    stroke-dasharray="${takeLen} ${circ}"
                    stroke-dashoffset="${-dineLen}"
                    transform="rotate(-90 55 55)"
                />
                <text x="55" y="52" text-anchor="middle" class="donut-val" id="donutVal">${total}</text>
                <text x="55" y="66" text-anchor="middle" class="donut-lbl" id="donutLbl">cmd</text>
            </svg>

            <div class="donut-legend">
                <div class="legend-item" data-seg="dine">
                    <span class="dot dot-dine"></span>
                    <div>
                        <b>Sur place</b>
                        <small class="muted">${dineIn} (${dinePct} %)</small>
                    </div>
                </div>
                <div class="legend-item" data-seg="take">
                    <span class="dot dot-take"></span>
                    <div>
                        <b>À emporter</b>
                        <small class="muted">${takeaway} (${takePct} %)</small>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function renderPeakHours(hours) {
    if (!hours.length) {
        return '<p class="muted">Aucune donnée horaire sur cette période.</p>';
    }
    const maxN = Math.max(1, ...hours.map((h) => h.n));
    const byHour = new Map(hours.map((h) => [h.h, h.n]));
    const minH = Math.min(10, ...hours.map((h) => h.h));
    const maxH = Math.max(22, ...hours.map((h) => h.h));
    const slots = [];
    for (let h = minH; h <= maxH; h += 1) {
        slots.push({ h, n: byHour.get(h) || 0 });
    }

    return `
        <div class="hourly-chart" id="hourlyChart">
            ${slots.map((slot, idx) => {
                const pct = slot.n > 0 ? Math.max(10, Math.round((100 * slot.n) / maxN)) : 0;
                const isPeak = slot.n === maxN && maxN > 0;
                return `
                    <div
                        class="hourly-col ${isPeak ? 'peak' : ''}"
                        style="--bar-delay:${idx * 25}ms"
                        title="${slot.h}h : ${slot.n} commande${slot.n > 1 ? 's' : ''}"
                    >
                        <div class="hourly-track">
                            ${slot.n > 0 ? `<i style="height:${pct}%"></i>` : ''}
                        </div>
                        <span>${slot.h % 2 === 0 ? `${slot.h}h` : ''}</span>
                    </div>
                `;
            }).join('')}
        </div>
    `;
}

export async function render(root) {
    const stats = await api(
        `/api/admin/stats?period=${filters.period}&date=${filters.date}`,
    );

    const topDishMaximum = stats.top_plats[0]?.quantite || 1;

    root.innerHTML = `
        <div class="page-head">
            <div>
                <h2>Tableau de bord</h2>
                <p class="page-sub muted">Période du ${stats.debut} au ${stats.fin}</p>
            </div>

            <div class="tabs compact-tabs">
                ${[
                    ['day', 'Jour'],
                    ['week', 'Semaine'],
                    ['month', 'Mois'],
                    ['year', 'Année'],
                ].map(([period, label]) => `
                    <button
                        data-p="${period}"
                        class="${period === filters.period ? 'on' : ''}"
                    >${label}</button>
                `).join('')}

                <input type="date" id="d" value="${filters.date}">
            </div>
        </div>

        <section class="card chart-card">
            <div class="chart-head">
                <div>
                    <h3>Évolution de l’activité</h3>
                    <small class="muted">Survolez les barres pour afficher le détail</small>
                </div>
                <div class="metric-switch">
                    <button
                        type="button"
                        data-m="ca"
                        class="${filters.metric === 'ca' ? 'on' : ''}"
                    >Recette (DA)</button>
                    <button
                        type="button"
                        data-m="commandes"
                        class="${filters.metric === 'commandes' ? 'on' : ''}"
                    >Commandes</button>
                </div>
            </div>

            ${renderMainChart(stats.serie, filters.metric)}
        </section>

        <div class="grid two">
            <div class="card">
                <h3>Plats les plus vendus</h3>

                ${stats.top_plats.map((dish, idx) => `
                    <div class="top-dish-row" style="--bar-delay:${idx * 55}ms">
                        <div class="top-dish-head">
                            <span>
                                <span class="rank-badge">#${idx + 1}</span>
                                <b>${esc(dish.nom)}</b>
                            </span>
                            <span class="muted">${dish.quantite} vendu${dish.quantite > 1 ? 's' : ''}</span>
                        </div>
                        <div class="hbar-track">
                            <div
                                class="hbar animated-hbar"
                                style="width:${Math.round(100 * dish.quantite / topDishMaximum)}%"
                            ></div>
                        </div>
                    </div>
                `).join('') || '<p class="muted">Aucune vente sur cette période.</p>'}
            </div>

            <div class="card">
                <h3>Mode de service</h3>
                ${renderDonut(stats.modes)}

                <h3 class="dashboard-subtitle">Heures de pointe</h3>
                ${renderPeakHours(stats.heures_de_pointe)}
            </div>
        </div>

        <h3 class="section-label">Indicateurs clés</h3>
        <div class="grid">
            ${kpi('Recette', da(stats.ca))}
            ${kpi('Clients (commandes)', stats.commandes)}
            ${kpi('Panier moyen', da(stats.panier_moyen))}
            ${kpi('Plats vendus', stats.plats_vendus)}
            ${kpi(
                'Temps moyen de préparation',
                stats.temps_prep_moyen != null
                    ? `${stats.temps_prep_moyen} min`
                    : '—',
            )}
            ${kpi('Annulations', `${stats.annulees}`, `${stats.taux_annulation} % du total`)}
            ${kpi('Commandes en cours', stats.en_cours)}
        </div>
    `;

    root.querySelectorAll('[data-p]').forEach((button) => {
        button.onclick = () => {
            filters.period = button.dataset.p;
            render(root);
        };
    });

    root.querySelector('#d').onchange = (event) => {
        filters.date = event.target.value || filters.date;
        render(root);
    };

    root.querySelectorAll('[data-m]').forEach((button) => {
        button.onclick = () => {
            filters.metric = button.dataset.m;
            render(root);
        };
    });

    const barsBox = root.querySelector('#mainBars');
    const tip = root.querySelector('#chartTip');
    if (barsBox && tip) {
        barsBox.querySelectorAll('.bar-btn').forEach((bar) => {
            const item = stats.serie[Number(bar.dataset.idx)];
            const showTip = () => {
                tip.innerHTML = `
                    <b>${esc(item.label)}</b>
                    <span>${da(item.ca)}</span>
                    <small>${item.commandes} commande${item.commandes > 1 ? 's' : ''}</small>
                `;
                tip.hidden = false;
                const boxRect = barsBox.getBoundingClientRect();
                const barRect = bar.getBoundingClientRect();
                const left = barRect.left - boxRect.left + barRect.width / 2;
                tip.style.left = `${Math.max(58, Math.min(boxRect.width - 58, left))}px`;
            };

            bar.addEventListener('mouseenter', showTip);
            bar.addEventListener('focus', showTip);
            bar.addEventListener('mouseleave', () => { tip.hidden = true; });
            bar.addEventListener('blur', () => { tip.hidden = true; });
        });
    }

    const donutWrap = root.querySelector('#donutWrap');
    const donutVal = root.querySelector('#donutVal');
    const donutLbl = root.querySelector('#donutLbl');
    if (donutWrap && donutVal && donutLbl) {
        const dineIn = Number(stats.modes.sur_place || 0);
        const takeaway = Number(stats.modes.a_emporter || 0);
        const total = dineIn + takeaway;
        const dinePct = total ? Math.round((dineIn / total) * 100) : 0;
        const info = {
            dine: { val: `${dinePct}%`, lbl: 'sur place' },
            take: { val: `${100 - dinePct}%`, lbl: 'emporter' },
        };

        donutWrap.querySelectorAll('[data-seg]').forEach((el) => {
            el.addEventListener('mouseenter', () => {
                const seg = el.dataset.seg;
                donutVal.textContent = info[seg].val;
                donutLbl.textContent = info[seg].lbl;
            });
            el.addEventListener('mouseleave', () => {
                donutVal.textContent = String(total);
                donutLbl.textContent = 'cmd';
            });
        });
    }
}
