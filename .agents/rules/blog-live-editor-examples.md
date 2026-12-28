---
trigger: glob
globs:
  - "blog/**"
  - "public/blog/**"
description: Condensed .klem Live Editor syntax and URL-linking guide for linking blog posts to interactive browser panel examples.
---

# Live Editor (`.klem`) Syntax & Blog Linking Rule

When writing or updating a blog post in `klemcad-landing`, include an interactive **"Open this cabinet in the Free Live Editor"** link (`/live-editor/?z=<base64url>` or `/live-editor/?sample=<id>`) whenever the post discusses a concrete panel layout, wiring topology, EMI separation, thermal budget, terminal strip, SCCR, or CNC control build.

## 1. Linking Rules for Blog Posts

1. **Prefer a custom `.klem` example encoded in `?z=`** when the article teaches a specific circuit or failure/fix pair (for example, NFPA 79 vs. CSA wire colors, divided EMI ducts, terminal comb jumpers, dual-channel E-Stop, or rear-routed 48V motor power). Use built-in samples (`?sample=cnc-plasma`, `?sample=vfd-starter`, `?sample=safety-24v`) when they directly match the post.
2. **Every linked `.klem` example MUST be an honest, safe cabinet** that compiles with **`0` errors and `0` non-`RULE-001` warnings** (never ship broken or sloppy wiring unless the post explicitly labels it as a *"Before (broken)"* link paired with an *"After (fixed)"* link!).
3. **Never exceed 48 placed components** (`DEFAULT_MAX_COMPONENTS = 48`) and use **1 enclosure** per Live Editor example.
4. **Keep URLs compact:** `?z=` uses RFC 1951 raw deflate + unpadded base64url (decompressed payload cap: `64 KiB`, target URL `< 3,500` chars).

### Generating a Verified `?z=` Link (1-Command Python Helper)

```bash
python3 - <<'PY'
import base64, zlib
src = open("example.klem", "rb").read()
c = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
raw = c.compress(src) + c.flush()
z = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
print(f"https://klemcad.com/live-editor/?z={z}")
PY
```

Supported query parameters: `?z=<b64url>` > `?code=<url-encoded-utf8>` > `?sample=cnc-plasma|vfd-starter|safety-24v`, plus optional `&preview=backplate` and `&split=42,50`.

## 2. Condensed `.klem` Grammar Cheat Sheet

Comments start with `#`. Coordinates are **millimeters** (origin `(0, 0)` at bottom-left of the backplate; `x` right, `y` up).

### Enclosure, Constants, Rails & Ducts

```klem
enclosure PANEL_ID 600x800x260 nema 12 standoff 60 ambient 30C max_temp 55C sccr 5kA
# nema: 1 | 12 | 3R | 4 | 4X
# optional: material steel | stainless | aluminum | fiberglass (default steel)
# standoff >= 30 required if any net uses `rear` routing

let X_DL = 35
let Y_TOP = 610

rail R_TOP at (75, Y_TOP) len 450 TS35x7.5     # y = rail centerline; profiles: TS35x7.5 | TS35x15
duct D_TOP (35, 725) -> (565, 725) 50x80 divided
duct D_L   (35, 275) -> (35, 725)  50x80 divided
# `divided` creates separate POWER and SIGNAL channels (mandatory when mixing AC power & 24VDC/analog!)
```

### Custom Components (`def`) & Port Positioning

```klem
def MyDrive {
  size 34x118x76                # WxHxD in mm
  mount backplate               # din | backplate | door | bottom | top | left | right
  category drive                # psu | breaker | contactor | relay | plc | vfd | drive | filter | generic
  watts 12W
  volts 48VDC                   # <N>VAC | <N>VDC
  fla 4A
  pe required                   # optional: requires PE terminal bonded to pe_bar
  clearance top 20 bottom 20    # cooling keep-out zones (must not touch ducts/parts)
  color #334155
  meta { mpn = "DM556E", vendor = "Leadshine" }
  ports {
    # syntax: <face> <role> <pins> [@x=a..b | @y=a..b | @x=p | @(x,y)]
    # faces: top | bottom | left | right | front | inward (use `inward` on door-mounted switches!)
    # roles: power | power_in | power_out | io | safety | analog | comm | pe
    # pin syntax: ranges IN[0..7], differential suffixes STEP[0..3]{+,-}, multiplicity +48V(4), required !
    top    power_in  V+!, GND!
    bottom power_out A+, A-, B+, B-
    left   io        PUL+, PUL-, DIR+, DIR-
  }
}
```

### Placing Components (`place`) & Terminal Bridges (`bridge`)

```klem
# Built-in generators:
#   mpn:OT63F2 | mpn:OT63F3 | breaker(poles, amps) | psu(volts, amps)
#   tb(N) | dist_block(N) | pe_bar(N) | cpc(N) | gland(dia) | bulkhead(N, cutout=rect(WxH)|round(D))
place Q1      "Main Disconnect" as mpn:OT63F2       on R_TOP @ 10
place CB1     "24V Breaker"     as breaker(2, 6A)   on R_TOP @ +12   # `@ +gap` stacks right of previous part
place PS24    "24V Logic PSU"   as psu(24VDC, 5A)   on R_TOP @ +15
place TB1     "Field Strip"     as tb(8)            on R_MID @ 10    # pins: 1..8 (or explicit 1T / 1B clamps)
bridge TB1[1..4]                                                     # comb jumper bar across slices 1..4
place PE_STAR "Star Ground"     as pe_bar(8)        on R_TOP @ +20   # required on metallic enclosures

# Direct backplate / wall / door placement (optional named pin labels work in wires and schematics):
place DRV1    "X Drive"         as MyDrive          on backplate at (340, 75)
place J_X1    "X Motor CPC4"    as cpc(4)           on bottom    at (357, 125) {
  P1 = "A+", P2 = "A-", P3 = "B+", P4 = "B-"
}
# Wire endpoints accept either J_X1.P1 or J_X1.A+.
place G_AC    "M20 Gland"       as gland(20)        on bottom    at (80, 120)
place ESTOP   "Door E-Stop"     40x40x48            on door      at (485, 600) cutout round(22.5) fla 0.1A color #dc2626 {
  inward safety NC1_1, NC1_2, NC2_1, NC2_2
}
```

### Nets (`net`), Wires (`->`), Fan-Outs (`NET.*`) & Shielded Cables (`cable`)

```klem
# syntax: net <NAME> <VOLTAGE> [<AMPS>] <class> <GAUGE> [<insul>] <COLOR> [front|rear|direct]
# class:  power | control | safety | analog | comm | pe
# gauge:  24AWG..2AWG or 0.5mm2..35mm2 (NOTE: UL 508A min control wire is 18AWG; always supply <AMPS> to avoid AMP-001!)
# insul:  thhn | mtw | stp (use `stp` inside a `cable ... bend 15` block for twisted shielded pairs!)
# color:  black | red | blue | white | white_blue | yellow | orange | gray | brown | green_yellow
net AC_L1   240VAC 10A  power   12AWG thhn black
net V24_P   24VDC   3A  control 16AWG thhn blue
net SIG_STP 5VDC  0.1A  analog  22AWG stp  orange
net MOT_DRV 48VDC   4A  control 16AWG thhn black direct
net PE_NET  0V          pe      14AWG thhn green_yellow

# Point-to-point, chained, and bundle fan-out connections:
Q1.{T1, T2} -> CB1.{L1, L2} : {AC_L1, AC_L2}
PS24.+24V -> TB1.1T : V24_P
TB1.1B -> ESTOP.NC1_1 : V24_P

# Shielded multi-conductor / twisted-pair cables with 360-deg star ground bond:
cable CBL_STP "Step/Dir Shielded Pairs" od 7.5 bend 15 shielded clamp360 -> PE_STAR {
  CSMIO.{STEP0+, STEP0-, DIR0+, DIR0-} -> DRV1.{PUL+, PUL-, DIR+, DIR-} : SIG_STP.*
}
cable CBL_X1 "X1 Motor" od 10.5 bend 20 double_shield clamp360 -> PE_STAR {
  DRV1.{A+, A-, B+, B-} -> J_X1.P[1..4] : MOT_DRV.*
}
```

## 3. Pitfalls to Avoid (Zero-Error / Zero-Warning Checklist)

1. **Always include `<AMPS>` on every non-PE `net`** (e.g., `24VDC 0.1A`) so `Pass6_Ampacity` never emits `AMP-001` warnings on terminal-to-bulkhead wires.
2. **Minimum control gauge is `18AWG`** (`20AWG` fails UL 508A `AMP-002` on 24VDC control circuits; `22AWG`/`24AWG` is for `analog`/`comm` signals).
3. **Never short two distinct net names across a feed-through terminal (`TB1.3T` and `TB1.3B`)**; use the SAME named net on both sides (do NOT use `NET.*` separately on top and bottom clamps!).
4. **Always include `pe_bar(N)` on metallic enclosures** (`steel`/`stainless`/`aluminum`) and bond every device with `pe required` to it.
5. **Put `22AWG stp` inside a `cable ... bend 15..20 shielded clamp360 -> PE_STAR` block** so twisted-pair shielded signals route cleanly through ducts without tripping `8x OD` rigid-cable bend-radius errors (`DUCT-005`).
6. **Use `divided` ducts** whenever power and 24VDC/analog share a duct run, and keep `clearance top/bottom` boxes clear of adjacent ducts (`PHYS-003`).
7. **Always verify zero em-dashes and honest copy** in the surrounding blog text (follow `klemcad-landing/AGENTS.md` and `blog/AGENTS.md`).
