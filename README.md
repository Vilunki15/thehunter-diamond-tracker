# theHunter Diamond Tracker

Shows the herds of theHunter: Call of the Wild on a map, and tells where and when to find the good animals.
The tool **only reads** the game's files and saves. It never changes them, and it does not touch a running game. The only thing it writes is its own folder `history`, for the live feed.

This is an unofficial tool made by a fan, and it is free.
Parts of the materials used are property of Fatalist Development or its affiliates. All rights reserved.
This material is not approved or endorsed by Fatalist Development AB or any of its affiliates.

## Start

- **From the zip package:** extract the whole zip, and double-click `start.bat`. Node.js is included.
- **From the source code:** install [Node.js](https://nodejs.org) (version 20 or newer) if you do not have it yet, and double-click `start.bat`.

The map opens in your browser. Close the black window when you are done.

There is no `npm install` step, because the tool uses no packages. From a command line, `npm start` does the same.

The server listens to your own computer only (`127.0.0.1`), so nobody else on the network can open it.

## What you see

- **Where to go:** the best spots and hours. Each spot has its animals within 250 metres.
  - *Best of the whole day* plans ahead: it lists stays of at least two hours.
  - *At 15:19* shows what is there at the time on the clock.
  - The strip shows the whole day at that spot: the colour is the need, and a taller bar means more or better animals.
- **Areas:** good herds that live within 800 metres of each other.
- **Animals:** every animal of your choice, best first.
- **Herds:** every herd of the chosen species.
- **Selected herd:** its places, hours, about when it arrives, distance from you, and the other herds that use the same places.
- **Measure a route:** the button in the corner of the map. Click A, B and as many more points as you like, and see the length and the compass direction of every part and the total.
- **Live feed:** the newest changes in the corner of the map: *Harvested*, *Gone* and *New* animals. Click a row to see the herd.
- **Clock:** move the slider and the markers move to the places of that hour.

The background is the game's own map. The small houses are the outposts: a filled one you have visited, and a hollow one you have not. Point at a house to see its name.

The light red line is the real border of the reserve, and everything outside it is darker. Cross it in the game, and you have about 20 seconds to come back.

A marker shows where a herd is at the hour on the clock. A circle shows where it is best to wait for it, at the hours next to its number. A herd walks about a kilometre between its places during a day, so the two are often apart.

Choose a species, and what to look for: diamonds, rare furs, 80% or better, 70% or better, or any animal. The number after each choice tells how many there are.
If there are fewer than five, the button *Show the next best* adds the ten next best animals to the list and the map.
*Any animal* starts with the places of the best animals, and then adds the places with the most other animals.

A Great One is worth 10 points, a diamond or a rare fur 5 and any other listed animal 1. The percentage is the animal's place on the medal scale of its species: diamond starts at 90%, gold at 60% and silver at 20%.

The level is the same 1–10 that the game shows, from *trivial* to *fabled*. It comes from the weight, the score and the species: the highest level is 3, 5 or 9 depending on the species, and a Great One is always 10.

The blue ♂ is a male and the red ♀ a female.

A rare fur is one that fewer than one animal in a hundred has. The odds are shown after its name, for example *Albino (1 in 2,000)*.

In a route, a click on an outpost, a herd, a spot or yourself takes its exact place. Drag a point to move it, drag the line to bend it, and right-click a point to remove it. *Done*, Esc or a double click ends the measuring.
The routes stay in your browser, separately for each reserve. The lengths are straight lines on the map, so hills make the real walk a little longer.

The map updates by itself when the game saves, and so does the live feed. It also tells what happened while the tool was closed: it remembers the last save it saw and the newest 40 changes of each reserve. The first time, it looks at the few older saves that the game keeps as backups.
*Harvested* comes from your hunting log. *Gone* means that the animal is no longer in the save but not in your log either: for example, you have not claimed it yet, or a friend shot it. Waterfowl are left out, because the game may create them anew.

The button *Field guide* opens a collection of useful and fun facts from the game's files: how animals notice you, what makes a diamond, what hunting pressure does, what is hidden beyond the borders, and how the game is made.

## Update to a new version

Extract the new zip and start it from there. To keep the live feed, move the folder `history` from the old version to the new one. Then you can delete the old version.

## Share it with a friend

`npm run package` makes `dist/DiamondTracker-<version>.zip`. It works on a 64-bit Windows computer without Node.js, because the official `node.exe` is in it.
Your settings, saves and live feed do not go in: the tool shows the animals of the computer where it runs, so the friend needs the game too.

## Good to know

- The places come from the game's daily schedule. They tell where a herd **should** be. It can be on its way, or running from you.
- A herd leaves up to half an hour of game time after its hours begin, and then it walks. The panel of a herd tells about when it arrives. The field guide tells what else can delay it.
- Your own position is the last saved one, not live.
- According to the game's files, fast travel to an outpost scares the animals within 190 metres of it. Choose one that is a little farther from the spot.
- The places of some rabbits are not known, because they live in burrows.
- The game may create the waterfowl herds anew when the reserve loads.
- The special furs of Great Ones are not told.

### Differences from Animal Population Scanner

Both read the same saves, but the numbers can differ a little:

- **Diamonds:** this tool counts the limits from the game's files just as the game does. The scanner has its own list, where the limits of some species are rounded down or out of date, so it can show a gold as a diamond.
- **Rare furs:** some species have got new furs that the scanner's list does not know.
- **Species changed by a game update:** the scanner shows the old animals. This tool names them but leaves them out, because the game replaces them.

## Game updates

The tool reads species, score limits, schedules and places from your installed game each time it starts, so ordinary updates need no changes here. After an update you may see:

- **"place not known"** for some herds: the update changed the map after your save was made.
- **"Not shown: …"**: the update changed that species. The game replaces its animals when you next play on the reserve, so the saved ones are no use.
- **"New here after a game update: …"**: play on the reserve once, and the map shows the new species too.
- **"Reserve 23"**: a new reserve works, but its name is missing until it is added to `src/reserves.js`. After that, `npm run outposts` collects the names of its outposts.

If an update changes the file format itself, the page shows an error and `npm test` tells which part broke. Your saves are safe in every case.

## Settings

The game and the saves are found automatically from Steam and the Epic Games launcher. If something is not found, create `config.json` in this folder:

```json
{
  "game_dir": "F:\\Steam\\steamapps\\common\\theHunterCotW",
  "saves_dir": "C:\\Users\\NAME\\Documents\\Avalanche Studios\\COTW\\Saves\\NUMBER"
}
```

## Development

- `server.js` starts the server and opens the browser.
- `src/server.js` answers the browser's requests.
- `src/formats.js` reads the game's file formats.
- `src/gamedata.js` gets the species, levels, furs, schedules and places from the game's archives.
- `src/borders.js` gets the borders of the reserves.
- `src/outposts.js` gets the outposts. Their names and icon ids are in `src/outposts.json`, which `npm run outposts` makes from the game's files.
- `src/mapimage.js` puts the background together from the game's map tiles.
- `src/saves.js` combines them with your saves.
- `src/feed.js` finds what has changed between two saves.
- `src/history.js` remembers the changes when the tool is closed.
- `public/places.js` finds the areas and the spots, and measures routes.
- `public/app.js` is the user interface.
- `public/guide.html` is the field guide.
- `tools/package.js` makes the zip package.

Tests: `npm test`
