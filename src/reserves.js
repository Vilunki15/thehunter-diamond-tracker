// The names of the reserves. Everything else about them comes from the game's own files.
const RESERVES = new Map([
  [0, 'Hirschfelden'], [1, 'Layton Lake'], [2, 'Medved-Taiga'], [3, 'Vurhonga Savanna'], [4, 'Parque Fernando'],
  [6, 'Yukon Valley'], [8, 'Cuatro Colinas'], [9, 'Silver Ridge Peaks'], [10, 'Te Awaroa'], [11, 'Rancho del Arroyo'],
  [12, 'Mississippi Acres'], [13, 'Revontuli Coast'], [14, 'New England Mountains'], [16, 'Emerald Coast'], [17, 'Sundarpatan'],
  [18, 'Salzwiesen Park'], [19, 'Askiy Ridge'], [20, 'Tòrr nan Sithean'], [21, 'Peru'], [22, 'Texas'],
]);

/** A reserve that a game update adds still works: it only lacks its name. */
export const isNamed = id => RESERVES.has(id);
export const namedReserves = () => [...RESERVES.keys()];
export const reserveName = id => RESERVES.get(id) ?? `Reserve ${id}`;
