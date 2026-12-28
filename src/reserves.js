// Karttojen nimet ja karttakuvien kohdistus pelin koordinaatteihin.
// Kuvan pikseli = (metri - origo) * mittakaava * kuvan leveys / 800.
export const RESERVES = new Map([
  // [tunnus, { nimi, kuva, ox, oz, skaala }]
  [0, { nimi: 'Hirschfelden', kuva: 'MapHirsch_bw.png', ox: -11260, oz: 4100, skaala: 0.0975 }],
  [1, { nimi: 'Layton Lake', kuva: 'MapLayton_bw.png', ox: 5127, oz: 3105, skaala: 0.0868 }],
  [2, { nimi: 'Medved-Taiga', kuva: 'MapMedved_bw.png', ox: -13005, oz: -11820, skaala: 0.0854 }],
  [3, { nimi: 'Vurhonga Savanna', kuva: 'MapVurhonga_bw.png', ox: 4020, oz: -12960, skaala: 0.0893 }],
  [4, { nimi: 'Parque Fernando', kuva: 'MapParque_bw.png', ox: -13450, oz: 3280, skaala: 0.0815 }],
  [6, { nimi: 'Yukon Valley', kuva: 'MapYukon_bw.png', ox: -13140, oz: -13200, skaala: 0.0823 }],
  [8, { nimi: 'Cuatro Colinas', kuva: 'MapCuatro_bw.png', ox: -13410, oz: 2890, skaala: 0.0824 }],
  [9, { nimi: 'Silver Ridge Peaks', kuva: 'MapSRP_bw.png', ox: -9780, oz: -13380, skaala: 0.0742 }],
  [10, { nimi: 'Te Awaroa', kuva: 'MapNZ_bw.png', ox: 3650, oz: 5430, skaala: 0.0873 }],
  [11, { nimi: 'Rancho del Arroyo', kuva: 'MapRancho_bw.png', ox: -12370, oz: 4540, skaala: 0.0886 }],
  [12, { nimi: 'Mississippi Acres', kuva: 'MapMississippi_bw.png', ox: 3880, oz: 4050, skaala: 0.0994 }],
  [13, { nimi: 'Revontuli Coast', kuva: 'MapRevontuli_bw.png', ox: -12405, oz: 4295, skaala: 0.0865 }],
  [14, { nimi: 'New England Mountains', kuva: 'MapNewEngland_bw.png', ox: 4230, oz: 2680, skaala: 0.1046 }],
  [16, { nimi: 'Emerald Coast', kuva: 'EmeraldCoast_bw.png', ox: -12700, oz: -12940, skaala: 0.087 }],
  [17, { nimi: 'Sundarpatan', kuva: 'MapSundarpatan_bw.png', ox: -13600, oz: -385, skaala: 0.0748 }],
  [18, { nimi: 'Salzwiesen Park', kuva: 'Salzwiesen_Park_bw.png', ox: 6110, oz: -9990, skaala: 0.169 }],
  [19, { nimi: 'Askiy Ridge', kuva: 'MapAskiyRidge_bw.png', ox: 5590, oz: 4190, skaala: 0.0965 }],
  [20, { nimi: 'Tòrr nan Sithean', kuva: 'MapScotland_bw.png', ox: 3550, oz: -12480, skaala: 0.0887 }],
  [21, { nimi: 'Peru', kuva: null, ox: 0, oz: 0, skaala: 0 }],
  [22, { nimi: 'Texas', kuva: null, ox: 0, oz: 0, skaala: 0 }],
]);
