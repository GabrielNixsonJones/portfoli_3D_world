"""
CGA-Style Japanese Architectural Shape Grammar Engine (Müller et al., 2006)
for Blender 5.0 procedural city/island generation.

Implements formal Scope transformations (`split_x`, `split_z`, `repeat_x`, `extrude_box`)
and authentic Edo-period Japanese production rules:
  - Koshita cedar wainscot cladding & proud Hashira structural timber framing
  - Koshi vertical merchant lattice bays & Katōmado temple/castle windows
  - Genkan sliding shoji doors with cantilevered Hisashi entry eaves & Noren curtains
  - Engawa perimeter balconies with Kōran crimson/timber railings & gold Giboshi finials
  - Masugumi (Tokyō) stepped eave bracket clusters & exposed Taruki cedar rafters
  - Chidori-hafu decorative triangular roof gables & twin golden Shachihoko finials
"""

import math
import random
from mathutils import Vector, Matrix


class Scope:
    """Oriented local coordinate volume (origin at center of bottom face, +X right, +Y back, +Z up)."""
    __slots__ = ("mat", "w", "d", "h", "seed")

    def __init__(self, mat, w, d, h, seed=0):
        self.mat = mat.copy()
        self.w = float(w)
        self.d = float(d)
        self.h = float(h)
        self.seed = seed

    def translate(self, dx=0.0, dy=0.0, dz=0.0):
        return Scope(self.mat @ Matrix.Translation((dx, dy, dz)), self.w, self.d, self.h, self.seed)

    def rotate_z(self, angle):
        return Scope(self.mat @ Matrix.Rotation(angle, 4, "Z"), self.w, self.d, self.h, self.seed)

    def resize(self, w=None, d=None, h=None):
        return Scope(self.mat, self.w if w is None else w, self.d if d is None else d, self.h if h is None else h, self.seed)

    def split_z(self, bands):
        """
        CGA vertical split: `bands` is a list of (name, height_value) where positive values are absolute meters
        and negative values are relative weights filling remaining height.
        Returns dict[name -> Scope] stacked cleanly from z=0 to z=self.h.
        """
        abs_sum = sum(v for _, v in bands if v > 0.0)
        rel_sum = sum(-v for _, v in bands if v < 0.0)
        rem = max(0.0, self.h - abs_sum)
        out = []
        cur_z = 0.0
        for idx, (tag, val) in enumerate(bands):
            bh = val if val > 0.0 else (rem * (-val / rel_sum) if rel_sum > 0.0 else 0.0)
            if bh > 1e-4:
                out.append((tag, Scope(self.mat @ Matrix.Translation((0.0, 0.0, cur_z)), self.w, self.d, bh, self.seed + idx * 13)))
                cur_z += bh
        return out

    def split_x_uniform(self, count):
        """CGA horizontal repeat split along local X into `count` equal bay scopes."""
        count = max(1, int(count))
        bw = self.w / count
        out = []
        for i in range(count):
            cx = -self.w * 0.5 + (i + 0.5) * bw
            out.append(Scope(self.mat @ Matrix.Translation((cx, 0.0, 0.0)), bw, self.d, self.h, self.seed + i * 29))
        return out

    def face_scopes(self):
        """
        Extract the 4 outward-facing facade scopes (front=-Y, back=+Y, left=-X, right=+X).
        Each returned face scope has local -Y pointing OUTWARD from the building, +X running along the wall, +Z up,
        with origin at the bottom-center of the wall's outer surface and depth d=0.16.
        """
        hw, hd = self.w * 0.5, self.d * 0.5
        return [
            ("front", Scope(self.mat @ Matrix.Translation((0.0, -hd, 0.0)), self.w, 0.16, self.h, self.seed + 1)),
            ("back",  Scope(self.mat @ Matrix.Translation((0.0,  hd, 0.0)) @ Matrix.Rotation(math.pi, 4, "Z"), self.w, 0.16, self.h, self.seed + 2)),
            ("left",  Scope(self.mat @ Matrix.Translation((-hw, 0.0, 0.0)) @ Matrix.Rotation(-math.pi * 0.5, 4, "Z"), self.d, 0.16, self.h, self.seed + 3)),
            ("right", Scope(self.mat @ Matrix.Translation(( hw, 0.0, 0.0)) @ Matrix.Rotation( math.pi * 0.5, 4, "Z"), self.d, 0.16, self.h, self.seed + 4)),
        ]


def _emit_box(emit_box_fn, col, name, scope, lx, ly, lz, sx, sy, sz, mat, collider_list=None):
    """Emit a box in `scope`'s local coordinate frame via the caller's `add_box` helper."""
    wp = scope.mat @ Vector((lx, ly, lz))
    rot_e = scope.mat.to_euler("XYZ")
    return emit_box_fn(col, name, wp, (sx, sy, sz), rot_e, mat, collider_list=collider_list)


# ---------------------------------------------------------------------------
# Terminal Architectural Grammar Rules
# ---------------------------------------------------------------------------

def rule_koshita_wainscot(emit_box, col, prefix, face_scope, mats, dark_style=False):
    """Lower wooden Koshita horizontal cedar boarding + protective stone/timber base rail."""
    bw = face_scope.w - 0.24
    bh = face_scope.h
    if bw < 0.35 or bh < 0.15:
        return
    board_mat = mats["timber"] if dark_style else mats["wood_warm"]
    # Recessed boarding panel + proud cap rail + rhythmic vertical batten strips
    _emit_box(emit_box, col, f"{prefix}_KoshitaPanel", face_scope, 0.0, 0.04, bh * 0.5, bw, 0.08, bh, board_mat)
    _emit_box(emit_box, col, f"{prefix}_KoshitaCap", face_scope, 0.0, -0.02, bh, bw + 0.08, 0.11, 0.09, mats["timber"])
    n_battens = max(2, int(round(bw / 0.72)))
    for i in range(n_battens + 1):
        bx = -bw * 0.5 + (i / float(n_battens)) * bw
        _emit_box(emit_box, col, f"{prefix}_Bat_{i}", face_scope, bx, -0.01, bh * 0.5, 0.055, 0.06, bh, mats["timber"])


def rule_koshi_window_bay(emit_box, col, prefix, bay_scope, mats, pillar_mat, lattice_bars=3):
    """Traditional Edo Koshi slatted cedar lattice over a warm glowing shoji screen."""
    win_w = min(bay_scope.w * 0.70, 1.48)
    win_h = min(bay_scope.h * 0.74, 1.18)
    if win_w < 0.45 or win_h < 0.40:
        return
    cz = bay_scope.h * 0.50

    # Warm glowing shoji backing pane
    _emit_box(emit_box, col, f"{prefix}_Glow", bay_scope, 0.0, 0.045, cz, win_w, 0.06, win_h, mats["shoji_glow"])
    # Outer proud frame rails & sill
    _emit_box(emit_box, col, f"{prefix}_Head", bay_scope, 0.0, -0.025, cz + win_h * 0.5, win_w + 0.18, 0.12, 0.095, mats["timber"])
    _emit_box(emit_box, col, f"{prefix}_Sill", bay_scope, 0.0, -0.045, cz - win_h * 0.5, win_w + 0.24, 0.16, 0.095, mats["timber"])
    for sx in (-1.0, 1.0):
        _emit_box(emit_box, col, f"{prefix}_Jamb_{sx:.0f}", bay_scope, sx * win_w * 0.5, -0.025, cz, 0.085, 0.11, win_h + 0.08, mats["timber"])
    # Fine vertical Koshi wooden slats + center horizontal transom bar
    for i in range(1, lattice_bars + 1):
        tx = -win_w * 0.5 + (i / float(lattice_bars + 1)) * win_w
        _emit_box(emit_box, col, f"{prefix}_Slat_{i}", bay_scope, tx, -0.02, cz, 0.042, 0.07, win_h, mats["timber"])
    _emit_box(emit_box, col, f"{prefix}_MidBar", bay_scope, 0.0, -0.02, cz + win_h * 0.08, win_w, 0.065, 0.05, mats["timber"])


def rule_katomado_window_bay(emit_box, col, prefix, bay_scope, mats, pillar_mat):
    """Authentic Japanese Katōmado bell-arched temple/castle window framed in lacquer & gold trim."""
    win_w = min(bay_scope.w * 0.64, 1.38)
    win_h = min(bay_scope.h * 0.78, 1.28)
    if win_w < 0.48 or win_h < 0.48:
        return
    cz = bay_scope.h * 0.50

    # Lower wider glowing chamber + stepped arched upper bell crown
    lower_h = win_h * 0.64
    upper_h = win_h * 0.36
    _emit_box(emit_box, col, f"{prefix}_KatoGlowL", bay_scope, 0.0, 0.045, cz - upper_h * 0.5, win_w, 0.06, lower_h, mats["shoji_glow"])
    _emit_box(emit_box, col, f"{prefix}_KatoGlowU", bay_scope, 0.0, 0.045, cz + lower_h * 0.5, win_w * 0.66, 0.06, upper_h, mats["shoji_glow"])

    # Crimson/lacquer bell frame + stepped arch shoulders + golden sill accent
    _emit_box(emit_box, col, f"{prefix}_KatoSill", bay_scope, 0.0, -0.05, cz - win_h * 0.5, win_w + 0.30, 0.17, 0.10, pillar_mat)
    _emit_box(emit_box, col, f"{prefix}_KatoGold", bay_scope, 0.0, -0.065, cz - win_h * 0.5 - 0.06, win_w + 0.22, 0.08, 0.045, mats["gold"])
    _emit_box(emit_box, col, f"{prefix}_KatoCrown", bay_scope, 0.0, -0.035, cz + win_h * 0.5, win_w * 0.78, 0.13, 0.10, pillar_mat)
    for sx in (-1.0, 1.0):
        _emit_box(emit_box, col, f"{prefix}_KatoSide_{sx:.0f}", bay_scope, sx * win_w * 0.5, -0.03, cz - upper_h * 0.5, 0.10, 0.12, lower_h + 0.06, pillar_mat)
        _emit_box(emit_box, col, f"{prefix}_KatoArch_{sx:.0f}", bay_scope, sx * win_w * 0.34, -0.03, cz + lower_h * 0.5, 0.10, 0.12, upper_h + 0.06, pillar_mat)
    # Fine vertical & arched transom mullions
    for sx in (-0.18, 0.0, 0.18):
        _emit_box(emit_box, col, f"{prefix}_KatoMun_{sx:.2f}", bay_scope, win_w * sx, -0.015, cz, 0.04, 0.065, win_h * 0.92, mats["timber"])
    _emit_box(emit_box, col, f"{prefix}_KatoBarH", bay_scope, 0.0, -0.015, cz + lower_h * 0.5 - upper_h * 0.5, win_w * 0.94, 0.065, 0.055, mats["timber"])


def rule_genkan_entrance(emit_box, col, prefix, face_scope, mats, pillar_mat, door_w, door_h, add_noren=True, awning_mat=None):
    """Grand Japanese sliding Genkan doorway with cantilevered Hisashi entry awning & optional hanging Noren curtains."""
    # Framing posts, lintel, wooden sill
    for sx in (-1.0, 1.0):
        _emit_box(emit_box, col, f"{prefix}_DJamb_{sx:.0f}", face_scope, sx * (door_w * 0.5 + 0.07), -0.03, door_h * 0.5 + 0.04, 0.15, 0.16, door_h + 0.08, pillar_mat)
    _emit_box(emit_box, col, f"{prefix}_DLintel", face_scope, 0.0, -0.045, door_h + 0.10, door_w + 0.44, 0.20, 0.16, pillar_mat)
    _emit_box(emit_box, col, f"{prefix}_DSill", face_scope, 0.0, -0.035, 0.055, door_w + 0.28, 0.16, 0.11, mats["timber"])

    # Lower cedar kick panel + upper glowing shoji lattice door panels
    kick_h = door_h * 0.35
    pane_h = door_h - kick_h - 0.08
    _emit_box(emit_box, col, f"{prefix}_DKick", face_scope, 0.0, 0.035, 0.08 + kick_h * 0.5, door_w, 0.08, kick_h, mats["wood_warm"])
    _emit_box(emit_box, col, f"{prefix}_DGlow", face_scope, 0.0, 0.045, 0.08 + kick_h + pane_h * 0.5, door_w, 0.07, pane_h, mats["shoji_glow"])
    _emit_box(emit_box, col, f"{prefix}_DSeam", face_scope, 0.0, -0.025, door_h * 0.5 + 0.04, 0.095, 0.11, door_h, mats["timber"])
    _emit_box(emit_box, col, f"{prefix}_DMidR", face_scope, 0.0, -0.025, 0.08 + kick_h, door_w, 0.11, 0.085, mats["timber"])
    for frac in (0.33, 0.67):
        _emit_box(emit_box, col, f"{prefix}_DShH_{frac:.2f}", face_scope, 0.0, -0.015, 0.08 + kick_h + pane_h * frac, door_w, 0.08, 0.048, mats["timber"])
    for sx in (-0.25, 0.25):
        _emit_box(emit_box, col, f"{prefix}_DShV_{sx:.2f}", face_scope, door_w * sx, -0.015, 0.08 + kick_h + pane_h * 0.5, 0.048, 0.08, pane_h, mats["timber"])

    # Cantilevered Hisashi entry rain-canopy rooflet over the doorway + angled timber support brackets
    # Note: in face_scope (-Y outward, +Z up), +X rotation tilts -Y downward to shed rain away from the door.
    canopy_w = door_w + 0.92
    canopy_d = 0.84
    canopy_z = door_h + 0.30
    tilt_scope = Scope(face_scope.mat @ Matrix.Translation((0.0, -canopy_d * 0.42, canopy_z)) @ Matrix.Rotation(math.radians(17.0), 4, "X"), canopy_w, canopy_d, 0.13, face_scope.seed)
    _emit_box(emit_box, col, f"{prefix}_HisashiRoof", tilt_scope, 0.0, 0.0, 0.0, canopy_w, canopy_d, 0.12, mats["roof_slate"])
    _emit_box(emit_box, col, f"{prefix}_HisashiTrim", tilt_scope, 0.0, -canopy_d * 0.46, -0.02, canopy_w + 0.08, 0.09, 0.10, mats["wood_warm"])
    # Support brackets underneath hisashi
    for sx in (-1.0, 1.0):
        _emit_box(emit_box, col, f"{prefix}_HisashiBr_{sx:.0f}", face_scope, sx * (door_w * 0.5 + 0.22), -0.28, door_h + 0.14, 0.10, 0.52, 0.10, mats["timber"])

    # Traditional split Noren shop/inn doorway curtains hanging cleanly from a bamboo rod beneath the lintel
    if add_noren:
        n_mat = awning_mat if awning_mat is not None else mats["awning_red"]
        _emit_box(emit_box, col, f"{prefix}_NorenRod", face_scope, 0.0, -0.18, door_h - 0.02, door_w + 0.12, 0.05, 0.05, mats["timber"])
        n_panels = 3
        gap = 0.06
        pw = (door_w - gap * (n_panels + 1)) / n_panels
        nh = 0.56
        for pi in range(n_panels):
            px = -door_w * 0.5 + gap + (pi + 0.5) * pw + pi * gap
            _emit_box(emit_box, col, f"{prefix}_Noren_{pi}", face_scope, px, -0.18, door_h - 0.05 - nh * 0.5, pw, 0.035, nh, n_mat)


def rule_masugumi_and_rafters(emit_box, col, prefix, tier_scope, mats, pillar_mat, dense=False):
    """
    Authentic Japanese Masugumi / Tokyō stepped eave corbel brackets + exposed projecting Taruki cedar rafters
    underneath the roof cornice on all 4 facades.
    """
    top_z = tier_scope.h
    for ftag, fscope in tier_scope.face_scopes():
        span = fscope.w - 0.30
        if span < 1.2:
            continue
        # Main upper frieze lintel (Kashiranuki) + stepped bracket beam
        _emit_box(emit_box, col, f"{prefix}_{ftag}_Frieze", fscope, 0.0, -0.05, top_z - 0.20, fscope.w + 0.18, 0.16, 0.15, pillar_mat)
        # Repeating Masugumi stepped corbel bracket blocks
        step = 1.15 if dense else 1.55
        n_br = max(2, int(round(span / step)))
        for i in range(n_br + 1):
            bx = -span * 0.5 + (i / float(n_br)) * span
            # Lower block (Daito) + upper wider cantilevered arm (Hijiki)
            _emit_box(emit_box, col, f"{prefix}_{ftag}_Daito_{i}", fscope, bx, -0.13, top_z - 0.13, 0.20, 0.22, 0.14, pillar_mat)
            _emit_box(emit_box, col, f"{prefix}_{ftag}_Hijiki_{i}", fscope, bx, -0.22, top_z - 0.03, 0.36, 0.34, 0.11, mats["wood_warm"])

        # Rhythmic exposed Taruki rafter tails peeking out beneath the roof eave
        r_step = 0.65 if dense else 0.92
        n_raf = max(4, int(round(span / r_step)))
        for i in range(n_raf + 1):
            rx = -span * 0.5 + (i / float(n_raf)) * span
            _emit_box(emit_box, col, f"{prefix}_{ftag}_Raf_{i}", fscope, rx, -0.44, top_z + 0.03, 0.075, 0.62, 0.075, mats["wood_warm"])


def rule_engawa_balcony(emit_box, col, prefix, tier_scope, mats, rail_mat, open_front_w=0.0, gold_giboshi=True):
    """
    Projecting Japanese Engawa wooden veranda deck wrapped in Kōran balcony railings,
    spaced balustrade posts, underside joists, and golden Giboshi corner finials.
    """
    ext = 0.72
    pw = tier_scope.w + ext * 2.0
    pd = tier_scope.d + ext * 2.0
    _emit_box(emit_box, col, f"{prefix}_EngawaDeck", tier_scope, 0.0, 0.0, -0.06, pw, pd, 0.22, mats["wood_warm"])
    # Perimeter dark fascia trim under veranda edge
    _emit_box(emit_box, col, f"{prefix}_EngawaRim", tier_scope, 0.0, 0.0, -0.19, pw - 0.18, pd - 0.18, 0.12, mats["timber"])

    bal_scope = tier_scope.resize(w=pw, d=pd, h=0.88)
    rh = 0.78
    for ftag, fscope in bal_scope.face_scopes():
        span = fscope.w - 0.16
        if ftag == "front" and open_front_w > 0.2:
            # Split front railing symmetrically around doorway opening
            wing = (span - open_front_w) * 0.5
            if wing < 0.45:
                continue
            for sx in (-1.0, 1.0):
                cx = sx * (open_front_w * 0.5 + wing * 0.5)
                _emit_box(emit_box, col, f"{prefix}_FRailT_{sx:.0f}", fscope, cx, 0.08, rh, wing, 0.14, 0.10, rail_mat)
                _emit_box(emit_box, col, f"{prefix}_FRailM_{sx:.0f}", fscope, cx, 0.08, rh * 0.52, wing, 0.10, 0.08, rail_mat)
                _emit_box(emit_box, col, f"{prefix}_FPostE_{sx:.0f}", fscope, sx * (open_front_w * 0.5), 0.08, rh * 0.56, 0.15, 0.15, rh + 0.14, rail_mat)
                if gold_giboshi:
                    _emit_box(emit_box, col, f"{prefix}_FGib_{sx:.0f}", fscope, sx * (open_front_w * 0.5), 0.08, rh + 0.14, 0.14, 0.14, 0.15, mats["gold"])
        else:
            # Continuous top rail + mid rail + vertical posts
            _emit_box(emit_box, col, f"{prefix}_{ftag}_RailT", fscope, 0.0, 0.08, rh, span, 0.14, 0.10, rail_mat)
            _emit_box(emit_box, col, f"{prefix}_{ftag}_RailM", fscope, 0.0, 0.08, rh * 0.52, span, 0.10, 0.08, rail_mat)
            n_posts = max(2, int(round(span / 1.9)))
            for i in range(1, n_posts):
                px = -span * 0.5 + (i / float(n_posts)) * span
                _emit_box(emit_box, col, f"{prefix}_{ftag}_BalP_{i}", fscope, px, 0.08, rh * 0.5, 0.11, 0.11, rh, rail_mat)

    # 4 corner posts + golden Giboshi ornamental caps
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            cx = sx * (pw * 0.5 - 0.08)
            cy = sy * (pd * 0.5 - 0.08)
            _emit_box(emit_box, col, f"{prefix}_CorP_{sx:.0f}_{sy:.0f}", tier_scope, cx, cy, rh * 0.56, 0.18, 0.18, rh + 0.16, rail_mat)
            if gold_giboshi:
                _emit_box(emit_box, col, f"{prefix}_CorG_{sx:.0f}_{sy:.0f}", tier_scope, cx, cy, rh + 0.16, 0.15, 0.15, 0.16, mats["gold"])


def rule_chidori_hafu_gable(emit_box, col, prefix, roof_scope, mats, roof_mat, scale=1.0, add_gold_crest=True):
    """
    Iconic Japanese Chidori-hafu triangular decorative roof dormer gable protruding from roof slopes
    (classic Himeji / Osaka Castle & refined merchant townhouse silhouette).
    """
    gw = 2.5 * scale
    gh = 1.22 * scale
    gd = 1.45 * scale
    # Stepped plaster triangular tympanum penetrating back into the main roof slope
    for step_i, (frac_w, frac_z, sh) in enumerate([(0.88, 0.18, 0.38), (0.60, 0.50, 0.34), (0.30, 0.78, 0.28)]):
        _emit_box(emit_box, col, f"{prefix}_GableWall_{step_i}", roof_scope, 0.0, gd * 0.12, gh * frac_z, gw * frac_w, gd * 0.85, gh * sh, mats["plaster"])
    # Decorative vertical wooden lattice & tie-beam in gable pediment
    _emit_box(emit_box, col, f"{prefix}_GableVent", roof_scope, 0.0, -gd * 0.32, gh * 0.36, gw * 0.36, 0.07, gh * 0.38, mats["timber"])
    _emit_box(emit_box, col, f"{prefix}_GableBaseBeam", roof_scope, 0.0, -gd * 0.31, gh * 0.04, gw * 0.94, 0.12, 0.10 * scale, mats["timber"])
    # Sloped left & right dark-slate gable roof bargeboards meeting at a crisp A-frame apex (^).
    # In right-handed coords (+X right, +Z up), +Y rotation tilts +X downward (-Z), so use +sx * slope_ang.
    slope_len = math.hypot(gw * 0.62, gh * 0.98)
    slope_ang = math.atan2(gh * 0.98, gw * 0.56)
    for sx in (-1.0, 1.0):
        s_mat = (
            roof_scope.mat
            @ Matrix.Translation((sx * gw * 0.29, gd * 0.05, gh * 0.54))
            @ Matrix.Rotation(sx * slope_ang, 4, "Y")
        )
        s_sc = Scope(s_mat, slope_len, gd * 0.96, 0.16 * scale, roof_scope.seed)
        _emit_box(emit_box, col, f"{prefix}_GableBarge_{sx:.0f}", s_sc, 0.0, 0.0, 0.0, slope_len, gd * 0.96, 0.15 * scale, roof_mat)
        _emit_box(emit_box, col, f"{prefix}_GableTrim_{sx:.0f}", s_sc, 0.0, -gd * 0.48, -0.04 * scale, slope_len + 0.06, 0.09, 0.10 * scale, mats["wood_warm"])
    # Ridge cap running back into the roof & golden Gegyo pendant crest tucked under the apex
    _emit_box(emit_box, col, f"{prefix}_GableRidge", roof_scope, 0.0, gd * 0.14, gh * 1.04, 0.26 * scale, gd * 1.25, 0.20 * scale, mats["roof_trim"])
    if add_gold_crest:
        _emit_box(emit_box, col, f"{prefix}_GableGold", roof_scope, 0.0, -gd * 0.36, gh * 0.74, 0.22 * scale, 0.12, 0.32 * scale, mats["gold"])


def rule_shachihoko_finials(emit_box, col, prefix, ridge_scope, mats, ridge_half_len, scale=1.0):
    """Twin golden Shachihoko curved mythical carp-dragon guardian finials seated firmly on castle keep ridge ends."""
    for sx in (-1.0, 1.0):
        base_x = sx * ridge_half_len
        # Plinth base firmly embedded on the ridge end, arching body, proud skyward tail fin
        _emit_box(emit_box, col, f"{prefix}_ShachiPed_{sx:.0f}", ridge_scope, base_x, 0.0, 0.04 * scale, 0.44 * scale, 0.34 * scale, 0.20 * scale, mats["roof_trim"])
        _emit_box(emit_box, col, f"{prefix}_ShachiBase_{sx:.0f}", ridge_scope, base_x, 0.0, 0.28 * scale, 0.36 * scale, 0.26 * scale, 0.36 * scale, mats["gold"])
        _emit_box(emit_box, col, f"{prefix}_ShachiMid_{sx:.0f}", ridge_scope, base_x + sx * 0.09 * scale, 0.0, 0.58 * scale, 0.26 * scale, 0.22 * scale, 0.38 * scale, mats["gold"])
        _emit_box(emit_box, col, f"{prefix}_ShachiTail_{sx:.0f}", ridge_scope, base_x - sx * 0.03 * scale, 0.0, 0.88 * scale, 0.38 * scale, 0.18 * scale, 0.28 * scale, mats["gold"])


# ---------------------------------------------------------------------------
# High-Level Composite Grammar Productions (Tier Bodies & Full Archetypes)
# ---------------------------------------------------------------------------

def apply_story_grammar(
    emit_box,
    col,
    col_objs,
    name,
    loc,
    w,
    d,
    h,
    rot_z,
    mats,
    pillar_mat_key="timber",
    archetype="machiya",
    story_idx=0,
    door_front=False,
    add_balcony=False,
    balcony_open_front=False,
    add_noren=False,
    awning_mat=None,
    dense_brackets=False,
):
    """
    Execute the complete CGA Shape Grammar derivation on a single building story:
      Axiom(w, d, h)
        -> CorePlaster + CornerHashira
        -> split_z([Koshita(28%), MidFacade(54%), UpperTransom(18%)])
        -> foreach Face:
             Front & door_front -> GenkanEntrance + Flanking(Koshi | Katomado)
             Else               -> split_x_uniform(bays) -> Hashira + (Koshi | Katomado)
        -> MasugumiBrackets + TarukiRafters
        -> Optional EngawaBalcony + KoranRailings
    """
    cx, cy, cz = loc
    seed = abs(hash((name, story_idx))) % 10000
    root_mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(rot_z, 4, "Z")
    scope = Scope(root_mat, w, d, h, seed)
    p_mat = mats[pillar_mat_key]
    is_castle_or_pagoda = archetype in ("pagoda", "keep")

    # 1. Structural plaster core (single clean collider box per ground story!) + 4 proud corner Hashira pillars
    _emit_box(emit_box, col, f"{name}_Core", scope, 0.0, 0.0, h * 0.5, w - 0.18, d - 0.18, h, mats["plaster"], collider_list=col_objs)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            _emit_box(emit_box, col, f"{name}_Corner_{sx:.0f}_{sy:.0f}", scope, sx * (w * 0.5 - 0.09), sy * (d * 0.5 - 0.09), h * 0.5, 0.30, 0.30, h + 0.06, p_mat)

    # Horizontal Nageshi tie beam cleanly separating mid-facade from upper transom frieze
    _emit_box(emit_box, col, f"{name}_Nageshi", scope, 0.0, 0.0, h * 0.80, w + 0.14, d + 0.14, 0.15, p_mat)

    door_w = min(1.85, w * 0.29)
    door_h = min(2.18, h * 0.68)

    # 2. Subdivide each of the 4 facades via CGA split_z & split_x rules
    for ftag, fscope in scope.face_scopes():
        # Vertical grammar bands: Koshita wainscot (lower 26% on ground floor, 16% upper), MidFacade, UpperRanma
        koshita_h = h * (0.25 if story_idx == 0 else 0.16)
        bands = dict(fscope.split_z([("koshita", koshita_h), ("mid", -1.0), ("ranma", h * 0.18)]))
        mid_scope = bands["mid"]
        koshita_scope = bands["koshita"]

        if ftag == "front" and door_front:
            # Center Genkan entrance + Hisashi awning + optional Noren curtain
            rule_genkan_entrance(
                emit_box, col, f"{name}_Front", fscope, mats, p_mat, door_w, door_h,
                add_noren=add_noren, awning_mat=awning_mat,
            )
            # Flanking Koshita wainscot + Koshi/Katomado windows left & right of doorway
            wing_w = (fscope.w * 0.5 - 0.24) - (door_w * 0.5 + 0.26)
            if wing_w >= 0.90:
                wing_cx = door_w * 0.5 + 0.26 + wing_w * 0.5
                for sx in (-1.0, 1.0):
                    wk_scope = Scope(koshita_scope.mat @ Matrix.Translation((sx * wing_cx, 0.0, 0.0)), wing_w, 0.16, koshita_scope.h, fscope.seed)
                    rule_koshita_wainscot(emit_box, col, f"{name}_FWain_{sx:.0f}", wk_scope, mats, dark_style=(not is_castle_or_pagoda))
                    wb_scope = Scope(mid_scope.mat @ Matrix.Translation((sx * wing_cx, 0.0, 0.0)), wing_w, 0.16, mid_scope.h, fscope.seed)
                    if is_castle_or_pagoda:
                        rule_katomado_window_bay(emit_box, col, f"{name}_FWin_{sx:.0f}", wb_scope, mats, p_mat)
                    else:
                        rule_koshi_window_bay(emit_box, col, f"{name}_FWin_{sx:.0f}", wb_scope, mats, p_mat, lattice_bars=3)
        else:
            # Continuous Koshita cedar wainscot along full facade base
            rule_koshita_wainscot(emit_box, col, f"{name}_{ftag}", koshita_scope, mats, dark_style=(story_idx == 0 and not is_castle_or_pagoda))

            # Modular Japanese Ken bay subdivision (~2.3m bay rhythm)
            bay_count = max(1, min(4, int(round((fscope.w - 0.5) / 2.45))))
            inner_mid = mid_scope.resize(w=max(0.8, fscope.w - 0.52))
            bays = inner_mid.split_x_uniform(bay_count)

            # Intermediate structural Hashira vertical posts between bays
            for bi in range(1, bay_count):
                px = -inner_mid.w * 0.5 + (bi / float(bay_count)) * inner_mid.w
                _emit_box(emit_box, col, f"{name}_{ftag}_Post_{bi}", fscope, px, -0.02, h * 0.5, 0.18, 0.18, h, p_mat)

            # Populate each bay with its archetype grammar terminal
            for bi, bscope in enumerate(bays):
                if is_castle_or_pagoda:
                    # Center bays get arched Katōmado; outer bays on wide castle walls get crisp Koshi windows
                    if bay_count == 1 or (bi == bay_count // 2) or (bay_count == 2):
                        rule_katomado_window_bay(emit_box, col, f"{name}_{ftag}_B{bi}", bscope, mats, p_mat)
                    else:
                        rule_koshi_window_bay(emit_box, col, f"{name}_{ftag}_B{bi}", bscope, mats, p_mat, lattice_bars=3)
                else:
                    rule_koshi_window_bay(emit_box, col, f"{name}_{ftag}_B{bi}", bscope, mats, p_mat, lattice_bars=3 if story_idx == 0 else 2)

    # 3. Masugumi eave bracket cornice + exposed Taruki cedar rafters supporting the overhanging roof
    rule_masugumi_and_rafters(emit_box, col, f"{name}_Eave", scope, mats, p_mat, dense=dense_brackets)

    # 4. Engawa balcony + Kōran railings (or clean wooden base deck on ground stories)
    if add_balcony:
        rail_mat = mats["lacquer_red"] if is_castle_or_pagoda or pillar_mat_key == "lacquer_red" else mats["timber"]
        open_w = (door_w + 0.65) if (door_front and balcony_open_front) else 0.0
        rule_engawa_balcony(
            emit_box, col, f"{name}_Bal", scope, mats, rail_mat,
            open_front_w=open_w, gold_giboshi=is_castle_or_pagoda,
        )
    else:
        _emit_box(emit_box, col, f"{name}_Deck", scope, 0.0, 0.0, -0.05, w + 1.15, d + 1.15, 0.26, mats["wood_warm"])
