#!/usr/bin/env python3
"""Offline, idempotent builder for ALL remaining Nano Banana 3 asset references and catalog.json.

Reads ONLY read-only original DOS data (dos_game/, game/public/data/portmaps.bin), existing WebP assets,
and verified live-captured clean reference PNGs archived under nb3_all_refs/_raw_captures/.
Never touches game source code, never writes into game/public/, and uses zero NB3 quota.

Run:
  python3 tools/pixel_prep/build_nb3_all_remaining_refs.py
"""
from __future__ import annotations

import json
import os
import shutil
import sys
from collections import defaultdict

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
DOS_DIR = os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2")
OUT_ROOT = os.path.join(ROOT, "tools", "pixel_prep", "nb3_all_refs")
RAW_ARCHIVE = os.path.join(OUT_ROOT, "_raw_captures")
INV_FINAL = "/tmp/inv_final"  # used ONCE to seed _raw_captures if archive is empty

sys.path.insert(0, os.path.join(ROOT, "tools", "dos_extract"))
from extract_preview import unpack_ls11, decode_port_tiles  # noqa: E402
from koei_tw_codec import decode_koei_tw  # noqa: E402

# ---------------------------------------------------------------------------
# Blacklists (hard-asserted in builder and documented for external NB3 agents)
# ---------------------------------------------------------------------------
BLACKLIST_KEYS = {
    "story_g_60",      # KOEI logo in GRAPH.DAT block 60
    "koei_logo",
    "end_cg_57",       # KOEI logo in ENDGRP.DAT block 57
}
# GRAPH blocks already remastered by C2 (never redraw):
GRAPH_ALREADY_DONE_C2 = {57, 58, 59, 61, 63, 64}

POM_PROMPT_TAIL = (
    " Composition and format: wide 16:9 landscape canvas, rich Renaissance oil painting brushwork with "
    "glazed highlights, chiaroscuro depth and museum-quality detail (NOT pixel art, NOT anime, NOT cel-shaded "
    "line art, NOT photorealistic modern photo). Keep the main focal subject and all human faces within the "
    "vertical middle 72 percent safe band (keep generous breathing room at the very top and bottom edges for "
    "16:9 crop and UI framing). Strictly NO text, NO letters, NO numbers, NO Chinese characters, NO captions, "
    "NO labels, NO watermarks, NO signatures, NO logo, NO black borders, NO picture frames."
)

MAGENTA_BG_RULE = (
    " Background must be a completely uniform, flat, pure #FF00FF (RGB 255, 0, 255) solid magenta canvas only: "
    "NO floor, NO ground, NO water, NO sea, NO waves, NO horizon, NO sky, NO cast shadow on background, "
    "NO gradient, NO glow halo on the background. Avoid pure magenta or hot-pink colors on the object itself. "
    "Strictly NO text, NO letters, NO numbers, NO watermark, NO signature, NO logo, NO border, NO frame."
)


# ---------------------------------------------------------------------------
# G1: 4 missing narrative / hazard CG blocks in GRAPH.DAT (53..56)
# ---------------------------------------------------------------------------
G1_ITEMS = [
    {
        "block": 53, "key": "story_g_53", "mode": "interior",
        "titleZh": "水手举拳欢呼庆功",
        "descEn": "Two burly 16th-century sailors in loose cream linen shirts on a wooden ship deck raising their clenched fists in triumphant celebration, muscular forearms, joyful determined faces, warm golden sunset glow over a distant reddish-brown harbor coastline and blue sea behind them",
    },
    {
        "block": 54, "key": "story_g_54", "mode": "title",
        "titleZh": "金色落日海面上的帆船与水手",
        "descEn": "Dramatic golden-orange sunset over a calm glowing ocean, radiant crepuscular sunbeams fanning across clouds, a small sailing ship silhouette on the distant horizon, and on the right side near the wooden rail of a larger ship two sailors in period shirts gazing out at the sunset with hope",
    },
    {
        "block": 55, "key": "story_g_55", "mode": "title",
        "titleZh": "怒涛冰山海难落水水手",
        "descEn": "Violent storm at sea with towering deep-blue and ice-cyan ocean waves and white spray crashing over a tilting wooden ship hull, terrified sailors in wet linen clothes in the foreground struggling in the churning cold water and pointing toward danger, dark dramatic sky",
    },
    {
        "block": 56, "key": "story_g_56", "mode": "interior",
        "titleZh": "熊熊大火中的船员",
        "descEn": "A wooden ship interior or deck engulfed in roaring orange and crimson flames and thick smoke, desperate sailors silhouetted in the fire holding blades or tools trying to fight the blaze, intense firelight reflections on charred timber beams, dramatic disaster oil painting",
    },
]

# ---------------------------------------------------------------------------
# E1: 18 independent ending narrative blocks in ENDGRP.DAT
# ---------------------------------------------------------------------------
E1_BLOCKS = [
    (0, "title", "海港启航与归航", "A serene wide 16th-century Mediterranean harbor bay at golden daylight, a large three-masted sailing galleon moored by a stone quay on the right, smaller sailboats on glittering blue water, green hills and distant white buildings on the left shoreline"),
    (1, "interior", "酒馆庆功碰杯", "A lively 16th-century tavern bar scene: a cheerful innkeeper in a white cap and rolled-up sleeves raising a tankard, a laughing sailor or patron beside him toasting with a large mug, wooden bar counter, barrels and warm amber candlelight"),
    (2, "interior", "吧台后的红发女店主与侍者", "A cozy candlelit tavern interior: a red-haired young woman tavern keeper leaning gracefully on a wooden bar counter holding a glass, a friendly waiter in a white shirt and blue apron standing beside her, shelves of wine bottles and goblets in warm shadow behind"),
    (3, "title", "狂风巨浪中的双帆船", "Two 16th-century sailing ships battling towering blue ocean waves and crashing white surf spray, dramatic wind-filled sails, glistening sea foam and deep sapphire water under a moody sky, epic maritime adventure oil painting"),
    (4, "title", "雷电夜海风暴孤舟", "A stormy midnight-blue seascape under a dark indigo sky split by bright forked lightning, violent waves crashing against dark rocky cliffs on the left while a small sailing vessel struggles on the rough sea in the distance, atmospheric and dramatic"),
    (5, "interior", "六人航海伙伴群像", "A formal group portrait of six Renaissance-era adventure companions standing side by side against a warm ochre-gold backdrop: three men and three women in rich 16th-century maritime coats, doublets, white blouses and sashes, dignified faces, half-length oil portrait"),
    (6, "interior", "航海日志书桌与地球仪文具", "A scholar-captain's wooden study desk covered with green baize cloth, a closed leather-bound logbook, glass inkwell with a white quill pen, a glass flask and sheets of parchment, warm wooden bookshelves softly blurred behind, quiet scholarly atmosphere"),
    (7, "interior", "摊开的航海古书特写", "Close-up still-life of a large open antique nautical book with aged cream pages filled with faint handwritten cursive script and marginal illuminations (not legible words), a dark glass ink bottle and a quill resting beside it on a polished wooden table, warm candlelight"),
    (10, "interior", "床上静卧沉思的男子", "A quiet candlelit bedroom scene: a young man wearing a patterned headscarf and blue checkered blanket lying in a carved wooden bed, propped on one elbow looking thoughtful, dark background with warm light pooling on the bedding"),
    (11, "interior", "床榻休憩的男子（近景姿态变体）", "An intimate chiaroscuro oil painting of a man resting in bed under a blue patterned quilt, head wrapped in a cloth, relaxed contemplative expression, dark moody bedroom background lit by a single warm candle"),
    (15, "interior", "烛光下执笔沉思的红发女子", "A beautiful red-haired Renaissance woman in a blue patterned blouse sitting sideways at a small wooden desk beside a warm brass candlestick, holding a quill and resting her chin on her hand in tender thought, writing a letter, dark atmospheric background"),
    (16, "interior", "烛光下书写信件的侧影", "Profile view of a red-haired Renaissance lady in a blue patterned dress leaning slightly forward to write a letter by the warm glow of a candle in a brass holder on her wooden desk, soft golden light on her hair and profile, dark background"),
    (23, "interior", "枕手开怀大笑的船长", "A cheerful silver-haired sea captain in a blue-and-white checkered shirt leaning back relaxed in a wooden chair with both hands clasped behind his head, laughing heartily with eyes closed, a glass bottle and papers on the desk in front of him, warm tavern light"),
    (30, "interior", "伏案熟睡的男子与油灯", "A man with brown curly hair in a blue checkered coat fast asleep with his head resting on folded arms over an open book on a wooden desk, a brass oil lamp glowing softly beside him, quiet late-night study mood, dark background"),
    (37, "interior", "绿头巾女子与黑发同伴", "Two women in a candlelit interior against a dark background: a seated woman wearing a green headwrap and patterned blue dress looking down at needlework or a book on her lap, and a dark-haired young woman in white standing close beside her watching warmly"),
    (38, "interior", "两女子室内相伴（交谈变体）", "A warm candlelit domestic scene of two women close together: a seated dark-skinned or tanned woman in a patterned teal dress with a green headscarf, and her dark-haired female companion leaning beside her in gentle conversation, rich fabric textures, dark background"),
    (45, "interior", "异域贵族夫妇举杯", "An opulent Ottoman or Moorish style interior: a bearded nobleman in a turban and patterned robe sitting beside a beautiful dark-haired woman in a silk headscarf and ornate jewelry, both holding goblets in a toast, warm embroidered textiles and brass accents"),
    (46, "interior", "异域贵族夫妇相依", "A close romantic portrait of an Eastern Mediterranean or Ottoman noble couple in rich turbans and patterned silk robes, the man holding a dark goblet while the woman rests affectionately close to him, warm amber lighting and dark background"),
]

# ---------------------------------------------------------------------------
# S1: 25 ship types (GRAPH.DAT blocks 28 + shipType) -> independent ship cards
# ---------------------------------------------------------------------------
SHIP_NAMES_ZH = [
    "輕木帆船", "單桅帆船", "單桅三角帆船", "多桅帆船", "三角帆船",
    "多桅三角帆船", "多桅橫帆船", "多桅小型帆船", "中型帆船", "武裝帆船",
    "西班牙大帆船", "三桅帆船", "輕型帆船", "單桅快船", "武裝快船",
    "三桅大型帆船", "大型輪船", "中國式帆船", "輕型三角帆船", "佛蘭德帆船",
    "威尼斯炮艦", "混合式快船", "鐵甲船", "安宅船", "關船",
]
SHIP_STYLE_NOTES = {
    16: "This is an early heavy steam-assisted vessel (大型輪船); keep the heavy hull superstructure from the reference and render its historical wooden/iron hull and rigging faithfully.",
    17: "Chinese junk type (中國式帆船); preserve the high stern and sail geometry shown in the reference drawing.",
    20: "Venetian gunship / galleass type (威尼斯炮艦); heavy naval silhouette, preserve mast and hull arrangement from reference.",
    22: "Ironclad warship type (鐵甲船); armored heavy warship hull silhouette, strictly preserve the masts and profile shown in the reference drawing.",
    23: "Japanese atakebune warship type (安宅船); boxy wooden castle-like warship superstructure if shown in reference, follow reference silhouette faithfully.",
    24: "Japanese sekibune fast war junk type (關船); sleek fast Japanese hull, follow the reference mast and sail silhouette faithfully.",
}

# ---------------------------------------------------------------------------
# C4: all 76 non-override normal ports (exact portIndex, Chinese name, slug, areaByte, geo feature)
# ---------------------------------------------------------------------------
# Verified against DGROUP port_name_record (DG+0x5F54, stride 22) and TOWN_CITY_OVERRIDES (24 ports).
PORT76 = [
    (4, "阿爾及耳", "algiers", "North African Barbary port with whitewashed cube houses climbing a hillside above a fortified sea wall, Ottoman minarets and a stone citadel overlooking a bright blue harbor bay"),
    (5, "突尼斯", "tunis", "Tunisian Mediterranean harbor city with whitewashed walls, horseshoe-arch arcades, slender minarets, ochre domes and a stone kasbah above palm-lined quays"),
    (6, "瓦倫西亞", "valencia", "Spanish Mediterranean city near an estuary river mouth with Gothic ochre-stone silk exchange and bell tower, terracotta roofs, orange trees and warm sandstone plazas"),
    (9, "比薩", "pisa", "Tuscan Italian port on a winding river with Romanesque striped marble church facades, a leaning white marble bell tower in the distance and terracotta-tiled houses"),
    (11, "錫拉庫扎", "syracuse", "Sicilian island harbor city with honey-colored limestone Greek and Baroque facades, ancient stone amphitheater on a low hill and a fortified island citadel by the bay"),
    (12, "帕爾巴", "palma", "Palma de Mallorca harbor with golden sandstone Gothic cathedral of pointed arches and flying buttresses, old medieval town walls and Balearic fishing boats in clear blue water"),
    (14, "拉古扎", "ragusa", "Dubrovnik-style Adriatic walled city with massive grey limestone battlements, terracotta rooftops, slender bell tower and deep azure sea below"),
    (15, "干地亞", "candia", "Venetian-ruled Cretan port (Heraklion) with massive stone harbor fortress at the pier entrance, ochre arcaded loggias, limestone houses and olive-dotted hills"),
    (17, "薩羅尼加", "salonica", "Thessaloniki on the Aegean with white-stone Byzantine domed churches, a round white seaside tower, arched markets and Mount Olympus hazy on the horizon"),
    (19, "雅法", "jaffa", "Ancient Jaffa stone port with weathered golden limestone houses stacked above a tiny crescent harbor, slender mosque minaret, palm trees and turquoise Mediterranean surf"),
    (20, "貝魯特", "beirut", "Lebanese coastal town with honey-colored stone houses and red-tiled or flat roofs, Ottoman arcades, cedars and high rugged Mount Lebanon rising behind the bay"),
    (21, "尼古西亞", "nicosia", "Historic inland Cypriot walled city (no open sea) with honey-colored stone ramparts, Venetian Gothic cathedral arches and sunlit courtyards surrounded by dry hills"),
    (22, "的黎波里", "tripoli", "Libyan white-walled Mediterranean port with Ottoman fortress citadel, horseshoe arches, palm groves and warm sandy beach curving into a calm turquoise bay"),
    (23, "卡法", "kaffa", "Caffa (Feodosia) in Crimea with Genoese stone citadel towers on a hill above a Black Sea bay, terracotta roofs and arid golden steppe hills beyond"),
    (24, "特納", "tana", "Historic Tana on the northern Black Sea river mouth (Don delta) with timber and mud-brick merchant houses, fortified wooden palisade and stone towers, broad steppe horizon"),
    (25, "特拉比松", "trebizond", "Black Sea coastal city of Trebizond with grey stone Byzantine churches, medieval defensive walls, lush dark green Pontic mountain forests rising directly from the shore"),
    (26, "休達", "ceuta", "Strait of Gibraltar North African port of Ceuta with Spanish stone bastions and white fortress walls on a rocky promontory, Moroccan-style white buildings and Gibraltar rock across the strait"),
    (27, "波爾多", "bordeaux", "Bordeaux on the wide Garonne river with honey-colored neoclassical stone facades, terracotta roofs, a stone bridge across the river and wine barrels stacked on the quay"),
    (28, "南特", "nantes", "Nantes on the Loire river estuary with Breton granite Gothic cathedral spires, medieval ducal stone castle with round turrets, half-timbered houses and merchant barges"),
    (30, "布里斯托爾", "bristol", "English port city of Bristol with red-brick and limestone merchant houses, a church tower, stone quays along a tidal floating harbor and green Avon valley hills"),
    (31, "都柏林", "dublin", "Dublin along the River Liffey with grey stone medieval castle towers, Georgian brick facades, church spires and stone arched bridges over the river"),
    (34, "哥本哈根", "copenhagen", "Danish Baltic harbor with red-brick Renaissance royal palace gables, copper spires, stepped-gable merchant houses along a canal and tall-masted wooden ships"),
    (36, "奧斯陸", "oslo", "Oslo at the head of Oslofjord with Akershus stone fortress on a rocky point, timber-framed and stucco warehouses, wooden piers and deep blue fjord backed by pine-covered hills"),
    (37, "斯德哥爾摩", "stockholm", "Stockholm Gamla Stan on Baltic islands with ochre and terracotta merchant gables, copper-roofed royal castle, slender church spires and granite quays among scattered skerries"),
    (38, "盧卑克", "lubeck", "Hanseatic Lubeck with distinctive dark-red brick Gothic churches with seven slender spires, Holstentor-style twin-towered brick gate and stepped-gable salt warehouses along canals"),
    (39, "格但斯克", "gdansk", "Hanseatic Gdansk (Danzig) with ornate narrow red-brick and sandstone gabled merchant houses, Gothic brick church tower, wooden harbor crane on the Motlawa riverfront"),
    (40, "里加", "riga", "Hanseatic Riga on the Daugava river with red-brick guild houses with stepped gables, pointed Gothic church spires, red roofs and Baltic merchant cogs at wooden quays"),
    (41, "卑爾根", "bergen", "Bryggen wharf in Bergen Norway: rows of colorful ochre, red and white wooden gabled warehouses along a fjord pier, fish market barrels and steep green mountains behind"),
    (42, "加拉卡斯", "caracas", "Caribbean coastal Venezuela port near Caracas with whitewashed Spanish colonial houses with terracotta roofs and wooden balconies, stone fort on a hill and lush green coastal mountains"),
    (43, "喀他基那", "cartagena", "Cartagena de Indias Caribbean fortified harbor city with massive honey-stone Spanish ramparts, domed cathedral, colorful colonial balconies and tropical palm-fringed bay"),
    (45, "馬加里塔", "margarita", "Margarita Island Caribbean pearl-fishing village port with simple whitewashed houses, a small Spanish stone fort on a sandy headland, coconut palms and turquoise shallows"),
    (46, "巴拿馬城", "panama", "Old Panama (Panama Viejo) on the Pacific with Spanish colonial stone cathedral towers, coral-stone walls, red-tile roofs and tropical coastal palms under warm sun"),
    (47, "波魯特內羅", "portobelo", "Portobelo in Panama with Spanish colonial stone customs house and Santiago stone fort batteries guarding a deep jungle-ringed Caribbean harbor bay, colorful waterside houses"),
    (49, "委拉克路斯", "veracruz", "Veracruz on the Gulf of Mexico with massive grey stone fortress of San Juan de Ulua at the harbor mouth, pastel arched arcades, palm trees and warm Caribbean light"),
    (50, "牙買加", "jamaica", "Jamaican Caribbean port with whitewashed and pastel Georgian colonial houses with wooden verandas, stone warehouses, sugar barrels, palm trees and blue-green mountains behind a sheltered bay"),
    (51, "瓜地馬拉", "guatemala", "Pacific coast port of Guatemala (San Jose style) with Spanish colonial terracotta-roofed houses and stone church, black volcanic sand beach and smoking volcanic cones rising behind tropical palms"),
    (52, "伯南布哥", "pernambuco", "Pernambuco (Recife/Olinda) on the Brazilian northeast coast with colorful pastel Portuguese colonial mansions, baroque churches, mangrove channels, bridges and sandy Atlantic beaches"),
    (53, "里約熱內盧", "rio", "Colonial Rio de Janeiro harbor framed by iconic granite Sugarloaf dome rising dramatically from blue Atlantic water, Portuguese white-and-terracotta buildings and palm-lined stone quays"),
    (54, "馬拉開波", "maracaibo", "Maracaibo on the tropical lake strait with Spanish colonial stucco houses, wooden stilt fishing huts (palafitos) on the calm water and warm Caribbean hills in the distance"),
    (55, "聖地亞哥", "santiago", "Pacific coast valley-mouth port town in Chile (Santiago region): adobe and terracotta colonial houses on hills above a wooden pier, steep brown coastal cordillera rising behind, clear southern sky"),
    (56, "開雲", "cayenne", "Equatorial Guiana river-mouth port (Cayenne) with red-tiled colonial wooden houses on stilts, small stone French fort, dense emerald tropical rainforest and wide muddy river estuary"),
    (57, "馬德拉韋", "madera", "West African desert-edge Atlantic anchorage (Mauritania coast) with earthen flat-roofed adobe houses, Portuguese stone trading post and fort, white sand dunes meeting a shallow surf bay"),
    (58, "聖克魯斯", "santacruz", "Atlantic volcanic island port (Santa Cruz style) with whitewashed Portuguese houses and red tile roofs, a dark basalt stone coastal fort and dramatic volcanic peaks behind a blue bay"),
    (59, "聖約魯吉", "sanjorge", "Tropical Atlantic island harbor (Sao Jorge style) with whitewashed stone Portuguese fort overlooking a small palm-lined bay, lava-rock shoreline and lush green volcanic hills"),
    (60, "畢紹", "bissau", "Bissau on a West African river estuary with terracotta Portuguese colonial houses with peeling pastel stucco, wooden balconies, mangrove-lined shores and dugout canoes"),
    (61, "羅安達", "luanda", "Luanda bay in Angola with whitewashed Portuguese fort (Sao Miguel) on a low hill, pastel colonial facades along a sweeping crescent beach, palm trees and dry brown coastal hills"),
    (62, "阿爾金島", "arguim", "Arguin Island off the Sahara coast: tiny sandy desert island with a weathered stone Portuguese trading castle and fortified warehouse, wooden fishing pirogues and turquoise shallows"),
    (63, "巴得斯特", "bathurst", "River-island port at the mouth of the Gambia (Bathurst style) with colonial whitewashed two-story houses with wooden verandas, mangrove swamps, palm trees and calm broad brown river"),
    (64, "廷巴克圖", "timbuktu", "INLAND Saharan desert city (NO ocean, NO sea) along a wide muddy river channel: mud-brick Sudanese mosques with tapered earthen minarets, flat-roofed adobe houses, desert palm groves, camel caravans and a simple wooden river pier with small river boats"),
    (65, "阿必尚", "abidjan", "West African lagoon port with palm-thatched and corrugated-iron village houses beside a Portuguese stone trading lodge, wide calm blue-green lagoon with dugout canoes and coconut palms"),
    (66, "索法拉", "sofala", "Mozambique coast Sofala old Arab and Portuguese trading port with weathered stone fort, coral-stone and whitewashed houses with red tile roofs, palms and a wide muddy coastal creek"),
    (67, "馬林迪", "malindi", "Swahili coast town Malindi on the Indian Ocean with coral-stone whitewashed Swahili houses, carved wooden doors, minaret towers and an old Portuguese stone pillar on a sandy beach with coconut palms"),
    (68, "摩加迪休", "mogadishu", "Mogadishu on the Somali coast with ancient white coral-stone mosques and minarets, flat-roofed Arab merchant houses, old stone walls and dhow boats with lateen sails on turquoise water"),
    (69, "蒙巴薩", "mombasa", "Mombasa island harbor on the East African coast dominated by massive Omani Portuguese-era Fort Jesus stone battlements, whitewashed Swahili houses, palms and dhows in a deep blue bay"),
    (70, "莫三比克", "mozambique", "Mozambique Island Indian Ocean port with coral-stone whitewashed Portuguese colonial buildings with red tile roofs, a stone sea fortress, slender minaret and dhows anchored in clear blue water"),
    (71, "刻里馬納", "quelimane", "Mozambique mainland river port Quelimane with simple Portuguese trading post, clay-tiled roofs, thatched palm huts, mangrove riverbanks and tropical palms along a wide estuary"),
    (73, "根布龍", "bandar_abbas", "Persian Gulf port (Bandar Abbas style) with mud-brick and coral-stone flat-roofed houses, windcatcher towers (badgirs), arched Persian bazaar and wooden dhows on a bright turquoise gulf backed by arid brown mountains"),
    (74, "馬沙華", "massawa", "Red Sea coral island port of Massawa with Ottoman coral-stone arcaded houses and shaded verandas, slender mosque minaret, white coral walls and crystal-clear blue Red Sea water"),
    (75, "開羅", "cairo", "INLAND Nile river city of Cairo (NO open sea, NO ocean): dense beige sandstone and mud-brick Islamic city packed with domes and tall pencil minarets, Mamluk stone citadel walls on a hill, palm groves and felucca sailboats on the broad Nile river in the foreground"),
    (77, "麥加", "mecca", "INLAND desert holy valley city of Mecca (NO ocean, NO river harbor): ancient flat-roofed stone and mud-brick houses surrounding a grand mosque courtyard with an open cube sanctuary and minarets, ringed by bare rocky desert mountains under clear golden sunlight, camel caravans on sandy paths"),
    (78, "卡塔爾", "qatar", "Persian Gulf pearling port on Qatar peninsula with flat-roofed coral-stone and mud-brick houses, wind-tower architecture, a low crenellated sand-colored coastal fort and wooden pearl-diving dhows on turquoise water"),
    (79, "設拉福", "siraf", "Ancient Siraf port on the Persian Gulf with coral-stone and mud-brick houses, courtyard ruins, arched seafront warehouses and lateen-sailed dhows in a clear gulf with arid rocky hills behind"),
    (80, "馬斯開特", "muscat", "Muscat harbor in Oman cradled by dramatic barren rocky ochre mountains, Portuguese-style stone sea forts (Mutrah style) guarding the cove, whitewashed flat-roofed houses and wooden dhows on deep blue water"),
    (81, "迪普", "diu", "Diu island off Gujarat India with massive Portuguese stone sea fortress bastions overlooking the surf, Portuguese whitewashed churches with red tile roofs beside Indian sandstone temples and palm-lined beaches"),
    (83, "錫蘭", "ceylon", "Ceylon (Sri Lanka) tropical harbor with Portuguese colonial stone fort and whitewashed gabled church, palm-thatched Sinhalese houses, spice warehouses, coconut palms and lush green hills behind a turquoise bay"),
    (84, "安波那", "ambon", "Ambon in the Spice Islands (Moluccas) with Dutch or Portuguese stone fort on a lush green volcanic bay, clove and nutmeg trees on steep emerald hills, whitewashed colonial houses and native outrigger prahus on the water"),
    (87, "德那第", "ternate", "Ternate island in the Moluccas dominated by a perfect conical volcanic peak rising behind a Dutch stone sea fort and pastel colonial houses along a narrow black-sand bay with clove trees"),
    (88, "班達", "banda", "Banda Neira in the Spice Islands with a Dutch stone pentagonal fort on a hill above colonial red-tile roofed warehouses, nutmeg trees and a dramatic view across blue water to Gunung Api volcano"),
    (89, "德利", "deli", "Sumatran east-coast river port (Deli / Deli Serdang style) with Malay timber stilt houses, a wooden and stucco sultan palace with tiered roofs, palm groves and wide tropical brown river"),
    (90, "帕塞", "pasai", "Samudera Pasai in northern Sumatra with Malay wooden stilt houses along a tropical river mouth, Islamic pointed-roof wooden mosque and slender minaret, Portuguese or local stone trading post and lush rainforest hills"),
    (91, "巽他", "sunda", "Sunda Kelapa / West Java harbor with Indonesian javanese or Sundanese timber houses with steep thatched pitched roofs, Dutch colonial red-brick and whitewashed warehouses along a canal, palm trees and volcanic mountains behind"),
    (92, "科澤科德", "calicut", "Kozhikode (Calicut) on the Malabar coast of India with Kerala-style sloping red-tiled wooden houses, temple gopuram roofs in the distance, Arabic-Indian merchant houses and wooden dhows on a palm-fringed beach"),
    (93, "邦加", "bangka", "Bangka island off Sumatra with tin-mining and pepper-plantation Malay wooden houses on stilts, Chinese merchant shophouses with curved tile roofs, tropical palms and calm shallow blue-green strait"),
    (96, "河內", "hanoi", "Hanoi near a wide muddy tropical river (Red River) with Vietnamese yellow-ochre and brick ancient citadel walls, curved grey-tile roofs, multi-eaved pagoda towers, banyan trees and wooden river junks on the river"),
    (97, "長安", "changan", "INLAND ancient Chinese capital Chang'an (NO sea, NO ocean): monumental rammed-earth and grey-brick city walls with crenellated gate towers, grand timber halls with upturned dark glazed tile roofs, red lacquered pillars, lantern-hung market streets, distant loess hills and Silk Road camel caravans"),
    (98, "界", "sakai", "Sakai port in 16th-century Japan with Japanese merchant townhouses (machiya) with dark tiled gabled roofs, white plaster kura storehouses, a wooden Japanese castle keep with curved grey-tile eaves and castles walls in the distance, and square-sailed Japanese bezaisen wooden trading ships on the bay"),
]

# Representative style reference painting per culture areaByte (all verified to exist on disk).
AREA_STYLE_KEY = {
    0: "lisbon",            # Iberian / western Mediterranean
    1: "city_london",       # Northern Atlantic / NW Europe
    2: "city_venice",       # Italian / central Mediterranean
    3: "city_istanbul",     # Maghreb / North African Ottoman Mediterranean
    4: "city_istanbul",     # Levant / Ottoman eastern Mediterranean
    5: "region_2_africa",   # West African coast
    6: "city_havana",       # Central American / Mexican Caribbean-Pacific
    7: "city_havana",       # Caribbean / New World Atlantic
    8: "region_5_eastasia", # East African Swahili coast fallback? Prefer India/Arabian style
    9: "city_aden",         # Arabian / Red Sea / Persian Gulf
    10: "city_kochi",       # Indian subcontinent / Malabar
    11: "region_4_seasia",  # Maritime Southeast Asia / Spice Islands
    12: "city_quanzhou",    # East Asian / Chinese-Japanese-Vietnamese
}
# Override area 8 to Indian Ocean / African coast compatible style if region_2_africa; use city_aden for Arabian-influenced east Africa
AREA_STYLE_KEY[8] = "city_aden"

# ---------------------------------------------------------------------------
# I1: 43 item icon categories (iconCat 0..42 -> KAO small index 85+iconCat)
# ---------------------------------------------------------------------------
ICON_SUBJECT_EN = {
    0: "a small 16th-century steel dagger with a simple wooden grip and crossguard (single isolated weapon)",
    1: "a short double-edged medieval arming sword with straight crossguard and leather-wrapped hilt",
    2: "a classic long straight knight sword with steel crossguard and pommel",
    3: "a slender thrusting rapier with swept-hilt guard and narrow pointed blade",
    4: "a flamberge wavy-bladed sword with undulating steel blade and ornate hilt",
    5: "a cavalry sabre with gently curved steel blade and curved hand guard",
    6: "a Turkish kilij scimitar with deeply curved widening blade and Ottoman brass hilt",
    7: "a Japanese katana with curved single-edged blade, round tsuba guard and silk-wrapped tsuka",
    8: "a short curved sailor's cutlass with thick single-edged blade and brass knuckle-bow hilt",
    9: "a broad heavy two-handed greatsword with wide straight blade and long ricasso grip",
    10: "a Chinese guandao heavy crescent-bladed polearm glaive with curved moon-shaped steel blade and wooden shaft",
    11: "a leather brigandine armor vest studded with small rivets, sleeveless tan leather cuirass",
    12: "a medieval chainmail hauberk tunic woven from thousands of tiny interlocking steel rings",
    13: "a polished half-plate steel breastplate and backplate armor piece on a simple stand",
    14: "a gleaming full steel knight's cuirass armor with articulated shoulder pauldrons",
    15: "an antique brass quadrant astronomical navigation instrument, quarter-circle engraved brass arc",
    16: "an antique brass sextant navigation instrument with graduated arc and small sighting scope",
    17: "an antique brass theodolite / precision surveying angle instrument mounted on a small tripod base",
    18: "an antique brass pocket watch with hinged cover open showing clock face and winding key, golden chain",
    19: "a brass and leather collapsible spyglass telescope lying diagonally",
    20: "a lifelike tabby cat sitting upright with alert green eyes and striped fur (domestic ship's cat)",
    21: "a small dark amber glass apothecary poison bottle with cork stopper and plain parchment label (no letters)",
    22: "a clear glass flask bottle of golden aromatic holy oil with glass stopper and golden reflections",
    23: "a small green glass herbal medicine tincture bottle with cork and sprig of dried healing herbs beside it",
    24: "an official parchment letter of marque document with ornate calligraphic lines (abstract flourishes, NO readable letters) and red wax royal seal",
    25: "an official royal charter parchment scroll with ornate border flourishes and large golden wax seal",
    26: "an aged parchment treasure map on partially unrolled scroll with drawn coastline outlines and compass rose, NO readable words",
    27: "a luxurious fur-trimmed winter cloak coat of sable and dark velvet with soft ermine collar",
    28: "an ornate gold bracelet bangle with intricate Renaissance filigree engraving",
    29: "a gleaming gold ring set with a large faceted deep crimson ruby gemstone (deep ruby red, NOT magenta)",
    30: "a royal jeweled golden crown with cross fleurons, pearls and deep ruby and sapphire gems",
    31: "a small carved green jade / malachite jewelry casket box with gold hinges and lid slightly ajar showing treasure",
    32: "a folded and draped Chinese silk shawl in rich cream and crimson brocade with delicate woven floral patterns",
    33: "an ornate Chinese silk robe garment with wide sleeves and embroidered floral medallions, displayed flat in three-quarter view",
    34: "a finely carved silver hair comb with filigree teeth and floral relief back",
    35: "a jeweled gold diadem circlet hair ornament set with sapphires and pearls",
    36: "a folding fan made of iridescent peacock feathers with emerald and bronze eye markings and gilt sticks",
    37: "a bundle of colorful rolled silk ribbons and narrow brocade sashes tied with a cord (deep red, blue, gold, emerald, NO magenta)",
    38: "an embossed silver filigree hair ornament headpiece with delicate floral metalwork",
    39: "an ornate jeweled hairpin with gold shaft topped by a ruby-set finial ornament",
    40: "an ornate silver three-branch candelabra candlestick with three ivory wax candles",
    41: "an antique silver brooch corsage flower set with small pearls and gemstones",
    42: "an ancient open treasure casket overflowing with gold coins and a precious gold artifact",
}

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def decode_kao_small48(buf: bytes) -> np.ndarray:
    pal = np.array([
        [10, 10, 18], [52, 72, 124], [164, 72, 48], [232, 148, 104],
        [60, 116, 78], [116, 168, 204], [232, 192, 116], [246, 238, 224],
    ], dtype=np.uint8)
    arr = np.zeros((48, 48), dtype=np.uint8)
    for y in range(48):
        for cx in range(6):
            o = (y * 6 + cx) * 3
            b0, b1, b2 = buf[o], buf[o + 1], buf[o + 2]
            for bx in range(8):
                sh = 7 - bx
                arr[y, cx * 8 + bx] = ((b0 >> sh) & 1) | (((b1 >> sh) & 1) << 1) | (((b2 >> sh) & 1) << 2)
    return pal[arr]


PAL16 = np.array([
    [18, 22, 34], [34, 78, 146], [164, 72, 48], [192, 128, 72],
    [52, 118, 72], [68, 138, 192], [218, 188, 118], [228, 222, 206],
    [72, 74, 88], [56, 112, 178], [188, 92, 62], [218, 158, 108],
    [88, 160, 88], [118, 192, 218], [240, 220, 154], [244, 240, 232],
], dtype=np.uint8)


def render_port_layout(pi: int, chip_reg: int, pc: list[bytes], pm: list[bytes], out_png: str) -> None:
    tiles = decode_port_tiles(pc[chip_reg * 2])
    m = np.frombuffer(pm[pi], dtype=np.uint8).reshape(96, 96)
    full = np.zeros((96 * 8, 96 * 8, 3), dtype=np.uint8)
    for y in range(96):
        for x in range(96):
            t = tiles[int(m[y, x]) % len(tiles)]
            full[y * 8:(y + 1) * 8, x * 8:(x + 1) * 8] = PAL16[t[::2, ::2]]
    Image.fromarray(full).save(out_png)


def rel(p: str) -> str:
    return os.path.relpath(p, ROOT).replace("\\", "/")


def main() -> int:
    os.makedirs(RAW_ARCHIVE, exist_ok=True)
    # Seed _raw_captures once from verified /tmp/inv_final capture so builder stays self-contained forever.
    need_seed = not all(os.path.isfile(os.path.join(RAW_ARCHIVE, f"GRAPH_{b:02d}_ref.png")) for b in range(65))
    if need_seed:
        if not os.path.isdir(INV_FINAL):
            raise SystemExit(f"Raw archive missing and {INV_FINAL} not available to seed it")
        for fn, n in (("GRAPH", 65), ("GRAPH2", 2), ("ENDGRP", 59)):
            for b in range(n):
                src = os.path.join(INV_FINAL, f"{fn}_{b:02d}_ref.png")
                shutil.copy2(src, os.path.join(RAW_ARCHIVE, f"{fn}_{b:02d}_ref.png"))

    for sub in ("g1_cg_gap", "e1_endings", "s1_ship_types", "c4_ports76", "d1_discoveries", "i1_item_icons", "r1_touchup", "n1_expr"):
        os.makedirs(os.path.join(OUT_ROOT, sub), exist_ok=True)

    # Load EXE DGROUP for authoritative runtime port names & item iconCat & COLONY mapping
    exe = open(os.path.join(DOS_DIR, "MAIN.EXE"), "rb").read()
    DG_F = 0x3D350

    # Existing OIL_CATALOG keys check
    assets_ts = open(os.path.join(ROOT, "game", "remaster", "assets.ts"), encoding="utf-8").read()
    import re
    m_cat = re.search(r"export const OIL_CATALOG[^=]*=\s*(\{.*?\n\});", assets_ts, re.S)
    existing_keys = set(re.findall(r"^\s*([A-Za-z0-9_]+)\s*:", m_cat.group(1), re.M))
    m_ov = re.search(r"TOWN_CITY_OVERRIDES[^=]*=\s*(\{.*?\});", assets_ts, re.S)
    overrides = {int(k): v for k, v in re.findall(r"(\d+)\s*:\s*'([^']+)'", m_ov.group(1))}
    assert len(overrides) == 24, len(overrides)

    catalog_items = []
    batch_defs = []

    # ---- G1 ----
    g1_keys = []
    for it in G1_ITEMS:
        assert it["block"] not in GRAPH_ALREADY_DONE_C2 and it["block"] != 60
        k = it["key"]
        assert k not in existing_keys and k not in BLACKLIST_KEYS
        raw_ref = os.path.join(OUT_ROOT, "g1_cg_gap", f"{k}.png")
        shutil.copy2(os.path.join(RAW_ARCHIVE, f"GRAPH_{it['block']:02d}_ref.png"), raw_ref)
        raw_out = f"out/nb3_raw/g1_cg_gap/{k}.png"
        prompt = (
            f"Using the reference image ONLY for composition, character placement, action and lighting mood (do NOT copy "
            f"pixelation, scanlines or dither), paint a brand-new museum-quality Renaissance oil painting illustration of: "
            f"{it['descEn']}. Historical 16th-century Age of Sail clothing, rigging and architecture. "
            f"Fill the entire 16:9 canvas with a complete painted scene (no floating borders)." + POM_PROMPT_TAIL
        )
        catalog_items.append({
            "key": k, "batch": "g1_cg_gap", "priority": "P0", "kind": "pom",
            "outSub": "scenes", "mode": it["mode"], "titleZh": it["titleZh"],
            "refPng": rel(raw_ref), "rawOutPng": raw_out,
            "manifest": f"out/nb3_raw/g1_cg_gap/manifest.json",
            "prompt": prompt, "meta": {"graphFile": "GRAPH.DAT", "block": it["block"], "origW": 192, "origH": 128},
        })
        g1_keys.append(k)
    batch_defs.append({"id": "g1_cg_gap", "priority": "P0", "count": len(g1_keys), "kind": "pom", "nb3Calls": len(g1_keys)})

    # ---- E1 ----
    e1_keys = []
    for blk, mode, title_zh, desc_en in E1_BLOCKS:
        k = f"end_cg_{blk:02d}"
        assert k not in existing_keys and k not in BLACKLIST_KEYS
        raw_ref = os.path.join(OUT_ROOT, "e1_endings", f"{k}.png")
        shutil.copy2(os.path.join(RAW_ARCHIVE, f"ENDGRP_{blk:02d}_ref.png"), raw_ref)
        raw_out = f"out/nb3_raw/e1_endings/{k}.png"
        prompt = (
            f"Using the reference image ONLY for scene composition, character placement, pose and lighting mood (ignore black "
            f"transparent cutout holes, tiny pixel sprite specks or UI remnants in the reference; paint a clean continuous full scene), "
            f"paint a brand-new museum-quality Renaissance oil painting ending illustration of: {desc_en}. "
            f"16th-century historical clothing, warm candlelight and classical oil chiaroscuro. "
            f"Full-bleed 16:9 painting, faces placed safely above the bottom 25 percent of the canvas." + POM_PROMPT_TAIL
        )
        catalog_items.append({
            "key": k, "batch": "e1_endings", "priority": "P1", "kind": "pom",
            "outSub": "scenes", "mode": mode, "titleZh": title_zh,
            "refPng": rel(raw_ref), "rawOutPng": raw_out,
            "manifest": f"out/nb3_raw/e1_endings/manifest.json",
            "prompt": prompt, "meta": {"graphFile": "ENDGRP.DAT", "block": blk},
        })
        e1_keys.append(k)
    batch_defs.append({"id": "e1_endings", "priority": "P1", "count": len(e1_keys), "kind": "pom", "nb3Calls": len(e1_keys)})

    # ---- S1 ----
    s1_keys = []
    for st in range(25):
        blk = 28 + st
        k = f"shipcard_{st:02d}"
        assert k not in existing_keys
        # Upscale native 128x96 crop 3x nearest so NB3 vision encoder sees crisp pixel hull geometry
        im = Image.open(os.path.join(RAW_ARCHIVE, f"GRAPH_{blk:02d}_ref.png")).convert("RGB")
        ref_up = os.path.join(OUT_ROOT, "s1_ship_types", f"{k}.png")
        im.resize((im.width * 3, im.height * 3), Image.Resampling.NEAREST).save(ref_up)
        raw_out = f"out/nb3_raw/s1_ship_types/{k}.png"
        extra_note = SHIP_STYLE_NOTES.get(st, "")
        prompt = (
            f"Redraw the exact ship in the reference image as a single isolated, museum-quality 16th/early-17th-century "
            f"Renaissance oil painting ship illustration for the historical ship type '{SHIP_NAMES_ZH[st]}' (shipType {st}). "
            f"The reference shows the exact hull silhouette, hull color scheme, mast count, mast spacing, sail rigging "
            f"arrangement, canvas shapes and decorative ornaments for THIS specific ship type — follow those faithfully "
            f"and do NOT substitute a generic galleon. Three-quarter side view, keep the exact bow direction of the "
            f"reference image (do NOT mirror horizontally), the ENTIRE ship hull and every sail fully inside the canvas "
            f"with at least 6 percent plain margin on all four sides. Upgrade fine oak wood grain, hemp ropes and canvas "
            f"weave brushwork. Ignore the reference water and sky entirely. {extra_note}" + MAGENTA_BG_RULE
        )
        catalog_items.append({
            "key": k, "batch": "s1_ship_types", "priority": "P1", "kind": "alpha",
            "outSub": "portraits", "maxSide": 512, "titleZh": SHIP_NAMES_ZH[st],
            "refPng": rel(ref_up), "rawOutPng": raw_out,
            "manifest": "out/nb3_raw/s1_ship_types/manifest.json",
            "prompt": prompt, "meta": {"shipType": st, "graphBlock": blk, "graphFile": "GRAPH.DAT"},
        })
        s1_keys.append(k)
    batch_defs.append({"id": "s1_ship_types", "priority": "P1", "count": len(s1_keys), "kind": "alpha", "nb3Calls": len(s1_keys)})

    # ---- C4: 76 non-override ports ----
    assert len(PORT76) == 76, len(PORT76)
    assert len({p[0] for p in PORT76}) == 76, "duplicate portIndex in PORT76"
    assert len({p[2] for p in PORT76}) == 76, "duplicate slug in PORT76"
    for pi, nm, slug, geo in PORT76:
        assert pi not in overrides, f"port {pi} already has override!"
        # cross-check official name from DGROUP port_name_record
        po = DG_F + 0x5F54 + pi * 22
        runtime_nm = decode_koei_tw(exe[po + 4:po + 19]).strip()
        assert runtime_nm == nm, f"portName mismatch {pi}: table={nm!r} runtime={runtime_nm!r}"
    chip_no = open(os.path.join(DOS_DIR, "CHIP_NO.DAT"), "rb").read()
    _, pc = unpack_ls11("PORTCHIP.LZW")
    _, pm = unpack_ls11("PORTMAP.LZW")

    style_cache = {}
    c4_keys = []
    inland_set = {21, 64, 75, 77, 97}  # Nicosia inland walls, Timbuktu desert river, Cairo Nile, Mecca valley, Chang'an inland
    for pi, nm, slug, geo in PORT76:
        k = f"city_{slug}"
        assert k not in existing_keys, f"C4 key collides with existing OIL_CATALOG key: {k}"
        pr_off = DG_F + 0x6A80 + pi * 37
        area_byte = exe[pr_off + 0x21]
        lay_png = os.path.join(OUT_ROOT, "c4_ports76", f"layout_p{pi:02d}.png")
        render_port_layout(pi, chip_no[pi], pc, pm, lay_png)
        style_k = AREA_STYLE_KEY.get(area_byte, "lisbon")
        if style_k not in style_cache:
            sp = os.path.join(ROOT, "game", "public", "assets", "renaissance", "towns", f"{style_k}_color.webp")
            assert os.path.isfile(sp), f"missing style ref {sp}"
            dst = os.path.join(OUT_ROOT, "c4_ports76", f"style_{style_k}.png")
            Image.open(sp).convert("RGB").resize((960, 540), Image.Resampling.LANCZOS).save(dst)
            style_cache[style_k] = rel(dst)
        style_png = style_cache[style_k]
        inland_rule = (
            "IMPORTANT GEOGRAPHY: this city is INLAND (no open sea and no ocean coastline). "
            "Do NOT paint an ocean bay or sea horizon or ocean galleons; depict its river channel / desert valley / oasis setting "
            "and local river boats or caravan animals exactly as described and suggested by the layout map's blue river channel. "
            if pi in inland_set else
            "IMPORTANT GEOGRAPHY: coastal harbor city — harbor water and wooden piers belong along the bottom / lower-left edge, "
            "with sailing ships moored naturally by the quays. "
        )
        prompt = (
            f"Create a museum-quality Renaissance oil painting panoramic view of the 16th-century port city "
            f"'{nm}' ({slug}, portIndex {pi}) at its historical golden age of sail. "
            f"You are given TWO reference images: IMAGE 1 is the top-down street/river/coast layout map of THIS exact "
            f"port from the original game (use it to understand relative placement of river or bay, coastline curve, "
            f"pier and main building blocks — convert it into a 35-degree elevated three-quarter bird's-eye perspective "
            f"panorama, do NOT draw a flat top-down map). IMAGE 2 is a style reference oil painting showing the exact "
            f"camera angle, warm golden light, palette and Renaissance brushwork we need (match this art style, "
            f"perspective and density of detail, but paint a NEW unique city matching {nm}'s own architecture and geography). "
            f"Geography and architecture: {geo}. {inland_rule}"
            f"Composition rules for interactive UI: 35-degree elevated bird's-eye oil panorama; 10 to 13 distinct "
            f"landmark buildings (grand palace/citadel, church/cathedral or mosque/pagoda, exchange/market hall, guildhall, "
            f"tavern inn, shipwright warehouse, governor mansion, residential houses) clearly separated by open plazas, "
            f"squares and streets so every landmark roof center has open visible space around it (no wall-to-wall roof carpet). "
            f"Keep landmark centers away from the extreme bottom-left 20 percent corner and the rightmost 12 percent edge "
            f"margin (space reserved for UI minimap and side rail)." + POM_PROMPT_TAIL
        )
        raw_out = f"out/nb3_raw/c4_ports76/{k}.png"
        catalog_items.append({
            "key": k, "batch": "c4_ports76", "priority": "P2", "kind": "pom",
            "outSub": "towns", "mode": "town", "titleZh": nm,
            "refPng": rel(lay_png), "styleRefPng": style_png,
            "rawOutPng": raw_out, "manifest": f"out/nb3_raw/c4_ports76/manifest.json",
            "prompt": prompt,
            "meta": {"portIndex": pi, "portNameZh": nm, "slug": slug, "areaByte": area_byte, "inland": pi in inland_set},
        })
        c4_keys.append(k)
    batch_defs.append({"id": "c4_ports76", "priority": "P2", "count": len(c4_keys), "kind": "pom", "nb3Calls": len(c4_keys)})

    # ---- D1: 85 KAO small discovery illustrations (s = 0..84) ----
    _, kao = unpack_ls11("KAO.LZW")
    col = open(os.path.join(DOS_DIR, "COLONY.DAT"), "rb").read()
    disc_by_s = defaultdict(list)
    disc_map_rows = []
    for d in range(100):
        r = col[d * 177:(d + 1) * 177]
        nul = r.index(0)
        nm = decode_koei_tw(r[:nul]).strip()
        s_idx = r[15] if r[15] < 128 else r[13]
        desc = " ".join(decode_koei_tw(r[16:]).strip().split())
        assert 0 <= s_idx <= 84, f"unexpected discovery image idx {s_idx} for disc {d}"
        disc_by_s[s_idx].append({"discIndex": d, "nameZh": nm, "descZh": desc})
        disc_map_rows.append({"discIndex": d, "nameZh": nm, "imageS": s_idx, "assetKey": f"discovery_{s_idx:02d}", "descZh": desc})

    d1_keys = []
    for s in range(85):
        k = f"discovery_{s:02d}"
        assert k not in existing_keys
        raw48 = decode_kao_small48(kao[128 + s])
        im48 = Image.fromarray(raw48, "RGB")
        ref_up = os.path.join(OUT_ROOT, "d1_discoveries", f"kao_s{s:02d}.png")
        im48.resize((192, 192), Image.Resampling.NEAREST).save(ref_up)
        users = disc_by_s.get(s, [])
        names_str = "、".join(u["nameZh"] for u in users[:4]) if users else "热带部落人物小像（备用图鉴插画）"
        desc_ref = users[0]["descZh"][:90] if users else "身着传统服饰的部落人物小像"
        prompt = (
            f"Using the pixel-art reference image ONLY for the exact subject, species/structure, pose and proportions "
            f"(ignore the tiny pixel grid and solid background), paint a museum-quality Renaissance oil painting "
            f"illustration of a natural-history and geographical discovery subject. Official Chinese theme: "
            f"'{names_str}'. Reference background description from original game text (Chinese): {desc_ref}. "
            f"Paint the subject large and centered with lifelike detail and natural anatomy or authentic architectural "
            f"structure, set in a softly painted atmospheric environment appropriate to its origin (tropical jungle, "
            f"desert ruins, ocean shore, mountain valley, parchment museum backdrop etc.), rich Renaissance oil brushwork "
            f"and warm chiaroscuro. Square 1:1 composition with subject fully inside frame and comfortable margins, "
            f"suitable for an explorer's illustrated field journal / discovery codex card. "
            f"Strictly NO text, NO letters, NO numbers, NO labels, NO watermarks, NO signatures, NO logo, NO pixel art, "
            f"NO anime, NO black picture frame, NO border."
        )
        raw_out = f"out/nb3_raw/d1_discoveries/{k}.png"
        catalog_items.append({
            "key": k, "batch": "d1_discoveries", "priority": "P2", "kind": "paint_card",
            "outSub": "discovery", "cardSize": 640, "titleZh": names_str.split("、")[0],
            "refPng": rel(ref_up), "rawOutPng": raw_out,
            "manifest": "out/nb3_raw/d1_discoveries/manifest.json",
            "prompt": prompt, "meta": {"kaoSmallIndex": s, "kaoLs11Block": 128 + s, "usedByDiscoveries": users},
        })
        d1_keys.append(k)
    batch_defs.append({"id": "d1_discoveries", "priority": "P2", "count": len(d1_keys), "kind": "paint_card", "nb3Calls": len(d1_keys)})

    # ---- I1: 43 item icon categories (iconCat 0..42 -> s(85+cat)) ----
    items_by_cat = defaultdict(list)
    for iid in range(100):
        io = DG_F + 0x8248 + iid * 20
        rec = exe[io:io + 20]
        nm = decode_koei_tw(rec[:15]).strip()
        cat = rec[15]
        items_by_cat[cat].append((iid, nm))
    for cat in range(43):
        assert cat in items_by_cat, f"missing iconCat {cat}"
        assert 85 + cat >= 85 and 85 + cat <= 127
        k = f"item_icon_{cat:02d}"
        assert k not in existing_keys
        s_idx = 85 + cat
        raw48 = decode_kao_small48(kao[128 + s_idx])
        im48 = Image.fromarray(raw48, "RGB")
        ref_up = os.path.join(OUT_ROOT, "i1_item_icons", f"{k}.png")
        im48.resize((192, 192), Image.Resampling.NEAREST).save(ref_up)
        raw_out = f"out/nb3_raw/i1_item_icons/{k}.png"
        item_ids = [x[0] for x in items_by_cat[cat]]
        sample_names = "、".join(dict.fromkeys(x[1] for x in items_by_cat[cat]))[:36]
        prompt = (
            f"Using the reference pixel icon ONLY for the exact object's type, shape, proportions and color scheme, "
            f"paint a single isolated museum-quality 16th-century Renaissance oil painting still-life game item icon: "
            f"{ICON_SUBJECT_EN[cat]}. Category used by items (Chinese): {sample_names}. "
            f"Show the ONE main object centered in a three-quarter view (or flat lay where natural for documents/maps/fans/clothes), "
            f"beautiful oil brushwork with crisp specular highlights on metal, glass and gems, and soft warm wood/stone "
            f"texture where appropriate. The object must be fully inside the frame with at least 8 percent clear margin "
            f"on all four sides (no touching canvas edges)." + MAGENTA_BG_RULE
        )
        catalog_items.append({
            "key": k, "batch": "i1_item_icons", "priority": "P2", "kind": "alpha",
            "outSub": "icons", "maxSide": 256, "titleZh": sample_names[:14],
            "refPng": rel(ref_up), "rawOutPng": raw_out,
            "manifest": "out/nb3_raw/i1_item_icons/manifest.json",
            "prompt": prompt, "meta": {"iconCat": cat, "kaoSmallIndex": s_idx, "itemIds": item_ids},
        })

    batch_defs.append({"id": "i1_item_icons", "priority": "P2", "count": 43, "kind": "alpha", "nb3Calls": 43})

    # ---- R1: optional quality touch-up redraws (same key overwrite with backup) ----
    r1_specs = [
        ("city_malacca", "16th-century Malacca Strait sultanate and Portuguese Melaka port: combine Malay timber stilt houses with steep palm-thatched roofs, Sultan's wooden palace and pointed mosque roofs with Portuguese stone fortress walls and a few terracotta-roofed colonial merchant houses; make the Malay and Southeast Asian architecture clearly dominant (reduce generic Northern-European red-brick houses); tropical coconut palms and a busy Melaka harbor bay"),
        ("city_athens", "16th-century Athens under Ottoman rule: ancient Acropolis rocky hill crowned by the white marble Parthenon colonnade and classical Greek temple ruins rising prominently behind the town, whitewashed and warm limestone Aegean houses with terracotta roofs and narrow stepped lanes, Byzantine domed churches, a small harbor bay with fishing caiques; strictly NO modern blue-and-white striped awnings, NO modern umbrellas, NO modern shop signs"),
    ]
    r1_keys = []
    for k, spec in r1_specs:
        assert k in existing_keys, f"R1 target {k} not in existing OIL_CATALOG"
        ref_png = os.path.join(OUT_ROOT, "r1_touchup", f"{k}_ref.png")
        Image.open(os.path.join(ROOT, "game", "public", "assets", "renaissance", "towns", f"{k}_color.webp")).convert("RGB").resize((960, 540), Image.LANCZOS).save(ref_png)
        prompt = (
            f"Repaint this city panorama as a completely polished, museum-quality Renaissance oil painting while keeping "
            f"the same general composition density and camera perspective as the reference (35-degree elevated bird's-eye "
            f"town panorama with water/quay below): {spec}. 10 to 13 clearly separated landmark buildings with open plazas "
            f"between them, warm golden chiaroscuro light." + POM_PROMPT_TAIL
        )
        raw_out = f"out/nb3_raw/r1_touchup/{k}.png"
        catalog_items.append({
            "key": k, "batch": "r1_touchup", "priority": "P3", "kind": "pom_overwrite",
            "outSub": "towns", "mode": "town", "titleZh": k,
            "refPng": rel(ref_png), "rawOutPng": raw_out,
            "manifest": "out/nb3_raw/r1_touchup/manifest.json",
            "prompt": prompt, "allowOverwrite": True,
            "meta": {"overwriteExistingKey": k, "note": "覆盖现有同名 POM 三件套；后处理前自动备份旧文件到 out/nb3_masters/r1_backup/"},
        })
        r1_keys.append(k)
    batch_defs.append({"id": "r1_touchup", "priority": "P3", "count": len(r1_keys), "kind": "pom_overwrite", "nb3Calls": len(r1_keys), "optional": True})

    # ---- N1 optional NPC expression template catalog (empty by default; user/code agent supplies portraitIds) ----
    n1_template = {
        "batch": "n1_npc_expr",
        "priority": "P3",
        "note": "可选 NPC 表情差分。默认不执行；只有用户或代码 Agent 指定 KAO 立绘编号 portraitIds（0..127，不要与 charId 混淆，必须经 draw_portrait 事件的 portraitId 或看 kaolist 核对）后生成。每个 portraitId 建议 1 次 2x2 四情绪图集（成本 1 次/NPC）或 4 次单图（成本 4 次/NPC）。键名与现有 expr_00..05_* 完全一致：expr_<pid>_{angry,determined,happy,shocked}.webp。",
        "portraitIds": [],
        "promptTemplatePerPortraitId": (
            "Using the reference portrait ONLY for this character's exact face identity, hairstyle, hair color, facial hair, "
            "skin tone, hat and clothing, paint a clean 2x2 grid of FOUR consistent chest-up Renaissance oil portrait "
            "expressions of the SAME person on a completely flat pure #FF00FF magenta background. Grid layout with exact "
            "straight divisions at 50% width and 50% height, equal square cells: top-left = angry frown; top-right = "
            "determined resolute expression; bottom-left = warm happy smile; bottom-right = shocked wide eyes and open "
            "mouth. Keep identical head size and centered position inside EACH cell with 8 percent margin from cell "
            "borders so no hair, hat or shoulder crosses into an adjacent cell. Soft painted portrait style matching "
            "classical Renaissance oil busts. NO grid lines drawn, NO borders, NO text, NO labels, NO watermark, NO logo."
        ),
    }

    # Global uniqueness checks
    all_keys = [it["key"] for it in catalog_items]
    assert len(all_keys) == len(set(all_keys)), "duplicate keys in catalog_items"
    for it in catalog_items:
        for p_key in ("refPng", "styleRefPng"):
            if p_key in it:
                assert os.path.isfile(os.path.join(ROOT, it[p_key])), f"missing {p_key} file {it[p_key]}"
        assert it["key"] not in BLACKLIST_KEYS

    catalog = {
        "plan": "PLAN_NB3_ALL_REMAINING.md",
        "version": "2026-12-24",
        "note": "All remaining Nano Banana 3 asset opportunities after C1(27) + C2(6) M2 completion. Items here are all NOT yet generated. Keys G1/S1/C4/E1/D1/I1 never collide with existing 100 OIL_CATALOG keys (R1 explicitly overwrites 2 existing keys with backup).",
        "batches": batch_defs,
        "optionalNpcExprTemplate": n1_template,
        "discoveryMapping": {
            "note": "100 official discoveries (COLONY.DAT 100x177B) mapped to 85 KAO small discovery art slots s=0..84 (assetKey discovery_XX). Original code at 2E09:6710 reads COLONY record byte 15 as s and 0x7D4C draws KAO LS11 block (s + 128).",
            "items": disc_map_rows,
        },
        "itemIconMapping": {
            "note": "Item icon category is byte at DGROUP[0x8248 + itemId*20 + 15] (verified by disassembly at lcall site body 0x293B9: mov bl,[si+0xf]; add bx,0x55; lcall 7D4C -> KAO block 128 + (85 + iconCat)). iconCat 0..42 -> assetKey item_icon_XX.",
            "byIconCat": [
                {
                    "iconCat": cat,
                    "assetKey": f"item_icon_{cat:02d}",
                    "itemIds": sorted(iid for iid, _ in items_by_cat[cat]),
                }
                for cat in range(43)
            ],
        },
        "blacklistKeys": sorted(BLACKLIST_KEYS | {f"story_g_{b}" for b in GRAPH_ALREADY_DONE_C2}),
        "items": catalog_items,
    }
    with open(os.path.join(OUT_ROOT, "catalog.json"), "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=1)

    # Standalone blacklist / do-not-generate reference note for external agents
    do_not = [
        "# 防误烧清单：以下素材绝对不要用 Nano Banana 3 重画（NO NB3 quota）",
        "",
        "以下素材要么已经有成品 NB3 资产且已接线，要么是纯文字/LOGO/字库/UI 底框/动画贴片，要么已被启动链跳过或由代码组件解决。外部生图 Agent 在跑任何批次前先核对本文件。",
        "",
        "## 1. 已经有 NB3 成品，严禁重画",
        "- **C1 剧情 CG 27 张**：`story_ev_01` ～ `story_ev_27`（对应 `EVENT0..6.DAT` 全部 32 个源块 MD5 去重）——已全部入库 `scenes/` 并完成 M2 接线。",
        "- **C2 公共叙事 CG 6 张**：`story_g_57`, `story_g_58`, `story_g_59`, `story_g_61`, `story_g_63`, `story_g_64`（`GRAPH.DAT` 块 57,58,59,61,63,64）——已全部入库 `scenes/` 并完成 M2 接线。",
        "- **角色立绘 128 张**：`kao_00` ～ `kao_127`（`KAO.LZW` 前 128 个 64×80 块）——已全部入库 `portraits/`，128/128 零缺失。",
        "- **主角表情差分 24 张**：`expr_00..05` × `{angry,determined,happy,shocked}`（6 主角已有）。",
        "- **城镇油画全景 46 幅**（共 138 个 POM WebP）：`lisbon` + 24 座 override 专属城市画 + 18 张区域变体 + 4 张补给村画（`supply_village_west/arid/east/newworld`）——全部已在 `TOWN_CITY_OVERRIDES` / 区域池生效。",
        "- **室内与场景油画 21 张**：`title`、`duel_deck`、`event_ocean`、12 类设施室内、7 张旧 `story_*` 关键词正则背景（仍在非 C1 回退分支使用）。",
        "- **单挑姿势精灵 16 张**：`duel/` 下玩家 8 姿势 + 敌方 8 姿势（双方 idle/slash/thrust/heavy/parry/dodge/hit/down 已齐）。",
        "- **海上精灵 36 个**：7 文化区港口精灵、5 方向船精灵、16 种通用船壳 hull、3 种炮战特效。",
        "",
        "## 2. 原版文件里绝不能当画重画的块",
        "- **KOEI LOGO**：`GRAPH.DAT` 块 **60**（key `story_g_60` 严禁出现）与 `ENDGRP.DAT` 块 **57**（key `end_cg_57` 严禁出现）——商业 LOGO 像素标志，用 NB3 画既侵权又毁原品牌。",
        "- **版权文字块**：`ENDGRP.DAT` 块 **58**（`©1993 KOEI CO.,LTD. / MADE IN JAPAN` 像素字）——结局页版权行应改用 HTML 排版文字呈现。",
        "- **Staff Roll 像素日文人名表**：`ENDGRP.DAT` 块 **54, 55**（竖排/横排日文制作人员名单像素字）——结局演职员表用 HTML 字幕 + 背景音乐呈现，不要用 NB3 仿画日文像素字（必糊且不可读）。",
        "- **结束字样**：`ENDGRP.DAT` 块 **53**（`Fin` 花体字）——用字体排版即可，无需花配额。",
        "- **结局微动画局部贴片（约 37 块）**：`ENDGRP.DAT` 的 `8, 9`（灯火辉光局部）、`12,13,14,17..22,24..29,31..36,39..44,47..52`（角色眼睛眨动三帧、烛火火苗跳动三帧等）——这些是叠在大插画上的像素级局部动画补丁，单画它们没有独立画面意义；NB3 油画结局画完整静态大场景即可，若要微动画属于纯代码特效。",
        "- **UI 底框与羊皮框**：`GRAPH.DAT` 块 `0, 1, 4, 5, 22, 23, 24, 26, 62`（窗框、4×4 空图标框、黑内框背景、羊皮卷轴框、深色顶饰、窄信息栏、字条位图）——重制面板用黄铜 CSS 组件绘制，不需要 NB3。",
        "- **装饰地图外框 / 世界地图框**：`GRAPH.DAT` 块 `25`（木框世界地图底图）与 `GRAPH2.DAT` 块 `1`（彩绘花纹地图外框）——重制海上主画面由 `seaRenaissanceRenderer.ts` 实时油画海图渲染；`GRAPH2` 块 `0` 与 `GRAPH` 块 `0,62` 为图案/位图条数据。",
        "- **`GRAPH.DAT` 块 `2, 3`**：由特殊加载器 `sub_0000_5A91` 装入 EMS 的全屏海图/底图（不是 `5B5D` 常规插画）——重制海图已油画实时渲染，无需重画。",
        "- **`GRAPH.DAT` 块 `6..21`（16 张设施 NPC 小插画）**：反汇编 `0000:8EE9 lea bx,[si+6]` 证实为按设施槽位画的 136×112 设施 NPC 小插画——重制设施顶菜单已用全屏 NB3 设施室内油画覆盖，不缺失；若未来做设施 NPC 侧栏头像装饰，可直接复用现有 `kao_*.webp` 立绘（0 NB3）。",
        "",
        "## 3. 已被重制替代或跳过的原版图形档案",
        "- **单挑像素精灵档案 `IAP1..6.LZW`（每个主角 35 块）与 `IAE1.LZW`（敌方 35 块）**：由 `duel_setup` 调用函数 `0FEA:2772` 加载（`DGROUP[0xAFA]` 文件名模板 `C:IAP*.LZW`），是 DOS 单挑人物逐帧像素动作——重制 `duelRenderer` 已用 NB3 单挑油画精灵替代，不用重画。",
        "- **开场片头档案 `OPGRAPH.LZW`（14 块，属 `OPEN.EXE`）**：重制 autoexec 刻意跳过 `KOUKAI2.COM` 与 `OPEN.EXE`（`UW2TRACE.COM → FMDRV.COM → MAIN.EXE` 直启 2.8s 进标题），玩家路径根本不经过片头动画，不需要 NB3。",
        "- **`TRANSIT.DAT`**：读作 48×48 纹章/旗帜小图标（偏移 `type*0x480+0x1980`）与 3 色小标签图标，属于 UI 小图标，不需要 NB3（纯 CSS/SVG 绘制或复用现有素材）。",
        "- **`CHAR.LZW`（字库）、`PORTCHIP.LZW`（瓦片地图芯片）、`1.PAT/2.PAT`**：点阵字与地形瓦片芯片，不是独立插画；城镇已由油画全景覆盖，不用 NB3。",
        "- **`MONSTER.DAT`**：40 条 5 字节的海上特殊舰队/怪物事件坐标数据（`x,y,type`），非图像文件。",
        "- **`SNR0..6.DAT` / `SNR0..6.MES`**：剧本字节码（SNDT）与对话文本，非图像文件。",
        "",
        "## 4. 绝对不要用 NB3 解决的纯代码 / 纯量图问题（0 NB3）",
        "以下问题即使画了图也不会自动好，必须由代码 Agent 处理（不要派给生图 Agent）：",
        "1. **12 张已有背景热点表缺失**：`TOWN_HOTSPOTS_BY_BACKDROP` 只有 33 条 + `lisbon` 默认表，剩 12 张背景（`city_istanbul, city_london, city_alexandria, city_venice, city_kochi, city_nagasaki` 与 `region_1_mideast, region_2_africa, region_3_india, region_4_seasia, region_5_eastasia, region_6_newworld`）仍套用里斯本热点——纯量图填 `(leftPct, topPct)` 坐标即可，0 NB3。",
        "2. **补给村文化区恒为 0**：`model.ts` `readHud()` 的 `cultureRegion` 只在 `portIndex < 100` 赋值，导致 30 个补给村都显示 `supply_village_west`——补读 `pn[0x15] & 7` 即可让现有 4 张画正确分流，0 NB3。",
        "3. **造船厂改造、人员清单、船坞、买卖表格等 DOS 像素子画面**：属于 `list_menu` / `character_select` / `592A` 数字键盘通用组件（需写 `ListPicker` / `NumberPadDialog` 等 DOM 组件），不是缺背景画。",
        "4. **P0 战后命名网格误跳新游戏选将软锁、海战选格窗 `charSelectActive` 回退、单挑招式严格绑定、道具/船员数值显示**：全部是代码逻辑/状态观测修复，0 NB3。",
        "5. **结局链路断裂（`END.EXE` 不被拉起）**：纯代码/TSR 与 autoexec 问题（见 `PLAN_NB3_ALL_REMAINING.md` 第 5 节 E1 接线前置说明），画好 E1 素材后由代码侧完成结局画廊接线。",
    ]
    with open(os.path.join(OUT_ROOT, "DO_NOT_GENERATE.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(do_not) + "\n")

    # Print summary
    counts = {b["id"]: b["count"] for b in batch_defs}
    print("Built catalog.json with total fixed items:", len(catalog_items))
    print("Batch counts:", counts)
    p0 = sum(b["count"] for b in batch_defs if b["priority"] == "P0")
    p1 = sum(b["count"] for b in batch_defs if b["priority"] == "P1")
    p2 = sum(b["count"] for b in batch_defs if b["priority"] == "P2")
    print(f"P0={p0}, P1={p1}, P0+P1={p0+p1}, P2={p2}, P0+P1+P2 total={p0+p1+p2} (+ optional R1={len(r1_keys)} and N1 per selected NPC)")
    print("All keys unique:", len(all_keys) == len(set(all_keys)), "non-overlap with existing except R1:",
          sorted(k for k in all_keys if k in existing_keys) == sorted(r1_keys))
    return 0


if __name__ == "__main__":
    sys.exit(main())
