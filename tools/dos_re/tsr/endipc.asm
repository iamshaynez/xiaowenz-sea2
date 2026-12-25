; ENDIPC.COM -- int 0x65 mailbox compatibility shim for direct MAIN.EXE autoexec.
;
; Original KOUKAI2.COM stays resident and hooks int 0x65 as an IPC mailbox between
; MAIN.EXE's game_over (0FEA:77AF) and END.EXE:
;   AH=0: returns AX = status_word
;   AH=1: copies 21 bytes from CX:BX (segment in CX, offset in BX) into mailbox string buffer
;   AH=2: returns CX:BX pointing to the 21-byte mailbox string buffer
;   AH=3..8: if AL==0 write BX into slot[AH-3], else read AX = slot[AH-3]
;   AH>=9: ignored (no-op iret)
; Remaster autoexec runs MAIN.EXE directly without KOUKAI2.COM, leaving IVT[0x65]=0000:0000
; (verified by live probe: swi(0x65) jumps to physical 0x0000 and corrupts stack).
; Loading this tiny resident COM before MAIN.EXE restores the exact official mailbox semantics,
; keeping MAIN.EXE byte-identical and game rules unchanged. TS side reads it strictly read-only.

bits 16
org 0x100

start:
    jmp init
    nop

align 4
ipc_magic:
    db 'ENDP'                 ; 0x104..0x107 magic ASCII 'ENDP'
ipc_ver:
    dw 1                      ; 0x108 version
ipc_flags:
    dw 0                      ; 0x10A bit0=armed(1), bit1=received-write(3)
ipc_seq:
    dw 0                      ; 0x10C increments on every accepted write
ipc_status:
    dw 0                      ; 0x10E word returned by AH=0
ipc_slots:
    times 9 dw 0              ; 0x110..0x121 slot[0..8] for AH=3..8 (AH=3 -> slot0 @0x110)
ipc_str:
    times 24 db 0             ; 0x122..0x139 21-byte string buffer (AH=1 writes 21B here)

%define S_FLAGS  0x10A
%define S_SEQ    0x10C
%define S_STATUS 0x10E
%define S_SLOTS  0x110
%define S_STR    0x122

%if S_FLAGS != 0x10A
    %error "layout drift S_FLAGS"
%endif
%if S_SLOTS != 0x110
    %error "layout drift S_SLOTS"
%endif
%if S_STR != 0x122
    %error "layout drift S_STR"
%endif

int65_handler:
    push es
    push bx
    cmp ah, 9
    jae .exit2
    cmp ah, 3
    jae .slot_op

    push bx
    mov bl, ah
    xor bh, bh
    shl bx, 1
    jmp word [cs:bx + jump_lo]

.exit2:
    pop bx
    pop es
    iret

.slot_op:
    sub ah, 3
    push si
    push cx
    mov si, S_SLOTS
    mov cl, ah
    xor ch, ch
    shl cx, 1
    add si, cx
    cmp al, 0
    je .write_slot
    mov ax, [cs:si]
    pop cx
    pop si
    pop bx
    pop es
    iret
.write_slot:
    mov [cs:si], bx
    inc word [cs:S_SEQ]
    mov word [cs:S_FLAGS], 3
    pop cx
    pop si
    pop bx
    pop es
    iret

icase0:
    mov ax, [cs:S_STATUS]
    pop bx
    pop bx
    pop es
    iret

icase1:
    pop bx
    push ds
    mov ds, cx
    push si
    push di
    push cx
    mov si, bx
    mov di, S_STR
    push cs
    pop es
    mov cx, 21
    cld
    rep movsb
    pop cx
    pop di
    pop si
    pop ds
    inc word [cs:S_SEQ]
    mov word [cs:S_FLAGS], 3
    pop bx
    pop es
    iret

icase2:
    pop bx
    mov cx, cs
    mov bx, S_STR
    pop ax
    pop es
    iret

align 2
jump_lo:
    dw icase0, icase1, icase2
init:
    mov ax, cs
    mov ds, ax
    mov word [cs:S_FLAGS], 1

    push ds
    xor ax, ax
    mov es, ax
    mov ax, int65_handler
    mov [es:0x194], ax
    mov [es:0x196], cs
    pop ds

    mov ah, 9
    mov dx, msg_ok
    int 0x21

    mov dx, resident_end
    int 0x27

resident_end:

msg_ok:
    db 'ENDIPC v1: int 65h mailbox resident$', 0
