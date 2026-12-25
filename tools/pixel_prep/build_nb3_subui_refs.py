#!/usr/bin/env python3
"""Offline, zero-emulator builder for sub-screen / facility NB3 art reference images & catalog.

Source of references (read-only, NEVER launches DOSBox):
  - GRAPH.DAT blocks 6..21 (16 facility keeper portraits 136x112) decoded offline via a pure-Python
    implementation of MAIN.EXE's 0000:0BCC planar Write-Mode-0 graphic bytecode interpreter.
  - GRAPH.DAT block 27 (640x400 tavern gambling hall background, drawn by 酒店 賭博 handler 1FD9:7701
    at 1FD9:778B with BX=0x1B, AX=0, DX=0), decoded clean WITHOUT the overlaid menu window.
  - 16-color palette recovered from real existing DOS VGA screenshots in out/ui_gap_audit/ (pixel-aligned).

Outputs:
  - tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_00.png .. keeper_15.png  (408x336 ref PNGs)
  - tools/pixel_prep/nb3_subui_refs/n6_gamble_bg/gamble_hall.png                    (1280x800 ref PNG)
  - tools/pixel_prep/nb3_subui_refs/catalog.json                                    (110 items in 7 batches)

All 110 item `prompt` fields are complete, ready-to-send Nano Banana 3 prompts (no external assembly needed).
When item["refPng"] is present, pass that image together with item["prompt"] as image-to-image reference.
When item has no "refPng", send item["prompt"] as a pure text-to-image request.

Usage:
  python3 tools/pixel_prep/build_nb3_subui_refs.py
  python3 tools/pixel_prep/process_nb3_all_remaining.py --catalog tools/pixel_prep/nb3_subui_refs/catalog.json --init-manifests
"""
from __future__ import annotations

import json
import os
import struct

import numpy as np
from PIL import Image

ROOT = os.environ.get("UW2_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
GRAPH_PATH = os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2", "GRAPH.DAT")
OUT_ROOT = os.path.join(ROOT, "tools", "pixel_prep", "nb3_subui_refs")
PUBLIC_REN = os.path.join(ROOT, "game", "public", "assets", "renaissance")

# Exact 16-color DAC palette recovered offline by aligning decoded pixels with existing VGA screenshots
# out/ui_gap_audit/08_tavern_gamble_menu_36_dos.png (block 27 at screen (0,40)) and keeper screenshots at (104,56).
PAL16 = [
    (0, 0, 0), (211, 65, 0), (211, 65, 0), (243, 162, 97),
    (0, 65, 211), (0, 162, 243), (243, 162, 97), (243, 227, 211),
    (0, 162, 97), (243, 162, 97), (162, 97, 0), (0, 0, 0),
    (211, 97, 162), (243, 227, 211), (227, 178, 81), (0, 0, 0),
]


# ---------------------------------------------------------------------------
# Pure-Python GRAPH.DAT bytecode decoder (mirrors 0000:0BCC .. 0000:0FB7)
# ---------------------------------------------------------------------------
def decode_graph_block(blocks: list[bytes], idx: int) -> tuple[int, int, np.ndarray]:
    b = blocks[idx]
    pos = 0

    def rb() -> int:
        nonlocal pos
        if pos >= len(b):
            return 0
        v = b[pos]
        pos += 1
        return v

    w = rb() | (rb() << 8)
    h = rb() | (rb() << 8)
    patterns = [rb() | (rb() << 8) for _ in range(8)]

    planes = [bytearray(65536) for _ in range(4)]
    gc = {"bitmask": 0xFF, "mapmask": 0x0F, "readmap": 0}

    def wr(addr: int, val: int) -> None:
        addr &= 0xFFFF
        bm = gc["bitmask"]
        mm = gc["mapmask"]
        for p in range(4):
            if mm & (1 << p):
                planes[p][addr] = (val & bm) | (planes[p][addr] & (~bm & 0xFF))

    gc["bitmask"] = 0xFF
    row_groups = (w + 3) >> 2
    h_rem = h
    di = 0
    steps = 0

    while True:
        st_di = di
        cx = row_groups
        while True:
            steps += 1
            if steps > 2_000_000:
                raise RuntimeError(f"graphic block {idx} step overflow at byte {pos}")
            tok = rb()
            if (tok & 0x80) == 0:
                # 0xE76 literal token: writes (tok & 7) + 1 four-pixel groups
                cnt = (tok & 7) + 1
                t = tok & 0x78
                if t == 0:
                    ax = 0
                elif t & 0x40:
                    bidx = (t >> 2) & 0x0E
                    ax = patterns[bidx // 2]
                elif t == 0x38:
                    b0 = rb()
                    b1 = rb()
                    ax = b0 | (b1 << 8)
                else:
                    k = (t - 8) >> 2  # 0..5
                    byteval = rb()
                    ax = byteval
                    if k == 0:
                        pass
                    elif k == 1:
                        d = ((byteval & 0xF0) << 4) & 0xFFFF
                        ax = ((byteval & 0x0F) | d) & 0xFFFF
                    elif k == 2:
                        dx = ((byteval & 0xFF) << 8) & 0xF000
                        ax = ((byteval & 0x0F) | dx) & 0xFFFF
                    elif k == 3:
                        ax = (ax << 4) & 0xFFFF
                    elif k == 4:
                        dx = ((byteval & 0xFF) << 8) & 0xF000
                        a = ((byteval & 0x0F) << 4) & 0xFFFF
                        ax = (dx | a) & 0xFFFF
                    elif k == 5:
                        ax = (byteval << 8) & 0xFFFF

                dx = ax & 0xF0F0
                c = dx | (dx >> 4)
                bx_ = ax & 0x0F0F
                bx_ = ((bx_ << 4) | bx_) & 0xFFFF
                b_l = bx_ & 0xFF
                b_h = (bx_ >> 8) & 0xFF
                c_l = c & 0xFF
                c_h = (c >> 8) & 0xFF
                for _ in range(cnt):
                    byte_addr = (di >> 1) + 0xC80
                    gc["bitmask"] = 0x0F if (di & 1) else 0xF0
                    gc["mapmask"] = 1
                    wr(byte_addr, b_l)
                    gc["mapmask"] = 2
                    wr(byte_addr, c_l)
                    gc["mapmask"] = 4
                    wr(byte_addr, b_h)
                    gc["mapmask"] = 8
                    wr(byte_addr, c_h)
                    di += 1
                cx -= cnt
                if cx <= 0:
                    break
            else:
                # back-reference copy tokens (0xC9E..0xE45), simulated at exact bit level in 4 planes
                cnt = (tok & 0xF) + 1
                if (tok & 0x40) == 0:
                    d = ((tok & 0x30) >> 4) + 1
                    si_g = di - d
                else:
                    d_groups = ((tok & 0x30) + 0x10) * 10
                    si_g = di - d_groups
                for g in range(cnt):
                    sg = si_g + g
                    dg = di + g
                    sb_addr = (sg >> 1) + 0xC80
                    db_addr = (dg >> 1) + 0xC80
                    for pix in range(4):
                        sbit = (7 - pix) if (sg & 1) == 0 else (3 - pix)
                        dbit = (7 - pix) if (dg & 1) == 0 else (3 - pix)
                        for p in range(4):
                            bitval = (planes[p][sb_addr] >> sbit) & 1
                            if bitval:
                                planes[p][db_addr] |= 1 << dbit
                            else:
                                planes[p][db_addr] &= ~(1 << dbit) & 0xFF
                di += cnt
                cx -= cnt
                if cx <= 0:
                    break
        di = st_di + 0xA0
        h_rem -= 1
        if h_rem == 0:
            break

    arr = np.zeros((h, w), dtype=np.uint8)
    for yy in range(h):
        row_base = 0xC80 + yy * 80
        for xb in range((w + 7) // 8):
            idxb = row_base + xb
            if idxb >= 65536:
                break
            b0, b1, b2, b3 = planes[0][idxb], planes[1][idxb], planes[2][idxb], planes[3][idxb]
            for bit in range(8):
                x = xb * 8 + bit
                if x < w:
                    arr[yy, x] = (
                        ((b0 >> (7 - bit)) & 1)
                        | (((b1 >> (7 - bit)) & 1) << 1)
                        | (((b2 >> (7 - bit)) & 1) << 2)
                        | (((b3 >> (7 - bit)) & 1) << 3)
                    )
    return w, h, arr


# ---------------------------------------------------------------------------
# Prompt building blocks (complete, self-contained prompts per item)
# ---------------------------------------------------------------------------
ICON_STYLE = (
    "Paint a single isolated, museum-quality 16th-century Renaissance oil painting still-life game icon, "
    "rich oil-on-canvas brush texture, warm golden chiaroscuro lighting from upper-left, realistic material sheen "
    "(polished brass, glazed ceramic, woven silk, carved wood, forged steel), crisp readable silhouette at small UI size, "
    "centered composition with generous empty margin on all four sides."
)

FIGUREHEAD_STYLE = (
    "Paint a single isolated 16th-century Renaissance ship's figurehead: a hand-carved, painted and partially gilded "
    "polychrome wooden figurehead sculpture mounted at the front tip of a short, dark oak bowsprit mounting block "
    "(the wooden mounting beam points back and slightly down-left, so the viewer clearly sees it is a ship bow figurehead sculpture). "
    "Museum-quality Renaissance oil painting still-life rendering, dramatic chiaroscuro lighting from upper-left, visible wood grain and gilding brushwork, "
    "centered with generous empty margin around the entire sculpture."
)

BADGE_STYLE = (
    "Paint a single isolated round antique brass medallion badge emblem (a thick hammered golden-brass ring framing an "
    "oil-painted emblem scene on a dark enamel ground), museum-quality 16th-century Renaissance oil painting miniature, "
    "warm chiaroscuro lighting, crisp readable silhouette, centered with generous empty margin around the medallion. "
    "Absolutely NO letters, NO numbers, NO Roman numerals, NO text in the emblem."
)

DOOR_STYLE = (
    "Paint a single isolated miniature architectural emblem of a 16th-century building or place for a map marker icon: "
    "a compact, carefully crafted three-quarter view model-like subject with clean silhouette, rendered as a museum-quality "
    "Renaissance oil painting with rich brush texture and warm golden light, centered with generous margin on all sides. "
    "Strictly NO text on walls, NO lettered shop signs, NO flags with letters."
)

MAGENTA_RULE = (
    " Background MUST be one flat, uniform, solid pure magenta chroma-key color #FF00FF (RGB 255,0,255) filling every corner "
    "and all empty space edge-to-edge. Absolutely NO magenta/pink/fuchsia color on the subject itself, NO drop shadow on the background, "
    "NO ground plane or floor shadow, NO glowing aura outside the subject, NO rectangular tile behind the subject. "
    "STRICTLY NO text, NO letters, NO numbers, NO labels, NO watermark, NO signature, NO logo, NO border, NO frame, "
    "NO pixel art, NO anime, NO cartoon, NO 3D CGI look."
)

CARD_STYLE = (
    "Square 1:1 composition. Recompose the scene to fill a clean square frame (extend the room/wall/background naturally "
    "on the left and right where needed; keep the keeper's head, hands and signature props completely inside the frame with comfortable headroom). "
    "Museum-quality Renaissance oil painting portrait card, warm chiaroscuro candlelight/daylight, natural lifelike skin tones, "
    "rich period fabric textures, painterly oil brushwork on canvas. "
    "Strictly NO text, NO letters, NO numbers, NO captions, NO watermark, NO logo, NO frame or picture border, NO pixel grid, NO anime."
)

# 46 trade goods (goodsId 0..45 verified via DGROUP pointer table 0x728 + loop bound cmp si,0x2E at 0FEA:6912).
# Each tuple: (officialNameZh, visualDescriptionEn)
GOODS_46 = [
    ("丁香", "A small burlap pouch of dried brown clove buds spilling onto a tiny heap, with two green clove twigs and buds on top (cloves, spice Syzygium aromaticum)"),
    ("桂皮", "A neat bundle of rolled cinnamon bark quills tied with twine, with one unrolled strip of cinnamon bark beside it (cinnamon sticks)"),
    ("胡椒", "A wooden scoop overflowing with wrinkled black peppercorns on a small mound of peppercorns, with a green pepper vine sprig"),
    ("肉豆蔻", "Two nutmeg seeds (one whole dark brown seed in a cracked shell, one halved showing marbled interior) wrapped in a bright lacy red mace aril (nutmeg and mace spice)"),
    ("甘椒", "A small carved wooden bowl full of brown dried allspice berries (pimento berries) with a sprig of glossy green allspice leaves"),
    ("生薑", "A cluster of knobbly fresh golden-brown ginger rhizome roots with one cut slice showing pale yellow flesh"),
    ("煙草", "A bundle of cured golden-brown tobacco leaves tied with twine and a rolled tobacco leaf cigar-shaped plug, colonial trade bale feel"),
    ("茶葉", "A small glazed dark porcelain tea caddy jar with lid removed revealing dried dark green tea leaves, a few loose leaves on a tiny wooden tea scoop"),
    ("咖啡", "A small burlap sack of roasted coffee beans with roasted beans spilling out and a pair of bright red coffee cherries with green leaves"),
    ("可可子", "Several ribbed oval cacao pods (one cut open showing white pulp and brown cacao beans) with loose fermented cocoa beans beside them"),
    ("砂糖", "A conical brown sugar loaf wrapped partly in paper with jagged crystalline white-brown sugar crystals spilling from a small wooden cone"),
    ("乳製品", "A round wax-rinded cheese wheel (one wedge cut showing pale creamy interior) and a small wooden butter churn tub with a pat of butter"),
    ("魚肉", "Two plump silvery-blue salted/preserved fish (mackerel or herring) laid on a bed of coarse sea salt and bay leaves on a small wooden fish crate"),
    ("穀類", "A bulging woven burlap grain sack tied at the neck with golden wheat stalks and spilled barley/wheat grains spilling from its mouth"),
    ("橄欖油", "A classic Mediterranean terracotta amphora oil jar with two curved handles and a green olive branch with dark olives leaning against its base"),
    ("葡萄酒", "A small oak wine barrel cask lying on its side with dark iron hoops and a glass goblet of deep red wine with a bunch of purple grapes"),
    ("岩鹽", "Coarse translucent white rock-salt crystals heaped in a small wooden salt measure with a chunk of natural pinkish-white rock salt"),
    ("絲綢", "A folded bolt of lustrous raw Chinese silk fabric in rich ivory-gold and crimson sheen with soft heavy drapery folds, no pattern text"),
    ("木棉", "A fluffy pile of white kapok / raw cotton fiber bolls bursting open from brown seed pods spilling out of a small woven basket"),
    ("羊毛", "A plump freshly shorn fleece of creamy raw sheep's wool bound with twine beside a drop spindle with spun yarn"),
    ("黃麻", "A coarse coil of raw golden jute fiber strands and a small bale of rough woven burlap sacking cloth bound with cord"),
    ("棉織品", "A folded stack of plain woven cotton calico cloth bolts in off-white and soft natural cream shades with crisp folded edges"),
    ("絲織品", "A rolled bolt of luxurious woven damask silk brocade fabric with intricate subtle floral woven sheen (pure floral pattern only, no letters)"),
    ("毛織品", "A folded heavy woolen cloth bolt in deep crimson red and warm russet tones with thick soft wool texture and fringed woven edge"),
    ("天鵝絨", "A draped roll of deep royal purple and crimson plush silk velvet fabric showing rich soft pile and dramatic folds with sheen"),
    ("麻布", "A folded bolt of coarse natural beige linen flax fabric with visible woven flax texture and loose frayed threads"),
    ("珊瑚", "A branching specimen of precious Mediterranean red coral with natural tree-like branches mounted on a small polished wooden base"),
    ("琥珀", "Several glowing honey-golden translucent amber nuggets, one large polished cabochon with a tiny ancient leaf inclusion inside"),
    ("象牙", "Two curved creamy-white carved ivory tusks with visible grain bound with a thin brass band, one short carved ivory figurine blank beside them"),
    ("珍珠", "A string of lustrous white and cream natural Oriental pearls looped loosely out of an open mother-of-pearl oyster shell"),
    ("玳瑁甲", "Overlapping polished tortoiseshell plates (carapace scutes) with rich mottled amber-brown and golden tortoiseshell pattern, glossy surface"),
    ("黃金", "Several heavy cast gold bullion ingots stacked in a small pyramid with a few stamped unmarked plain gold bars and raw gold nuggets"),
    ("白銀", "Several heavy cast silver bullion ingots stacked neatly with natural tarnish sheen and a few raw silver ore nuggets"),
    ("銅礦石", "A cluster of rough green-malachite and metallic copper ore rocks with gleaming native copper veins in a small ore chunk pile"),
    ("錫礦石", "Rough dark grey tin ore chunks and several small dull-silver cast tin ingots stacked together"),
    ("鐵礦石", "Dark reddish-brown hematite iron ore rocks mixed with rough forged grey pig-iron bars in a small pile"),
    ("美術品", "A small classical painted miniature Renaissance canvas propped on a tiny wooden easel beside a marble bust statuette and gilded frame corner"),
    ("絨毯", "A rolled oriental Persian knotted wool carpet with rich crimson, indigo and gold geometric medallion carpet weave, tied with cord"),
    ("麝香", "A small carved dark-wood musk pod and an ornate little porcelain musk jar with amber aromatic musk resin cakes on a tiny dish"),
    ("香水", "A cut-crystal glass perfume flacon with a gilded stopper beside a small flower blossom essence bowl and a stoppered amber glass scent bottle"),
    ("玻璃球", "A small wooden bowl overflowing with lustrous Venetian Murano glass trade beads in cobalt blue, emerald, amber and milky white colors"),
    ("染料", "Stacked dry indigo blue dye cakes beside a small ceramic pot of vivid crimson madder dye paste and a folded strip of freshly dyed blue cloth"),
    ("陶瓷器", "A blue-and-white glazed porcelain vase with floral glaze motif (no letters) beside a cream glazed stoneware plate"),
    ("玻璃器皿", "An elegant delicate Venetian blown glass goblet with a gilt rim beside a clear glass carafe decanter with graceful curved stem"),
    ("武器", "An open wooden munitions trade crate packed with bundled steel sword blades, musket barrels and pike heads bound with straw (bulk arms cargo crate, NOT a single handheld sword)"),
    ("木材", "A tight stack of rough-cut squared pine and oak timber logs lashed with heavy hemp rope showing pale cut tree-ring end grain (raw timber logs)"),
]

# 6 supply / currency / cargo icons
SUPPLY_6 = [
    ("supply_water", "水（船用淡水补给）", "A stout coopered oak water barrel with iron hoops and a wooden spigot bung, a folded dark blue cloth cover tied over its top lid (drinking water cask)"),
    ("supply_food", "糧食（船用口粮补给）", "A ship's food ration set: a burlap sack of hardtack biscuits with round crackers stacked on top, a small wooden salted-pork keg and a wheel of ship's cheese"),
    ("supply_material", "資材（修船器材补给）", "A shipwright's repair material bundle: neatly stacked planed oak ship planks bound with cord, a coiled ball of oakum hemp caulking rope and a small pile of forged iron ship nails on top"),
    ("supply_ammo", "砲彈（火炮弹药补给）", "A neat pyramid of dark cast-iron round cannonballs beside a small wooden gunpowder barrel with a brass-banded lid"),
    ("gold_coin", "金幣（金幣货币）", "A small stack of gleaming 16th-century Spanish escudo / Venetian ducat gold coins with plain embossed profile relief (no readable letters) and a tied small leather coin purse spilling a few gold coins"),
    ("cargo_crate", "貨箱（海运通用货箱）", "A sturdy closed wooden maritime shipping crate with diagonal iron corner braces and coarse hemp rope sling handles (plain generic cargo box, NOT a jewelry box)"),
]

# 17 figureheads (DGROUP pointer table 0x93C indices 1..17; index 0 is empty '' = no figurehead).
# Characters 1/3/13 cross-verified (海獸/獨角獸/珍獸).
FIG_17 = [
    (1, "海獸", "a fierce sea monster figurehead carved as a snarling scaled sea-serpent head with curling fish body fins, open jaws and gilded eyes"),
    (2, "船長", "a proud Renaissance sea captain figurehead bust wearing a plumed hat and braided coat collar, stern bearded face, painted and gilded"),
    (3, "獨角獸", "a classical rearing unicorn figurehead (white horse-like head and arched neck with flowing mane and one long spiraled ivory horn on its forehead), white paint and gold leaf"),
    (4, "獅子", "a rampant heraldic lion head and forepaw figurehead with carved flowing mane, open roaring jaws, gold leaf and warm ochre paint"),
    (5, "鷹", "a soaring imperial eagle figurehead with spread carved feathered wings swept backward, hooked beak and sharp carved eyes, painted brown and gilded"),
    (6, "偉人", "a classical bearded philosopher or great conqueror figurehead bust with laurel wreath crown on his head and draped Roman-style toga folds"),
    (7, "海神", "the sea god Neptune (Poseidon) figurehead bust with long flowing seaweed-like beard, wavy hair and a small trident scepter held beside his shoulder, teal and gold polychrome"),
    (8, "海龍", "an East-meets-West heraldic sea dragon figurehead with long sinuous neck, horned dragon head, whiskers and crested scaled spine, emerald green and gold paint"),
    (9, "天使", "a serene guardian angel figurehead with youthful face, curled hair and two large swept-back feathered angel wings, soft ivory paint and gold leaf"),
    (10, "女神", "a classical Greco-Roman goddess figurehead bust (Venus/Juno style) with graceful veiled hair in chignon, serene face and flowing draped gown folds, ivory and rose-gold polychrome"),
    (11, "財寶", "a treasure chest figurehead carving overflowing with sculpted gold coins, goblets, gemstones and a small carved crown spilling over the lid, heavy gold leaf accents"),
    (12, "土人", "a stylized carved indigenous tribal ancestor figurehead in 16th-century European carving style with geometric carved headdress feathers and carved tribal tattoo-like geometric lines (wooden sculpture only, respectful museum artifact style, ochre and black pigment)"),
    (13, "珍獸", "an exotic mythical precious beast figurehead (a winged griffin-like creature with eagle beak, feathered ears and lion mane), royal blue and gilded polychrome wood"),
    (14, "植物", "an ornate baroque acanthus leaf, olive branch and grapevine scrollwork figurehead carving with curling leaves and grape clusters, lush green and gilded accents"),
    (15, "遺跡", "an ancient classical ruin figurehead carving featuring a fluted broken Corinthian column capital, a small temple pediment fragment and an engraved blank stone tablet (no letters), weathered marble-ivory and gold paint"),
    (16, "怪物", "a grotesque fantasy monster / gargoyle demon figurehead with curved horns, bat-like wing ears, bared sharp fangs and fierce scowling brow, dark crimson and black paint with gilded fangs"),
    (17, "自然", "a flowing allegorical 'Nature' figurehead carving combining swirling ocean waves, sea shells, a starfish and intertwined leaves and blossoms in harmony, sea-green, pearl-white and soft gold polychrome"),
]

# 12 skill & attribute badges in DGROUP pointer table 0x8EC exact order (0..4 = 5 skills; 5..11 = 7 character attributes).
SKILL_ATTR_12 = [
    (0, "skill", "測量", "a brass theodolite / surveyor's quadrant instrument and a brass astrolabe resting over a rolled parchment survey map (no lines of text)"),
    (1, "skill", "地圖製作", "a brass drafting compass/divider, a feather quill and an ink pot beside a rolled blank parchment coastal chart"),
    (2, "skill", "砲術", "a small bronze muzzle-loading cannon barrel with two iron cannonballs and a brass gunner's quadrant ranging instrument"),
    (3, "skill", "會計", "a leather-bound open merchant ledger book with blank pages (no letters), a brass balance scale and a small stack of gold coins with a quill pen"),
    (4, "skill", "交涉", "two clasped hands in a firm handshake emerging from velvet and brocade sleeves above a sealed parchment scroll with a red wax seal and an olive branch"),
    (5, "attr", "統禦力", "a commander's baton (marshal's baton) crossed with a ceremonial officer's sabre in front of a red command pennant and a gilded lion helm"),
    (6, "attr", "航海術", "an eight-spoke wooden ship's helm wheel with brass hub beside a brass pocket compass and a coiled mooring rope"),
    (7, "attr", "知識", "a stack of three leather-bound scholarly books with brass clasps topped by an open blank book and a burning candle in a brass holder"),
    (8, "attr", "直覺", "a brass spyglass telescope pointing upward toward a bright eight-pointed golden star and crescent moon on a deep night-blue enamel ground"),
    (9, "attr", "勇氣", "a golden lion rampant shield crest flanked by two upright crossed swords over a small flame of courage"),
    (10, "attr", "劍術", "two crossed Renaissance rapier swords with swept brass hilts over a steel fencing buckler shield"),
    (11, "attr", "魅力", "a golden laurel wreath encircling a single red rose blossom and a lustrous pearl drop jewel"),
]

# 12 door map/location icons (MENU.DAT record 58 items 0..11, doorIndex 0..11)
DOOR_12 = [
    (0, "市集", "an open-air covered market exchange hall with a grand arched stone loggia and small colorful cloth merchant stalls in front (marketplace building)"),
    (1, "酒店", "a lively half-timbered tavern house with a hanging wrought-iron signboard displaying ONLY a carved wooden beer tankard symbol (no letters), warm glowing windows"),
    (2, "造船廠", "a waterfront shipwright shipyard shed with a half-built wooden ship hull skeleton on wooden slipway stocks and timber logs beside a wooden crane"),
    (3, "港", "a stone harbor pier and quay with a small square stone harbor watchtower/lighthouse, wooden bollards and a moored merchant carrack ship beside the pier"),
    (4, "旅店", "a cozy multi-story Renaissance coaching inn with an arched courtyard gateway, timber balconies and a hanging inn sign bearing only a simple key and bed carving (no letters)"),
    (5, "皇宮", "a grand Renaissance royal palace with symmetrical white stone facade, arched colonnade, central pediment and small golden cupola dome"),
    (6, "事務所", "a formal Renaissance merchant guildhall / office building with stone pilasters, tall arched windows, a small bell gable and ledger scroll crest (no letters)"),
    (7, "非玩家", "an ordinary private 16th-century townhouse residence with a modest wooden front door, small shuttered windows and a low courtyard wall gate (humble private house, not a shop or castle)"),
    (8, "銀行", "a solid imposing stone Renaissance bank building with heavy fortified iron-barred arched door and a small carved balance-scale relief emblem above the entrance (no letters)"),
    (9, "商店", "a charming Renaissance general goods and equipment shop front with a wooden display counter outside showing a small barrel, a chest and folded cloth (shop front, no letters)"),
    (10, "教會", "a Renaissance church chapel with a bell tower campanile, a Christian cross on top of the pediment and arched stained-glass style window"),
    (11, "占卜師", "a small mysterious domed fortune-teller pavilion with deep purple velvet drapery curtains, a crescent moon and star finial on the dome, and a glowing crystal ball on a small tripod table outside"),
]

# 16 keepers: slotSi 0..15 -> GRAPH.DAT block 6..21. Descriptions visually verified from decoded pixel renders
# and cross-matched against real screenshots (06_market, 07_tavern, 01_shipyard, 09_bank, 21_guild).
KEEPER_16 = [
    (0, 0, "市集掌柜（胖商人）", "A portly middle-aged European merchant shopkeeper with dark hair and a trimmed beard, wearing a loose linen shirt with a leather vest and a white lace collar cravat, gesturing with open welcoming hands across a wooden market counter; behind him are shelves and sacks of trade goods and hanging wares."),
    (1, 1, "酒店侍者 / 酒保", "A friendly tavern keeper / bartender in a blue head cap and white apron over a dark vest, pouring a drink from a bottle behind a polished wooden bar counter with pewter beer tankards; behind him wooden bar shelves with wine barrels and bottles."),
    (2, 2, "造船廠匠师（监造工头）", "A sturdy shipyard master shipwright wearing a rust-red cloth headband, open-collared linen shirt and a heavy leather work apron, rolled-up sleeves showing muscular forearms, standing in front of a wooden ship hull under construction with timber planks and rigging ropes."),
    (3, 3, "港务职员 / 港口接待人", "A sharp-featured young harbor official or port clerk with dark shoulder-length hair and a dark cape over a doublet, standing on a wooden harbor quay in front of a stone customs warehouse wall with coiled ropes and moored rigging behind him."),
    (4, 4, "旅店老板娘", "A warm smiling middle-aged innkeeper woman with long wavy auburn hair, wearing a crisp white apron over a blue-grey dress, carrying a round wooden serving tray with a small pitcher and cup; behind her an inn dining room with wooden windows and shelves."),
    (5, 5, "皇宮接待武官", "A stern palace guard captain / royal usher with a plumed dark hat, polished steel breastplate armor, red sash and velvet cape, hand resting near his sword hilt; behind him grand stone palace columns and an arched stone staircase."),
    (6, 6, "事務所 / 公会职员", "A bespectacled middle-aged guild clerk with round wire spectacles, dark soft cap and neat brown beard, wearing a brown-grey wool robe, seated at a wooden office desk with parchment ledgers; behind him tall shelves stacked with bound books and document bundles."),
    (7, 7, "非玩家住宅主人", "An ordinary 16th-century townsman householder with short grey-flecked hair in a dark leather jerkin over an ochre shirt, standing respectfully in the open doorway of his timber-and-brick private house with a staircase behind him."),
    (8, 8, "銀行账房先生", "A prim, clean-shaven bank accountant with neatly combed dark hair, wearing a black formal doublet with a wide starched white falling band collar, seated at a writing desk holding a white quill feather pen beside an open ledger, a money bag and brass weights; behind him wooden pigeonhole cabinets with ledgers."),
    (9, 9, "商店装备掌柜", "A knowledgeable equipment and instrument merchant with thin-rimmed spectacles and short grey-brown hair, wearing a dark blue doublet with white collar, standing beside a shop counter with a terrestrial globe, brass instruments and a hanging brass lamp, shelves of wares behind him."),
    (10, 10, "教會神父", "A kindly elderly Catholic priest with white hair and clean shaven or lightly stubbled face, wearing a long black cassock with a white surplice collar and a small cross pendant, hands gently clasped in blessing; behind him a church altar rail and tall Gothic stained-glass windows with a cross."),
    (11, 11, "占卜師少女（水晶球）", "An exotic, mysterious young Romani / Mediterranean fortune-teller woman wearing a patterned headscarf, gold hoop earrings, layered necklaces and flowing dark shawls, gazing intently into a clear crystal ball resting between her hands on a small table; dark candlelit mystical tent background with warm amber highlights."),
    (12, 12, "酒吧女郎 / 貴婦人", "A glamorous, charming Renaissance bar lady / courtesan with dark curled hair, jeweled hair ornament, pearl earrings and necklace, wearing a rich low-cut blue silk velvet gown with puffed sleeves, one hand resting gracefully on her chest and a welcoming smile; warm candlelit tavern alcove background."),
    (13, 13, "服飾 / 雜貨女掌柜", "A friendly young shopkeeper woman in a neat linen cap, white apron and pastel blouse over a bodice, standing behind a wooden counter draped with folded fabrics and small haberdashery goods, shelves with cloth bolts behind her."),
    (14, 14, "教會特殊來客（拱廊老者）", "A weathered elderly pilgrim / traveler with a long grey beard, wearing a worn brown cloak and carrying a cloth bundle on his back, standing under a stone church arcade archway looking humble and earnest."),
    (15, 15, "國王 / 君主", "A regal 16th-century European king / sovereign wearing a jeweled golden crown, an ermine-trimmed crimson velvet cape over an ornate brocade doublet and a jeweled chain of office, seated or standing majestically; behind him a throne room with upright halberd-bearing royal guards and ceremonial banners."),
]


def build() -> None:
    raw = open(GRAPH_PATH, "rb").read()
    nb = struct.unpack_from(">I", raw, 0)[0] // 4
    offs = [struct.unpack_from(">I", raw, 4 * i)[0] for i in range(nb)] + [len(raw)]
    blocks = [raw[offs[i]:offs[i + 1]] for i in range(nb)]

    os.makedirs(OUT_ROOT, exist_ok=True)
    items: list[dict] = []
    batches: list[dict] = []

    def add_batch(bid: str, priority: str, kind: str, desc: str) -> None:
        batches.append({
            "id": bid,
            "priority": priority,
            "kind": kind,
            "count": 0,
            "description": desc,
            "nb3Calls": 0,
        })

    def finalize_batch_counts() -> None:
        from collections import Counter
        c = Counter(it["batch"] for it in items)
        for b in batches:
            b["count"] = c[b["id"]]
            b["nb3Calls"] = c[b["id"]]

    # ---- N1: 46 trade goods alpha icons ----
    bid = "n1_goods46"
    add_batch(bid, "P0", "alpha", "46 种市集贸易商品油画透明图标（goodsId 0..45，DGROUP 0x728 指针表 + 0FEA:6912 cmp si,0x2E 铁证）")
    for gid, (zh, en) in enumerate(GOODS_46):
        k = f"goods_icon_{gid:02d}"
        prompt = (
            f"Using NO other subject than the one specified below, {ICON_STYLE} "
            f"Subject (official in-game trade commodity '{zh}', goodsId {gid}): {en}.{MAGENTA_RULE}"
        )
        items.append({
            "key": k,
            "batch": bid,
            "priority": "P0",
            "kind": "alpha",
            "outSub": "icons",
            "maxSide": 256,
            "titleZh": zh,
            "rawOutPng": f"out/nb3_raw/{bid}/{k}.png",
            "manifest": f"out/nb3_raw/{bid}/manifest.json",
            "prompt": prompt,
            "meta": {"goodsId": gid, "nameZh": zh, "visualEn": en},
        })

    # ---- N2: 6 supply & currency icons ----
    bid = "n2_supply6"
    add_batch(bid, "P1", "alpha", "补给四类（水/糧食/資材/砲彈）+ 金币 + 通用海运货箱，共 6 个透明油画图标")
    for k, zh, en in SUPPLY_6:
        prompt = f"{ICON_STYLE} Subject ({zh}): {en}.{MAGENTA_RULE}"
        items.append({
            "key": k,
            "batch": bid,
            "priority": "P1",
            "kind": "alpha",
            "outSub": "icons",
            "maxSide": 256,
            "titleZh": zh,
            "rawOutPng": f"out/nb3_raw/{bid}/{k}.png",
            "manifest": f"out/nb3_raw/{bid}/manifest.json",
            "prompt": prompt,
            "meta": {"nameZh": zh, "visualEn": en},
        })

    # ---- N3: 17 figureheads alpha icons ----
    bid = "n3_figurehead17"
    add_batch(bid, "P1", "alpha", "船厂改造船首像 17 种木雕船首雕塑图标（DGROUP 0x93C 索引 1..17，0 号空槽不画）")
    for fid, zh, en in FIG_17:
        k = f"figurehead_{fid:02d}"
        prompt = f"{FIGUREHEAD_STYLE} Figurehead design (official name '{zh}', figureheadId {fid}): {en}.{MAGENTA_RULE}"
        items.append({
            "key": k,
            "batch": bid,
            "priority": "P1",
            "kind": "alpha",
            "outSub": "icons",
            "maxSide": 256,
            "titleZh": zh,
            "rawOutPng": f"out/nb3_raw/{bid}/{k}.png",
            "manifest": f"out/nb3_raw/{bid}/manifest.json",
            "prompt": prompt,
            "meta": {"figureheadId": fid, "nameZh": zh, "visualEn": en},
        })

    # ---- N4: 12 skill & attribute badges alpha icons ----
    bid = "n4_skill_attr12"
    add_batch(bid, "P2", "alpha", "5 个技能（測量/地圖製作/砲術/會計/交涉）+ 7 个能力（統禦力/航海術/知識/直覺/勇氣/劍術/魅力）黄铜徽章图标，共 12 枚")
    for tidx, grp, zh, en in SKILL_ATTR_12:
        k = f"skill_icon_{tidx:02d}"
        grp_label = "skill" if grp == "skill" else "character attribute"
        prompt = f"{BADGE_STYLE} Medallion emblem theme (official {grp_label} name '{zh}'): {en}.{MAGENTA_RULE}"
        items.append({
            "key": k,
            "batch": bid,
            "priority": "P2",
            "kind": "alpha",
            "outSub": "icons",
            "maxSide": 256,
            "titleZh": zh,
            "rawOutPng": f"out/nb3_raw/{bid}/{k}.png",
            "manifest": f"out/nb3_raw/{bid}/manifest.json",
            "prompt": prompt,
            "meta": {"tableIndex": tidx, "group": grp, "nameZh": zh, "visualEn": en},
        })

    # ---- N5: 16 facility keeper paint_card square portraits ----
    bid = "n5_keeper_cards"
    add_batch(bid, "P1", "paint_card", "GRAPH.DAT 块 6..21 对应 16 个场景人物槽（12 门掌柜 + 酒吧女郎/杂货女/特殊来客/国王）640x640 油画接待卡")
    ref_dir = os.path.join(OUT_ROOT, "n5_keeper_cards")
    os.makedirs(ref_dir, exist_ok=True)
    for slot, _blk_unused, zh, desc in KEEPER_16:
        blk = 6 + slot
        k = f"keeper_{slot:02d}"
        w, h, arr = decode_graph_block(blocks, blk)
        assert (w, h) == (136, 112), f"unexpected keeper block {blk} size {(w, h)}"
        rgb = np.array(PAL16, dtype=np.uint8)[arr]
        im = Image.fromarray(rgb).convert("RGB").resize((w * 3, h * 3), Image.Resampling.NEAREST)
        ref_rel = f"tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/{k}.png"
        im.save(os.path.join(ROOT, ref_rel))
        prompt = (
            f"Using the reference pixel illustration ONLY for the exact character identity, facial features, hairstyle, pose, "
            f"clothing cut and signature props, paint a brand-new museum-quality Renaissance oil painting portrait of: {zh}. "
            f"Character & setting description: {desc} "
            f"(Ignore the reference's 16-color pixel palette, pixelation and checkerboard dithering; use natural realistic skin tones and historically rich fabric colors). "
            f"{CARD_STYLE}"
        )
        items.append({
            "key": k,
            "batch": bid,
            "priority": "P1",
            "kind": "paint_card",
            "outSub": "keepers",
            "cardSize": 640,
            "titleZh": zh,
            "refPng": ref_rel,
            "rawOutPng": f"out/nb3_raw/{bid}/{k}.png",
            "manifest": f"out/nb3_raw/{bid}/manifest.json",
            "prompt": prompt,
            "meta": {"keeperSlot": slot, "graphBlock": blk, "titleZh": zh},
        })

    # ---- N6: 1 tavern gambling hall POM background ----
    bid = "n6_gamble_bg"
    add_batch(bid, "P1", "pom", "GRAPH.DAT 块 27 酒馆赌博群像全屏背景油画（酒店「賭博」背景，1FD9:778B BX=0x1B 绘制）")
    k = "gamble_hall"
    w, h, arr = decode_graph_block(blocks, 27)
    assert (w, h) == (640, 400)
    rgb = np.array(PAL16, dtype=np.uint8)[arr]
    ref_dir2 = os.path.join(OUT_ROOT, "n6_gamble_bg")
    os.makedirs(ref_dir2, exist_ok=True)
    Image.fromarray(rgb).convert("RGB").resize((1280, 800), Image.Resampling.NEAREST).save(
        os.path.join(ref_dir2, "gamble_hall.png")
    )
    prompt = (
        "Using the reference image ONLY for scene composition, character placement, poses, facial expressions and lighting mood "
        "(ignore its pixel grid, 16-color palette and dithering), paint a brand-new museum-quality 16th-century Renaissance oil painting "
        "wide interior illustration of a rowdy candlelit tavern gambling hall scene: six raucous 16th-century sailors, merchants and gamblers "
        "sitting around a large oval oak gambling table seen from a slightly elevated three-quarter eye-level view — a bearded man on the left in a black doublet seen from behind, "
        "a stern bald gambler, a young man in a teal bandana, a boisterous bare-chested barrel-chested gambler raising a hand of cards and holding a pewter tankard, "
        "a green-turbaned man on the right edge, and two standing onlookers in the background (a barmaid and a cloaked patron). "
        "On the table: pewter beer tankards, a glass wine bottle, a lit candle in a candlestick, scattered gold coins and small dice cup (keep the central tabletop area relatively open and uncluttered so game cards or dice UI can overlay there later). "
        "Background: rustic rough stone tavern wall with warm amber lantern light, dramatic chiaroscuro in the style of Caravaggio / Rembrandt, rich earthy browns, ochres, deep reds and warm skin tones, "
        "true Renaissance oil-on-canvas brushwork. Wide 16:9 landscape full-bleed painting (edge-to-edge scene, no black bars). "
        "Strictly NO text, NO letters, NO numbers, NO menus, NO UI boxes, NO cards with readable suit values floating in front, NO watermark, NO frame, NO pixel art, NO anime."
    )
    items.append({
        "key": k,
        "batch": bid,
        "priority": "P1",
        "kind": "pom",
        "outSub": "scenes",
        "mode": "interior",
        "titleZh": "酒馆赌局群像（賭博背景）",
        "refPng": "tools/pixel_prep/nb3_subui_refs/n6_gamble_bg/gamble_hall.png",
        "rawOutPng": f"out/nb3_raw/{bid}/{k}.png",
        "manifest": f"out/nb3_raw/{bid}/manifest.json",
        "prompt": prompt,
        "meta": {"graphBlock": 27, "drawSite": "1FD9:778B in 酒店 賭博 handler 1FD9:7701", "screenXY": [0, 0]},
    })

    # ---- N7: 12 door map/location icons ----
    bid = "n7_door_icons12"
    add_batch(bid, "P2", "alpha", "12 扇城门/设施地图与图钉小图标（MENU.DAT rec 58 前 12 项 doorIndex 0..11）")
    for didx, zh, en in DOOR_12:
        k = f"door_icon_{didx:02d}"
        prompt = f"{DOOR_STYLE} Location emblem (official door name '{zh}', doorIndex {didx}): {en}.{MAGENTA_RULE}"
        items.append({
            "key": k,
            "batch": bid,
            "priority": "P2",
            "kind": "alpha",
            "outSub": "icons",
            "maxSide": 256,
            "titleZh": zh,
            "rawOutPng": f"out/nb3_raw/{bid}/{k}.png",
            "manifest": f"out/nb3_raw/{bid}/manifest.json",
            "prompt": prompt,
            "meta": {"doorIndex": didx, "nameZh": zh, "visualEn": en},
        })

    finalize_batch_counts()

    # Integrity checks: exact counts, unique keys, no collision with existing public WebP paths
    want = {
        "n1_goods46": 46,
        "n2_supply6": 6,
        "n3_figurehead17": 17,
        "n4_skill_attr12": 12,
        "n5_keeper_cards": 16,
        "n6_gamble_bg": 1,
        "n7_door_icons12": 12,
    }
    assert len(batches) == 7
    for b in batches:
        assert b["count"] == want[b["id"]], f"count mismatch {b['id']}: {b['count']} != {want[b['id']]}"
    assert len(items) == 110, len(items)
    keys = [it["key"] for it in items]
    assert len(set(keys)) == 110, "duplicate keys!"

    for it in items:
        sub = it["outSub"]
        k = it["key"]
        if it["kind"] == "pom":
            for suf in ("_color", "_depth", "_normal"):
                p = os.path.join(PUBLIC_REN, sub, f"{k}{suf}.webp")
                assert not os.path.exists(p), f"would overwrite existing WebP: {p}"
        else:
            p = os.path.join(PUBLIC_REN, sub, f"{k}.webp")
            assert not os.path.exists(p), f"would overwrite existing WebP: {p}"
        if "refPng" in it:
            assert os.path.isfile(os.path.join(ROOT, it["refPng"])), f"missing refPng {it['refPng']}"

    cat = {
        "plan": "PLAN_NB3_UI_SUBSCREENS.md",
        "version": "2026-12-25-subui-110",
        "note": (
            "110 张新增子界面/设施 NB3 素材（P0=46, P1=40, P2=24；P0+P1=86）。"
            "17 项带 refPng（16 张 keeper 方卡 + 1 张 gamble_hall POM），请连同参考图做图生图；"
            "其余 93 项为纯文生图 alpha 图标（prompt 内已含严格 #FF00FF 品红底要求，不要额外附其他物体参考图以免画错对象）。"
            "每个 item 的 prompt 字段已是完整可直接发送的最终 Prompt；生成后填入对应 manifest.json 的 items[key]=PNG绝对路径，"
            "再运行 process_nb3_all_remaining.py --catalog tools/pixel_prep/nb3_subui_refs/catalog.json 处理与验收。"
        ),
        "batches": batches,
        "totals": {
            "rawPngInputs": 110,
            "byPriority": {"P0": 46, "P1": 40, "P2": 24, "P0_plus_P1": 86},
            "byKind": {"alpha": 93, "paint_card": 16, "pom": 1},
            "resultingWebPFiles": {"alpha": 93, "paint_card": 16, "pom": 3, "total": 112},
        },
        "reusedExistingAssets": {
            "note": "以下已入库资产完全覆盖对应原版像素图或角色/商品，M2 直接代码接线，严禁重画。",
            "S1_shipcards_vs_GRAPH_28_52": {
                "fact": "GRAPH.DAT 块 28..52 是 25 种船型的 128x96 侧面船画（draw_ship 0000:8058 lea bx,[bx+0x1c] => BX = shipType + 28）。S1 25 张船卡的 meta.graphBlock 恰好 1:1 等于 28..52。",
                "runtimeHook": "现有 draw_graphic 钩子已捕获 graphicId = 28..52；M2 若观测到 graphicId 在 28..52，直接取 shipCardImageUrl(graphicId - 28)（同时核对船型更稳妥：shipcardImageUrl(shipType)）。",
                "mapping": [{"shipType": st, "graphBlock": 28 + st, "asset": f"portraits/shipcard_{st:02d}.webp"} for st in range(25)],
            },
            "I1_item_icons": {
                "fact": "KAO.LZW 共 256 块 100% 已用完：0..127 为 128 立绘 kao_00..127，128..212 为 85 发现物图 discovery_00..84，213..255 为 43 道具图标 item_icon_00..42。",
                "mappingRule": "武器装备道具 itemId 0..99 的 iconCat = DG[0x8248 + itemId*20 + 15]（0..42）-> icons/item_icon_XX.webp（已与 100 件道具核对 0 误差）。",
            },
            "D1_discoveries": {
                "fact": "discovery_00..84.webp（85 张，COLONY 引用其中 84 个图号）+ DISCOVERY_ITEMS 100 条官方名/描述常量，可直接做 F1 發現物情報与公会發現物報告图鉴墙。",
            },
            "KAO_portraits_and_POM_backgrounds": {
                "fact": "128 张 kao 立绘、24 张主角表情、198 组 POM 背景（含 12 设施室内）均已入库，子面板直接半透明叠在对应设施 POM 背景上。",
            },
            "pureCodeZeroNB3": [
                "ListPicker（list_menu，光标 DG[0xA160]、项数 DG[0xA158]，行文字取 glyph 事件）",
                "NumberPadDialog（592A/5597，上限读 DG[0xBAF2]，输入发真实 ASCII 数字键 + Key.ENTER=257）",
                "GridPicker（character_select，光标 DG[0xA160] + 列数 DG[0xA156]，排除海战 mc=156 与 0x75 名字网格）",
                "InfoReportPanel（printf_at/print_message 经 0x49BD put_char 全部汇入 draw_glyph 钩子，按 x,y 重建多栏文本）",
                "数字小键盘面板、21点扑克牌面与骰子点数（纯 CSS/SVG 保证花色点数精确，绝不让 NB3 画牌面）",
                "F1 航海圖（worldmap_2160x1080.bin + seaRenaissanceRenderer + 已发现港 +0x15&0x10 + 船位）、海港地圖（portmaps.bin + door_icon_*）、航海日誌（glyph 文本 + 翻页发键）",
            ],
        },
        "blacklistKeys": ["story_g_60", "end_cg_57", "end_cg_58"],
        "blacklistNote": (
            "严禁用 NB3 重画 GRAPH.DAT 块 28..52（S1 25 船卡已 1:1 覆盖）、块 60（KOEI LOGO）、块 0..5/22..26/62（UI 框/羊皮框，CSS 画）、"
            "块 2/3（EMS 海图底图）、块 53..59/61/63/64（C2/G1 共 10 张已有油画）、KAO 全部 256 块（100% 已用）、"
            "ENDGRP 已覆盖/已排除块、OPGRAPH.LZW（片头跳过）、TRANSIT.DAT 48x48 小旗（纯 CSS/SVG 画旗或标签即可）、"
            "扑克牌面与骰子点数（AI 画花色数字必错，纯 CSS/SVG 画）。"
        ),
        "items": items,
    }

    cat_path = os.path.join(OUT_ROOT, "catalog.json")
    with open(cat_path, "w", encoding="utf-8") as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)

    print("=== Built nb3_subui_refs catalog & offline reference images ===")
    for b in batches:
        print(f"  {b['id']:18s} P={b['priority']} kind={b['kind']:10s} count={b['count']:2d} desc={b['description']}")
    print(f"Total items = {len(items)} (expected 110)")
    print(f"Catalog: {os.path.relpath(cat_path, ROOT)}")


if __name__ == "__main__":
    build()
