# Harvard Simulator

A walkable, stylised Harvard campus in the browser, built with Three.js. It's a Harvard take on the "walk around campus" genre.

**Places:** Harvard Yard (Johnston Gate, Massachusetts Hall, the John Harvard statue, University Hall, Widener, Memorial Church, Sever), the Science Center and Tanner Fountain, Memorial Hall, Harvard Square and the Kiosk, the River Houses (Lowell, Eliot, Dunster…), the Charles with Weld Boathouse and two bridges you can cross, plus Allston (Harvard Stadium, Baker Library).

**Things to do**
- Walk, run, jump and bike around campus; you can also fall into the Charles.
- Rub John Harvard's foot (`E` at the statue).
- **Yard Dash**: a nine-checkpoint speedrun from Johnston Gate to Dunster House. Your best time is saved in your browser.
- Open the campus map (`M`) and click a landmark to fast-travel there.
- Touch controls are available on phones.

## Run it
It's a static site with no build step. Serve the folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Three.js is loaded from unpkg, so the page needs internet access. It can also be deployed as-is to GitHub Pages, Netlify, or Vercel.

## Controls
`WASD`/arrows move · `Shift` run · `Space` jump · `B` bike · `E` interact · `M` map · drag to look · scroll to zoom · `Esc` menu · `R` restart the run
