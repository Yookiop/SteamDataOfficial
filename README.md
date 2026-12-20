# SteamDataOfficial

Steam-game-catalogus via **uitsluitend officiële Steam-bronnen** — geen
derde partijen (zoals SteamSpy). Deze repo vervangt de oude `SteamData`-repo.

## Drie officiële Steam-bronnen

1. **Appid-lijst** — keyed Web API (`IStoreService/GetAppList/v1`).
2. **Store-data per game** — Storefront API (`/api/appdetails`, keyless).
3. **Review-samenvatting per game** — Review API
   (`store.steampowered.com/appreviews/{appid}`, keyless). Geeft de
   beoordeling zoals op de storepagina: `review_score` (0–10),
   `review_score_desc` (bv. `Overwhelmingly Positive`, `Mixed`, `No user
   reviews`) en de positive/negative/total-tellingen. Opgevraagd met
   `language=all&purchase_type=all&filter=all` → het **totaalbeeld over alle
   talen én inclusief niet-aangeschafte reviews** (cruciaal voor F2P-games:
   zonder `purchase_type=all` toont Warframe bv. 2.871 reviews i.p.v.
   676.084). `num_per_page=0` → alleen de samenvatting, geen review-teksten.

## De scripts

**`fetch_games_initial.py`** — de volledige doorgang. Elke game komt er
precies 1× in: in `data/games.jsonl` als de game **daadwerkelijk uit is**
(een echte releasedatum), anders in `data/upcoming.jsonl` (de **basis** —
elke game 1×, **zonder `appid_amount`**):

1. Vraagt je **API key** (popup-venster) — of leest `--key` / een bewaarde key.
2. Haalt de officiële **app-lijst** op uit de **Web API** met key:
   `IStoreService/GetAppList/v1` (gepagineerd via `max_results` + `last_appid`).
3. **"Nieuw" = appids die nog niet bekend zijn** (niet in `games.jsonl` én
   niet in `upcoming.jsonl`).
4. Haalt per nieuwe game de **store-data** op (Storefront API, 1 appid per
   request, `cc=us&l=english` → USD/Engels) plus **`last_seen_player_count`**
   (keyless `GetNumberOfCurrentPlayers`) en de **review-samenvatting**
   (Review API, zie boven). Heeft de game een **echte releasedatum**, dan gaat
   het slanke record naar `games.jsonl`; is het nog "Coming soon" /
   "Q4 2026" / "2027", dan gaat er alleen een **klein stub-record** (appid,
   naam, ruwe datumtekst, `release_checked_at`) naar `upcoming.jsonl` — zo
   bevat de master uitsluitend games die écht uit zijn.

> De review-samenvatting kost 1 extra request per game en komt ALTIJD mee
> (geen `--no-reviews`-optie meer) — reviews zijn standaard zo compleet
> mogelijk. Games die al in de basis staan krijgen pas review-velden bij
> een volgende `fetch_new_game_info.py`-run (elke extra-info-regel haalt
> ze vers op) of na `--reset`.

Blijf dit script draaien tot elke game 1× is opgenomen (in `games.jsonl` of
`upcoming.jsonl`) — het is hervatbaar en incrementeel (zie onder).

**`fetch_new_game_info.py`** — de EXTRA INFO (was: tijdlijn/
`player_history`). Per run een extra regel per game in
`data/games_extra_info.jsonl`: zelfde velden, verse
`last_seen_player_count`, **verse review-samenvatting** (zo zie je ook hoe
een beoordeling over tijd verandert, bv. Mixed → Positive). De doorlopende
`appid_amount` loopt **per game binnen dit bestand vanaf `<appid>_1`**
(eerste regel van een game = `_1`, daarna `_2`, `_3`, ... — de basis telt
niet meer mee). De **basis** (`games.jsonl`) wordt bij elke run meteen
bijgewerkt met de **laatst bekende review-samenvatting** per game (die uit
de momentopnamen); zonder netwerk kan dat ook los met `--sync-reviews`.
Geen API key nodig; er wordt niet geskipt/gededuped — elke run telt.
Gebruik `--limit` om per run te begrenzen.

Zo krijg je per game veel meer dan alleen appid + naam, en alles komt van
Steam zelf.

**`fetch_games_initial_update_releases.py`** — de OPVOLGER van de
releasedatum: het controleert `data/upcoming.jsonl` opnieuw (de games die nog
niet uit zijn). Geeft Steam nu **wel** een echte datum, dan wordt de game
**gepromoveerd**: het volledige record (met spelersaantal + reviews) gaat naar
`games.jsonl` en de stub verdwijnt uit `upcoming.jsonl`. Is er nog geen
 datum, dan wordt de stub bijgewerkt (de ruwe tekst kan veranderen, bv.
`2026` → `Q4 2026`) plus `release_checked_at` (UTC) — met dezelfde **max. 1×
per dag**-regel als de extra-info-taak, zodat de 3 runs van een dag niet
dezelfde games pakken. De volgorde is een **eerlijke ronde**: de games met de
**oudste `release_checked_at`** gaan eerst (een game die nog nooit is
gecontroleerd staat vooraan) en een gecontroleerde game krijgt de datum van
vandaag, dus die sluit achteraan aan — elke game komt zo even vaak aan de beurt
als de rest, zonder dat random iemand voortrekt. `--limit` en/of
`--max-duration-minutes` begrenzen de run. Keyless, en het raakt de
blacklist/duplicaten niet aan.

```bash
python fetch_games_initial_update_releases.py --report-only
python fetch_games_initial_update_releases.py --limit 500
python fetch_games_initial_update_releases.py --max-duration-minutes 30
python fetch_games_initial_update_releases.py --ignore-same-day --limit 100
python fetch_games_initial_update_releases.py --migrate-unreleased   # eenmalig
```

> 📅 **Eenmalige migratie:** de games die al in de master stonden mét een lege
> `release_date_format` (van vóór deze scheiding) verhuizen met
> `--migrate-unreleased` naar `upcoming.jsonl`; daarna bevat `games.jsonl`
> echt alleen uitgebrachte games. Steam publiceert de exacte dag vaak pas kort
> vóór de release, dus wat "Coming soon" is blijft in upcoming staan tot het
> zover is.

## Velden per game

`appid`, `type`, `name`, `is_free`, `price_overview` (USD, zoals de API hem
geeft — er wordt **niets omgerekend**), `publishers`, `genres` (namen),
`categories` (namen), `release_date` (zoals de API hem geeft),
`release_date_format` (zelfde datum in `yyyy-mm-dd`), `recommendations_total`,
`last_seen_player_count` (momentopname van het huidige spelersaantal, keyless;
`null` bij geen publieke data), de review-samenvatting (`review_score` 0–10,
`review_score_desc` bv. `Very Positive`/`Mixed`/`No user reviews`,
`review_positive`, `review_negative`, `review_total` — `null` als die request
mislukte).

> 📅 **`release_checked_at`** staat alleen in `upcoming.jsonl`: het UTC-
> tijdstip waarop die game voor het laatst op een releasedatum is
> gecontroleerd (voor de max. 1× per dag-regel). In de master staat het niet.

> 🔁 **Steam-lancering-clamp:** Steam is op **12 september 2003** gelanceerd.
> Games met een releasedatum vóór die datum (de API geeft bv. Half-Life als
> 1998) zijn pas bij de lancering op Steam verschenen en krijgen daarom
> `release_date_format = 2003-09-12` + `release_date = "12 Sep, 2003"`. Dit
> zit in beide fetch-scripts (`clamp_steam_launch` in `slim_record`); de
> eerder verzamelde data is eenmalig op die manier gemigreerd (min
> releasedatum in `games.jsonl` is nu 2003-09-12).

De **basis** (`games.jsonl`) heeft géén `appid_amount` — elke
appid komt er maar 1× in voor. De doorlopende per-game nummering
(`appid_amount` = `<appid>_1`, `_2`, `_3`, ...) leeft uitsluitend in
`games_extra_info.jsonl` (was `player_history`), waar elke regel een
aparte momentopname per game is (elke regel heeft ook `DataUpdatedAt` — de
datumtijd waarop die momentopname is geschreven, in **UTC** — handig voor
het verloop van spelersaantallen/reviews over de tijd). De review-velden in
de **basis** zijn de
**laatst bekende** waarden per game (1 record per game), automatisch
gesynct uit de momentopnamen bij elke `fetch_new_game_info.py`-run.

Alleen `type == "game"` wordt opgeslagen. Apps die geen game blijken
(dlc/demo/muziek/software) of geen storepagina hebben, worden automatisch
in `blacklist.json` gezet: die appids worden bij een volgende run niet meer
opgehaald (tijdelijke netwerk/429-fouten worden wél opnieuw geprobeerd).
De blacklist is zelf beheerbaar — via `--blacklist-show` / `--blacklist-add` /
`--blacklist-remove`, of door het bestand te bewerken: een appid eruit halen
maakt hem weer 'nieuw'. Een titel wordt nooit twee keer toegevoegd: dubbele
titels (China/regio-edities) belanden in `duplicates.jsonl`. Games die in de
US-store niet te koop zijn maar elders wel, worden via hun eigen regio
opgenomen en bijgehouden in `us_region_blocked.json` (prijs in de valuta
van die regio). Hoe dat allemaal precies werkt staat in
[Hoe de afhandeling werkt](#hoe-de-afhandeling-werkt-blacklist-duplicates-en-us_region_blocked)
hieronder.

## Gebruik

### 1) Eerste doorgang — elke game 1× (master)

```bash
python fetch_games_initial.py                 # popup voor de API key (wordt daarna automatisch bewaard)
python fetch_games_initial.py --key <key>     # key meegeven (wordt ook automatisch bewaard)
python fetch_games_initial.py --forget-key    # bewaarde key wissen
python fetch_games_initial.py --limit 500     # max. 500 nieuwe appids deze run
```

🔑 De API key hoef je maar **één keer** in te voeren (popup, of via
`--key`): hij wordt daarna automatisch **encoded** (XOR+base64, obfuscatie)
bewaard in `%APPDATA%\SteamDataOfficial\api_key.txt` — **buiten de repo**,
zodat hij nooit mee gecommit kan worden. Een volgende run leest hem daar
gewoon weer uit en vraagt niet opnieuw. Wissen kan met `--forget-key`
(eigen pad via `--keyfile`).

Zonder `--limit` wordt de hele resterende lijst verwerkt. Stop je met Ctrl+C,
dan pakt de volgende run op waar `games.jsonl` gebleven was — het aantal
regels in dat bestand is de voortgang (geen checkpoint-bestand).

### 2) Extra info — zo vaak als je wilt herhalen

```bash
python fetch_new_game_info.py                # alle master-games pollen
python fetch_new_game_info.py --limit 500    # max. 500 games deze run
python fetch_new_game_info.py --report-only  # alleen tonen wat er zou komen
python fetch_new_game_info.py --sync-reviews # basis (games.jsonl) bijwerken met
                                             # laatst bekende reviews en stoppen
python fetch_new_game_info.py --is_free_true # alleen GRATIS games pollen
python fetch_new_game_info.py --genre_sports # alleen games met genre Sports pollen
python fetch_new_game_info.py --player-limit 50   # alleen games met gemiddeld
                                                  # < 50 spelers pollen
python fetch_new_game_info.py --mode popular --max-duration-minutes 270
                                             # resterende tijd naar de MEEST
                                             # populaire games (20:35 NL-run)
python fetch_new_game_info.py --mode least-popular --max-duration-minutes 270
                                             # resterende tijd naar de MINST
                                             # populaire games: minst vaak
                                             # ververst eerst (04:35 NL-run)
python fetch_new_game_info.py --mode random --max-duration-minutes 270
                                             # resterende tijd naar willekeurige
                                             # games (12:35 NL-run)
python fetch_new_game_info.py --limit 3500 --random --weight-refreshes
                                             # willekeurige games, maar de minst
                                             # vaak ververste eerst (binnen elke
                                             # groep random): alle games komen
                                             # op den duur aan de beurtpython fetch_new_game_info.py --max-parts 20 # max. rotatiedelen van ~90 MB voor
                                             # games_extra_info*.jsonl
                                             # (default 10 = ~900 MB aan json)python fetch_new_game_info.py --top_bottom_random --max-duration-minutes 270
                                             # (oude modus) 3 gelijke tijdblokken
                                             # in één run: ~90 min meest populair,
                                             # ~90 min minst populair,
                                             # ~90 min willekeurig
```

Elke run voegt per game één momentopname toe aan `games_extra_info.jsonl`
(genummerd `_1`, `_2`, ... per game). Alleen de standaardbibliotheek — geen
extra packages, geen venv.

**Selectie beperken** — wil je niet alle games pollen, dan kun je de
selectie filteren (alles combineert met EN):
- `--player-limit <N>` — alleen games met een **gemiddeld** aantal spelers
  onder N (bv. voor een video over de minst gespeelde games). Het
  gemiddelde komt uit de eigen momentopnamen van de game; zonder historie
  telt de master-snapshot mee. Volgorde wordt dan minste spelers eerst.
- `--is_free_true` — alleen gratis games (is_free == true). Bewust géén
  `--is_free_false`: het merendeel van de games is niet gratis, dus dat
  filter zou bijna alles selecteren.
- `--genre_<naam>` — dynamische vlaggen, bv. `--genre_sports`,
  `--genre_indie` of `--genre_rpg`: alleen games waar dat genre in de
  genres-lijst van de game voorkomt. Hoofdletters, spaties en `&` doen er
  niet toe (`--genre_action` = 'Action',
  `--genre_massively_multiplayer` = 'Massively Multiplayer'). Meerdere
  `--genre_*`-vlaggen = OF (een game met één van de genres telt).

Alle filters zijn combineerbaar met elkaar en met `--limit`/`--random`.

**Tijdgestuurde run (GitHub Action): `--top_bottom_random`** — hiermee wordt
het tijdsbudget in **drie gelijke fasen** verdeeld die elk een andere
selectie verversen:

1. **meest populair** — aflopend op (laatst bekende) spelersaantal;
2. **minst populair** — oplopend; games zónder spelerswaarde sluiten de
   rij, want 'onbekend' is niet hetzelfde als 'weinig spelers';
3. **willekeurig** — compleet gemixt, zodat ook games ver achteraan in de
   lijst aan bod komen.

```bash
python fetch_new_game_info.py --top_bottom_random --max-duration-minutes 270
# -> 3 fasen van ~88 min (270 min budget - 5 min marge); bij 300 min: ~98 min per fase
```

(In de GitHub Action is dit budget **dynamisch**: daar rekent de workflow het
uit de resterende tijd van het run-budget — zie stap 3 hieronder.)

Elke game wordt **maximaal 1× per run** ververst: wat in fase 1 al is
geweest, wordt in fase 2 en 3 overgeslagen. `--limit` wordt in deze modus
**genegeerd** (de tijd bepaalt de selectie); de filters hierboven
(`--is_free_true`, `--genre_*`, `--player-limit`) blijven gewoon werken.

**Per run een eigen taak (GitHub Action): `--mode`** — sinds 2026-09-13
draait elke geplande run **één** selectie met het volledige tijdsbudget. Elk
van de 3 runs per dag krijgt zo zijn eigen taak:

- `--mode popular` (20:35 NL) — de **meest populaire** games: aflopend op het
  laatste bekende spelersaantal per game (de nieuwste `games_extra_info`-regel,
  dus `appid_<hoogste nummer>` / nieuwste `DataUpdatedAt`; staat het daar niet
  in, dan valt het terug op `games.jsonl`). Dit is ook de standaardmodus.
- `--mode least-popular` (04:35 NL) — de **minst populaire** games. Eerst wordt
  de "onderste" set bepaald: games met een **gemiddeld** spelersaantal onder
  `--least-max-avg` (default **100**), waarbij het gemiddelde wordt berekend uit
  de master-snapshot (`games.jsonl`) **+** alle `games_extra_info`-regels van die
  game (`games_extra_info.jsonl`). Binnen die set komen de games die het **minst
  vaak zijn ververst** eerst (het aantal keren dat de appid in
  `games_extra_info` staat), daarna de laagste spelersaantallen. Zo krijgt elke
  lage game een beurt i.p.v. dat telkens dezelfde niet-populaire games worden
  ververst. Games zonder enkele spelerswaarde vallen buiten de set ('onbekend'
  is niet hetzelfde als 'weinig spelers'). De grens is aanpasbaar met
  `--least-max-avg <N>`.
- `--mode random` (12:35 NL) — **willekeurige** games die die dag nog niet aan
  bod kwamen. De 12:35-run geeft hier `--weight-refreshes` mee: de volgorde
  wordt dan gewogen op het **aantal keren dat een game al is ververst** (het
  aantal `games_extra_info`-regels per appid) — minst vaak ververst eerst, en
  binnen elke groep willekeurig. Zo komen alle games op den duur ongeveer even
  vaak aan bod i.p.v. dat een uniforme steekproef steeds dezelfde games pakt.
  Zonder die vlag is de volgorde puur willekeurig.

```bash
python fetch_new_game_info.py --mode popular --max-duration-minutes 270
python fetch_new_game_info.py --mode least-popular --max-duration-minutes 270
python fetch_new_game_info.py --mode random --weight-refreshes --max-duration-minutes 270
```

**Maximaal 1× per dag** — in **alle** modi (ook `--top_bottom_random`) wordt
een game **overgeslagen die op dezelfde "run-dag" al is ververst**. Dat wordt
bepaald uit de kolom `DataUpdatedAt`: de run-dag is
`(DataUpdatedAt in UTC + 2 uur).date()`. Die `+2 uur` (`UTC+2`) zorgt dat de 3
runs van één NL-dag (20:35 / 04:35 / 12:35) bij elkaar horen in beide seizoenen.
Zo ververst geen enkele game 2× op een dag en
gaat de tijd naar games die nog niet aan bod kwamen. Uitzetten kan met
`--ignore-same-day` (bv. voor een handmatige extra run).

### 3) GitHub Actions

De dagtaken draaien op GitHub Actions: **drie losse workflows**, elk met één
eigen taak, in **één job** met een **dynamisch tijdsbudget** (niets hardcoded):

| workflow | taak | streeftijd (NL) |
|---|---|---|
| `1_most_popular.yml` | `--mode popular` | 20:35 |
| `2_least_popular.yml` | `--mode least-popular` | 04:35 |
| `3_random.yml` | `--mode random --weight-refreshes` | 12:35 |

> **Timing (sinds 2026-09-13):** de workflowbestanden hebben **géén
> `schedule:`** — alleen `workflow_dispatch`. GitHub's eigen planner is "best
> effort": runs startten gemeten 1,5 tot 5,5 uur te laat, en de nieuwe crons
> gingen helemaal niet af (0 geplande runs, alleen handmatige). De klok staat
> daarom **buiten GitHub**: een schedule-orchestrator (Cloudflare Worker met een
> cron) kijkt elke 5 minuten of een taak al gedraaid is en start hem anders zelf
> via de API. Ontwerp, Worker-code, uitrolplan en de afwegingen staan in
> `docs/schedule-orchestratie.md`.
>
> Gevolg: er start **niets** automatisch. Handmatig: Actions → de workflow →
> *Run workflow*. Voorlopig bedrijf (komende weken): 's ochtends de populaire en
> de minst populaire taak kort na elkaar starten — de tweede blijft `pending`
> staan tot de eerste klaar is en wordt **niet** geannuleerd — en 's avonds de
> random-taak. Elke run mag max 5,5 uur (`RUN_BUDGET_MIN=330`; een plafond, geen
> vaste duur), dus drie runs op één dag is maximaal ~16,5 uur werk. De repo is
> public, dus Actions-minuten zijn gratis.

Elke run doet hetzelfde voorwerk en daarna zijn eigen taak:

1. **nieuwe games** — `fetch_games_initial.py` haalt alle nog onbekende
   appids op, met een budget van `RUN_BUDGET_MIN − RUN_SHUTDOWN_MIN −
   (al gebruikt) − RELEASES_MIN − MODE_MIN`; elke 5 minuten een
   checkpoint-commit. Uitgebrachte games → `games.jsonl`, nog niet
   uitgebrachte → `upcoming.jsonl` (zie hierboven).
2. **releasedatums** — `fetch_games_initial_update_releases.py` controleert
   `upcoming.jsonl` en promoveert games die nu wél een echte releasedatum
   hebben naar `games.jsonl`. Maximaal `RELEASES_MIN` minuten per run;
   keyless, dus deze stap draait ook zonder API key. Daarna één commit —
   `upcoming.jsonl` wordt pas aan het eind herschreven, dus tussentijdse
   checkpoints zouden niets opleveren.
3. **eigen taak** — `fetch_new_game_info.py --mode <...>` met **alle
   resterende tijd** (min `COMMIT_MIN` voor de slotcommit): `popular`
   (20:35 NL), `least-popular` (04:35 NL) of `random` (12:35 NL). De taak staat
   vast per workflowbestand (`1_most_popular.yml` / `2_least_popular.yml` /
   `3_random.yml`); er is geen `mode`-input en geen timerherkenning meer. Elke
   5 minuten een checkpoint-commit.
4. **slot** — de data wordt gecommit + gepusht: alleen de **bronbestanden**
   (`data/*.jsonl` en `*.json`). Deze stap draait ook als een eerdere stap is
   misgegaan (`if: always()`).

De **CSV-tabellen zitten niet in deze pijplijn**: die maak je lokaal met
`jsonl_to_table.py` en staan in `.gitignore` (zie "Output" hierboven). De
workflow committ dus nooit CSV's.

In **alle** runs geldt de **max. 1× per dag**-regel: een game die op dezelfde
run-dag al is ververst wordt overgeslagen (zie `--mode` hierboven én
`release_checked_at` bij stap 2).

Het budget staat bovenin de workflow:

```yaml
env:
  RUN_BUDGET_MIN: "330"     # totale wall-clock budget van de hele run (5,5 uur)
  RUN_SHUTDOWN_MIN: "5"     # laatste minuten: alleen afronden (geen scriptwerk)
  MODE_MIN: "20"            # minimaal gereserveerd voor stap 3 (de eigen taak)
  RELEASES_MIN: "30"        # max. voor stap 2 (releasedatums); 0 = overslaan
  COMMIT_MIN: "5"           # reserve voor de slotcommit (git add/commit/push)
```

Beide scripts stoppen **5 minuten vóór hun eigen budget** (netjes afgerond:
laatste records weggeschreven, exit 0) en de commit + push komen daarna;
`RUN_SHUTDOWN_MIN` reserveert die afrondtijd. Zo wordt er nooit midden in
een regel afgebroken, ook al zit de run tegen de 330 minuten aan (GitHub
kapt een job hard af bij 360). Door de 5-minuten-checkpoints verlies je bij
een onverwachte afbreking hooguit ~5 minuten werk.

Rekenvoorbeelden: kost stap 1 maar 5 min → de eigen taak krijgt ~285 min;
kost stap 1 60 min → ~230 min; gebruikt stap 1 zijn hele budget, dan
houdt de eigen taak nog altijd `MODE_MIN` (20 min) over — en de volgende
run pakt de rest op.

`fetch_games_initial.py` print als laatste regel de status `RUN_STATUS=...`
(bij 'complete' voorafgegaan door de leesbare regel `Successfully processed
all initial games`):

- `RUN_STATUS=complete` — alle 'nieuwe' appids van deze run zijn verwerkt
  (basis in sync met de API-lijst van dit moment; óók als er niets nieuws
  was).
- `RUN_STATUS=partial` — netjes vroegtijdig gestopt (duurbudget, `--limit`,
  Ctrl+C); er zijn nog 'nieuwe' appids over.

De status wordt **elke run opnieuw** bepaald op basis van wat er nog 'nieuw'
is — er wordt niets opgeslagen. Komen er later nieuwe games bij via de API,
dan is de run waarin ze allemaal verwerkt zijn vanzelf weer `complete`. De
status is nu alleen nog **informatie voor de log**: de modus-taak draait
immers **altijd** (zolang er tijd over is), ook als de catalogus nog niet
compleet is.

## Output (in `data/`)

| Bestand            | Inhoud                                                       |
| ------------------ | ------------------------------------------------------------ |
| `games.jsonl`      | basis: 1 JSON-object per regel, alleen games die **uit zijn** (echte releasedatum), elke game 1×, **zonder `appid_amount`** — het aantal regels is de voortgang |
| `upcoming.jsonl`   | games die **nog niet uit zijn**: alleen appid, naam, de ruwe datumtekst (`Coming soon`, `Q4 2026`, `2027`, ...) en `release_checked_at`. Promoveert naar `games.jsonl` zodra Steam een echte datum geeft |
| `games_extra_info.jsonl` | extra info (was `player_history.jsonl`): per run een momentopname per game, doorlopend genummerd per game vanaf `<appid>_1` (`_2`, `_3`, ...), met `DataUpdatedAt` = datumtijd van schrijven (**UTC**) |
| `blacklist.json`   | appids die niet opnieuw worden geprobeerd (niet-game / geen storepagina / geblokkeerd / handmatig), met reden en datum |
| `duplicates.jsonl` | dubbele titels, per appid 1×, met `duplicate_of` = behouden appid |
| `us_region_blocked.json` | games die in de US-store niet te koop zijn maar elders wel (via hun eigen regio opgenomen in `games.jsonl`), met `{name, cc, currency, added}` |

> 🔁 2026-09-05: `player_history.jsonl`/`player_history.csv` heten nu
> `games_extra_info.jsonl`/`games_extra_info.csv`, en de per-game nummering
> begint daarin bij `_1` (de basis heeft geen `appid_amount` meer).

`data/` hoort **bewust bij de repo**: de **bronbestanden** (jsonl/json) worden
mee gecommit, dus de data staat niet in `.gitignore`. Daarom staat de API key er
ook niet in: die leeft encoded buiten de repo (zie "Eerste doorgang" hierboven).
De **CSV-tabellen** zijn afgeleid en staan wél in `.gitignore` (zie hieronder).

> 🧮 **CSV's zijn lokale, afgeleide bestanden — ze staan in `.gitignore`.**
> `games.csv`, `game_genres.csv`, `game_categories.csv`, `game_publishers.csv`,
> `date.csv` en `games_extra_info.csv` worden door `jsonl_to_table.py`
> **volledig overschreven** op basis van de actuele jsonl-bestanden. Ze zijn er
> alleen voor **analyse en de visualisaties** (`viz/`) — nooit als bron: de
> fetch-scripts én `jsonl_to_table.py` lezen de jsonl-bestanden rechtstreeks,
> dus er is geen CSV nodig om data op te halen of te verwerken. Draai
> `python jsonl_to_table.py` wanneer je verse tabellen wilt (bv. vóór je aan
> een video of visualisatie begint) en commit ze niet. Je hoeft ze dus nooit
> zelf te legen — ook niet na een `--reset` of het leeggooien van de json-data:
> een verse `jsonl_to_table.py`-run regenereert alles opnieuw (bij een lege
> `games.jsonl` krijg je `games.csv` met alleen de header, die weer
> meegroeit zodra je opnieuw ophaalt).
>
> 📊 `games.csv` heeft een berekende kolom **`average_players`**: het gemiddelde
> `last_seen_player_count` van een game over de **master** (`games.jsonl`) + al
> zijn **momentopnames** (`games_extra_info.jsonl`), afgerond op 2 decimalen.
> Regels zonder spelerswaarde (`null`) tellen niet mee; heeft een game nergens
> een spelersaantal, dan blijft de cel leeg (onbekend, geen 0). De waarde wordt
> bij elke run opnieuw berekend en **niet** in de jsonl-bestanden geschreven —
> de brondata blijft ongewijzigd.
>
> ⚠️ **Eén uitzondering:** `games_extra_info.csv` wordt alleen
> (opnieuw) geschreven als `games_extra_info.jsonl` **bestaat én niet
> leeg** is. Is die bron leeg of weg terwijl je de CSV eerder wél hebt
> gegenereerd, dan blijft een **oude** `games_extra_info.csv` staan.
> Wil je een schone lei, verwijder die CSV dan één keer handmatig (de
> rest van de CSV's mag je gewoon laten staan of zelf verwijderen —
> `jsonl_to_table.py` bouwt ze toch opnieuw op).

## 🔁 Bestandsrotatie: ~90 MB per deel (2026-09-05)

GitHub blokkeert pushes van bestanden **> 100 MB**. Datasets die blijven
groeien (de master `games.jsonl` tijdens de bulk, en vooral
`games_extra_info.jsonl` bij elke extra-info-run) worden daarom in delen
van maximaal **~90 MB** bewaard via `data_rotation.py`:

- **Naamgeving & limiet:** de basis zonder cijfer, daarna `<naam>_2.<ext>`,
  `<naam>_3.<ext>`, ... De **standaard**limiet is `MAX_PARTS = 5` in
  `data_rotation.py` (basis + 4 rotaties van ~90 MB). `games_extra_info.jsonl`
  groeit het hardst en krijgt daarom een **eigen, hogere limiet**:
  `MAX_PARTS_EXTRA_INFO = 10` in `fetch_new_game_info.py` (~900 MB aan
  json-data; aan te passen met `--max-parts`). Voorbeelden: `games.jsonl` +
  `games_2.jsonl` ... `_5`; `games_extra_info.jsonl` + `games_extra_info_2.jsonl`
  ... `_10`.
- **Locken:** zodra een deel door de volgende regel boven ~90 MB zou
  komen, wordt het **gelockt** (er komt nooit meer een regel bij) en
  gaat die regel naar het volgende deel. Een deel dat aan het einde van
  een run net de grens had bereikt, wordt bij de eerste nieuwe regel van
  de volgende run vanzelf gerouleerd.
- **Schrijven:** `fetch_games_initial.py` (`games.jsonl` +
  `duplicates.jsonl`) en `fetch_new_game_info.py`
  (`games_extra_info.jsonl`) schrijven via `RotatingAppend`. Volledige
  herschrijvingen (de master bij `write_master`) verwijderen eerst alle
  oude delen (`rewrite_rotated`) — er blijven dus nooit verouderde delen
  staan.
- **Lezen = samenvoegen:** ál het lezen (diezelfde scripts én
  `jsonl_to_table.py`) ziet de delen als één dataset (union in volgorde
  deel 1, 2, 3, ...). Je geeft overal gewoon het **basispad** op; de
  genummerde delen worden automatisch gevonden. Zo blijft de doorlopende
  `appid_amount`-nummering per game kloppen over de delen heen, en
  produceert `jsonl_to_table.py` één samengevoegde `games_extra_info.csv`
  (en één `games.csv`) — in Power BI is dat dus **één combinatietabel**,
  geen losse CSV's per deel.
- **Limiet bereikt?** Zit een dataset aan zijn maximum (bij `games.jsonl` dus
  `_5`, bij `games_extra_info.jsonl` `_10`), dan gooit het script een
  duidelijke fout (`RotationError`) — oude delen verwijderen of de limiet
  verhogen (`MAX_PARTS` in `data_rotation.py`, of `--max-parts` bij
  `fetch_new_game_info.py`). `fetch_new_game_info.py` waarschuwt al zodra het
  één deel onder de limiet zit. Onthoud wel: **de git-repo groeit ongeveer mee
  met de data** (de historie houdt de deltas bij), dus ~900 MB aan delen is
  ruwweg 0,6–1 GB aan `.git` — dichter bij de ~1 GB-vuistregel van GitHub dan
  je op het eerste gezicht denkt. Een hogere `--max-parts` schuift de grens
  alleen op; **bewuster verzamelen is op den duur de echte oplossing** (denk
  aan dagaggregatie van oude momentopnamen).
- ⚠️ **Dummy-delen (testdata):** `data/games_extra_info.jsonl` + `_2`..`_5`
  bevatten dummy-momentopnamen (Counter-Strike/Valve-games 10/20/440/570/730,
  doorlopende nummering) en `data/games.jsonl` + `games_2`..`games_5`
  bevatten dummy-masterrecords met **fictieve** appids (990000001.., bestaan
  niet op Steam — de echte bulk-run slaat er dus nooit een echte game voor
  over). Ze dienen om de samenvoeglogica te controleren. **Verwijder alle
  dummy-delen vóór de echte runs**: de extra_info-dummy's tellen anders mee
  in de doorlopende nummering van die games (`fetch_new_game_info.py`), en de
  master-dummy's vervuilen anders de master.

## Hoe de afhandeling werkt: blacklist, duplicates en us_region_blocked

`fetch_games_initial.py` verwerkt elke 'nieuwe' appid (uit de officiële
app-lijst, nog niet in `games.jsonl`). Alleen echte games (`type == "game"`)
worden opgeslagen; de rest wordt als volgt afgehandeld.

### Appid zonder US-storepagina (`success:false` op `cc=us`)

1. **Bestaat de game in een andere regio?** Het script checkt
   `REGION_FALLBACKS` (standaard `cc=nl`):
   - **Ja, én dezelfde titel staat nog niet in de master** → de game wordt
     via die regio opgehaald en **gewoon opgenomen** in `games.jsonl`. De
     prijs is dan in de valuta van die regio (bv. **EUR**) — er wordt niets
     omgerekend. Het appid wordt daarnaast bijgehouden in
     `us_region_blocked.json`.
   - **Ja, maar dezelfde titel staat al in de master** → regionaal
     duplicaat (dezelfde game onder een tweede appid) →
     `duplicates.jsonl` met `duplicate_of`.
2. **Bestaat de game nergens?** Dan is het meestal een *legacy-duplicaat*:
   een oud/regio-appid uit de officiële lijst zonder eigen pagina (bv. Max
   Payne `201330` verwijst door naar de echte `12140`). Matcht zijn naam
   een game in de master → `duplicates.jsonl` met `duplicate_of`.
3. **Anders** → echt verwijderd/verdwenen → `blacklist.json` met reden
   `no_store_page`.

Een netwerkfout (geen antwoord van Steam) leidt **nooit** tot een blacklist
of andere classificatie — zo'n appid blijft 'nieuw' en wordt de volgende
run opnieuw geprobeerd.

### `blacklist.json`

Appids die bewust **niet (opnieuw)** worden opgehaald, met reden:

- `not_game:<type>` — geen game (dlc/demo/muziek/software/...)
- `no_store_page` — bestaat (niet meer) als storepagina
- `manual` — zelf toegevoegd met `--blacklist-add`

Beheer: `--blacklist-show`, `--blacklist-add`, `--blacklist-remove` of het
bestand bewerken — een appid eruit halen maakt hem weer 'nieuw'.

### `duplicates.jsonl`

Appids waarvan de titel al door een andere game in de master wordt gedekt
(dubbele/regionale edities én legacy-appids zonder eigen pagina). Eén regel
per appid, met `duplicate_of` = het appid dat in de master is gehouden
(doorgaans het laagste). Zo komt een titel nooit twee keer voor. Een regel
verwijderen maakt dat appid weer 'nieuw' — maar als dezelfde titel nog
steeds in de master staat, wordt het bij de volgende run gewoon opnieuw als
duplicaat geregistreerd.

### `us_region_blocked.json`

Games die in de **US-store niet te koop** zijn maar elders wel. Ze staan
wél in `games.jsonl` (opgehaald via hun eigen regio, in de valuta van die
regio), en dit bestand houdt bij wélke regio/valuta dat was:
`{appid: {name, cc, currency, added}}`. `fetch_new_game_info.py` gebruikt
die `cc` om zulke games bij het pollen óók via hun eigen regio op te halen
(anders zouden ze als 'geen pagina' worden overgeslagen). Vuistregel: elk
record in `games.jsonl` met een niet-USD-prijs hoort hierin te staan — het
script waarschuwt bij de start als dat niet klopt.

### Herstarten

Blacklist, duplicates en us_region_blocked zijn afgeleid van de master en
de huidige Steam-state. Daarom wist `--reset` ze **samen** met
`games.jsonl`: bij een volledige herstart worden ze (vrijwel) hetzelfde
opnieuw opgebouwd — behalve als Steam intussen iets aan zo'n game heeft
aangepast (pagina toegevoegd/verwijderd, naam of regio-beschikbaarheid
gewijzigd).

## Visualisatie (`viz/` — HTML-app, Backgrounds-stijl)

In `viz/` staat een HTML-app met twee bestaande hoofdgrafieken en aanvullende
animatiegrafieken uit de CSV-tabellen in `data/` (geen GIF — de animatie speelt
live af en je exporteert een **MP4**). De twee hoofdgrafieken blijven bovenaan
staan:

Elke animatiegrafiek heeft zijn **eigen** ▶ Play/pause, ⟲ Restart, instelbare
**Duration** (10–120 s, standaard **60 s**) en **⬇ Export MP4**-knop (neemt
één volledige cyclus op via canvas + MediaRecorder — **geen ffmpeg nodig**);
de animatie houdt aan het eind 10 s de eindstand vast voordat de cyclus
opnieuw begint. Grafieken die een **snapshot** zijn (zonder animatie) verbergen
▶ Play/pause, ⟲ Restart en Duration; daar blijven de kleur-/as-instellingen en
⬇ Export MP4 staan.

- **Amount of Steam games over time** — cumulatieve tijdlijn: het aantal games
  (appids uit `games.csv`) dat tot elke releasedatum is uitgekomen. De
  tijdcursor loopt over de hele periode en voegt per release games toe aan de
  lijn; bij de teller staat alleen maand + jaar (geen dag). De y-as schaalt
  dynamisch mee en zoomt bij elke stapwissel vloeiend uit. Export:
  `steam_games_released_timeline.mp4`.
- **Games released per year** — kolomdiagram dat zich jaar na jaar opbouwt: per
  releasejaar het totaal aantal games van dat jaar (de aantallen staan in de
  y-as én als getal boven elke kolom). Het lopende jaar groeit mee met de
  cursor en de y-as zoomt vloeiend mee (`YEAR_Y_STEPS`, fijnere stappen dan de
  tijdlijn) zodat ook de vroege jaren goed zichtbaar zijn; de grote teller
  toont het jaar waar de cursor staat. Het eerste jaar (2003, Steam ging op
  12-09-2003 live) en het lopende jaar zijn onvolledig — dat staat in de
  voettekst. Export: `steam_games_released_per_year.mp4`.
- De **weekday-grafiek** (aantal games per dag-van-week) is op verzoek
  verwijderd; daarmee is `data/date.csv` niet langer nodig voor de app.

Daaronder staan de extra grafieken, per onderwerp gegroepeerd: **Composition**
(genre-aandeel per jaar, genre bar-race, feature-adoptie, free-to-play en een
genre-treemap), **Price** (prijsverdeling, prijs per releasejaar, prijsbanden en
prijs versus reviews), **Reception & publishers** (reviewmix, review-toplijsten
en publishers), **Players & the long tail** (spelerstellingen, snapshots en
beschikbaarheid) en **Season & calendar** (releaseheatmap, maandtotalen en
catalogusmijlpalen). Deze grafieken gebruiken waar nodig `game_genres.csv`,
`game_categories.csv`, `game_publishers.csv` en `games_extra_info.csv` naast
`games.csv`. De **genre bar-race** telt cumulatief: elke balk toont de som van
alle releases in dat genre vanaf 2003 t/m het jaar dat de cursor aanwijst,
en groeit doorlopend mee (de teller loopt vloeiend tussen opeenvolgende
releasedata, zoals de tijdlijn, zonder per jaar te pauzeren). De
**free-to-play-grafiek** toont linksboven het lopende jaar (zonder grote
% -teller) en per balk zowel het betaalde als het gratis percentage als witte
tekst op de segmenten (donkerpaars = Paid, donkergroen = Free-to-play); kleine
gratis-segmenten krijgen hun percentage net boven de balk.
Ook de **prijsverdeling** telt cumulatief over releasedatum (2003 t/m de
cursor). Boven de plot loopt een compacte mini-tijdlijn van 2003 t/m 2026 met
jaartics, een voortgangsbalk en een pijltje dat de cursorpositie aanwijst;
daarboven staat alleen het lopende jaar (geen maand, zodat de kop niet
constant opvalt). De y-as schaalt dynamisch mee met de hoogste cumulatieve
balk.

De grafieken zijn ingericht voor 1080p-videoframes: legenda's staan in
grotere, heldere bold Segoe UI (en wrappen in gebalanceerde rijen als ze niet
naast elkaar passen), de x-/y-aswaarden zijn Segoe UI bold (standaard 26px)
en alle grafieken met jaartallen op de x-as tonen **elk jaar 2003 t/m 2026**
— geen overgeslagen jaren of gaten meer. Die jaartallen gebruiken dezelfde
slot-stijl als de free-to-play-grafiek (als voorbeeld) met een passende
tussenruimte: het lettertype krimpt automatisch mee (standaard 19px bold op
de per-jaar-kolomgrafiek, 20–21px bold op de overige jaargrafieken) zodat er
steeds ±13–15px lucht tussen de jaren zit en de rij niet chaotisch wordt.
Horizontale balken krijgen een labelkolom op maat zodat game- en
categorienamen niet meer afgekapt worden, en de y-as-titels zijn groter
wanneer de **Y label**-toggle aanstaat. Verdere layoutverbeteringen:
`xNiceScale` laat lijn-/scatter-/kolomgrafieken de plothoogte beter
benutten, de speler-snapshots-grafiek heeft datum-ticklijnen op de x-as plus
markers en een legenda met spelnamen, de releaseheatmap vult de breedte met
grotere maand-/jaarlabels, en de genre-treemap toont de top 12 + Other met
een gerepareerde squarify-indeling (geen overlappende tegels meer) en labels
die binnen de tegel passen (met woordafbreking waar nodig). Kleurkiezers van
de average-players-, publisher-timeline- en player-snapshots-grafiek werken
nu ook echt (per serie/naam). Ook de twee hoofdgrafieken bovenaan gebruiken
dezelfde bold aslabels; de tijdlijn toont nu 2003 t/m 2026 als gelijkmatig
verdeelde jaar-labels (de oude 2-jaars x-labels en bijbehorende verticale
x-gridlijnen zijn daarmee vervangen) en de per-jaar-grafiek maakt de
jaartallen iets duidelijker (19px bold, alle jaren zichtbaar).

### Layout per grafiek: Default of Blackbars (9:16, voor YouTube Shorts)

Elke grafiekkaart (de twee hoofdgrafieken én alle extra grafieken) heeft in de
bedieningsrij een **Layout**-keuzelijst: **Default** (bestaand, volle 1600×900)
of **Blackbars (9:16)**. In blackbars wordt de 1600×900-canvas zwart gevuld en
staat de grafiek compact in een gecentreerde 9:16-kolom van 506×900 px
(x = 547–1053) met zwarte zijbalken links en rechts — klaar om het middenstuk
als YouTube Short te gebruiken. De default-layout blijft pixel-identiek (alle
tekenpaden zijn ongewijzigd; blackbars heeft eigen compacte marges, kleinere
as-/titelletters, legendarijen op 16px en aangepaste balk-/lijstlayouts).

In blackbars:

- tonen alle jaargrafieken op de x-as **2003, 2010, 2015, 2020 en 2026**
  i.p.v. gelijke intervallen van 5 jaar;
- tonen de geanimeerde totaalteller als één regel (`Total games: <aantal>`)
  in dezelfde kleur en stijl, met het getal één stap kleiner;
- zijn de jaarlabels van de mini-tijdlijn en de eindjaren een maat groter; de
  eindjaren zijn vervangen door witte, semibold labels **Start**, **Year** en
  **End**; **Year** staat gecentreerd onder de voortgangsbalk;
- is de ruimte tussen **Start/End** en het plotgebied in compacte jaargrafieken
  vergroot; de kleine verticale maatstreepjes onder de prijstijdlijn zijn weg;
- is de titel van de per-jaar-grafiek twee pixels groter;
- tekenen de geanimeerde jaargrafieken (per-jaar, feature-adoption,
  prijs-trend, prijsbanden, genre-aandeel, reviewmix, publishers) boven de
  plot een **mini-jaarbalk** (voortgangslijn + pijl + lopend jaar + **Start**/
  **End**, zoals de mini-tijdlijn van de prijsverdeling) zodat het
  jaarverloop door de animatie zichtbaar blijft; de per-jaar-grafiek toont
  daarnaast alleen het getal van de lopende kolom, de free-to-play-grafiek
  toont het lopende jaar + de percentages van dat jaar, genre-race het jaar
  linksboven en de prijsverdeling houdt zijn eigen mini-tijdlijn;
- worden horizontale-balkgrafieken (toplijsten, maandtotalen, mijlpalen,
  long-tail) een compacte opzet: label + waarde boven de balk, balk over de
  volle kolombreedte;
- krijgt de heatmap compacte maand-/jaarlabels en een kleiner raster, en de
  treemap een eigen compacte box (per layout berekend).

De blackbars-keuze is per grafiek en onafhankelijk; de MP4-export krijgt in
blackbars de bestandsnaam met suffix `_blackbars` (bv.
`steam_games_released_timeline_blackbars.mp4`). Default blijft ongewijzigd
(`steam_...mp4`). De layout is niet persistent (na herladen weer Default).

De pagina gebruikt de volle vensterbreedte: `header` en `main` hebben geen
1500px-max-width meer, dus de kaarten en canvassen schalen mee in plaats van
met lege zijbalken gecentreerd te staan. Daardoor zijn de grafieken op brede
schermen groter en krijgen de jaartallen op de x-as meer ruimte. De
canvas-resolutie (en daarmee de MP4-export) blijft ongewijzigd 1600×900
(16:9); alleen de weergave op de pagina groeit mee.

Donker thema; de **hele interface is Engels**. Kleuren zijn **per grafiek**
instelbaar: boven de tijdlijn **Line** (lijn/oppervlak + teller) en
**Accent** (stip); boven de per-jaar-grafiek een eigen **Color** (alle
kolommen). Elke grafiek heeft daarnaast zijn eigen rij met
**Axis** (grootte 10–44), **Bold** en **Color** voor de x-/y-aswaarden,
plus een **Y label** toggle (verbergt bv. het label "Amount"). De twee
hoofdgrafieken delen hun as-instellingen met elkaar (default 26px, bold,
gelijk aan de extra grafieken); de extra grafieken delen een eigen
`extraAxis` (default 26px, bold). Alle instellingen worden tijdens een
MP4-opname op slot gezet.

Draaien (fetch op de CSV werkt niet vanaf `file://`, dus via een lokale
server):

```bash
python -m http.server 8090
# open http://localhost:8090/viz/index.html
```

De pagina leest de CSV-tabellen bij elke keer laden. Ze zitten niet in git,
dus draai eerst `python jsonl_to_table.py` (op de jsonl-bestanden van de
laatste run) en ververs de pagina. Houd het tabblad zichtbaar tijdens een
MP4-opname.

## 📺 Video's maken van de data (YouTube)

Doel: video's (bv. de MP4-exports uit `viz/`) over de Steam-catalogus, zoals
**aantal games per jaar** of **games over tijd**. De twee hoofdgrafieken in `viz/`
lezen alleen `release_date_fmt` uit `games.csv` — tellingen per releasejaar en
-datum, dus **geaggregeerde, feitelijke cijfers**. De repo slaat geen
store-beschrijvingen, screenshots/artwork of reviewteksten op (zie "Velden per
game" en "Drie officiële Steam-bronnen").

### Wat de Steam-voorwaarden zeggen (gecheckt 2026-12-20)

> ⚖️ Geen juridisch advies. Valve zegt zelf dat je de voorwaarden moet blijven
> volgen en dat ze kunnen wijzigen — lees de actuele tekst vóór je publiceert.

- **Steam Web API Terms of Use** — <https://steamcommunity.com/dev/apiterms>
  (laatst bijgewerkt volgens de pagina: juli 2010). Wat voor video's telt:
  - **Licentie (art. 2):** je mag de Steam Data verspreiden naar eindgebruikers
    **voor hun persoonlijk gebruik** via je eigen "Application". Er staat geen
    expliciet verbod op commercieel gebruik in, maar wel de beperkingen
    hieronder; de voorwaarden verwijzen ook naar de Steam Subscriber Agreement
    (gebruik de data niet in strijd daarmee).
  - **Geen schijn van goedkeuring (art. 2, 5):** presenteer de data niet alsof
    je applicatie/video door Valve of Steam **goedgekeurd, gesponsord of
    gelieerd** is. Je mag wél zeggen dat je de Steam Web API hebt gebruikt.
  - **"As is" (art. 2, 7, 8):** bied de data aan zonder garanties op
    juistheid/volledigheid (disclaimers vergelijkbaar met art. 7/8).
  - **Eigendom & merken (art. 9):** de API, Steam Data, Valve/Steam-namen en
    -logo's zijn eigendom van Valve; Valve, Steam en de logo's zijn
    geregistreerde handelsmerken. Op webpagina's mag je Valve-naam/logo's en
    links gebruiken volgens de documentatie (art. 3).
  - **Key geheim (art. 2):** de API key hoort niet in de repo (staat in
    GitHub Actions-secrets; lokaal buiten de repo — zie "Eerste doorgang").
  - **Limieten:** max. 100.000 calls/dag op de keyed Web API (art. 2), geen
    ongevraagde marketing (art. 2), en niets doen dat Steam of de games belast.
    De praktische limieten staan onder "⚠️ Belangrijk".
  - **Geen eindgebruikersdata:** de datasets bevatten geen gegevens over
    individuele Steam-gebruikers (geen SteamID's; reviews alleen als
    totaaltellingen, `num_per_page=0`) — de privacy-policy-verplichting in
    art. 2 (nonpublic end user data) speelt hier dus niet.
  - Valve mag de API en je toegang altijd aanpassen of stopzetten en de
    voorwaarden wijzigen (art. 4, 10, 11).
- **Storefront API en Review API** (keyless, `/api/appdetails` en
  `/appreviews/...`) staan niet in die Web API-voorwaarden en hebben geen key
  of officieel daglimiet. Behandel ze wel als Steam-data: dezelfde
  presentatieregels (geen schijn van goedkeuring, "as is") en dezelfde
  terughoudendheid qua requests (throttle/429 — zie "⚠️ Belangrijk").
- **Steam Subscriber Agreement** —
  <https://store.steampowered.com/subscriber_agreement/>: de licentie op
  **game-content** (spellen, client, in-game items, muziek) is persoonlijk en
  non-commercieel, tenzij elders toegestaan.
- **Valve Video Policy** — <https://store.steampowered.com/video_policy>:
  video's met Valve-content mogen op YouTube, maar niet-commercieel (je mag er
  niet voor laten betalen en ze niet verkopen of licenseren); **monetization
  via het YouTube Partner Program (en vergelijkbare programma's) is expliciet
  toegestaan**. Assets uit games (voice, muziek, items) niet los verspreiden;
  andermans content (bv. muziek) vraagt toestemming van de rechthebbende. De
  grafieken hier bevatten geen Valve-content, alleen tellingen.

### Checklist voor een video

- [ ] Exporteer uit `viz/` (of maak een eigen grafiek) op `games.csv`; haal
      geen beschrijvingen, screenshots of game-artwork uit de data (die staan
      er niet in).
- [ ] Zet bron + disclaimer in de beschrijving (en eventueel in beeld), bv.:
      *"Data: Steam store data via Steam's public APIs (as is, without
      warranty). This video is not affiliated with, endorsed by, or sponsored
      by Valve Corporation or Steam."*
- [ ] Gebruik geen Valve/Steam-logo's of -merken op een manier die goedkeuring
      suggereert; noem "Steam" alleen feitelijk (bv. "Steam games released per
      year").
- [ ] Bij monetization: alleen via het YouTube Partner Program / vergelijkbaar
      (Valve Video Policy); de video niet verkopen of achter een betaalmuur
      zetten.
- [ ] Draai vóór de opname `python jsonl_to_table.py` (zie "Visualisatie") en
      noem de peildatum ("up to <datum>" — de viz doet dat al; toekomstige
      placeholder-datums tellen niet mee).
- [ ] Lees de voorwaarden opnieuw als je iets toevoegt (andere velden,
      spelersaantallen, review-samenvattingen, beelden/gameplay).

## ⚠️ Belangrijk

- Het **100.000 requests/dag-limiet** uit de Terms of Use geldt voor de
  keyed Web API. De Storefront API (per-game data) heeft geen key en geen
  officieel daglimiet, maar throttlet per IP (HTTP 429 → het script pauzeert
  en probeert opnieuw; blijft een request mislukken, dan stopt de run en
  blijven die appids 'nieuw'). Er gaat 1 request per appid, dus grote
  aantallen lopen over meerdere runs (Steam throttlet na ruwweg ~250
  requests per paar minuten).
- App-lijst: primair `IStoreService/GetAppList/v1`. Zonder/ongeldige key
  geeft hij HTTP 403; is hij uit (404), dan valt het script terug op
  `ISteamApps/GetAppList/v2`.
- De officiële app-lijst geeft zelf **geen** releasedatums/types — die komen
  per game uit de Storefront API (zie "Velden per game").
