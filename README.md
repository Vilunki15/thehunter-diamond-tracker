# theHunter Diamond Tracker

Näyttää theHunter: Call of the Wild -pelin laumojen paikat kartalla ja alueet, joilla on hyviä eläimiä.
Työkalu **vain lukee** pelin ja tallennusten tiedostoja. Se ei muuta niitä eikä koske käynnissä olevaan peliin.

## Käynnistys

1. Asenna [Node.js](https://nodejs.org) (versio 20 tai uudempi), jos sitä ei vielä ole.
2. Kaksoisnapsauta `kaynnista.bat`. Kartta aukeaa selaimeen. Sulje musta ikkuna, kun lopetat.

`npm install` -vaihetta ei tarvita, koska ulkoisia paketteja ei ole. Komentoriviltä sama onnistuu komennolla `npm start`.

Palvelin kuuntelee vain omaa konettasi (`127.0.0.1`), joten muut eivät pääse siihen verkosta.

## Mitä näet

- **Hyvät alueet:** 800 metrin säteellä toisistaan elävät hyvät laumat. Great One on 10 pistettä, timantti 5 ja muu hyvä 1.
- **Parhaat eläimet:** kaikki rajan ylittävät eläimet parhausjärjestyksessä.
- **Kaikki laumat:** valitun lajin jokainen lauma.
- **Valittu lauma:** sen paikat, kellonajat, etäisyys sinusta ja muut samaa paikkaa käyttävät laumat.
- **Kello:** siirrä liukusäädintä, niin merkit siirtyvät sen ajan paikkoihin.

Prosentti kertoo, missä kohtaa lajin omaa mitaliasteikkoa eläin on. Timantin raja on 90 %, kullan 60 % ja hopean 20 %.

Kartta päivittyy itsestään, kun peli tallentaa.

## Hyvä tietää

- Merkki näyttää, missä lauman **kuuluisi** olla. Se voi olla matkalla tai paossa.
- Sinun sijaintisi on viimeksi tallennettu paikka, ei reaaliaikainen.
- Joidenkin kaniinien paikkoja ei tunneta, koska ne elävät koloissa.
- Jos pelin päivitys on muuttanut karttaa tallennuksesi jälkeen, joltain laumalta voi puuttua yksi paikka. Silloin näkyy "sijainti ei tiedossa".
- Peli voi luoda vesilintujen laumat uudelleen, kun kartta ladataan.
- Jos lajin tallennus on vanhasta peliversiosta, sen mitaleita ei näytetä.
- Harvinaisia turkkeja ei näytetä.

## Asetukset

Peli, tallennukset ja karttakuvat etsitään automaattisesti. Jos jokin ei löydy, tee tähän kansioon `config.json`:

```json
{
  "game_dir": "F:\\Steam\\steamapps\\common\\theHunterCotW",
  "saves_dir": "C:\\Users\\NIMI\\Documents\\Avalanche Studios\\COTW\\Saves\\NUMERO",
  "maps_dir": "C:\\polku\\AnimalPopulationScanner\\data\\Maps"
}
```

Karttakuvat luetaan Animal Population Scannerin kansiosta, eivätkä ne kuulu tähän projektiin.

## Kehitys

- `server.js` käynnistää palvelimen ja avaa selaimen.
- `src/server.js` vastaa selaimen pyyntöihin.
- `src/formats.js` lukee pelin tiedostomuodot.
- `src/gamedata.js` hakee lajit, päivärytmit ja paikat pelin arkistoista.
- `src/saves.js` yhdistää ne tallennuksiin.
- `public/` on käyttöliittymä.

Testit: `npm test`
