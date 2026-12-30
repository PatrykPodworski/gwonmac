# kamadan.gwtoolbox.com as a price source for the Assistant

Research for [issue #28](https://github.com/PatrykPodworski/gwonmac/issues/28), done on 2026-12-30.
gwonmac code is read at `725503c9`. Live facts come from 38 HTTP requests on that day, 7 of them refused by the rate limit.

## Answer

- **Materials, runes, insignias and dyes: yes.** The site gives current NPC trader quotes for 230 items, and gwonmac already reads all of them.
- **Weapons, mods and armour: only as free text.** The site has no structured price for them. A price must be inferred from trade adverts.
- In a small sample, 42% of weapon adverts stated a price for the searched weapon. For sell adverts it was 52%. For buy adverts it was 8% (2 of 26).
- **History is about ten months deep**, not years. The oldest data found is from February 2026.
- **The limit is 5 requests per 30 seconds** on search and price history. gwonmac has no limiter for this site, and its currency estimate can exceed the limit.
- **No terms were found.** Permission from the operator is still an open release condition in this repository.

## Sources and their weight

| Source | Weight |
| --- | --- |
| Live site: page, script bundle, JSON routes | Primary, current |
| [GWToolbox++ source](https://github.com/gwdevhub/GWToolboxpp/tree/860d11c611a9c5ff19a2c29b35d251bef682aaf5) | Primary for how the operator's own client uses the site |
| [bkeyes93/kamadan-trade-chat](https://github.com/bkeyes93/kamadan-trade-chat/tree/edfe0a80faa59f6fceec1c2a53729e05e514d7ce) | Server source, last commit in March 2020. Explains the design; does not prove current behaviour |

The current server source was not found. The `gwdevhub` organisation (GWToolbox) has no public repository for it.
The live site has the same routes and message fields as the 2020 code, but it adds `/pricing_history`, a rate limit,
compression and a `favor` value. Its search also returns an object with `results`, where the 2020 code returns a plain array.
Where this note relies on the 2020 code, it says so.

## 1. What the site offers

| Need | Route | What was observed |
| --- | --- | --- |
| Live feed | `wss://kamadan.gwtoolbox.com` | Pushes each new message. Used by gwonmac and GWToolbox++. Not opened in this research |
| Latest adverts | `GET /m` | 100 messages, which covered about 4 minutes |
| Search | `GET /s/{term}/{from}/{to}` | 25 messages per page, newest first. The site pages by passing the oldest timestamp as `to` |
| Search by player | term `user:{name}` | Used by the site's own script. Not called live |
| Current trader quotes | `GET /trader_quotes` | 230 items with a buy price and 229 with a sell price, 29 kB |
| Trader price history | `GET /pricing_history/{modelId}/{from}/{to}` | Points for one item, in a time range in milliseconds |

**Message fields.** `t` is the time in milliseconds, `s` the sender, `m` the text, and `r` the older message that this one replaces.
The longest message in the samples has 120 characters, which matches the column size in the 2020 code. Some messages are cut off in the middle of a word.

**Search is plain text.** In the 2020 code every word must occur somewhere in the message (`LIKE '%word%'`).
There is no item identifier, category or price field. A search for `q9 shield` also returns adverts where `q9` belongs to a different item.

**Trader quotes.** In the `buy` list the price is what the player pays the trader. In `sell` it is what the trader pays the player.
Glob of Ectoplasm was 22,000 gold to buy and 17,000 to sell. The 230 identifiers match gwonmac's catalogue exactly:
183 runes and insignias, 25 rare materials, 11 common materials and 11 dyes. Common materials are quoted per 10.
Half of the quotes were less than 35 minutes old. One buy quote was 44 days old, so the age of each quote matters.

**History depth.**

- Chat: paging back through one search ended on 2026-02-23. The last page had 20 of 25 rows, so nothing older matched.
  A search for a common weapon name with an end date at the start of 2016, 2018, 2021, 2024, 2025 and 2026 returned nothing.
- Trader prices: the oldest ectoplasm point found is from 2026-02-19. January 2017, 2021, 2023, 2025 and 2026 returned nothing.
- The 2020 code searched back to 2015. Why the older data is absent is not known. It can be a reset in February 2026 or a rolling window.

**Coverage.** The operator describes the site as the [Kamadan AE1 trade chat archive](https://github.com/gwdevhub/GWToolboxpp/blob/860d11c611a9c5ff19a2c29b35d251bef682aaf5/site/site.config.json#L10),
which is America English district 1. A user reported that district 2 is missing
([issue 2706](https://github.com/gwdevhub/GWToolboxpp/issues/2706)). The issue is closed without a public reply.

## 2. Terms and limits

**Terms: none found.** Places checked: the site's page and script, `/robots.txt` (it returns the normal page, not a robots file),
the 2020 repository (no licence file and no usage terms), and the GWToolbox++ site documents.
The page states only that it is not affiliated with ArenaNet. The
[donation page](https://github.com/gwdevhub/GWToolboxpp/blob/860d11c611a9c5ff19a2c29b35d251bef682aaf5/site/src/content/docs/donate.md)
says that volunteers build and run the site in their spare time.

gwonmac already records this gap. [docs/trade-discovery.md](https://github.com/PatrykPodworski/gwonmac/blob/main/docs/trade-discovery.md#privacy-safety-and-external-dependency)
requires the operator's permission before release, and `THIRD-PARTY-NOTICES.md` says that release is conditional on it.
No record of a permission was found in the repository. A private Assistant can use the source today. A public release needs an answer from the operator.

**Rate limit: 5 requests per 30 seconds.** The server returns status 429 with this text:

> Too many requests to /s/… Limit: 5 per 30 seconds.

- This was found by accident: a sample with 2-second gaps exceeded the limit, and seven requests were refused. Later requests stayed below it.
- `/s` and `/pricing_history` seem to share one allowance. The first price history request was refused when only searches had used the allowance.
- `/trader_quotes` and `/m` did not seem to use that allowance.
- The refusal has no `Retry-After` or rate-limit header.
- Whether searches on the WebSocket count is not known. This was not tested.

**What gwonmac's ceiling allows: nothing specific to this site.** The shared request ceiling in `AGENTS.md` is for ArenaNet services.
`TradeChatService` has caches and shares requests that are already running, but it does not count requests per time window.

This matters today. `getMarketRates()` sends up to 10 searches one after the other without a pause
(`src/main/core/trade-chat-service.ts:112-150`). A test confirms the count of 10.
When a search is refused, the method keeps the partial result and caches it for 5 minutes.
From this code and the observed limit, the last search terms (`zaishen key`, `ectos`) can be skipped without any message to the player.
This was read from the code and not reproduced live.

**GWToolbox++ as a reference for polite use.** It fetches quotes at most once every 5 minutes
([PriceCheckerModule.cpp](https://github.com/gwdevhub/GWToolboxpp/blob/860d11c611a9c5ff19a2c29b35d251bef682aaf5/GWToolboxdll/Modules/PriceCheckerModule.cpp#L42)).

**Privacy.** In the 2020 code the server saves each search term with a count. Assume that it still does.
The Assistant must send item words only, and never a player's question or a character name.

## 3. What Trade already reads and stores

| Data | Method in `TradeChatService` | Kept |
| --- | --- | --- |
| Live messages | `subscribe` | Memory, 100 per source, only while a window is subscribed |
| Search results | `search` | Not cached. At most 200 are accepted per search |
| Trader quotes | `getTraderQuotes` | Memory, 60 seconds |
| Trader price history | `getTraderPriceHistory` | Memory, 60 seconds, 24 entries, at most 366 days per request |
| Currency rates (ectoplasm, armbrace, Zaishen key) | `getMarketRates` | Memory, 5 minutes |
| Saved offers and followed players | `TradeSavedStore` | Disk, `trade-saved.json`, at most 100 of each |

No feed, advert or price history is saved to disk.

**The Assistant as a second consumer:**

- `getTraderQuotes`, `getTraderPriceHistory` and `getMarketRates` can be called as they are. They have no window or subscription argument.
  Hub is already a second consumer of the quotes.
- `search` cannot. It needs a subscribed window and an open WebSocket. It also adds a `user:` search for each query.
- The service already has a private HTTP path for `/s`, used only by the currency estimate.
  The smallest change is one public method on `TradeChatService` that searches adverts through that path.
- That method needs a limiter shared by all `/s` and `/pricing_history` calls, and a short result cache. Player actions must go before Assistant work.
- With 5 requests per 30 seconds, pricing a full set of gear takes time. Eight items with one page each need more than 30 seconds.
- The Trade switch gates these calls in the IPC layer, not in the service. If the Assistant runs in the main process, it must check the switch itself.
- Adverts contain player names. The map keeps other players' names on the Mac, so the sender must be removed before text goes to a model.
  An advert can also contain a name in its text.

## 4. How well adverts price gear

### Method

One page (25 adverts) for each of seven searches. Each advert was read by hand.
It counts as priced only when the price clearly belongs to the searched item. "Offer", "pm" and gold value ("300gv") do not count.
The sample is small, from one day in a holiday event, and it contains repeated adverts from the same players. Use the numbers as an indication only.

| Search | Priced | Sell adverts priced | Buy adverts priced | Advertisers with a price | Period of 25 adverts |
| --- | --- | --- | --- | --- | --- |
| `eternal blade` | 14 of 25 | 14 of 24 | 0 of 1 | 8 of 12 | 2 days |
| `frog scepter` | 9 of 25 | 9 of 18 | 0 of 7 | 4 of 11 | 9 days |
| `voltaic spear` | 20 of 25 | 19 of 22 | 1 of 3 | 9 of 12 | 1 day |
| `q9 shield` | 7 of 25 | 6 of 16 | 1 of 9 | 5 of 18 | 9 hours |
| `q8` (mostly old-school weapons) | 3 of 25 | 3 of 19 | 0 of 6 | 2 of 13 | 20 hours |
| **All weapons** | **53 of 125 (42%)** | **51 of 99 (52%)** | **2 of 26 (8%)** | | |
| `fortitude` (mod) | 15 of 25 | 12 of 16 | 3 of 9 | 5 of 11 | 18 hours |
| `insightful` (mod) | 11 of 25 | 10 of 20 | 1 of 5 | 7 of 17 | 4 days |
| **All mods** | **26 of 50 (52%)** | **22 of 36 (61%)** | **4 of 14 (29%)** | | |

In the 100 latest adverts of any kind, a simple text pattern found a price in 73. Without repeats it was 42 of 57.
Those are mostly consumables, tomes and event items, so this number is too optimistic for gear.

### What this means

- **Named, inscribable weapons can be priced as a range.** Voltaic Spear and Eternal Blade have several priced sellers within two days.
- **The requirement changes the price a lot.** Voltaic Spear was 4–5 armbraces at q13 and 24 at q9.
  Eternal Blade was 5–11 armbraces at q11 and 25–45 at q9. A price without the requirement is not usable.
- **Asking prices differ by about a factor of two for the same item**, as in both ranges above. gwonmac's currency rule (5 advertisers within 20%) would reject most gear.
- **Common mods have a usable price**, about 1–3 ectoplasm. The names vary: "staff wrap", "wrapping", "wrap of fort".

### Gaps

- **Rare skins and old-school items.** Sellers ask for offers. Only 3 of 25 `q8` adverts had a price. The value depends on requirement, damage or armour, and two mods.
- **Item mods.** Adverts use short forms such as `-2we`, `+45^ench`, `20/20`, `15^50`. The attribute decides the price of a Frog Scepter, and it is often missing.
- **Armour.** Adverts do not price armour pieces. All 25 results for `obsidian armor` were about runs, materials, remnants or other items.
  Player armour is crafted, so its cost must come from the recipe (from the wiki) and the material quotes. Runes and insignias have trader quotes.
- **Old adverts.** Rare items have few adverts, and there is nothing before February 2026. A repeated advert gets a new time, so a recent time does not prove a recent price.
- **Several items in one advert.** "ANY 1e/ea" gives one price for a list, and `q11 Eternal Blade | Icy Dragon Sword x2 10e/ea` prices only the second item.
- **Asking price, not sale price.** The site has no record of completed trades.
- **Mixed currency.** Gear is priced in ectoplasm and armbraces. Gold values need the ectoplasm quote, and armbraces need a player rate.

## Recommendation

1. Use trader quotes as facts for materials, runes, insignias and dyes. Show the age of the quote.
2. Price armour from its recipe and the trader quotes.
3. For weapons and mods, show a range of asking prices with the number of advertisers, the requirement and the age of the adverts. Say "not enough priced adverts" when there are few.
4. Extend `TradeChatService` with one advert search method and one shared limiter. Do not add a second client.
5. Ask the operator for permission and for the intended limits before a public release.

## Not confirmed

- Why history starts in February 2026, and whether old data is removed over time. Checked: live date ranges, 2020 source.
- Any terms of use or permission. Checked: site page, script, `/robots.txt`, 2020 repository, GWToolbox++ site documents, this repository.
- Whether the limit is per address, and whether WebSocket searches count. Not tested, to avoid load.
- Whether the live server still saves search terms and still merges repeated adverts within 14 days. Only the 2020 source shows this.
- Whether district 2 messages are included. Checked: the operator's description and issues 2445 and 2706, which have no public reply.
- The skipped search terms in `getMarketRates()`. Derived from code and the observed limit, not reproduced.
- The share of priced adverts outside this one-day sample.
