# Guild Wars Wiki corpus: dump, refresh and licence

> **Status: research for [PatrykPodworski/gwonmac#26](https://github.com/PatrykPodworski/gwonmac/issues/26). Checked on 2026-12-30.**
> The dump itself was not downloaded. Its metadata, file list and side files
> were read. About 20 wiki pages were requested. This is not legal advice.

## Answer

1. The newest dump found is from December 2023. The upload tool checks that the
   file is closed correctly, but no check proves that every page is in it.
2. The dump is older than Guild Wars Reforged (from 2025-12-03). It cannot be the
   only source for current game facts.
3. `robots.txt` blocks every machine-readable change feed and the raw wikitext.
   A refresh can only use rendered article pages under `/wiki/`.
4. No crawl rate is published. One request at a time, one every 5 seconds, is a
   recommendation of this note. A full pass over the articles takes about 31 hours.
5. A private copy is allowed for the player-written text. A public release needs
   the GFDL text, attribution and the same licence on the shipped text.
6. ArenaNet text inside the articles is not GFDL. ArenaNet's User Agreement also
   says that its content may not be put into generative AI tools. **This affects
   the whole Assistant, not only a public release.**
7. The wikitext has regular templates and section names. NPC drops are a plain
   bullet list without drop rates.

## 1. Dumps

### What exists

An archive.org search for `originalurl` and identifiers of `wiki.guildwars.com`
returned three items for this wiki ([search API][ia-search]):

| Item | Text file | Size |
| --- | --- | --- |
| [`wiki-wiki.guildwars.com-20231218`][ia-2023] | `wiki.guildwars.com-20231218-history.xml.zst` | 367,222,398 bytes |
| [`wiki-wikiguildwarscom`][ia-2020] | `wikiguildwarscom-20200209-wikidump.7z`, `wikiguildwarscom-20200302-history.xml.7z` and `wikiguildwarscom-20200302-wikidump.7z` | 1,703,044,320, 3,302,006 and 7,025,436,345 bytes |
| [`wiki.guildwars.com`][ia-2011] | `wikiguildwarscom-20110712-history.7z` | 171,737,487 bytes |

No newer dump was found on archive.org. The Kiwix catalogue returned no entry
for "guild wars" ([query][kiwix]). One web search found no dump from 2025 or 2026.
A dump that is not listed in these places could still exist.

### Is the 2023 dump complete?

**Probably, but not proved.**

- The wiki reported these numbers when the dump finished, at 2023-12-20 07:44 UTC:
  221,168 pages, 21,977 articles, 2,686,779 edits and 68,365 images
  ([`siteinfo.json`][ia-siteinfo]). These are the wiki's numbers. They are not a
  count of the pages in the dump.
- The dump was configured for all namespaces and full history (`"namespaces":
  ["all"]`, `"curonly": false`) ([`config.json`][ia-config]).
- `errors.log` lists 30 images that were skipped because of a hash mismatch. It
  lists no text error ([`errors.log`][ia-errors]).
- The upload tool, wikiteam3 v4.1.5, refuses a file that does not end with
  `</mediawiki>`, and tests the compressed file
  ([`uploader.py`][wt-uploader]). A download that
  stopped early should fail this check.
- The tool's own XML integrity check does nothing. It is a `TODO` that returns
  at once ([`xml_integrity.py`][wt-integrity]).

To prove completeness, download the file, count the distinct page IDs and compare
the count with 221,168.

**Parser warning.** The tool reads the `allrevisions` API from the oldest revision
to the newest, and writes one `<page>` block for each page in each batch of 50
([`xml_revisions.py`][wt-revisions]). Therefore one page can appear in many
`<page>` blocks. Group blocks by page ID and keep the newest revision. Do not count
`<page>` tags. This comes from the source code; the file was not opened.

### Difference from the live wiki

- The live Main Page reports 22,454 articles ([Main Page][gww-main]). That is 477
  more than in the dump, or 2.2%. This is a net number.
- At most about 63,300 revisions were made after the dump. Revision 2,682,619 is
  from 2023-01-18 (the Main Page saved [with the dump][ia-index]). Revision
  2,745,906 is from 2026-12-30 ([Rotscale][gww-rotscale]). The real number is
  lower, because the range starts 11 months before the dump.
- Guild Wars Reforged is a series of updates that started on 2025-12-03
  ([Main Page][gww-main]). The dump has none of it.
- [Game updates][gww-updates] also announces a new release, Guild Wars Afterlife. The
  wiki will probably change faster after that release.
- The live total of all pages is not confirmed. It is on `Special:Statistics`,
  which `robots.txt` disallows.

## 2. Refresh

### What robots.txt allows

[`robots.txt`][gww-robots] was last modified on 2026-12-29. It has one group for all
user agents.

| Path | Status | Effect |
| --- | --- | --- |
| `/api.php`, `/index.php`, `/load.php` | Disallowed | No API and no `Special:Export` through them |
| `/wiki/Special:` and three translations | Disallowed | No recent changes, no page list, no statistics |
| `?action=`, `?oldid=`, `?diff=`, `?curid=` | Disallowed | No `?action=raw`, so no wikitext |
| Other `/wiki/` pages | Allowed | Rendered HTML only |

- There is no `Crawl-delay` and no `Sitemap` line. `/sitemap.xml` returns 403.
- Category pages are allowed, but only the first 200 members can be read. The link
  to the next page is an `/index.php` URL
  ([Category:Elite skills][gww-cat], 200 of 371 shown).
- [RFC 9309][rfc9309] says that a crawler should not use a cached `robots.txt` for
  more than 24 hours. It also says that these rules are not access authorization.

### How to find changed pages

- Each page contains `wgCurRevisionId` and a "last edited on" date. The first
  states exactly whether the text changed. Dump revisions have the same IDs.
- Pages send `Last-Modified`, and a request with `If-Modified-Since` returned
  `304` (one test, on the Main Page). A `304` costs little.
- `Last-Modified` is not the edit date. [Energy Surge][gww-energy] was last edited
  on 2026-11-18, but its `Last-Modified` was 2026-12-30. A `200` therefore does not
  prove an edit. Compare the revision ID.
- [Game updates][gww-updates] links one page for each recent game update. Update
  text links to some of the affected articles, but not reliably to all. This is an
  allowed signal for important changes.
- There is no allowed list of all changes. A complete refresh must request every
  known page.
- Take known titles from the dump. Find new pages through links in fetched pages.
  An unlinked new page stays unknown.

### Request rate

The wiki publishes no rate for readers. Its [bot policy][gww-bots] covers editing
bots only. MediaWiki's [API etiquette][mw-etiquette] sets no hard limit for reads
and asks for requests in series, not in parallel. That page is about the API, so
it is only a guide here.

Recommendation, not a site rule:

- Send one request at a time and at most one every 5 seconds. Stop on 429 or 5xx
  and wait longer before the next request.
- 22,454 articles at that rate take about 31 hours. Spread the first pass over
  several days. Repeat it at most monthly, with `If-Modified-Since`.
- After a game update, request only the pages that the update page links to.
- Before the first full pass, ask the wiki administrators for a current dump. The
  [policy page][gww-policy] names a "requests for technical administration" page.
  A new dump removes most of the crawl.

### Which copy to use

**Recommendation:** use rendered live pages as the text of the index, and use the
dump for its list of titles. Reasons:

- The dump lacks three years of edits and all of Reforged.
- Refreshed pages arrive as HTML. An index from the dump would need two parsers,
  one for wikitext and one for HTML.
- HTML has templates already expanded. Skill progression tables and included
  collector tables are templates in the wikitext.

Alternative: load the dump first, then replace each page when it is crawled. This
gives a full index on the first day, but needs both parsers and a visible age on
each old page.

## 3. Licence

### Who owns which text

The [Copyrights page][gww-copyrights] defines three groups:

| Text | Licence |
| --- | --- |
| Original Content, written by contributors | GFDL. One paragraph says 1.2 or later, another says 1.3 or later. |
| ArenaNet Content, including content obtained from the game | Not GFDL. All rights stay with ArenaNet or NCSOFT. |
| The Feedback namespace | Not GFDL. Owned by ArenaNet. |

The two kinds of text are mixed in one article. The formatting guides tell editors
to copy skill descriptions, quest objectives and mission objectives from the game,
and to transcribe dialogue ([Skills][fmt-skills], [Quests][fmt-quests],
[Missions][fmt-missions]). The dated game update pages are in the Feedback namespace.

### Private local copy

- **Player-written text: allowed.** GFDL section 2 permits copying in any medium.
  Its notice duties apply to copies that are made and distributed
  ([GFDL 1.3][gfdl]).
- Section 2 also forbids technical measures that obstruct reading or further
  copying "of the copies you make or distribute". Do not encrypt or lock the index.
- **ArenaNet text: allowed for private, personal, non-commercial use, with
  attribution** ([User Agreement][anet-ua] 2.2.3 i).
- **ArenaNet text in a language model: forbidden by the wording.** Section 2.2.3 ii
  says: "You may not input Our Content into generative AI tools like Midjourney,
  Dall-E, ChatGPT, AudioCraft, etc. or Use our content to train artificial
  intelligence models." "Our Content" means "art, in-Game content, and similar
  materials owned or licensed by ArenaNet".

The last point covers skill descriptions, objectives and dialogue from the wiki. It
may also cover live game data that is sent to a model. The clause makes no exception
for private use, and does not separate a cloud model from a local one. How ArenaNet
applies it to a private assistant is not confirmed. The project owner must decide.

### Public release

If the release ships wiki text, it needs:

1. The full, unaltered GFDL text and a notice that the wiki text is under it
   (sections 2 and 4 H).
2. The copyright notices, and attribution. For a modified version, section 4 B asks
   for at least five principal authors, or all if there are fewer. Section 4 J asks
   for the network location of the original. Store the page title, URL and revision
   ID for each page. The dump has author names. A rendered article page has none,
   and the history page is disallowed by `robots.txt`.
3. A statement of the changes (sections 4 E and 4 I).
4. GFDL for the shipped wiki text, with no added conditions (sections 2 and 4).
   Section 7 lets separate works, such as the app code, keep their own licence in
   an aggregate. Whether an index or embeddings are a "Modified Version" is not
   confirmed.
5. No relicensing to CC BY-SA. The period in section 11 ended on 2009-08-01.

The ArenaNet text needs separate permission or the
[Content Use Policy][anet-content] (updated 2025-10-28):

- The policy is for individual fan creators, not companies, and for non-commercial
  projects.
- The project must have some originality. It may not distribute ArenaNet content as
  standalone assets.
- The policy forbids translations of the content, and "cheats, bots, mods, hacks,
  add-ons".
- It requires the ArenaNet copyright notice and a clear unofficial status.
- ArenaNet can withdraw permission at any time.

A release that ships no wiki text and lets each user build the index avoids
distribution of the text. It does not remove the generative AI clause. It also
multiplies the crawl load on the wiki.

## 4. Structure of the wikitext

Source: the wiki's own templates and formatting guides, as they are in December 2026.
They are guidelines, so single articles can differ. Wikitext in the dump was not
inspected, and its parameter names can be older.

| Type | Template | Useful parameters | Useful sections |
| --- | --- | --- | --- |
| Skill | [`Skill infobox`][t-skill] | `id`, `name`, `campaign`, `profession`, `attribute`, `type`, `elite`, `energy`, `activation`, `recharge`, `adrenaline`, `sacrifice`, `upkeep`, `overcast`, `description`, `concise description`, `pve-only`, `has-pvp`, `is-pvp` | Acquisition (skill quests, trainers, capture bosses), Related skills, Notes |
| Item | [`Item infobox`][t-item] | `rarity`, `type`, `value`, `stackable`, `campaign`, `collector`, `questitem`, `commonsalvage`, `raresalvage`, `skill` | Acquisition, Farming, Quests, Collectors, Crafting |
| Weapon | [`Weapon infobox`][fmt-weapons] | `type`, `campaign`, `attribute`, `damagetype`, `commonsalvage`, `raresalvage` | Acquisition, Notes |
| Mission | [`Mission infobox`][fmt-missions] | `campaign`, `region`, `type`, `partysize`, `requiredhero`, `duration`, `preceded by`, `followed by` | Objectives, Rewards (`Mission rewards`), Walkthrough, Bonus, Hard mode, Foes, Bosses |
| Quest | [`Quest infobox`][fmt-quests] | `id`, `given by`, `given at`, `region`, `campaign`, `type`, `repeatable`, `required hero`, `preceded by`, `followed by` | Requirements, Objectives, Reward, Walkthrough, Foes |
| NPC | [`NPC infobox`][t-npc] | `affiliation`, `type`, `profession`, `level`, `boss`, `service`, `campaign` | Locations, Quests, Skills, Armor ratings (`NPC statistics`), Items dropped |

Useful details:

- **IDs.** Skills and quests have an `id` parameter for the game's own number. It
  can join wiki pages to live data. The quest `id` is omitted when unknown. The item
  and NPC infoboxes have no ID, so match those by name.
- **Scaling values.** `{{gr|0|15}}` holds the values at attribute ranks 0 and 15.
  `{{Skill progression}}` has `var1 name`, `var1 at0` and `var1 at15`.
- **Order of the story.** `preceded by` and `followed by` link quests and missions.
- **Hard mode levels** are in parentheses after the normal level: `24 (24)`.

### NPC drops

- An NPC page lists drops under `==Items dropped==` as `* [[Item]]`. There is no
  drop template and no rate ([NPC guide][fmt-npcs]). [Rotscale][gww-rotscale] shows
  this format, with "(unique)" after its unique weapon.
- An item page gives the other direction, under `== Acquisition ==`, as a nested
  list of campaign, region and monster ([Item guide][fmt-items]).
- A boss in a quest or mission has the form
  `*{{w}} 28 (28) [[Boss]] &rarr; [[elite skill]] ([[unique item]])`.
- Counts of observed drops are on the item's talk page or its `/Research` page.
  `{{ongoing drop research}}` marks incomplete lists. Do not present a missing item
  as "does not drop".

### In rendered HTML

A skill box is `<div class="infobox skill-box Mesmer">`. An NPC box is
`<table class="infobox npc-infobox">`. Parameter names are replaced by row labels,
and links stay. One page of each type was checked.

## Not confirmed

| Point | Where this note looked |
| --- | --- |
| Number of pages inside the dump file | Metadata, side files, tool source. Needs the file. |
| Real wikitext and `<page>` order in the dump | Tool source and formatting guides only |
| Live total of all pages, and exact revisions since the dump | Main Page; `Special:Statistics` is disallowed |
| Archived copies of the live statistics | The Wayback Machine index answered 429 or closed the connection. Not retried. |
| A dump outside archive.org and Kiwix | One web search |
| An accepted crawl rate | `robots.txt`, bot policy, policy index |
| ArenaNet's view of a private assistant and the AI clause | User Agreement, Content Use Policy |
| Whether embeddings are a "Modified Version" | GFDL text only |
| Website Terms of Use | The arena.net page data had an empty body |

[ia-search]: https://archive.org/advancedsearch.php?q=originalurl%3A%28%2Awiki.guildwars.com%2A%29&fl%5B%5D=identifier&fl%5B%5D=publicdate&rows=100&output=json
[ia-2023]: https://archive.org/details/wiki-wiki.guildwars.com-20231218
[ia-2020]: https://archive.org/details/wiki-wikiguildwarscom
[ia-2011]: https://archive.org/details/wiki.guildwars.com
[ia-siteinfo]: https://archive.org/download/wiki-wiki.guildwars.com-20231218/wiki.guildwars.com-20231218-dumpMeta/siteinfo.json
[ia-config]: https://archive.org/download/wiki-wiki.guildwars.com-20231218/wiki.guildwars.com-20231218-dumpMeta/config.json
[ia-errors]: https://archive.org/download/wiki-wiki.guildwars.com-20231218/wiki.guildwars.com-20231218-dumpMeta/errors.log
[ia-index]: https://archive.org/download/wiki-wiki.guildwars.com-20231218/wiki.guildwars.com-20231218-dumpMeta/index.html
[kiwix]: https://library.kiwix.org/catalog/v2/entries?q=guild%20wars&count=20
[wt-uploader]: https://github.com/saveweb/wikiteam3/blob/v4.1.5/wikiteam3/uploader/uploader.py
[wt-integrity]: https://github.com/saveweb/wikiteam3/blob/v4.1.5/wikiteam3/dumpgenerator/dump/xmldump/xml_integrity.py
[wt-revisions]: https://github.com/saveweb/wikiteam3/blob/v4.1.5/wikiteam3/dumpgenerator/dump/page/xmlrev/xml_revisions.py
[gww-robots]: https://wiki.guildwars.com/robots.txt
[gww-main]: https://wiki.guildwars.com/wiki/Main_Page
[gww-rotscale]: https://wiki.guildwars.com/wiki/Rotscale
[gww-energy]: https://wiki.guildwars.com/wiki/Energy_Surge
[gww-cat]: https://wiki.guildwars.com/wiki/Category:Elite_skills
[gww-updates]: https://wiki.guildwars.com/wiki/Game_updates
[gww-bots]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Bots
[gww-policy]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Policy
[gww-copyrights]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Copyrights
[fmt-skills]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Formatting/Skills
[fmt-items]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Formatting/Items
[fmt-weapons]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Formatting/Weapons
[fmt-missions]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Formatting/Missions
[fmt-quests]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Formatting/Quests
[fmt-npcs]: https://wiki.guildwars.com/wiki/Guild_Wars_Wiki:Formatting/NPCs
[t-skill]: https://wiki.guildwars.com/wiki/Template:Skill_infobox
[t-item]: https://wiki.guildwars.com/wiki/Template:Item_infobox
[t-npc]: https://wiki.guildwars.com/wiki/Template:NPC_infobox
[mw-etiquette]: https://www.mediawiki.org/wiki/API:Etiquette
[rfc9309]: https://www.rfc-editor.org/rfc/rfc9309.txt
[gfdl]: https://www.gnu.org/licenses/fdl-1.3.txt
[anet-ua]: https://www.arena.net/en/legal/user-agreement
[anet-content]: https://www.arena.net/en/legal/content-terms-of-use
