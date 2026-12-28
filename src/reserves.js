// Reserve names, and how the map images line up with the game's coordinates.
// Image pixel = (metre - origin) * scale * image width / 800.
const RESERVES = new Map([
  [0, { name: 'Hirschfelden', image: 'MapHirsch_bw.png', ox: -11260, oz: 4100, scale: 0.0975 }],
  [1, { name: 'Layton Lake', image: 'MapLayton_bw.png', ox: 5127, oz: 3105, scale: 0.0868 }],
  [2, { name: 'Medved-Taiga', image: 'MapMedved_bw.png', ox: -13005, oz: -11820, scale: 0.0854 }],
  [3, { name: 'Vurhonga Savanna', image: 'MapVurhonga_bw.png', ox: 4020, oz: -12960, scale: 0.0893 }],
  [4, { name: 'Parque Fernando', image: 'MapParque_bw.png', ox: -13450, oz: 3280, scale: 0.0815 }],
  [6, { name: 'Yukon Valley', image: 'MapYukon_bw.png', ox: -13140, oz: -13200, scale: 0.0823 }],
  [8, { name: 'Cuatro Colinas', image: 'MapCuatro_bw.png', ox: -13410, oz: 2890, scale: 0.0824 }],
  [9, { name: 'Silver Ridge Peaks', image: 'MapSRP_bw.png', ox: -9780, oz: -13380, scale: 0.0742 }],
  [10, { name: 'Te Awaroa', image: 'MapNZ_bw.png', ox: 3650, oz: 5430, scale: 0.0873 }],
  [11, { name: 'Rancho del Arroyo', image: 'MapRancho_bw.png', ox: -12370, oz: 4540, scale: 0.0886 }],
  [12, { name: 'Mississippi Acres', image: 'MapMississippi_bw.png', ox: 3880, oz: 4050, scale: 0.0994 }],
  [13, { name: 'Revontuli Coast', image: 'MapRevontuli_bw.png', ox: -12405, oz: 4295, scale: 0.0865 }],
  [14, { name: 'New England Mountains', image: 'MapNewEngland_bw.png', ox: 4230, oz: 2680, scale: 0.1046 }],
  [16, { name: 'Emerald Coast', image: 'EmeraldCoast_bw.png', ox: -12700, oz: -12940, scale: 0.087 }],
  [17, { name: 'Sundarpatan', image: 'MapSundarpatan_bw.png', ox: -13600, oz: -385, scale: 0.0748 }],
  [18, { name: 'Salzwiesen Park', image: 'Salzwiesen_Park_bw.png', ox: 6110, oz: -9990, scale: 0.169 }],
  [19, { name: 'Askiy Ridge', image: 'MapAskiyRidge_bw.png', ox: 5590, oz: 4190, scale: 0.0965 }],
  [20, { name: 'Tòrr nan Sithean', image: 'MapScotland_bw.png', ox: 3550, oz: -12480, scale: 0.0887 }],
  [21, { name: 'Peru', image: null, ox: 0, oz: 0, scale: 0 }],
  [22, { name: 'Texas', image: null, ox: 0, oz: 0, scale: 0 }],
]);

/** A reserve that a game update adds still works: it only lacks its name and background image. */
export const isNamed = id => RESERVES.has(id);
export const namedReserves = () => [...RESERVES.keys()];
export const reserveInfo = id => RESERVES.get(id) ?? { name: `Reserve ${id}`, image: null, ox: 0, oz: 0, scale: 0 };
