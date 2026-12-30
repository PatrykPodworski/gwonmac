# PvX corpus: licence and contents of the dump

> Research for issue #27, dated 2026-12-30. Counts come from the PvXwiki
> `pages_current` dump of 2026-06-25. This is a reading of the licence text, not
> legal advice.

## Short answers

- **Licence:** PvX text is CC BY-NC-SA 2.5. A private, non-commercial local copy and
  a local index are allowed. A public release may include PvX text only without
  commercial purpose, under the same licence, with credit.
- **Contents:** 770 build pages, of which 468 are PvE. 303 of the PvE pages are rated
  Great or Good. Another 1,414 pages are in the build archive.
- **Age:** the last edit in the dump is 2026-06-25 17:42 UTC. That is one day after a
  game balance update. 143 of the 468 PvE pages (31%) carry a notice that a recent
  update may have changed the build.
- **Newer dump:** none was found. The public file on Fandom's S3 bucket is still the
  one from 2026-06-25.
- **Structure:** skill bars are regular and easy to parse. Most pages have equipment
  and usage sections in free text. Ready-made template codes are rare.

## 1. Licence

### What the sources say

- `PvXwiki:Copyrights` (in the dump, last edited 2020-05-21) licenses "all textual and
  graphical content" that the wiki "may lawfully license" under
  [CC BY-NC-SA 2.5](https://creativecommons.org/licenses/by-nc-sa/2.5/).
- `Template:Skill`, `Template:ArenaNet image` and `Template:Fansite kit` say that these
  images are used with permission from ArenaNet or NCsoft, are not under the CC licence,
  and that the permission does not include third-party use. The XML dump holds text, not
  image files.
- `PvXwiki:Copyright Violations` says that Guild Wars Wiki text (GFDL) is not compatible
  with the PvX licence and must not be copied into PvX.

The clauses below are from the
[CC BY-NC-SA 2.5 legal code](https://creativecommons.org/licenses/by-nc-sa/2.5/legalcode).

| Clause | Effect |
| --- | --- |
| 3 | Allows copies, derivative works and distribution of both, in all formats. |
| 4(a) | A distributed copy needs the licence or its URI. No added terms. No technical measures that restrict use against the licence. |
| 4(b) | A distributed derivative work must use the same licence, a later version with the same elements, or an equivalent national version. |
| 4(c) | None of the rights may be used primarily for commercial advantage or private monetary compensation. |
| 4(d) | Distribution or public display needs credit: author if supplied, title, URI where practicable, and a note that the work is a derivative. |
| 7 | A breach ends the licence. The licensor cannot withdraw it from someone who complies. |

### What this means for the Assistant

- **Private local copy:** allowed. Clause 3 covers the copy and the converted index.
  The duties in 4(a), 4(b) and 4(d) start with distribution or public display. The
  non-commercial limit in 4(c) always applies.
- **Public release where each user imports the dump:** the release then contains no PvX
  text, so gwonmac does not distribute it. This is the model in issue #4. Show a credit
  and a link to the page anyway.
- **Public release that ships PvX text or an index made from it:** possible only if it is
  non-commercial, the PvX data stays under CC BY-NC-SA, and each page has credit. Keep
  the data separate from the GPL-3.0-only code. A paid release would be a blocker.
- **Credit:** `pages_current` names only the last editor of each page. The other authors
  are in the page history, which `pages_full` should hold. That file was not opened.
- **Index hygiene:** keep the PvX and Guild Wars Wiki texts as separate records, each with
  its own licence and source link. Do not merge them into one text.

## 2. What the dump contains

47,746 pages, one revision each. MediaWiki export format 0.11.

| Namespace | Pages without redirects | Use for the index |
| --- | ---: | --- |
| Build (100) | 770 | Yes, the PvE part |
| Archive (104) | 1,414 | No, or only marked as outdated |
| Guide (102) | 215 (71 top-level) | Selected PvE guides, for example PvE Equipment, PvE Metagame, Gearing on a Budget. Many others are about PvP. |
| User, talk, forum, blog, file, template and others | the rest | No. These hold most of the bytes and many user names. |

### Build pages by type

A page can have more than one type. The types come from the `Real-Vetting` tag.

| Group | Pages |
| --- | ---: |
| PvE types only | 467 |
| PvE and PvP types | 1 |
| PvP types only | 240 |
| Tag without a type | 1 |
| No tag | 61 (50 Costume Brawl, 11 pages of the beginner hero team) |

| PvE type | Pages | Great | Good |
| --- | ---: | ---: | ---: |
| General | 210 | 52 | 72 |
| Hero | 122 | 31 | 33 |
| Farming | 122 | 60 | 26 |
| PvE team | 99 | 33 | 18 |
| Running | 44 | 22 | 9 |
| Speed clear | 30 | 13 | 8 |
| Quest | 27 | 12 | 4 |

171 of the 770 build pages have a title that starts with `Build:Team`.

### Ratings and status

| Rating | All builds | PvE builds | PvE with status `provisional` | PvE with status `meta` |
| --- | ---: | ---: | ---: | ---: |
| Great | 227 | 160 | 63 | 44 |
| Good | 191 | 143 | 66 | 5 |
| Creative | 6 | 6 | 6 | 0 |
| Testing | 244 | 119 | 0 | 3 |
| Trial | 36 | 36 | 5 | 11 |
| Trash or abandoned | 3 | 3 | 2 | 0 |
| No rating | 63 | 1 | 0 | 0 |

`PvXwiki:Real Vetting` (last edited 2026-05-01) defines the values:

- Votes are 0 to 5. Effectiveness counts 80% and universality 20%.
- Great is 4.75 or more. Good is 3.75 to below 4.75. Both need at least 5 votes.
- `provisional` means only 2 to 4 votes. 129 of the 303 Great and Good PvE pages are
  provisional.
- `meta` means in common use. Speed clear builds can get it without votes.
- Testing and Trial builds have no final rating. That does not mean that they are bad.

The page text holds the rating word only, not the votes or the score.

Archived builds have `rating=archived`. Their earlier rating is in `category=`: 671 Great,
630 Good. `reason1=` gives the cause, often a game update. `PvXwiki:Build Archival` says
that a build is archived when nerfs, buffs to other skills, meta shifts or better versions
replace it. About 580 archived pages have a PvE type.

### Age

- The least recently edited PvE page is from 2019. 329 of the 468 PvE pages were last
  edited in 2026, and 206 of them in June 2026.
- The edit date does not prove a content review. Some edit comments describe bulk changes
  to links, videos and templates.
- `{{Build update}}` is the better signal. 143 PvE pages have it, 142 of them for the game
  update of 2026-06-24. The template tells editors to discuss the change, adjust the
  rating and then remove the notice. The dump was made before that work was done on
  these pages.

## 3. Can a current dump be obtained?

- The published file is
  `https://s3.amazonaws.com/wikia_xml_dumps/g/gw/gwpvx_gamepedia_pages_current.xml.7z`
  (31 MB). A header request on 2026-12-30 returned `Last-Modified: 2026-06-25 17:53:59 GMT`.
  The last edit in the local copy is 11 minutes before that time, so it is almost
  certainly the same dump. The two files were not compared.
- `gwpvx_gamepedia_pages_full.xml.7z` (107 MB, same day) is the full-history file.
- Dumps are made on request, not on a schedule, and only wiki administrators can request
  one, according to [Archive Team](https://wiki.archiveteam.org/index.php/Fandom). That is
  a secondary source, and its rule on administrators dates from 2017.
- To get newer data, ask a PvX administrator to request a dump.
- Do not plan on reading live pages. The PvX site answered automated requests with
  HTTP 402 and with a Cloudflare challenge (HTTP 403), also for `robots.txt`.
- The [build pack script](https://github.com/ToraenN/buildpacks) collects template codes
  from live pages. Its last release is from 2020 and GitHub detects no licence for it.
- A cheap refresh check is a header request to the S3 file and a comparison of
  `Last-Modified` or `ETag`.

## 4. Structure that the index can use

Counts are PvE pages out of 468, unless stated.

| Element | Wikitext | Coverage |
| --- | --- | --- |
| Type, rating, status | `{{Real-Vetting\|rating=…\|status=…\|general\|hero}}` | 468, one without a rating |
| Skill bar | `[build prof=P/W Leadership=12+1+3 …][Skill]…[/build]` | 468 pages, about 1,526 bars |
| Open slot | `[Optional]` | 320 |
| Skill at a rank | `[Skill@15]` | 220 |
| Variant | `{{Variantbar\|name=…\|position=…\|prof=…\|template=[build …]…}}` | 141 |
| Team position | `position=` in `Variantbar` | 36 |
| Skill in text | `{{skill pvxicon\|Name\|rank}}`, `{{Skill icon\|Name}}`, `{{Inlinepvx\|Name}}` | not counted for PvE alone; the first is on 535 of all 770 |
| Equipment section | free text and bullets, with `[[gww:…]]` links to the Guild Wars Wiki | 434 |
| Usage section | free text and bullets | 427 |
| Counters section | short free text | 347 |
| Notes section | free text | 231 |
| Variants or options section | bars, or bullets with a skill and a reason | 166 |
| Outdated notice | `{{Build update\|change\|link\|date}}` | 143 |
| Farming loot | `{{Farmcat\|…=yes}}` | 115 of all 770 |
| Skill template code | plain text, starts with `O` | about 21 |
| Equipment template code | `{{Equipment}}` or plain text, starts with `P` | about 2 |

Median section length: equipment 295 characters, usage 557, counters 122, notes 280.

### Parsing facts

- **Template codes must be made, not read.** Skill template codes are on about 21 pages.
  The `[build]` tag (`PvXwiki:PvXcode`) has the professions, attributes and skill names, so
  gwonmac can encode a code from it after it resolves names to skill IDs.
- **Attributes** are a base rank plus bonuses, for example `12+1+3`. The prototype keeps the
  base rank and the bonuses apart. Attribute and skill names can be shortened, for example
  `ill` or `[melandru's s]`. An importer must accept a unique start of a name.
- **Bars are regular.** All 1,477 bars that the prototype converter kept have eight slots.
  16 of them have an attribute that it could not read. 541 have an open slot. This run used
  no skill catalogue, so it did not test skill names. Issue #4 reports 2,025 of 2,227 bars
  resolved over all build pages, PvP included.
- **Page count:** the prototype keeps 466 pages. It drops PvP, Costume Brawl, trash and
  abandoned pages, and bars without a primary profession. The last rule removes nine
  pages whose primary profession is "any", such as `Build:Any/N Augury Rock HM`. The Knowledge index
  should keep them as text.
- **Equipment is not structured.** Insignias, runes and weapons are prose. The `gww:` links
  are the best handle for item names.

### Proposed record for one build page

1. Facts: title, URL, types, rating, status, last edit, outdated notice and its date.
2. Bars: name, professions, attributes, skills, open slots, variant and team position.
3. Text chunks by heading: overview, equipment, usage, counters, notes, variants.
4. Source: "PvXwiki", licence URI, dump date.

Do not store contributor names in the search text. Prefer Great, Good and `meta` pages.
Show `provisional` and outdated notices with the answer.

## 5. Not confirmed

- **Fandom's own terms.** The Fandom licensing page and the database download help page
  returned HTTP 402. Archived copies were not read, because the tool policy of this session
  blocked them. The terms of use were not read. Whether they limit dumps, automated use or
  AI use is unknown. A person should read them in a browser.
- **The live licence notice.** The licence text comes from the dump. The current page footer
  was not checked.
- **Who can request a dump today**, and how fast it is made.
- **Sending PvX excerpts to a cloud model.** The licence does not name this case. Whether it
  is distribution is a legal question.
- **CC BY-NC-SA data next to GPL-3.0-only code in one download.** The GNU licence list timed
  out, so the FSF position was not checked.
- **Whether a page link is enough credit.** Clause 4(d) asks for the author name if supplied.
- **State of the builds after 2026-06-25.** The dump cannot show how PvX rated them after
  the balance update.
- **No bar was tested in the game.**

## Method

A script read the XML once and counted by namespace, tag and template. Section and code
counts use text patterns, so they can be off by a few pages. The prototype converter from
issue #4 ran on the same file, unchanged and with an empty skill catalogue. Live requests
were header requests for the two S3 files, four Fandom requests that were refused, and
single reads of the other pages linked above.
