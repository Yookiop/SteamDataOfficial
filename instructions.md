# Werkinstructie — nieuwe data en grafieken

Kort stappenplan voor de terugkerende werkzaamheden. Uitleg, alle opties en
achtergrond staan in [README.md](README.md).

**In het kort:** Actions starten op GitHub → `git pull` → `python jsonl_to_table.py`
→ `python -m http.server 8090` → open `http://localhost:8090/viz/index.html`.

## 1. Data ophalen via GitHub Actions

Er is geen GitHub-cron: start de workflows handmatig via
**GitHub → Actions → de workflow → Run workflow**.

| Workflow         | Taak                                                          | Streeftijd (NL) |
| ---------------- | ------------------------------------------------------------- | --------------- |
| `1_most_popular` | `--mode popular` — de populairste games                       | 20:35           |
| `2_least_popular`| `--mode least-popular` — de minst populaire games             | 04:35           |
| `3_random`       | `--mode random --weight-refreshes` — minst vaak ververste eerst | 12:35         |

- Handmatig gebruik: 's ochtends `1_most_popular` en `2_least_popular` kort na
  elkaar starten, 's avonds `3_random`.
- Alle drie delen de concurrency-groep `steam-data-fetch`: de tweede run blijft
  `pending` tot de eerste klaar is en wordt niet geannuleerd. Max. 5,5 uur per
  run (`RUN_BUDGET_MIN=330` — een plafond, geen vaste duur).
- Elke run doet automatisch: nieuwe games (`fetch_games_initial.py`) →
  releasedatums van `upcoming.jsonl` controleren en promoveren
  (`fetch_games_initial_update_releases.py`) → de eigen taak
  (`fetch_new_game_info.py --mode …`) → slotcommit.
- De run commit alleen de bronbestanden (`data/*.jsonl`, `data/*.json`);
  **CSV's nooit**.

## 2. Lokaal bijwerken en CSV's maken

Vanuit de repo-root:

```powershell
git pull
python jsonl_to_table.py
```

- `git pull` haalt de nieuwe bronbestanden binnen (de Actions hebben ze al
  gecommit).
- `python jsonl_to_table.py` overschrijft de afgeleide CSV's: `data/games.csv`,
  `data/games_extra_info.csv`, `data/game_genres.csv`,
  `data/game_categories.csv`, `data/game_publishers.csv` en `data/date.csv`.
  De rotatiedelen (`games_extra_info_2.jsonl`, …) worden automatisch
  samengevoegd.
- De CSV's staan in `.gitignore` en worden nooit door de workflow gemaakt:
  zonder deze stap tonen de grafieken de oude data.
- Alleen de Python-standaardbibliotheek — geen venv nodig.

## 3. Grafieken bekijken en exporteren

```powershell
python -m http.server 8090
# open http://localhost:8090/viz/index.html
```

- Moet via een lokale server (`file://` werkt niet: de pagina fetcht
  `../data/games.csv`). Na een nieuwe `jsonl_to_table.py`-run: tabblad verversen.
- Twee grafieken, elk met eigen Play / Restart / Duration / Layout (Default / Blackbars 9:16) / Export MP4:
  - **Amount of Steam games over time** → `steam_games_released_timeline.mp4`
  - **Games released per year** → `steam_games_released_per_year.mp4`
- Houd het tabblad zichtbaar tijdens een MP4-opname. Kan de browser geen MP4
  opnemen, dan valt de export terug op `.webm`.
- Beide grafieken lezen alleen `games.csv` (releasedatums van de master, t/m
  vandaag). Een nieuwe game verschijnt dus pas als hij in `games.jsonl` staat.

## Optioneel: lokaal extra data ophalen

Alleen nodig als je meer wilt dan de Actions-run. Met `--report-only` zie je
eerst wat er zou gebeuren.

```powershell
python fetch_games_initial.py                  # nieuwe appids; API key via popup (1×), daarna bewaard in %APPDATA%\SteamDataOfficial\api_key.txt
python fetch_games_initial_update_releases.py  # keyless: upcoming.jsonl → games.jsonl
python fetch_new_game_info.py --limit 500      # max. 500 extra momentopnames (spelersaantal + reviews); max. 1× per dag per game
python fetch_new_game_info.py --mode popular --max-duration-minutes 270
```

Deze scripts wijzigen de bronbestanden in `data/`; die wijzigingen commit en
push je zelf.

## Belangrijkste bestanden

| Bestand                          | Rol                                                                  |
| -------------------------------- | -------------------------------------------------------------------- |
| `data/games.jsonl`               | master: alleen uitgebrachte games, 1 regel per appid (aantal regels = voortgang) |
| `data/upcoming.jsonl`            | nog niet uitgebrachte games (stubs tot Steam een echte datum geeft)  |
| `data/games_extra_info.jsonl` (+ `_2`, …) | momentopnames per game: spelersaantal en review-samenvatting |
| `data/games.csv`                 | afgeleid via `jsonl_to_table.py`; gelezen door `viz/`                |
| `viz/`                           | de HTML-grafieken (`index.html`, `static/app.js`, `static/style.css`) |
