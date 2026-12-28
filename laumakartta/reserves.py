"""Karttojen nimet ja karttakuvien kohdistus pelin koordinaatteihin.

Kuvan pikseli = (metri - origo) * mittakaava * kuvan leveys / 800.
"""
RESERVES = {
    0: ('Hirschfelden', 'MapHirsch_bw.png', -11260, 4100, 0.0975),
    1: ('Layton Lake', 'MapLayton_bw.png', 5127, 3105, 0.0868),
    2: ('Medved-Taiga', 'MapMedved_bw.png', -13005, -11820, 0.0854),
    3: ('Vurhonga Savanna', 'MapVurhonga_bw.png', 4020, -12960, 0.0893),
    4: ('Parque Fernando', 'MapParque_bw.png', -13450, 3280, 0.0815),
    6: ('Yukon Valley', 'MapYukon_bw.png', -13140, -13200, 0.0823),
    8: ('Cuatro Colinas', 'MapCuatro_bw.png', -13410, 2890, 0.0824),
    9: ('Silver Ridge Peaks', 'MapSRP_bw.png', -9780, -13380, 0.0742),
    10: ('Te Awaroa', 'MapNZ_bw.png', 3650, 5430, 0.0873),
    11: ('Rancho del Arroyo', 'MapRancho_bw.png', -12370, 4540, 0.0886),
    12: ('Mississippi Acres', 'MapMississippi_bw.png', 3880, 4050, 0.0994),
    13: ('Revontuli Coast', 'MapRevontuli_bw.png', -12405, 4295, 0.0865),
    14: ('New England Mountains', 'MapNewEngland_bw.png', 4230, 2680, 0.1046),
    16: ('Emerald Coast', 'EmeraldCoast_bw.png', -12700, -12940, 0.0870),
    17: ('Sundarpatan', 'MapSundarpatan_bw.png', -13600, -385, 0.0748),
    18: ('Salzwiesen Park', 'Salzwiesen_Park_bw.png', 6110, -9990, 0.1690),
    19: ('Askiy Ridge', 'MapAskiyRidge_bw.png', 5590, 4190, 0.0965),
    20: ('Tòrr nan Sithean', 'MapScotland_bw.png', 3550, -12480, 0.0887),
    21: ('Peru', None, 0, 0, 0),
    22: ('Texas', None, 0, 0, 0),
}
