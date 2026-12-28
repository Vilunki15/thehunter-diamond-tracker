'use strict';
/* Laumakartta: piirtää laumojen paikat ja etsii alueet, joilla on hyviä eläimiä. */

const $ = id => document.getElementById(id);
const TARVE = { 'syö': '#8fd11a', 'juo': '#3fa9ff', 'lepää': '#f0a030' };
const VARI = { great: '#ff6fd0', timantti: '#6fd3ff', hyva: '#f2d25c', sina: '#ff4b4b' };
const RUUTU = 32, VERKKO = 256, ALUEEN_SADE = 800;
const PISTEET = { great: 10, timantti: 5, hyva: 1 };

let data = null, kuva = null, valittu = null, valittuAlue = null, valilehti = 'alueet';
let hyvat = [], alueet = [], osumat = [];
const nakyma = { x: 0, z: 0, mk: 0.1 };   // kartan keskipiste metreinä ja pikseliä per metri
const kanvas = $('kanvas'), g = kanvas.getContext('2d');

// --- apurit ---------------------------------------------------------------

function el(tagi, maareet = {}, ...lapset) {
  const e = document.createElement(tagi);
  for (const [k, v] of Object.entries(maareet)) {
    if (k === 'on') e.addEventListener('click', v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  e.append(...lapset.filter(l => l !== null && l !== undefined));
  return e;
}
const luku = (n, d = 1) => n.toLocaleString('fi-FI', { minimumFractionDigits: d, maximumFractionDigits: d });
const klo = t => { const m = Math.min(1439, Math.round(t * 60)); return `${Math.floor(m / 60)}.${String(m % 60).padStart(2, '0')}`; };
const tunti = () => Number($('tunti').value);
const laatu = e => e.mitali === 'great one' ? 'great' : e.mitali === 'timantti' ? 'timantti' : 'hyva';
const onHyva = e => e.mitali === 'great one' || e.mitali === 'timantti' || (e.pct > 0 && e.pct >= Number($('raja').value));

function vali(laji, i) {
  const loppu = i + 1 < laji.rytmi.length ? laji.rytmi[i + 1].alku : 24;
  return `${Math.floor(laji.rytmi[i].alku)}–${Math.floor(loppu)}`;
}
function vuoro(laji, t = tunti()) {
  let i = 0;
  laji.rytmi.forEach((r, k) => { if (r.alku <= t) i = k; });
  return i;
}
const paikka = (lauma, i) => data.paikat[lauma.paikat[i]];
const nytPaikka = (laji, lauma) => paikka(lauma, vuoro(laji));

function suunta(dx, dz) {
  const s = ['pohjoiseen', 'koilliseen', 'itään', 'kaakkoon', 'etelään', 'lounaaseen', 'länteen', 'luoteeseen'];
  return s[Math.round(((Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360 / 45) % 8];
}
function matka(p) {
  if (!data.pelaaja || !p) return '';
  const dx = p.x - data.pelaaja[0], dz = p.z - data.pelaaja[1], m = Math.hypot(dx, dz);
  return (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${luku(m / 1000)} km`) + ' ' + suunta(dx, dz);
}
function koti(lauma) {
  const p = lauma.paikat.map(k => data.paikat[k]).filter(Boolean);
  return p.length ? { x: p.reduce((s, q) => s + q.x, 0) / p.length, z: p.reduce((s, q) => s + q.z, 0) / p.length } : null;
}
function ilmansuunta(p) {
  const r = rajat(), dx = (p.x - (r.x0 + r.x1) / 2) / (r.x1 - r.x0), dz = (p.z - (r.z0 + r.z1) / 2) / (r.z1 - r.z0);
  if (Math.hypot(dx, dz) < 0.14) return 'Kartan keskiosa';
  const s = ['Pohjoinen', 'Koillinen', 'Itä', 'Kaakko', 'Etelä', 'Lounas', 'Länsi', 'Luode'];
  return s[Math.round(((Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360 / 45) % 8];
}
function kuvaus(e) {
  const nimi = e.mitali === 'great one' ? 'Great One' : e.mitali === 'timantti' ? 'Timantti' : `${luku(e.pct, 0)} %`;
  return `${nimi} · ${luku(e.kg, 2)} kg · ${luku(e.pisteet)} p`;
}
function merkki(e) {
  const l = !e || (!e.mitali && !e.pct) ? 'tyhja' : e.mitali === 'great one' ? 'great' : e.mitali === 'timantti' ? 'timantti' : onHyva(e) ? '' : 'tyhja';
  return el('span', { class: 'merkki ' + l });
}

// --- hyvät laumat ja alueet -----------------------------------------------

function laske() {
  const rajaus = $('laji').value;
  hyvat = [];
  for (const laji of data.lajit) {
    if (rajaus && laji.key !== rajaus) continue;
    for (const lauma of laji.laumat) {
      const elaimet = lauma.elaimet.filter(onHyva);
      if (elaimet.length) hyvat.push({ laji, lauma, elaimet, koti: koti(lauma), arvo: elaimet.reduce((s, e) => s + PISTEET[laatu(e)], 0) });
    }
  }
  // Ahne ryhmittely: paras 800 m:n ympyrä ensin, sen laumat pois, sitten seuraava.
  let jaljella = hyvat.filter(h => h.koti);
  alueet = [];
  while (jaljella.length && alueet.length < 10) {
    let paras = null;
    for (const k of jaljella) {
      const ryhma = jaljella.filter(h => Math.hypot(h.koti.x - k.koti.x, h.koti.z - k.koti.z) <= ALUEEN_SADE);
      const arvo = ryhma.reduce((s, h) => s + h.arvo, 0);
      if (!paras || arvo > paras.arvo) paras = { arvo, ryhma };
    }
    const n = paras.ryhma.length;
    if (paras.arvo < 2 && alueet.length) break;         // yksittäinen "muu hyvä" ei ole enää alue
    paras.x = paras.ryhma.reduce((s, h) => s + h.koti.x, 0) / n;
    paras.z = paras.ryhma.reduce((s, h) => s + h.koti.z, 0) / n;
    paras.ryhma.sort((a, b) => b.arvo - a.arvo || b.elaimet[0].pct - a.elaimet[0].pct);
    alueet.push(paras);
    jaljella = jaljella.filter(h => !paras.ryhma.includes(h));
  }
}

function lajiluettelo(a) {
  const nimet = new Map();
  for (const h of a.ryhma) nimet.set(h.laji.nimi, (nimet.get(h.laji.nimi) || 0) + h.elaimet.length);
  return [...nimet].map(([n, k]) => k > 1 ? `${n} ×${k}` : n).join(', ');
}

// --- listat ---------------------------------------------------------------

function elainrivi(h, e, luokka = '') {
  const p = nytPaikka(h.laji, h.lauma);
  return el('button', { class: `kohta elain ${luokka} ${valittu && valittu.lauma === h.lauma ? 'valittu' : ''}`, on: () => valitse(h.laji, h.lauma) },
    el('span', { class: 'yla' }, el('span', {}, merkki(e), el('b', {}, h.laji.nimi), e.uros ? '' : ' (naaras)'), el('small', {}, matka(p))),
    el('small', {}, kuvaus(e) + (p ? '' : ' · sijainti ei tiedossa')));
}

function piirraLista() {
  const lista = $('lista'), vieritys = lista.scrollTop, osat = [];
  if (valilehti === 'alueet') {
    osat.push(el('p', {}, alueet.length
      ? 'Alueet paremmuusjärjestyksessä. Great One on 10 pistettä, timantti 5 ja muu hyvä 1.'
      : 'Tällä rajauksella ei löytynyt hyviä eläimiä. Kokeile matalampaa rajaa tai toista lajia.'));
    alueet.forEach((a, i) => {
      const kaikki = a.ryhma.flatMap(h => h.elaimet), n = l => kaikki.filter(e => laatu(e) === l).length;
      const osuus = [[n('great'), 'Great One', 'Great Onea'], [n('timantti'), 'timantti', 'timanttia'], [n('hyva'), 'muu hyvä', 'muuta hyvää']]
        .filter(o => o[0]).map(o => `${o[0]} ${o[0] === 1 ? o[1] : o[2]}`).join(', ');
      osat.push(el('div', { class: 'alue' },
        el('button', { class: 'kohta' + (valittuAlue === i ? ' valittu' : ''), 'aria-expanded': valittuAlue === i, on: () => valitseAlue(i) },
          el('span', { class: 'yla' }, el('b', {}, el('span', { class: 'nro' }, String(i + 1)), ilmansuunta(a)), el('small', {}, matka(a))),
          el('small', {}, osuus), el('br'), el('small', {}, lajiluettelo(a))),
        ...(valittuAlue === i ? a.ryhma.flatMap(h => h.elaimet.map(e => elainrivi(h, e))) : [])));
    });
  } else if (valilehti === 'elaimet') {
    const rivit = hyvat.flatMap(h => h.elaimet.map(e => ({ h, e })))
      .sort((a, b) => (b.e.mitali === 'great one') - (a.e.mitali === 'great one') || b.e.pct - a.e.pct);
    osat.push(el('p', {}, rivit.length ? `${rivit.length} eläintä. Prosentti kertoo sijainnin lajin omalla mitaliasteikolla.` : 'Tällä rajauksella ei löytynyt hyviä eläimiä.'));
    osat.push(...rivit.slice(0, 300).map(r => elainrivi(r.h, r.e)));
  } else {
    const laji = data.lajit.find(l => l.key === $('laji').value);
    if (!laji) osat.push(el('p', {}, 'Valitse laji yläpuolelta, niin näet sen kaikki laumat.'));
    else {
      if (laji.vanha) osat.push(el('p', { class: 'huom' }, 'Tämän lajin tallennus on vanhasta peliversiosta, joten mitaleita ei voi arvioida.'));
      if (laji.vaihtuva) osat.push(el('p', { class: 'huom' }, 'Peli voi luoda vesilintujen laumat uudelleen, kun kartta ladataan.'));
      osat.push(el('p', {}, `${laji.laumat.length} laumaa, joista yksineläjiä ${laji.laumat.filter(l => l.elaimet.length === 1).length}. Paras ensin.`));
      [...laji.laumat].sort((a, b) => b.elaimet[0].pct - a.elaimet[0].pct || b.elaimet.length - a.elaimet.length).forEach(lauma => {
        const e = lauma.elaimet[0];
        osat.push(el('button', { class: 'kohta' + (valittu && valittu.lauma === lauma ? ' valittu' : ''), on: () => valitse(laji, lauma) },
          el('span', { class: 'yla' }, el('span', {}, merkki(e), el('b', {}, lauma.elaimet.length === 1 ? 'Yksineläjä' : `${lauma.elaimet.length} eläintä`)), el('small', {}, matka(nytPaikka(laji, lauma)))),
          el('small', {}, e.pct || e.mitali ? `Paras: ${kuvaus(e)}` : `Painavin: ${luku(Math.max(...lauma.elaimet.map(x => x.kg)))} kg`)));
      });
    }
  }
  lista.replaceChildren(...osat);
  lista.scrollTop = vieritys;
}

function piirraLauma() {
  const s = $('lauma');
  s.hidden = !valittu;
  if (!valittu) return;
  const { laji, lauma } = valittu, nyt = vuoro(laji);
  const rivit = laji.rytmi.map((r, i) => {
    const p = paikka(lauma, i), muut = [];
    if (p) for (const toinen of laji.laumat) {
      if (toinen === lauma) continue;
      const vuorot = toinen.paikat.flatMap((z, k) => z === lauma.paikat[i] ? [k] : []);
      if (vuorot.length) muut.push({ toinen, teksti: `${toinen.elaimet.length === 1 ? 'yksineläjä' : `${toinen.elaimet.length} eläimen lauma`} ${vuorot.map(k => vali(laji, k)).join(', ')}` });
    }
    return el('tr', { class: i === nyt ? 'nyt' : '' }, el('td', {}, vali(laji, i)), el('td', {}, r.tarve),
      el('td', {}, p ? matka(p) || 'kartalla' : 'sijainti ei tiedossa', p && p.loydetty ? el('div', { class: 'himmea' }, 'olet löytänyt tämän') : null,
        ...muut.map(m => el('div', { class: 'himmea' }, 'myös ', el('button', { class: 'linkki', type: 'button', on: () => valitse(laji, m.toinen) }, m.teksti)))));
  });
  s.replaceChildren(...[
    el('button', { class: 'sulje', type: 'button', 'aria-label': 'Sulje', on: () => valitse(null) }, '×'),
    el('h2', {}, laji.nimi), el('div', { class: 'himmea' }, lauma.elaimet.length === 1 ? 'Yksineläjä' : `${lauma.elaimet.length} eläimen lauma`),
    laji.vanha ? el('p', { class: 'huom' }, 'Tallennus on vanhasta peliversiosta, joten mitaleita ei voi arvioida.') : null,
    laji.vaihtuva ? el('p', { class: 'huom' }, 'Peli voi luoda vesilintujen laumat uudelleen, kun kartta ladataan.') : null,
    el('h3', {}, 'Paikat vuorokauden aikana'), el('table', {}, el('tbody', {}, ...rivit)),
    el('h3', {}, 'Eläimet'), el('table', {}, el('tbody', {}, ...lauma.elaimet.map(e => el('tr', {},
      el('td', {}, merkki(e), e.uros ? 'uros' : 'naaras', e.atyp ? ' (epätyypillinen)' : ''), el('td', { class: 'oik' }, `${luku(e.kg, 2)} kg`),
      el('td', { class: 'oik' }, e.pisteet ? `${luku(e.pisteet)} p` : ''), el('td', { class: 'oik' }, e.mitali === 'great one' ? 'GO' : e.pct ? `${luku(e.pct, 0)} %` : '')))))].filter(Boolean));
}

// --- valinnat -------------------------------------------------------------

function valitse(laji, lauma) {
  valittu = laji ? { laji, lauma } : null;
  if (valittu) {
    const p = lauma.paikat.map(k => data.paikat[k]).filter(Boolean);
    if (p.length) sovita(p, 0.5, 0.35);
  }
  paivita();
}
function valitseAlue(i) {
  valittuAlue = valittuAlue === i ? null : i;
  if (valittuAlue !== null) {
    const a = alueet[i], r = ALUEEN_SADE * 1.6;
    sovita([{ x: a.x - r, z: a.z - r }, { x: a.x + r, z: a.z + r }], 0.9, 0.35);
  }
  paivita();
}
function paivita() { piirraLista(); piirraLauma(); piirra(); }

// --- kartta ---------------------------------------------------------------

const ruudulle = p => [(p.x - nakyma.x) * nakyma.mk + kanvas.clientWidth / 2, (p.z - nakyma.z) * nakyma.mk + kanvas.clientHeight / 2];
const maailmaan = (px, py) => ({ x: (px - kanvas.clientWidth / 2) / nakyma.mk + nakyma.x, z: (py - kanvas.clientHeight / 2) / nakyma.mk + nakyma.z });

function rajat() {
  if (kuva && data.kuva) {
    const m = 800 / (data.kuva.skaala * kuva.naturalWidth);
    return { x0: data.kuva.ox, z0: data.kuva.oz, x1: data.kuva.ox + kuva.naturalWidth * m, z1: data.kuva.oz + kuva.naturalHeight * m };
  }
  const p = Object.values(data.paikat)[0] || { ox: 0, oz: 0 };
  return { x0: p.ox, z0: p.oz, x1: p.ox + RUUTU * VERKKO, z1: p.oz + RUUTU * VERKKO };
}
function sovita(p, osuus = 1, enintaan = 1) {
  const xs = p.map(q => q.x), zs = p.map(q => q.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  nakyma.x = (x0 + x1) / 2; nakyma.z = (z0 + z1) / 2;
  nakyma.mk = Math.min(enintaan, osuus * Math.min(kanvas.clientWidth / Math.max(x1 - x0, 1), kanvas.clientHeight / Math.max(z1 - z0, 1)));
}
function kokoKartta() { const r = rajat(); sovita([{ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z1 }]); }

function taytaRuudut(p, vari, reuna) {
  const s = RUUTU * nakyma.mk, oma = new Set(p.ruudut);
  g.fillStyle = vari; g.strokeStyle = reuna || vari; g.lineWidth = reuna ? 2.5 : 1.2;
  g.beginPath();
  const viivat = new Path2D();
  for (const t of p.ruudut) {
    const c = t % VERKKO, r = Math.floor(t / VERKKO), [x, y] = ruudulle({ x: p.ox + c * RUUTU, z: p.oz + r * RUUTU });
    g.rect(x, y, s + 0.5, s + 0.5);
    if (!oma.has(t - VERKKO)) { viivat.moveTo(x, y); viivat.lineTo(x + s, y); }
    if (!oma.has(t + VERKKO)) { viivat.moveTo(x, y + s); viivat.lineTo(x + s, y + s); }
    if (!oma.has(t - 1)) { viivat.moveTo(x, y); viivat.lineTo(x, y + s); }
    if (!oma.has(t + 1)) { viivat.moveTo(x + s, y); viivat.lineTo(x + s, y + s); }
  }
  g.fill(); g.stroke(viivat);
}
function muoto(x, y, laji, r) {
  g.beginPath();
  if (laji === 'timantti') { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.1, y); g.lineTo(x, y + r * 1.25); g.lineTo(x - r * 1.1, y); }
  else if (laji === 'great') for (let i = 0; i < 10; i++) { const k = i % 2 ? r * 0.65 : r * 1.6, a = Math.PI * i / 5; g.lineTo(x + k * Math.sin(a), y - k * Math.cos(a)); }
  else g.arc(x, y, r, 0, 7);
  g.closePath(); g.fillStyle = VARI[laji]; g.strokeStyle = '#0b0e0f'; g.lineWidth = 2; g.stroke(); g.fill();
}
function nimilaput(laput) {
  const varatut = [];
  g.font = '600 13px "Segoe UI", system-ui, sans-serif'; g.textBaseline = 'middle';
  for (const l of laput.sort((a, b) => a.y - b.y)) {
    const w = g.measureText(l.teksti).width + 12; let y = l.y;
    const x = l.x + 12;
    while (varatut.some(v => x < v.x + v.w && x + w > v.x && Math.abs(y - v.y) < 22)) y += 4;
    varatut.push({ x, y, w });
    if (y - l.y > 6) { g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(x, y); g.strokeStyle = l.vari; g.lineWidth = 1; g.stroke(); }
    g.fillStyle = '#0d1011e6'; g.fillRect(x, y - 10, w, 20);
    if (l.nyt) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(x, y - 10, w, 20); }
    g.fillStyle = l.vari; g.fillText(l.teksti, x + 6, y + 1);
  }
}

function piirra() {
  const dpr = window.devicePixelRatio || 1, w = kanvas.clientWidth, h = kanvas.clientHeight;
  if (kanvas.width !== Math.round(w * dpr) || kanvas.height !== Math.round(h * dpr)) { kanvas.width = Math.round(w * dpr); kanvas.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#14181a'; g.fillRect(0, 0, w, h);
  osumat = [];
  if (!data) return;
  if (kuva) {
    const r = rajat(), [x, y] = ruudulle({ x: r.x0, z: r.z0 });
    g.globalAlpha = 0.72; g.drawImage(kuva, x, y, (r.x1 - r.x0) * nakyma.mk, (r.z1 - r.z0) * nakyma.mk); g.globalAlpha = 1;
  }
  if ($('n-loydetyt').checked) {
    const lajit = data.lajit.filter(l => !$('laji').value || l.key === $('laji').value), nahty = new Set();
    for (const l of lajit) for (const q of l.laumat) q.paikat.forEach((z, i) => {
      const p = data.paikat[z];
      if (p && p.loydetty && !nahty.has(z)) { nahty.add(z); taytaRuudut(p, TARVE[l.rytmi[i].tarve] + '66'); osumat.push({ x: ruudulle(p)[0], y: ruudulle(p)[1], r: 9, teksti: `Löytämäsi paikka\n${l.nimi}, ${l.rytmi[i].tarve} klo ${vali(l, i)}` }); }
    });
  }
  if ($('n-alueet').checked && !valittu) alueet.forEach((a, i) => {
    const [x, y] = ruudulle(a), r = (ALUEEN_SADE + 250) * nakyma.mk, v = 0.10 + 0.22 * a.arvo / alueet[0].arvo;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = `rgba(232,163,61,${v})`; g.fill();
    g.strokeStyle = valittuAlue === i ? '#fff' : '#e8a33d'; g.lineWidth = valittuAlue === i ? 2.5 : 1.5; g.stroke();
  });
  if (valittu) piirraReitti();
  if ($('n-merkit').checked) for (const k of [...hyvat].sort((a, b) => a.arvo - b.arvo)) {
    const p = nytPaikka(k.laji, k.lauma);
    if (!p || (valittu && valittu.lauma === k.lauma)) continue;
    const [x, y] = ruudulle(p);
    g.globalAlpha = valittu ? 0.45 : 1; muoto(x, y, laatu(k.elaimet[0]), 5.5); g.globalAlpha = 1;
    osumat.push({ x, y, r: 10, h: k, teksti: `${k.laji.nimi}, ${k.lauma.elaimet.length === 1 ? 'yksineläjä' : `${k.lauma.elaimet.length} eläintä`}\n${k.elaimet.map(kuvaus).join('\n')}\n${k.laji.rytmi[vuoro(k.laji)].tarve} klo ${vali(k.laji, vuoro(k.laji))}` });
  }
  if ($('n-alueet').checked && !valittu) alueet.forEach((a, i) => {
    const [x, y0] = ruudulle(a), y = y0 - (ALUEEN_SADE + 250) * nakyma.mk;
    g.beginPath(); g.arc(x, y, 12, 0, 7); g.fillStyle = '#e8a33d'; g.fill();
    g.fillStyle = '#1b1405'; g.font = '700 13px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i + 1, x, y + 1); g.textAlign = 'left';
    osumat.push({ x, y, r: 13, alue: i, teksti: `Alue ${i + 1}: ${a.ryhma.length} hyvää laumaa` });
  });
  if (data.pelaaja) {
    const [x, y] = ruudulle({ x: data.pelaaja[0], z: data.pelaaja[1] });
    muoto(x, y, 'sina', 6); osumat.push({ x, y, r: 9, teksti: 'Sinä (viimeksi tallennettu sijainti)' });
  }
}
function piirraReitti() {
  const { laji, lauma } = valittu, nyt = vuoro(laji), ryhmat = new Map();
  lauma.paikat.forEach((z, i) => { if (data.paikat[z]) { if (!ryhmat.has(z)) ryhmat.set(z, []); ryhmat.get(z).push(i); } });
  const reitti = lauma.paikat.map(z => data.paikat[z]).filter(Boolean);
  if (reitti.length > 1) {
    g.beginPath(); [...reitti, reitti[0]].forEach((p, i) => { const [x, y] = ruudulle(p); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.setLineDash([5, 5]); g.strokeStyle = '#ffffff88'; g.lineWidth = 1.3; g.stroke(); g.setLineDash([]);
  }
  const laput = [];
  for (const [z, vuorot] of ryhmat) {
    const p = data.paikat[z], vari = TARVE[laji.rytmi[vuorot[0]].tarve] || '#fff', onNyt = vuorot.includes(nyt), [x, y] = ruudulle(p);
    taytaRuudut(p, vari + (onNyt ? 'dd' : '88'), onNyt ? '#fff' : null);
    laput.push({ x, y, vari, nyt: onNyt, teksti: `${laji.rytmi[vuorot[0]].tarve} ${vuorot.map(i => vali(laji, i)).join(', ')}` });
  }
  nimilaput(laput);
}

// --- lataus ---------------------------------------------------------------

async function hae(osoite) {
  const v = await fetch(osoite), j = await v.json();
  if (!v.ok) throw new Error(j.virhe || v.statusText);
  return j;
}
function tila(teksti, virhe = false) { $('tila').textContent = teksti; $('tila').className = virhe ? 'virhe' : ''; }

async function lataa(id, sailyta = false) {
  if (!sailyta) tila('Luetaan tallennusta…');
  try {
    const uusi = await hae(`/api/kartta/${id}`);
    let kuvaUusi = sailyta ? kuva : null;
    if (!sailyta && uusi.kuva) {
      kuvaUusi = new Image(); kuvaUusi.src = `/kuva/${id}`;
      await kuvaUusi.decode().catch(() => { kuvaUusi = null; });
    }
    if (Number($('kartta').value) !== id) return;       // käyttäjä ehti vaihtaa karttaa
    const vanha = valittu && { key: valittu.laji.key, polku: valittu.lauma.paikat.join() }, laji = $('laji').value;
    data = uusi; kuva = kuvaUusi; valittu = null; if (!sailyta) valittuAlue = null;
    $('laji').replaceChildren(el('option', { value: '' }, 'Kaikki lajit'), ...data.lajit.map(l => el('option', { value: l.key }, l.nimi)));
    if (data.lajit.some(l => l.key === laji)) $('laji').value = laji;
    if (sailyta && vanha) {
      const l = data.lajit.find(q => q.key === vanha.key), m = l && l.laumat.find(q => q.paikat.join() === vanha.polku);
      if (m) valittu = { laji: l, lauma: m };
    }
    const n = data.lajit.reduce((s, l) => s + l.laumat.reduce((t, q) => t + q.elaimet.length, 0), 0);
    tila(`${n.toLocaleString('fi-FI')} eläintä, tallennettu ${new Date(data.tallennettu * 1000).toLocaleString('fi-FI', { dateStyle: 'medium', timeStyle: 'short' })}`);
    if (!sailyta) { pelinKello(); kokoKartta(); }
    laske(); if (valittuAlue !== null && valittuAlue >= alueet.length) valittuAlue = null;
    paivita();
  } catch (e) { tila(`Karttaa ei voitu lukea: ${e.message}`, true); }
}
function pelinKello() {
  $('tunti').value = data && data.kello !== null && data.kello !== undefined ? data.kello : 12;
  $('tuntiteksti').textContent = klo(tunti());
}

// --- tapahtumat -----------------------------------------------------------

$('kartta').addEventListener('change', () => lataa(Number($('kartta').value)));
$('laji').addEventListener('change', () => { valittuAlue = null; valittu = null; laske(); paivita(); });
$('raja').addEventListener('change', () => { valittuAlue = null; laske(); paivita(); });
$('tunti').addEventListener('input', () => { $('tuntiteksti').textContent = klo(tunti()); if (data) paivita(); });
$('pelinkello').addEventListener('click', () => { pelinKello(); if (data) paivita(); });
$('kokokartta').addEventListener('click', () => { if (data) { valittu = null; valittuAlue = null; kokoKartta(); paivita(); } });
for (const id of ['n-alueet', 'n-merkit', 'n-loydetyt']) $(id).addEventListener('change', piirra);
for (const nimi of ['alueet', 'elaimet', 'laumat']) $('t-' + nimi).addEventListener('click', () => {
  valilehti = nimi;
  for (const n of ['alueet', 'elaimet', 'laumat']) $('t-' + n).setAttribute('aria-selected', n === nimi);
  $('lista').scrollTop = 0;
  if (data) piirraLista();
});

let veto = null;
const kohdassa = (x, y) => [...osumat].reverse().find(o => Math.hypot(o.x - x, o.y - y) <= o.r);
kanvas.addEventListener('pointerdown', e => { veto = { x: e.offsetX, y: e.offsetY, liikkui: false }; kanvas.setPointerCapture(e.pointerId); });
kanvas.addEventListener('pointermove', e => {
  if (veto) {
    const dx = e.offsetX - veto.x, dy = e.offsetY - veto.y;
    if (!veto.liikkui && Math.hypot(dx, dy) < 4) return;
    veto.liikkui = true; kanvas.classList.add('vetaa');
    nakyma.x -= dx / nakyma.mk; nakyma.z -= dy / nakyma.mk; veto.x = e.offsetX; veto.y = e.offsetY;
    $('vihje').hidden = true; piirra(); return;
  }
  const o = kohdassa(e.offsetX, e.offsetY), v = $('vihje');
  v.hidden = !o; kanvas.style.cursor = o && (o.h || o.alue !== undefined) ? 'pointer' : '';
  if (o) {
    v.textContent = o.teksti;
    v.style.left = Math.min(e.offsetX + 14, kanvas.clientWidth - v.offsetWidth - 6) + 'px';
    v.style.top = Math.min(e.offsetY + 14, kanvas.clientHeight - v.offsetHeight - 6) + 'px';
  }
});
kanvas.addEventListener('pointerup', e => {
  const liikkui = veto && veto.liikkui; veto = null; kanvas.classList.remove('vetaa');
  if (liikkui) return;
  const o = kohdassa(e.offsetX, e.offsetY);
  if (o && o.h) valitse(o.h.laji, o.h.lauma); else if (o && o.alue !== undefined) valitseAlue(o.alue);
});
kanvas.addEventListener('pointercancel', () => { veto = null; kanvas.classList.remove('vetaa'); });
kanvas.addEventListener('pointerleave', () => { $('vihje').hidden = true; });
kanvas.addEventListener('wheel', e => {
  e.preventDefault();
  const ennen = maailmaan(e.offsetX, e.offsetY);
  nakyma.mk = Math.max(0.03, Math.min(2, nakyma.mk * Math.exp(-e.deltaY * 0.0015)));
  const jalkeen = maailmaan(e.offsetX, e.offsetY);
  nakyma.x += ennen.x - jalkeen.x; nakyma.z += ennen.z - jalkeen.z;
  piirra();
}, { passive: false });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && valittu) valitse(null); });
new ResizeObserver(piirra).observe(kanvas);

// Tallennus muuttuu pelatessa: tarkistetaan viiden sekunnin välein ja luetaan uudelleen tarvittaessa.
setInterval(async () => {
  if (!data || document.hidden) return;
  try { const id = data.id; if (await hae(`/api/leima/${id}`) !== data.leima && data.id === id) await lataa(id, true); }
  catch { tila('Yhteys katkesi. Käynnistä laumakartta uudelleen.', true); }
}, 5000);

(async () => {
  try {
    const kartat = await hae('/api/kartat');
    if (!kartat.length) return tila('Yhtään karttatallennusta ei löytynyt.', true);
    $('kartta').replaceChildren(...kartat.map(k => el('option', { value: k.id }, k.nimi)));
    const pyydetty = new URLSearchParams(location.search).get('kartta');
    if (kartat.some(k => String(k.id) === pyydetty)) $('kartta').value = pyydetty;
    await lataa(Number($('kartta').value));
  } catch (e) { tila(e.message, true); }
})();
