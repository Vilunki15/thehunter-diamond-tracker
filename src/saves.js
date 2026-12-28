// Pelaajan tallennukset yhdistettynä pelin tietoihin. Tiedostot avataan vain lukemista varten.
import fs from 'node:fs';
import path from 'node:path';
import { readSave, u32 } from './formats.js';
import { displayName, medalLimits, reserve, species, TARVE } from './gamedata.js';
import { mapsDir, savesDir } from './paths.js';
import { RESERVES } from './reserves.js';

// Skannerin tekijän havainto: peli luo vesilintujen kannat usein uudelleen, kun kartta ladataan.
const VESILINNUT = ['goose', 'mallard', 'teal', 'wigeon', 'duck', 'goldeneye', 'gadwall', 'pintail'];

const polku = nimi => path.join(savesDir(), nimi);
const kanta = id => `animal_population_${id}`;
const pyorista = (x, n) => Number(x.toFixed(n));
const aika = tiedosto => fs.statSync(tiedosto, { throwIfNoEntry: false })?.mtimeMs;

/** Muuttuu, kun jokin kartan näkymään vaikuttava tallennus muuttuu. */
export function stamp(id) {
  return [kanta(id), 'found_need_zones_adf', 'playerinformation_adf'].map(n => aika(polku(n)) ?? 0).join('-');
}

/** Lisätieto, jota ilman kartta toimii: puuttuva tai kesken oleva tiedosto ohitetaan. */
function valinnainen(nimi) {
  try { return readSave(polku(nimi)) ?? {}; } catch { return {}; }
}

function pelaaja(id) {
  const tiedot = valinnainen('playerinformation_adf');
  const paikka = tiedot.LastPlayerPositions_Memory?.ChainMemory?.find(c => c.Key === id)?.Value;
  return {
    kello: tiedot.TimeOfDay ?? null,
    paikka: paikka && (paikka.X || paikka.Z) ? [Math.round(paikka.X), Math.round(paikka.Z)] : null,
  };
}

function loydetyt(id) {
  const kartta = valinnainen('found_need_zones_adf').NZData?.find(r => r.ReserveId === id);
  return new Set(kartta?.NeedZoneData.map(z => u32(z.NeedZoneId)));
}

/** Mitali ja osuus lajin asteikosta (0–100 %). */
export function rate(pisteet, great, { lo, hi }, rajat) {
  if (great) return { mitali: 'great one', pct: 100 };
  if (hi <= lo || pisteet <= 0) return { mitali: '', pct: 0 };
  const pct = Math.max(0, Math.min(100, 100 * (pisteet - lo) / (hi - lo)));
  return { mitali: Object.keys(rajat).find(m => pisteet >= rajat[m]) ?? '', pct };
}

function elain(a, vanha, laji, rajat) {
  const liput = a.FeatureModifiers?.Flags ?? a.IsGreatOne ?? 0;
  const { mitali, pct } = vanha ? { mitali: '', pct: 0 } : rate(a.Score, Boolean(liput & 1), laji, rajat);
  return {
    uros: a.Gender === 1, kg: pyorista(a.Weight, 2), pisteet: pyorista(a.Score, 1),
    mitali, pct: pyorista(pct, 1), atyp: Boolean(liput & 2),
  };
}

const parasEnsin = (a, b) => (b.mitali === 'great one') - (a.mitali === 'great one') || b.pct - a.pct || b.kg - a.kg;

/** Kaikki yhden kartan tiedot selainta varten. */
export function load(id) {
  const leima = stamp(id);   // ennen lukua: jos peli tallentaa kesken kaiken, selain hakee tiedot uudelleen
  const maailma = reserve(id), lajitiedot = species();
  const doc = readSave(polku(kanta(id)));
  const omat = loydetyt(id), { kello, paikka } = pelaaja(id);
  const paikat = {}, lajit = [];
  for (const pop of doc.Populations ?? []) {
    const meta = maailma.lajit.get(u32(pop.NameHashId)), laji = lajitiedot.get(meta?.lajitunnus);
    if (!laji) continue;
    const rajat = medalLimits(laji);
    // Vanhassa kannassa pisteasteikko voi olla eri, joten mitaleita ei voi arvioida siitä.
    const vanha = pop.Revision !== meta.versio;
    const laumat = pop.Groups.map(g => {
      const reitti = g.NeedZonePathGuids.map(u32);
      for (const z of reitti) {
        if (!(z in paikat) && maailma.paikat.has(z)) paikat[z] = { ...maailma.paikat.get(z), loydetty: omat.has(z) };
      }
      return { elaimet: g.Animals.map(a => elain(a, vanha, laji, rajat)).sort(parasEnsin), paikat: reitti };
    });
    const key = laji.key || '?';
    lajit.push({
      key, nimi: displayName(key),
      rytmi: meta.rytmi.map(v => ({ alku: v.alku, tarve: TARVE[v.tarve] ?? '?' })),
      timanttiraja: rajat.timantti, vanha,
      vaihtuva: VESILINNUT.some(v => key.includes(v)),
      laumat,
    });
  }
  lajit.sort((a, b) => (a.nimi < b.nimi ? -1 : 1));
  const { nimi, kuva, ox, oz, skaala } = RESERVES.get(id);
  return {
    id, nimi, leima, lajit, paikat, kello, pelaaja: paikka,
    tallennettu: aika(polku(kanta(id))) / 1000,
    kuva: kuva && mapsDir() ? { ox, oz, skaala } : null,
  };
}

/** Kartat, joilta on tallennus. Viimeksi pelattu ensin. */
export function available() {
  return [...RESERVES].map(([id, { nimi }]) => ({ id, nimi, tallennettu: aika(polku(kanta(id))) / 1000 }))
    .filter(k => k.tallennettu)
    .sort((a, b) => b.tallennettu - a.tallennettu);
}
