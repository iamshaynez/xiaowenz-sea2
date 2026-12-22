; UW2TRACE.COM -- observation-only breakpoint tracer for the unmodified 1994 kernel.
;
; Loaded before MAIN.EXE. It installs an int D1 (software breakpoint) handler and keeps a ring
; buffer plus per-hook data inside its own image. The host side (tools/dos_re) arms a
; breakpoint by writing `CD D1` over the first two bytes of a function in the game's RAM and
; filling the hook's table entry; the handler logs the interrupted registers plus eight
; caller-stack words into the ring and then hands control back transparently.
;
; Two hook modes (entry flags bit 0):
;   stub (permanent)  The `CD D1` stays in place. The host has decoded the displaced
;                     instructions (whole instructions covering >= 2 bytes, from a whitelist of
;                     prologue instructions that are safe to relocate) and generated a stub in
;                     this image. The handler restores the guest's registers, abandons the
;                     interrupt frame and jumps to the stub, which executes the displaced
;                     instructions verbatim on the guest's own stack, re-pushes the frame
;                     (flags / cs / ip past the displaced bytes, taken from the entry) and iret's.
;   one-shot          Displaced prologue is not relocatable: the handler puts the original
;                     bytes back and re-executes them; the host re-arms after draining records.
;
; No trap flag / single-step is involved: wdosbox's normal core never dispatches int 01, and a
; trap storm would freeze the emulator's single JS thread with no way to recover from the host.
;
; Nothing in the game's control flow is altered: every displaced instruction still runs, with
; the guest's registers, segments and stack, in order.
;
; v5: a hook may also capture a NUL-terminated string at DS:BX (flags bit 1: print_str's argument).
; The bytes are copied at hit time into a separate byte ring, the string arena, because callers
; commonly format into a scratch buffer and print several lines within one emulator timeslice;
; the record carries the arena offset and length. The host reads them when it drains the ring
; and can tell (offset continuity) when the arena has already been overwritten.
;
; v4: every hook may name up to four DS-relative words ("fetch offsets") that the handler reads
; from the interrupted program's DS at hit time and appends to the record, so the host sees state
; variables as they were at the call (e.g. the text cursor x/y and colour when print_str() starts),
; which it cannot reconstruct later because the callee has already advanced them.
;
; Resident layout (offsets are PSP-relative; segment = PSP, found via IVT[0xD1] segment):
;   0x100  jmp init (3 bytes) + 1 pad
;   0x104  info block, magic "UW2T":
;            +4 ver +6 ring_seg +8 ring_off +10 ring_count +12 write_idx +14 total(u32)
;            +18 hook_count +20 pending(unused) +22 enabled +24 rec_size +26 old D1 +30 unused
;            +34 hook_table_off +36 hits +38 found +40..44 debug(cs, ip-2, hook count seen)
;            +30 string arena offset, +32 its size, +34 hook_table_off +36 hits +38 found +40..44 debug
;            +50 stub far pointer used by the hand-over (offset), +52 its segment,
;            +54 stub area offset, +56 per-hook hit counter array offset
;   then   int D1 handler, hook table, stub area, init message, ring
;
; Hook table: MAX_HOOKS entries of 24 bytes:
;   +0 offset +2 segment +4 original 2 bytes +6 flags (bit0 = stub mode, bit1 = capture string
;   DS:BX, bits 8..15 = displaced length) +8 stub offset +10 workspace: flags, cs, ip of the
;   frame the stub must re-push, +16..+22 four fetch offsets (0xFFFF = none), read as word
;   [guestDS:offset] at hit time.
; Stub area: MAX_HOOKS slots of 32 bytes, slot i belongs to entry i.
;
; Record (60 bytes): id, ax, cx, dx, bx, sp, bp, si, di, ds, es, ss, cs, ip, flags, ticks,
;                    8 words from the interrupted stack (caller args start at +6), 4 fetch words,
;                    string arena offset and length (0xFFFF, 0xFFFF = no string).
; String arena: ARENA bytes, written by the handler, read by the host (i_arena / i_asz in the info block).
        cpu 186
        org 0x100

REC_SIZE    equ 60
MAX_HOOKS   equ 64
ENTRY_SIZE  equ 24
STUB_SIZE   equ 32
RING_RECORDS equ 546                 ; 546 * 60 = 32760 bytes of ring
STR_MAX     equ 511                   ; longest captured string
ARENA_SIZE  equ 0x4000                ; 16 KiB string arena
INFO        equ 0x104

entry:  jmp init
        db 0

info:   db 'UW2T'
i_ver:  dw 5
i_ring: dw 0                        ; ring segment
i_ring_off: dw 0                   ; ring offset within that segment
i_cnt:  dw 0                        ; records in ring
i_wr:  dw 0                        ; write index
i_tot:  dd 0                        ; records ever written
i_nhk:  dw 0                        ; hooks in table
i_pend: dw 0xFFFF                   ; unused (layout compatibility)
i_en:  dw 0                        ; 1 = log records
i_rec:  dw REC_SIZE
i_od1:  dd 0                        ; previous int D1
i_arena: dw 0                       ; string arena offset in this segment
i_asz:  dw 0                        ; its size in bytes
i_tab:  dw hook_table                ; hook table offset in this segment
i_hits: dw 0                        ; every int D1 delivered to us
i_found: dw 0                      ; hits that matched a table entry
i_dbg1: dw 0                       ; (debug) interrupted CS seen by the lookup
i_dbg2: dw 0                       ; (debug) interrupted IP-2
i_dbg3: dw 0                       ; (debug) hook count seen
        dw 0, 0
i_stub: dw 0, 0                     ; far jump target for the stub hand-over
i_stubs: dw stub_area               ; offset of the per-hook stub slots (32 bytes each)
i_hhits: dw hook_hits               ; offset of the per-hook hit counters (one word each)

; ---------------------------------------------------------------- int D1 ----
handler_d1:
        push bp
        mov bp, sp
        cld                                 ; scasw below (the interrupted DF comes back with iret)
        push ax
        push cx
        push dx
        push bx
        push si
        push di
        push ds
        push es
        ; real-mode interrupt frame from SP upward is IP, CS, FLAGS, so after `mov bp, sp`:
        ; [bp-16] es  -14 ds  -12 di  -10 si  -8 bx  -6 dx  -4 cx  -2 ax  0 bp  +2 ip  +4 cs  +6 flags
        ; interrupted SP = bp + 8; caller stack words (arguments) start at [bp+8]
        mov ax, cs
        mov ds, ax
        inc word [cs:i_hits]
        mov cx, [i_nhk]
        mov si, hook_table
        mov ax, [bp+4]
        mov di, [bp+2]
        sub di, 2
        mov [cs:i_dbg1], ax
        mov [cs:i_dbg2], di
        mov [cs:i_dbg3], cx
.find:  cmp cx, 0
        je .restore
        cmp ax, [si+2]
        jne .next
        cmp di, [si]
        je .found
.next:  add si, ENTRY_SIZE
        loop .find
        jmp .restore                        ; not one of ours: continue past the int

.found:
        inc word [cs:i_found]
        mov ax, si
        sub ax, hook_table
        mov dl, ENTRY_SIZE                   ; 8-bit divide: ax / 24, quotient <= MAX_HOOKS-1 fits in al
        div dl
        xor ah, ah
        mov bx, ax                           ; entry index
        shl bx, 1
        inc word [hook_hits+bx]              ; per-hook hit counter
        cmp word [i_en], 0
        je .nolog
        mov ax, [i_ring]
        mov es, ax
        mov di, [i_ring_off]
        mov ax, [i_wr]
        mov dx, ax
        shl ax, 5                            ; record address = ring_off + idx * 56 = (32+16+8) * idx
        shl dx, 3
        add ax, dx
        shl dx, 1
        add ax, dx
        shr dx, 2                           ; 60 = (32 + 16 + 8 + 4) * idx
        add ax, dx
        add di, ax
        mov ax, si
        sub ax, hook_table
        mov dl, ENTRY_SIZE
        div dl
        xor ah, ah                           ; entry index
        stosw                               ; +0  hook id
        mov ax, [bp-2]
        stosw                               ; +2  ax
        mov ax, [bp-4]
        stosw                               ; +4  cx
        mov ax, [bp-6]
        stosw                               ; +6  dx
        mov ax, [bp-8]
        stosw                               ; +8  bx
        lea ax, [bp+8]
        stosw                               ; +10 sp
        mov ax, [bp]
        stosw                               ; +12 bp
        mov ax, [bp-10]
        stosw                               ; +14 si
        mov ax, [bp-12]
        stosw                               ; +16 di
        mov ax, [bp-14]
        stosw                               ; +18 ds
        mov ax, [bp-16]
        stosw                               ; +20 es
        mov ax, ss
        stosw                               ; +22 ss
        mov ax, [bp+4]
        stosw                               ; +24 cs
        mov ax, [bp+2]
        sub ax, 2
        stosw                               ; +26 ip
        mov ax, [bp+6]
        stosw                               ; +28 flags
        push ds
        xor ax, ax
        mov ds, ax
        mov ax, [0x46c]
        pop ds
        stosw                               ; +30 bios ticks
        mov bx, di                           ; ring write pointer; di indexes the stack
        mov di, 8                           ; 8 words from the caller's stack at [bp+8]
.args:  mov ax, [bp+di]
        mov [es:bx], ax                     ; +32..47
        add bx, 2
        add di, 2
        cmp di, 24
        jb .args
        ; +48..55  the four fetch words, read through the interrupted program's DS ([bp-14])
        push ds
        mov ds, [bp-14]
        lea di, [si+16]
        mov cx, 4
.fetch: mov ax, [cs:di]                   ; the fetch table is ours: CS override while DS is the guest's
        scasw
        cmp ax, 0xFFFF
        je .fnone
        push di
        mov di, ax
        mov ax, [di]
        pop di
.fnone: mov [es:bx], ax
        add bx, 2
        loop .fetch
        pop ds
        ; +56..59  string at guest DS:BX (flags bit 1) copied into the arena at hit time
        mov dx, 0xFFFF
        mov cx, 0xFFFF
        test word [si+6], 2
        jz .swrite
        push bx                             ; ring pointer
        push ds
        mov ds, [bp-14]
        mov di, [bp-8]                      ; guest BX = print_str's string pointer
        mov dx, [cs:a_wr]                   ; DS is the guest's here: our variables need a CS override
        mov bx, dx
        xor cx, cx
.sloop: mov al, [di]
        inc di
        cmp al, 0
        je .sdone
        cmp cx, STR_MAX
        jae .sdone
        mov [es:bx], al
        inc bx
        cmp bx, arena_end
        jb .snowrap
        mov bx, arena
.snowrap:
        inc cx
        jmp .sloop
.sdone: mov [cs:a_wr], bx
        pop ds
        pop bx                              ; ring pointer
.swrite:
        mov [es:bx], dx
        mov [es:bx+2], cx
        add bx, 4
        mov ax, [i_wr]
        inc ax
        cmp ax, [i_cnt]
        jb .nowrap
        xor ax, ax
.nowrap:
        mov [i_wr], ax
        add word [i_tot], 1
        adc word [i_tot+2], 0
.nolog:
        test word [si+6], 1
        jnz .stub
        ; one-shot: put the displaced bytes back and re-execute the instruction
        mov ax, [si+2]
        mov es, ax
        mov di, [si]
        mov ax, [si+4]
        stosw
        sub word [bp+2], 2
        jmp .restore

.stub:
        ; permanent breakpoint: `CD D1` stays. Save the frame the stub has to re-push, then hand
        ; over with the guest's registers and segments live and SP = interrupted SP.
        mov ax, [bp+6]
        mov [si+10], ax                     ; flags
        mov ax, [bp+4]
        mov [si+12], ax                     ; cs
        mov ax, [bp+2]
        sub ax, 2
        mov cx, [si+6]
        mov cl, ch
        xor ch, ch                          ; cx = displaced length (flags high byte)
        add ax, cx
        mov [si+14], ax                     ; ip past the displaced bytes
        mov ax, [si+8]
        mov [cs:i_stub], ax
        mov [cs:i_stub+2], cs
        pop es
        pop ds
        pop di
        pop si
        pop bx
        pop dx
        pop cx
        pop ax
        pop bp
        add sp, 6                           ; abandon the interrupt frame (kept in the entry)
        jmp far [cs:i_stub]

.restore:
        pop es
        pop ds
        pop di
        pop si
        pop bx
        pop dx
        pop cx
        pop ax
        pop bp
        iret

hook_table:
        times MAX_HOOKS*ENTRY_SIZE db 0

hook_hits:
        times MAX_HOOKS dw 0

stub_area:
        times MAX_HOOKS*STUB_SIZE db 0

msg_ok:  db 'UW2TRACE v5: ring 546 x 60 + 16K string arena installed', 13, 10, '$'

ring:
        times RING_RECORDS*REC_SIZE db 0
ring_end:

arena:
        times ARENA_SIZE db 0
a_wr:   dw 0                                ; arena write offset (within this segment)
arena_end:

; ----------------------------------------------------------------- init -----
; The ring and the string arena are part of the image, so init touches no DOS memory manager at
; all: the loader's top-of-64K stack stays valid for the whole init and is simply abandoned after
; int 27h. The resident end MUST cover the arena: anything above CS:DX is released to DOS and gets
; reused by the next program's environment block.
init:
        mov ax, cs
        mov ds, ax
        xor ax, ax
        mov es, ax
        mov ax, [es:0xD1*4]
        mov [cs:i_od1], ax
        mov ax, [es:0xD1*4+2]
        mov [cs:i_od1+2], ax
        mov word [cs:i_ring], cs            ; ring lives in this segment at `ring`
        mov word [cs:i_ring_off], ring
        mov word [cs:i_cnt], RING_RECORDS
        mov word [cs:i_pend], 0xFFFF
        mov word [cs:i_en], 1
        mov word [cs:i_rec], REC_SIZE
        mov word [cs:i_arena], arena
        mov word [cs:i_asz], ARENA_SIZE
        mov word [cs:a_wr], arena
        xor ax, ax
        mov ds, ax
        mov word [0xD1*4], handler_d1
        mov [0xD1*4+2], cs
        mov ax, cs
        mov ds, ax
        mov ah, 9
        mov dx, msg_ok
        int 0x21
        mov dx, arena_end                   ; int 27h keeps CS:0 .. CS:DX resident (ring AND string arena)
        int 0x27
