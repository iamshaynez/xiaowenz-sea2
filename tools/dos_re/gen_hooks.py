#!/usr/bin/env python3
"""Static artifacts for the in-browser observation bridge (game/kernel/observe.ts).

    gen_hooks.py

Writes game/public/kernel-assets/:
hooks.json     the breakpoints to arm in the unmodified kernel, each with the bytes MAIN.EXE has
               at that address (checked in guest RAM before anything is patched) and the
               relocated prologue the tracer's stub executes (precomputed with capstone here so
               the browser needs no disassembler).
koei_tw.json   KOEI-TW 16-bit character code -> Unicode, generated from the verified codec
               (tools/dos_extract/koei_tw_codec.py), so the browser decodes exactly like the
               reference tooling.
exe_names.json names of the identified MAIN.EXE functions for tools/dos_re/exe_map.py.
state_fields.json guest variables the bridge reads every frame (plain reads of guest RAM, no
               breakpoint): menu cursor, date/time, position in the port town, ... The meaning of
               every field was checked against what the kernel shows on screen.
scenes.json    the code ranges that name the scene the program is in (port town, a facility, the
               story driver, sailing, a battle, a duel, the title ...), found from its stack.
menus.json     MENU.DAT decoded: the items of every command menu, by record number (the menu_load
               hook reports which one a menu is about to show).

Addresses are FILE segments of MAIN.EXE (runtime segment = exe_base + file segment).
"""
from __future__ import annotations

import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, "tools", "dos_extract"))
from dosbox_session import DosSession, Tracer, relocate_prologue  # noqa: E402
import text_events as te  # noqa: E402

KERNEL = os.path.join(ROOT, "game", "public", "kernel-assets")      # served as /kernel-assets/

DGROUP_SEG = 0x3815      # DS at run time = exe_base + 0x3815 (observed); near variables are offsets into it

# Guest variables read by the bridge each frame. (name, DGROUP offset, type[, record]). Every
# entry was checked against what the kernel shows (tools/dos_re/state_probe.py, the status panel
# 0000:869F, the save routine 0FEA:6E50, the ten shipped save slots of KOUKAI2.DAT).
# A record entry adds (stride, index field, element): value = word at off + stride * <index field> + element.
#
#   menu           0FEA:442D menu_handler: DG[0xA158] items, DG[0xA14C] disabled bitmask, DG[0xA160] cursor
#   town           scroll DG[0xCB4/0xCB6], player DG[0xCB8/0xCBA]: absolute tile = scroll + player
#   date/time      DG[0x532..0x535] = year-1501, month-1, day-1, 20-minute slot (1522-05-17 08:00 = 15 04 10 24);
#                  DG[0xCAA..0xCAD] are the copies the save routine writes
#   money          DG[0x12AE] 32-bit; the panel prints it as "%5d\\n%5u" of /10000 and %10000
#   hero           DG[0x12B5] protagonist (0 Joao .. 5); fame = largest of the hero's three words DG[0x125A + 14*hero]
#   where          DG[0xCAE] port index (100..129 supply village, 0xFF at sea), DG[0xCAF] the previous one
#   story          DG[0x40C/0x40D] block and record of the event table being read, DG[0x412] position in it,
#                  DG[0xD5E/0xD5F] the chapter's event pointer (0xFFFF = none)
STATE_FIELDS = [
    ("menu_index", 0xA160, "u16"),
    ("menu_index_prev", 0xA15A, "u16"),     # copy of menu_index made when the menu takes the next key
    ("menu_count", 0xA158, "u16"),
    ("menu_disabled", 0xA14C, "u16"),
    ("town_scroll_x", 0xCB4, "u16"),        # camera tile: top-left of the 24x24 window into the 96x96 port map
    ("town_scroll_y", 0xCB6, "u16"),
    ("town_player_x", 0xCB8, "u16"),        # player's tile relative to the camera (absolute = scroll + this)
    ("town_player_y", 0xCBA, "u16"),
    ("year_minus_1501", 0x532, "u8"),
    ("month_minus_1", 0x533, "u8"),
    ("day_minus_1", 0x534, "u8"),
    ("time_slot", 0x535, "u8"),             # 20 minutes since midnight
    ("saved_year_minus_1501", 0xCAA, "u8"),
    ("saved_month_minus_1", 0xCAB, "u8"),
    ("saved_day_minus_1", 0xCAC, "u8"),
    ("saved_time_slot", 0xCAD, "u8"),
    ("money_lo", 0x12AE, "u16"),
    ("money_hi", 0x12B0, "u16"),
    ("hero_index", 0x12B5, "u8"),
    ("fame_a", 0x125A, "u16", (14, "hero_index", 0)),
    ("fame_b", 0x125A, "u16", (14, "hero_index", 2)),
    ("fame_c", 0x125A, "u16", (14, "hero_index", 4)),
    ("port_index", 0xCAE, "u8"),
    ("prev_port_index", 0xCAF, "u8"),
    ("story_block", 0x40C, "u8"),
    ("story_record", 0x40D, "u8"),
    ("story_pos", 0x412, "u16"),
    ("story_chapter_lo", 0xD5E, "u8"),
    ("story_chapter_hi", 0xD5F, "u8"),
    # at sea (0000:6B30): the map scrolls in 24 px tiles; DG[0x1006/0x1008] = scroll in pixels, DG[0x6C8] = tile
    # y * 0x1E + x of the 30 x 45 block around the fleet, DG[0xBDA6/0xBDAA] = fleet tile in the block
    ("sea_scroll_x", 0x1006, "u16"),
    ("sea_scroll_y", 0x1008, "u16"),
    ("sea_block_tile", 0x6C8, "u16"),
    ("sea_tile_x", 0xBDA6, "u16"),
    ("sea_tile_y", 0xBDAA, "u16"),
    ("battle_outcome", 0x9BFB, "u8"),       # 0 while a battle or duel runs; what the program does next depends on it
]

# Scene functions (name, file seg, first, last+1): the innermost one on the program's stack names
# the scene (observe.ts). Facility i = entry i of the far-pointer table DG+0xA612, the function the
# port town calls when the player steps onto door i (doors are listed in ZA_DAT.DAT order; the names
# come from walking into every door of Lisbon and reading what the program shows, tools/dos_re/exp9).
FACILITY_TABLE = 0xA612
NAMES = {
    # top level
    "0000:3308": "crt_main",
    "0FEA:76A6": "game_start",             # title flow, then the scene dispatch
    "0FEA:7302": "game_run",               # opens the data file, runs the main menu, starts the game
    "0FEA:71CA": "main_menu_loop",         # the title menu (handler table DG+0xA3A2)
    "0FEA:723C": "save_file_init",         # creates KOUKAI2.DAT when it is missing
    "0FEA:737F": "scene_dispatch",         # DG[0xCAE] == 0xFF: sailing, else port
    "0FEA:7042": "title_flow",             # AL 0 = save, 1 = load, anything else = just open/close KOUKAI2.DAT; the only save_game caller
    "0FEA:70C8": "menu_continue",          # main menu item 0 繼續航海進度: opens the save file, load_game
    "0FEA:6C9F": "load_game",
    "0FEA:6E50": "save_game",
    "0FEA:6B63": "slot_list",           # the ten save slots with their headers (title "continue" and the inn use it)
    "0FEA:6B18": "draw_slot_list",
    "0FEA:697A": "post_load_init",
    "0FEA:6286": "new_year_tick",
    "0FEA:62D3": "date_restore_check",
    "0FEA:77AF": "game_over",
    "0000:851F": "sea_scene_enter",
    "0000:8C53": "port_scene_enter",
    "0FEA:C0D9": "arrive_port_check",      # the ship's tile is a port tile: enter it
    "1FD9:011E": "sea_module_start",
    "1FD9:0397": "voyage",                 # sails towards the chosen point; 0FEA:10DE runs what is met on the way
    "1FD9:0D7C": "sub_menu_run",          # shared: draws the menu loaded by menu_load_256 (DX items) and returns the choice
    "1FD9:0DB0": "scene_redraw",           # shared: redraws the scene behind a menu, flushes the keys
    "1FD9:0DDA": "depart_port",            # can a ship of the fleet sail (a sailing ship with a captain and a free slot)
    # facility table entries 12-15 are not doors: they are the four buttons on the right edge of the port
    # screen (x 618..639), opened by mouse click or by F1 / F2 / F3 / F4 (also '-') through port_read_key
    "1FD9:0E33": "info_menu",              # entry 12, F1 (key 0x2F): record 26 自艦隊情報…航海日誌 海港地圖
    "1FD9:0FDC": "fleet_menu",             # entry 13, F2 (key 0x2A): record 27 船長變更…積載分配
    "1FD9:10A8": "fleet_command_menu",     # entry 14, F3 (key 0x2B): record 28 偵察 交涉 戰鬥 隊形變更 糧食分配 酬金設定
    "1FD9:119E": "sea_menu",               # entry 15, F4 / '+' (key 0x3D): the command menu, records 46 / 29 委任…隨身物 功能
    "1FD9:182D": "system_menu",            # 功能: record 20 環境設定 / 儲存檔案 (title_flow 0) / 取出存檔 (title_flow 1) / 結束遊戲
    "1FD9:9CBC": "info_screens",           # 隨身物 (sea_menu item 4) and the battle's information menu: records 51…
    "1FD9:1278": "sea_turn",               # one 20-minute step at sea: wind, movement, supplies, events
    "1FD9:13C1": "sea_step",               # reads the key / compass click and runs sea_turn
    "0FEA:B148": "sea_after_step",         # after each sailing step on land or sea (story, supplies)
    "0FEA:10DE": "encounter",              # what was met at sea: runs the pre-battle story, the battle, then back to sea_scene_enter
    "0FEA:0D3F": "encounter_end",
    "0FEA:0FC8": "encounter_setup",
    "0000:FCF9": "naval_battle",           # music 0x10, story checks, then battle_round until DG[0x9BFB] != 0
    "0000:FCDB": "battle_prelude",         # 0000:F972 (hero == DG[0x97E6]) or 0000:FA5B: what happens before the fighting
    "0000:FE38": "battle_round",           # up to 10 x 4 ship turns (0000:FDB8); DG[0x535] >= 0x3F ends the day's fighting
    "0000:FDB8": "ship_turn",
    "0000:A3CE": "ship_action",            # the player's ship: 0000:AD20 command loop
    "0000:AD20": "battle_command_loop",
    "0000:A899": "battle_select_move",     # message 0x2FF 請選擇移動
    "0000:AAAC": "battle_after_move",
    "0000:ABEF": "battle_melee",           # 0x302 與敵船長決鬥嗎？ / 0x303 與敵兵對攻 -> duel
    "0000:B6DB": "battle_select_target",   # 0x306 請選擇攻擊目標
    "0000:B71B": "battle_retreat_ask",     # 0x308 真的要撤退嗎？
    "0000:B8B1": "battle_adjacent_action",
    "0000:F972": "battle_prelude_hero",
    "0000:FA5B": "battle_prelude_other",
    "0FEA:2D1A": "duel",                   # 'C:IKKI.LZW', setup 0FEA:2AF8, loop 0FEA:2BF3, outcome DG[0x9BFB]
    "0FEA:2AF8": "duel_setup",
    "0FEA:2BF3": "duel_loop",
    "1FD9:173F": "demo_or_option",         # title menu item 2, and 環境設定 in the system menu
    "1FD9:17EF": "quit_to_title",          # 結束遊戲: back to the title screen
    "0FEA:D7BE": "info_own_fleet",         # 自艦隊情報; 0FEA:D7E8 艦船情報, D81F 人物情報, D843 主公情報, D848 積載情報,
    "0FEA:DC2E": "info_sea_chart",         # D866 積載一覽表, D86B 發現物情報; 航海圖; E10F 海港地圖; E47E 航海日誌
    "1FD9:7A72": "depart_confirm",         # "能航行%d天，出發嗎？"
    # port town
    "0FEA:6304": "main",                   # the program's main loop: month -> day -> one 20-minute slot, until DG[0x3EA] ends the game
    "0FEA:B41A": "slot_loop",              # one 20-minute slot: repeats town_scene until the clock moved or a scene ended
    "0FEA:B332": "town_scene",             # one frame on land (port_wait_frame) or one sailing step (1FD9:13C1)
    "0FEA:B303": "draw_port_view",
    "0FEA:BC67": "port_wait_frame",
    "0FEA:BAC6": "port_read_input",
    "0FEA:BA28": "town_key",               # key -> direction or command (opens the town command menu)
    "0FEA:BAAC": "port_at_coords",
    "0FEA:B4FA": "date_sane_check",        # month/day/time-slot below 0xF0 (not a key check)
    "0FEA:B81A": "town_after_step",        # door under the player -> facility function table DG+0xA612
    "2E09:4BA9": "story_cond_a",            # script opcode 0x00..0x3F: a comparison, operand kinds in the opcode bits
    "2E09:4D93": "story_cond_b",            # 0x40..0x7F
    "2E09:4ECD": "story_cond_c",            # 0x80..0xBF
    "2E09:5031": "story_action",            # 0xC0..0xFF: jump table of 64 words at 2E09:5055 (0x50D5 = continue)
    "2E09:3D2B": "story_portraits_close",
    "2E09:3D73": "story_speaker_highlight",  # DG[0xB878/0xB879] = the two portraits on show
    "2E09:3D9E": "story_print_text",        # print_str of the script's text buffer DG+0x41E
    "2E09:3DA8": "story_ask",               # a choice inside a script: items at DG[0xB87C], answer into DG[0x410][2 n]
    "2E09:3DD7": "story_music",
    "2E09:3DF1": "story_read_graphic",      # switches DG[0x3D8] to the file at DG+0xA82, reads, reopens GRAPH2.DAT
    "0FEA:B6ED": "story_run_pending",
    "0FEA:B721": "town_reputation_event",
    "0FEA:B5CE": "facility_menu",          # one frame of a facility's command menu (MENU.DAT record already loaded at DS:DX)
    "0FEA:2DEA": "list_fleet_ships",       # the ships of the fleet into DG[0x538 + 2 n], 0 when there is none
    "0FEA:B5E6": "facility_menu_call",
    "0FEA:B6E0": "facility_menu_redraw",
    "1FD9:1361": "port_read_key",
    "1FD9:18DE": "set_clip_rect",
    "0000:66BE": "town_move",              # a blocked step sidesteps towards the nearer open side
    "0000:6269": "town_npc_update",
    "0000:6241": "town_on_screen",
    "0000:6172": "town_actor_near",
    "0000:6076": "town_tile_under_player",
    "0000:6116": "town_tile_occupied",
    "0000:6031": "town_door_under_player", # index into the door table DG+0x904 (ZA_DAT.DAT), -1 none
    # menus
    "0FEA:442D": "menu_handler",
    "0FEA:39DA": "menu_draw_items",
    "0FEA:44C4": "facility_menu_handler",
    "0FEA:4684": "character_select",
    "0FEA:47FC": "yes_no_prompt",
    "0FEA:66C4": "profile_card",
    "0FEA:663A": "name_entry",
    "0FEA:3EE0": "wait_input",
    "0FEA:3F50": "menu_loop",
    "0FEA:336C": "poll_input",
    "0FEA:3312": "poll_input_source",
    # keyboard
    "0000:3FA8": "key_available",
    "0000:3FC5": "translate_key",
    "0000:4054": "read_key",
    "0000:3FAE": "flush_keys",
    "0000:507E": "mouse_input",
    "0000:2AAF": "bios_kbhit",
    "0000:2AC9": "bios_key_read",
    # text
    "0000:4B9C": "print_str",
    "0000:49BD": "put_char",
    "0000:4988": "text_control_char",
    "0000:4965": "text_newline",
    "0000:46E0": "draw_glyph",
    "0000:4554": "glyph_index",
    "0000:442C": "set_text_x",
    "0000:4434": "set_text_y",
    "0000:443C": "set_cursor",
    "0000:43F9": "clamp_text_pos",
    "0000:4450": "set_text_attr",
    "0000:4BAD": "printf_at",              # sprintf to a buffer, then print_str
    "0000:4D31": "strcat_",                # appends to the string in DS:BX
    "0000:4D50": "strlen",                 # of the string at DS:BX
    "0000:59C1": "message_wait",
    "0000:5998": "delay",
    "0000:869F": "draw_status_panel",
    "0000:8894": "redraw_status_panel",
    "2E09:56EE": "print_message",          # MESSAGE.DAT text number in AX
    "2E09:5700": "menu_record_load",       # MENU.DAT record AX (u16 big-endian index at 2 AX): DG[0xBCD4], DG[0xC2D0], then DX bytes of text
    "2E09:57AA": "menu_load_256",          # menu_record_load with DX = 0x100: the NUL-separated items of a menu
    "0000:99CE": "fade_wait",
    "0000:9918": "fade_step",              # moves the 48 palette entries DG[0xBCD6] one step towards the target in BX
    "0000:98FE": "palette_set",
    "0FEA:98CE": "sky_palette",            # one of four sky palettes by time of day
    "0000:9670": "play_music",             # AL = tune number
    "0000:9712": "music_fade",
    # story events (EVENT<n>.DAT index + script records)
    "2E09:4A00": "story_load",
    "2E09:4728": "story_read_byte",
    "2E09:473C": "story_read_word",
    "2E09:4769": "story_seek",
    "2E09:534B": "story_eval",             # evaluates one event's condition script
    "2E09:53F0": "story_event_due",
    "2E09:5481": "story_lookup",           # event for (port AL, facility DL)?
    "2E09:5546": "story_event_due_b",
    "2E09:55C2": "story_lookup_b",
    "2E09:4BA9": "story_cond_a",            # script opcode 0x00..0x3F: a comparison, operand kinds in the opcode bits
    "2E09:4D93": "story_cond_b",            # 0x40..0x7F
    "2E09:4ECD": "story_cond_c",            # 0x80..0xBF
    "2E09:5031": "story_action",            # 0xC0..0xFF: jump table of 64 words at 2E09:5055 (0x50D5 = continue)
    "2E09:3D2B": "story_portraits_close",
    "2E09:3D73": "story_speaker_highlight",  # DG[0xB878/0xB879] = the two portraits on show
    "2E09:3D9E": "story_print_text",        # print_str of the script's text buffer DG+0x41E
    "2E09:3DA8": "story_ask",               # a choice inside a script: items at DG[0xB87C], answer into DG[0x410][2 n]
    "2E09:3DD7": "story_music",
    "2E09:3DF1": "story_read_graphic",      # switches DG[0x3D8] to the file at DG+0xA82, reads, reopens GRAPH2.DAT
    "0FEA:B6ED": "story_run_pending",
    # game state accessors (DGROUP record tables)
    "0000:5BDE": "goods_record",           # DG+0x117A, 32 B
    "0000:5BE8": "hero_record",            # DG+0x125A, 14 B x 6
    "0000:5BF8": "char_record",            # DG+0x12B6, 50 B x 120
    "0000:5C08": "shipclass_record",       # DG+0x2A26, 22 B x 20
    "0000:5C18": "mate_record",            # DG+0x2BDE, 19 B x 30
    "0000:5C28": "port_ships_record",      # DG+0x2E76, 133 B per port (name record + 21 B + 10 ships x 9 B)
    "0000:5C38": "fleet_record",           # DG+0x52D4, 30 B
    "0000:5C58": "ship_record",            # port ships (index < 10) or DG+0x572A + 9 * index, 9 B
    "0000:5C7A": "record_5892",            # DG+0x5892, 22 B
    "0000:5C8A": "shiptype_record",        # DG+0x5E28, 12 B x 25
    "0000:5C9A": "port_name_record",       # DG+0x5F54, 22 B x 130 (world x, y, name, flags)
    "0000:5CAA": "port_record",            # DG+0x6A80, 37 B x 100
    "0000:5CBA": "record_78F4",            # DG+0x78F4, 128 B
    "0000:5CCE": "record_7F8C",            # DG+0x7F8C, 7 B
    # arithmetic / files / buffers
    "0000:3722": "ldiv",
    "0000:37EE": "lmod",
    "0000:37BC": "lmul",
    "0000:4D76": "abs16",
    "0000:4DC4": "random_below",          # random() % AX
    "0000:001C": "file_open",
    "0000:0030": "file_close",
    "0000:0077": "file_write",
    "0000:0044": "file_read",
    "0000:00AA": "file_seek",
    "0000:008E": "file_write_far",
    "0000:005B": "file_read_far",
    "0FEA:6114": "open_data_file",         # opens the file named at DS:BX, halts with an error when missing
    "2E09:7CB4": "buf_ptr",
    "2E09:79A2": "buf_entry",
    # video
    "0000:081E": "vga_set_plane",
    "0000:084B": "vga_planar_blit",
    "0000:5B5D": "draw_graphic",           # AX=x, DX=y, BX=graphic index in DG[0x3D8]
    "0000:7358": "window_draw",            # AX=x cols, DX=y px, BX=w cols, stack[3]=h px: opens/clears bordered window
    "0000:796D": "window_pop",             # restores saved background rect from DG[0x536] stack
    "0000:7CDD": "draw_portrait",          # AX=x cols, DX=y px, BX=KAO.LZW portrait ID
    "0000:74F7": "ems_image_to_screen",
    "0000:8F03": "text_window_init",       # the dialogue window a facility talks in (margins, cursor, box)
    "2E09:3BDD": "story_text_clear",       # clears active story dialogue box text area
    "2E09:7127": "ls11_read_bits",
    "2E09:70A1": "ls11_read_byte",
    "2E09:1D2C": "tw_glyph_index",
    "2E09:2266": "tw_draw_char",
    "2E09:231E": "text_window_print",
    "2E09:2456": "name_grid_draw",
    "2E09:26A5": "name_grid_init",
}

# Door number -> scene name. The door table (ZA_DAT.DAT, 12 (x, y) pairs per port) is indexed by the number
# the town code looks the facility function up with (town_after_step: table DG+0xA612[door]), and MENU.DAT
# record 58 lists the twelve doors in that order: 市集 酒店 造船廠 港 旅店 皇宮 事務所 非玩家 銀行 商店 教會
# 占卜師. Each facility function loads the menu record of its entry (disassembly of the table entries):
#   0 1FD9:5569 rec 6  買進/賣出/投資/物價           6  1FD9:D40F rec 1  工作介紹/各國情報
#   1 1FD9:78F5 rec 15 水手僱用/水手解僱/飲酒敘話/…  7  1FD9:E2A4 message 0x3A5 only (a private house)
#   2 1FD9:CC01 rec 22 造新船/買舊船/修理/賣船/改造  8  1FD9:9511 rec 0  存款/提款/貸款/還款
#   3 1FD9:8993 rec 9  出航/補給/船塢                9  1FD9:A06E rec 8  保管/配備/交換
#   4 1FD9:8F84 rec 4  與航海者閒聊/海港支持度/就寢 10  1FD9:CEDE message 0x322, image 0x5A
#   5 1FD9:ACDA rec 16 晉見國王/申請國籍/資金援助/… 11  1FD9:D647 rec 17 人生運/事業運/愛情運/朋友運
# Entries 12..15 are not doors: 12 = the harbour's 出航 (ends in sea_scene_enter), 13/14 = fleet screens
# reached from the sailing code, 15 = the command menu at sea.
# Opening hours (town_after_step's switch on the door number; slot = 20 minutes since midnight):
#   market, shipyard, inn, guild, church 04:00-19:59 | tavern 08:00-23:59 | harbour and palace always |
#   private house 06:00-19:59 | bank and shop from 04:00 | fortune teller 00:00-15:59. Closed: story_run_pending
#   prints the notice, the facility function is not called.
FACILITY_NAMES = {
    0: "market", 1: "tavern", 2: "shipyard", 3: "harbor", 4: "inn", 5: "palace",
    6: "guild", 7: "npc_house", 8: "bank", 9: "shop", 10: "church", 11: "fortune_teller",
}
FACILITY_MENUS = {0: 6, 1: 15, 2: 22, 3: 9, 4: 4, 5: 16, 6: 1, 7: None, 8: 0, 9: 8, 10: 7, 11: 17}   # MENU.DAT record
FACILITY_TW = {0: "市集", 1: "酒店", 2: "造船廠", 3: "港", 4: "旅店", 5: "皇宮",
               6: "事務所", 7: "非玩家", 8: "銀行", 9: "商店", 10: "教會", 11: "占卜師"}

# Scene roots besides the facilities: name -> code ranges (file seg, first, last+1) that run only in that
# scene. Found by disassembly (tools/dos_re/exe_map.py, Ghidra) and checked against the stack the program
# really has while the scene is on screen (tools/dos_re/exp21.py, exp23.py, exp26.py, exp27.py).
# Ranges never overlap inside a segment.
#   duel       0FEA:2D1A and its setup/loop 0FEA:2AF8/2BF3; called from the melee 0000:ABEF and from 0000:E95E
#   battle     naval_battle 0000:FCF9, prelude 0000:FCDB, rounds 0000:FE38, ship turns 0000:FDB8, the tactical
#              grid 0000:A2A7..BCA4 (0000:AD20 command loop) and 0000:BCFA..C608; entered through 0FEA:10DE
#   encounter  0FEA:10DE (what the voyage met) and its helpers
#   sea        the voyage 1FD9:0397 and the sea step 1FD9:13C1 with its display code; and the two functions
#              only the at-sea branches call: 2E09:2F3D (from slot_loop) and 2E09:38EC (from town_scene)
#   command_menu  sea_menu 1FD9:119E: records 46 / 29 (委任 停船/出航 靠港 登陸 隨身物 功能). Reached at sea
#              ('0' / ESC) and in port (the fourth button, F4): in port the first five items are disabled
#   system_menu  1FD9:173F..18DE: 功能 -> record 20 環境設定 / 儲存檔案 / 取出存檔 / 結束遊戲. The only place the
#              player saves (title_flow 0 -> save_game 0FEA:6E50); no door in town saves
#   info_menu  F1: record 26 自艦隊情報 艦船情報 人物情報 主公情報 積載情報 積載一覽表 發現物情報 航海圖 航海日誌 海港地圖
#   fleet_menu F2: record 27 船長變更 人事變更 水手編組 水手比例 艦船銷毀 積載分配, with the personnel screens 0FEA:E788..
#   info       the 隨身物 screens of the command menu and the information menu of a battle (1FD9:9707..9D6B)
#   slot       town_scene 0FEA:B332 and slot_loop 0FEA:B41A run on land and at sea alike; when nothing
#              more specific is on the stack the scene is "port" or "sea" by the program's own DG[0xCAE]
#              (0xFF = at sea), the variable scene_dispatch branches on
#   story      the event loader, condition evaluator and due-check 2E09:4A00..5481 (runs the script text)
#   port       the port town: town_after_step, town_key, port_read_input, port_wait_frame 0FEA:B81A..BE76, and
#              port_read_key 1FD9:1361 (it lives in the sea module but the town reads its keys through it)
#   slot_select the ten save slots 0FEA:6B18..6C9F (title "continue", the save and load lists)
#   new_game   profile card, name entry, initialisation 0FEA:663A..697A
#   title      main_menu_loop 0FEA:71CA and title_flow 0FEA:7042 (the save/load lists of the system menu
#              run here too: the stack then reads title > system_menu > command_menu > port/sea > slot)
#   game_over  0FEA:772A..0FEA:7B00
# 1FD9:0D7C..0DDA (sub_menu_run, scene_redraw) is used by every menu of the sea module and belongs to no scene.
SCENES: list[dict] = [
    {"name": "duel", "ranges": [(0x0FEA, 0x2AF8, 0x2DEA)]},
    {"name": "battle", "ranges": [(0x0000, 0xA2A7, 0xBCA4), (0x0000, 0xBCFA, 0xC608), (0x0000, 0xF84D, 0xFE9F)]},
    {"name": "encounter", "ranges": [(0x0FEA, 0x0D3F, 0x1240)]},
    {"name": "sea", "ranges": [(0x1FD9, 0x011E, 0x0D7C), (0x1FD9, 0x125C, 0x1361), (0x1FD9, 0x13C1, 0x173F), (0x2E09, 0x2F3D, 0x3D2B)]},
    {"name": "command_menu", "ranges": [(0x1FD9, 0x119E, 0x125C)]},
    {"name": "system_menu", "ranges": [(0x1FD9, 0x173F, 0x18DE)]},
    {"name": "info_menu", "ranges": [(0x1FD9, 0x0DDA, 0x0FDC), (0x0FEA, 0xD7BE, 0xE788)]},
    {"name": "fleet_menu", "ranges": [(0x1FD9, 0x0FDC, 0x119E), (0x0FEA, 0xE788, 0xFA9D)]},
    {"name": "info", "ranges": [(0x1FD9, 0x9707, 0x9D6B)]},
    {"name": "slot", "ranges": [(0x0FEA, 0xB332, 0xB4FA)]},
    {"name": "story", "ranges": [(0x2E09, 0x4A00, 0x5481)]},
    {"name": "port", "ranges": [(0x0FEA, 0xB81A, 0xBE76), (0x1FD9, 0x1361, 0x13C1)]},
    {"name": "slot_select", "ranges": [(0x0FEA, 0x6B18, 0x6C9F)]},
    {"name": "new_game", "ranges": [(0x0FEA, 0x663A, 0x697A)]},
    {"name": "title", "ranges": [(0x0FEA, 0x7042, 0x723C)]},
    {"name": "game_over", "ranges": [(0x0FEA, 0x772A, 0x7B00)]},
]

# name, file seg, offset, fetch words (DS-relative, at hit time), capture DS:BX string
HOOKS = [
    ("menu_load", 0x2E09, 0x57AA, (), False),                             # AX = MENU.DAT record: the items of the menu about to open (menus.json)
    ("menu_open", 0x0FEA, 0x442D, (0xA158, 0xA14C, 0xA160), False),     # menu_handler: item count, disabled mask, cursor
    ("menu_result", 0x0FEA, 0x449D, (0xA160, 0xA158, 0xA14C), False),   # key taken: stack[1] low byte (0x0D, 0x1B, 0x30 = cancel)
    ("facility_enter", 0x0FEA, 0xB9F3, (0xCAE, 0x12B5), False),         # the door's function is about to be called: DI = door * 4
    ("town_after_step", 0x0FEA, 0xB81A, (0xCB4, 0xCB6, 0xCB8, 0xCBA), False),   # after every step: the door under the player is checked here
    ("save_game", 0x0FEA, 0x6E50, (0x532, 0x533, 0x534, 0x535), False),
    ("load_game", 0x0FEA, 0x6C9F, (0xCAE, 0x12B5), False),
    ("sea_scene", 0x0000, 0x851F, (0xCAE,), False),                     # sailing starts (DG[0xCAE] := 0xFF in here)
    ("port_scene_enter", 0x0000, 0x8C53, (0xCAE, 0xCAF), False),        # a port is entered from the sea or by a load
    ("story_lookup", 0x2E09, 0x5481, (0x40C, 0x40D), False),            # is there a story event for this (port AL, facility DL)?
    ("story_eval", 0x2E09, 0x534B, (0x40C, 0x40D, 0x412, 0xD5E), False),   # an event's condition script is evaluated
    ("wait_input", 0x0FEA, 0x3EE0, (), False),         # menus sit here while they wait for the player
    ("print_str", 0x0000, 0x4B9C, te.FETCH_PRINT_STR, True),
    ("draw_glyph", 0x0000, 0x46E0, (), False),         # every glyph: code, x, y, colour, attr
    # translate_key (0000:3FC5) reads the key itself, so the codes are observable right after its
    # BIOS call (AX = scan code << 8 | ASCII) and where its caller takes the result (AL = game key)
    ("key_raw", 0x0000, 0x3FCB, (), False),
    ("key_code", 0x0000, 0x405E, (), False),
    ("port_read_input", 0x0FEA, 0xBAC6, (), False),    # port town: key/mouse reader of the walk loop
    ("sea_menu", 0x1FD9, 0x119E, (0xCAE, 0x535), False),          # the command menu at sea is opened
    ("sea_turn", 0x1FD9, 0x1278, (0x535,), False),                # one 20-minute step at sea
    ("arrive_port", 0x0FEA, 0xC0D9, (0xCAE, 0xCAF), False),       # the ship reached a port tile
    ("naval_battle", 0x0000, 0xFCF9, (0xD56, 0xDE0), False),      # a battle begins (enemy kind DG[0xD56])
    ("battle_round", 0x0000, 0xFE38, (0x9BFB, 0x535), False),     # one round of ship turns
    ("duel", 0x0FEA, 0x2D1A, (0x9BFB,), False),                   # a duel begins; outcome in DG[0x9BFB]
    ("message_wait", 0x0000, 0x59C1, (), False),       # ESC W: the kernel waits for the player to page on
    ("draw_graphic", 0x0000, 0x5B5D, (0x3D8,), False),             # graphic index in BX from file handle DG[0x3D8]
    ("draw_portrait", 0x0000, 0x7CDD, (0xB878, 0xB879), False),    # KAO.LZW portrait ID in BX, x=AX*8, y=DX
    ("window_draw", 0x0000, 0x7358, (0x536,), False),              # bordered window open/clear, stack depth DG[0x536]
    ("window_pop", 0x0000, 0x796D, (0x536,), False),               # popup close: restores background from DG[0x536]
    ("text_window_init", 0x0000, 0x8F03, (0xCAE, 0x12B5), False),  # facility text window init (message ID at stack[2])
    ("story_text_clear", 0x2E09, 0x3BDD, (0xB874, 0xB877, 0xB878, 0xB879), False),  # clear active story dialogue box
    ("play_music", 0x0000, 0x9670, (0x8C1E,), False),              # BGM track change (AL = tune number)
]


def pointer_targets() -> list[tuple[int, int]]:
    """(seg, off) of every far pointer in the program's data: the EXE relocation table names the segment
    words (entry = (offset, segment) of the word, not normalised, so the word sits at segment * 16 +
    offset in the load image; the pointer's offset word is the word before it). The command handlers of
    the menus are entries of such tables."""
    import struct
    import exe_map
    with open(exe_map.DosSession.MAIN_EXE, "rb") as f:
        raw = f.read()
    body = raw[exe_map.HDR:]
    n, tab = struct.unpack_from("<H", raw, 6)[0], struct.unpack_from("<H", raw, 0x18)[0]
    out = []
    for i in range(n):
        r, seg = struct.unpack_from("<HH", raw, tab + 4 * i)
        at = seg * 16 + r
        if 2 <= at <= len(body) - 2:
            off, pseg = struct.unpack_from("<HH", body, at - 2)
            out.append((pseg, off))
    return out


def next_start(m: dict, seg: int, e: int) -> int:
    """Linear address where the function at linear e (in file segment seg) ends: the nearest of the next
    function start known to exe_map.py, the next function reached through a pointer (the command handlers
    are entries of DGROUP tables and jump tables, so exe_map.py does not see them as functions), a
    `push bp; mov bp, sp` prologue after a retf, or the end of the segment."""
    import bisect
    import fptr
    end = seg * 16 + 0x10000
    best = end
    starts = m["starts"]
    i = bisect.bisect_right(starts, e)
    while i < len(starts) and starts[i] < end:
        if fseg(m, starts[i]) == seg:
            best = starts[i]
            break
        i += 1
    # a pointer target counts as a function start only when the code before it ends a function (retf,
    # optionally followed by padding): data and jump targets inside a function are pointed at as well
    img = m["img"]
    for p in sorted(s * 16 + o for s, o in pointer_targets() if s == seg):
        if p <= e or p >= best:
            continue
        q = p - 1
        while q > e and img[q] in (0x90, 0x00) and p - q < 9:
            q -= 1
        if img[q] == 0xCB or (img[q] == 0x00 and q - 2 > e and img[q - 2] == 0xC2):
            best = p
            break
    if best < end:
        return best
    # no known start after it: a function that ends with retf followed by a `push bp; mov bp, sp` prologue
    # is as good a boundary
    j = img.find(b"\xcb\x55\x8b\xec", e + 1, end)
    return e + 2 + (j - e - 1) if j >= 0 else end


def fseg(m: dict, fo: int) -> int:
    """The file segment exe_map.py names the function starting at linear address fo with."""
    seg, off = m["canon"].get(fo, (fo >> 4, fo & 15))
    return seg if seg * 16 + off == fo else fo >> 4


def facility_handlers(i: int, seg: int, off: int, end: int) -> list[tuple[int, int, int]]:
    """The command handlers of door i: the facility function ends its menu loop with
    `shl bx,1; shl bx,1; mov ax,[bx+d]; mov dx,[bx+d+2]; lcall [bp+n]` -- a far-pointer table in DGROUP
    (DS-relative, the segment words are relocation fix-ups) with one entry per menu item."""
    import bisect
    import struct
    import fptr
    m = __import__("exe_map").build()
    code = fptr.BODY[seg * 16 + off: seg * 16 + end]
    j = code.find(bytes.fromhex("d1e3d1e38b87"))
    out = []
    if j < 0:
        return out
    table = struct.unpack_from("<H", code, j + 6)[0]
    rec = FACILITY_MENUS.get(i)
    n = len(menu_records()[rec]["items"]) if rec is not None else 0
    for k in range(n):
        p = fptr.farptr(table + 4 * k)
        if p is None:
            continue
        hseg, hoff = p
        he = hseg * 16 + hoff
        out.append((hseg, hoff, hoff + (next_start(m, hseg, he) - he)))
    return out


def scene_roots() -> list[dict]:
    """Scene roots for observe.ts and the Python driver: [{"name", "ranges": [[seg, first, last+1], ...]}]."""
    import bisect
    import fptr
    m = __import__("exe_map").build()
    starts = m["starts"]
    roots = []
    for i in range(12):
        seg, off = fptr.farptr(FACILITY_TABLE + 4 * i)
        if seg is None:
            continue
        e = seg * 16 + off
        end = off + (next_start(m, seg, e) - e)
        ranges = [(seg, off, end)] + facility_handlers(i, seg, off, end)
        roots.append({"name": FACILITY_NAMES[i], "tw": FACILITY_TW[i], "menu": FACILITY_MENUS[i], "ranges": [list(r) for r in ranges]})
    roots.extend(SCENES)
    return roots


def menu_records() -> list[dict]:
    """MENU.DAT decoded: 61 records, each = [x, item count] and the NUL-separated item strings.
    The program reads record n as: big-endian u16 at 2 n -> block; DG[0xBCD4] = block[0], DG[0xC2D0] =
    block[1], the text from block[2] (2E09:5700); the town's twelve doors are record 58."""
    import struct
    from koei_tw_codec import decode_koei_tw
    data = open(os.path.join(os.path.dirname(DosSession.MAIN_EXE), "MENU.DAT"), "rb").read()
    n = struct.unpack_from(">H", data, 0)[0] // 2
    blocks = [struct.unpack_from(">H", data, 2 * i)[0] for i in range(n)] + [len(data)]
    out = []
    for i in range(n):
        items = [decode_koei_tw(p) for p in data[blocks[i] + 2:blocks[i + 1]].split(b"\0") if p]
        out.append({"id": i, "x": data[blocks[i]], "count": data[blocks[i] + 1], "items": items})
    return out


def hook_specs() -> list[dict]:
    img = open(DosSession.MAIN_EXE, "rb").read()[0x5200:]
    out = []
    for name, seg, off, fetch, string in HOOKS:
        code = img[seg * 16 + off: seg * 16 + off + 16]
        orig, stub, last = relocate_prologue(code, seg, Tracer.RELOC_MNEMONICS, Tracer.MAX_DISPLACED, Tracer.MAX_STUB_CODE)
        out.append({"name": name, "seg": seg, "off": off, "orig": code[:2].hex(), "prologue": orig.hex(), "displaced": len(orig),
                    "stub": stub.hex(), "last": last, "fetch": [int(x) for x in fetch],
                    "flags": 1 | (len(orig) << 8) | (2 if string else 0)})
    return out


def koei_tw_table() -> dict:
    from koei_tw_codec import decode_koei_tw, TRAIL_VALS
    table = {}
    for lead in range(0x81, 0x100):
        for trail in TRAIL_VALS:
            text = decode_koei_tw(bytes([lead, trail]))
            if text and "[" not in text:
                table[lead << 8 | trail] = text
    return table


def main() -> int:
    os.makedirs(KERNEL, exist_ok=True)
    specs = hook_specs()
    json.dump(specs, open(os.path.join(KERNEL, "hooks.json"), "w", encoding="utf-8"), indent=1)
    table = koei_tw_table()
    json.dump(table, open(os.path.join(KERNEL, "koei_tw.json"), "w", encoding="utf-8"), separators=(",", ":"))
    json.dump(NAMES, open(os.path.join(HERE, "exe_names.json"), "w", encoding="utf-8"), indent=1)
    json.dump({"dgroup_seg": DGROUP_SEG, "fields": [
        {"name": f[0], "off": f[1], "type": f[2], **({"stride": f[3][0], "index": f[3][1], "element": f[3][2]} if len(f) > 3 else {})}
        for f in STATE_FIELDS]},
        open(os.path.join(KERNEL, "state_fields.json"), "w", encoding="utf-8"), indent=1)
    roots = scene_roots()
    json.dump({"roots": roots}, open(os.path.join(KERNEL, "scenes.json"), "w", encoding="utf-8"), indent=1)
    menus = menu_records()
    json.dump({"records": menus}, open(os.path.join(KERNEL, "menus.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    for s in specs:
        print(f"{s['name']:16s} {s['seg']:04X}:{s['off']:04X} orig {s['orig']} displaced {s['displaced']} stub {s['stub']}  ({s['last']})")
    print(f"koei_tw.json: {len(table)} codes; exe_names.json: {len(NAMES)} names; state_fields.json: {len(STATE_FIELDS)} fields; "
          f"scenes.json: {len(roots)} roots; menus.json: {len(menus)} records")
    return 0


if __name__ == "__main__":
    sys.exit(main())
