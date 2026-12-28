// Pelin omat tiedot: lajien asteikot, päivärytmit ja paikkojen sijainnit.
import { hash32 as h, parseAdf, parseRtpc, readArchived, sarcFiles, splitAdf, u32, walk } from './formats.js';
import { archiveDir } from './paths.js';

const RUUTU = 32;      // metriä
const VERKKO = 256;    // ruutua sivulla
const MUISTISSA = 4;   // montako karttaa pidetään muistissa
export const TARVE = { 1: 'syö', 2: 'juo', 3: 'lepää' };

const LUOKKA = 0x1473B179, NIMI = 0xD31AB684, LAJITUNNUS = 0x19B8918C;
const VUOROT = Array.from({ length: 16 }, (_, i) => h(`schedule_${i}`));
const ENGLANTI = {
  eu_rabbit: 'European rabbit', eu_hare: 'European hare', eu_bison: 'European bison', prong_horn: 'Pronghorn',
  pere_davids_deer: "Père David's deer", rockymountain_elk: 'Rocky Mountain elk',
  sidestriped_jackal: 'Side-striped jackal', green_wing_teal: 'Green-winged teal',
};

export function displayName(avain) {
  const nimi = avain.replaceAll('_', ' ');
  return ENGLANTI[avain] ?? nimi.charAt(0).toUpperCase() + nimi.slice(1);
}

let lajit = null;

/** Map: lajitunnus → { key, lo, hi }. lo–hi on lajin mitaliasteikko (uros ja naaras yhdessä). */
export function species() {
  if (lajit) return lajit;
  const polku = 'global/global_animal_types.bl';
  const paketti = readArchived(archiveDir(), [polku]).get(polku);
  const { data } = [...sarcFiles(paketti)].find(f => f.nimi.endsWith('global_animal_types.blo'));
  const tulos = new Map();
  for (const solmu of walk(parseRtpc(data))) {
    if (solmu.arvot.get(LUOKKA) !== 'CAnimalType') continue;
    const asteikot = [...walk(solmu)].map(s => s.arvot)
      .filter(a => a.get(LUOKKA) === 'SAnimalTypeScoringDistributionSettings'
        && ['Male_Scoring', 'Female_Scoring'].includes(a.get(NIMI)))
      .map(a => [a.get(h('score_min')) ?? 0, a.get(h('score_max')) ?? 0])
      .filter(([, max]) => max > 0);
    tulos.set(solmu.arvot.get(LAJITUNNUS), {
      key: solmu.arvot.get(NIMI),
      lo: asteikot.length ? Math.min(...asteikot.map(a => a[0])) : 0,
      hi: asteikot.length ? Math.max(...asteikot.map(a => a[1])) : 0,
    });
  }
  return (lajit = tulos);
}

/** Pelin mitalirajat: timantti 90 %, kulta 60 %, hopea 20 % lajin asteikosta. */
export function medalLimits({ lo, hi }) {
  const raja = q => Math.floor(100 * (lo + q * (hi - lo))) / 100;
  return { timantti: raja(0.9), kulta: raja(0.6), hopea: raja(0.2) };
}

const kartat = new Map();

/** Kartan lajit ja kaikki tarvepaikat: { lajit: Map, paikat: Map }. */
export function reserve(id) {
  const valmis = kartat.get(id) ?? lueKartta(id);
  kartat.delete(id);
  kartat.set(id, valmis);
  if (kartat.size > MUISTISSA) kartat.delete(kartat.keys().next().value);
  return valmis;
}

function lueKartta(id) {
  const polku = `settings/hp_settings/reserve_${id}`;
  const tiedostot = readArchived(archiveDir(), [`${polku}.bin`, `${polku}.bl`]);
  const kannat = parseRtpc(tiedostot.get(`${polku}.bin`)).lapset.find(s => s.tunnus === h('populations'));
  const lajitKartalla = new Map();
  for (const solmu of kannat?.lapset ?? []) {
    const vuorot = new Map([...walk(solmu)].filter(s => VUOROT.includes(s.tunnus))
      .map(s => [s.tunnus, { alku: s.arvot.get(h('start_time')) ?? 0, tarve: s.arvot.get(h('need_type')) ?? 0 }]));
    lajitKartalla.set(solmu.tunnus, {
      lajitunnus: solmu.arvot.get(h('animal_type_id')),
      versio: solmu.arvot.get(h('revision')),
      rytmi: VUOROT.filter(v => vuorot.has(v)).map(v => vuorot.get(v)),
    });
  }
  const paikat = new Map();
  for (const lohko of splitAdf(tiedostot.get(`${polku}.bl`))) {
    let doc;
    try { doc = parseAdf(lohko); } catch { continue; }   // paketissa on muitakin ADF-tiedostoja
    if (doc?.Width !== VERKKO) continue;
    for (const alue of (doc.Layers ?? []).flatMap(k => k.Areas)) {
      const ruudut = alue.Tiles;
      if (!ruudut?.length) continue;
      const [x0, , z0] = alue.AabbMin, [x1, , z1] = alue.AabbMax;
      paikat.set(u32(alue.key), {
        x: (x0 + x1) / 2, z: (z0 + z1) / 2, ruudut,
        ox: x0 - RUUTU * Math.min(...ruudut.map(r => r % VERKKO)),
        oz: z0 - RUUTU * Math.min(...ruudut.map(r => Math.floor(r / VERKKO))),
      });
    }
  }
  return { lajit: lajitKartalla, paikat };
}
