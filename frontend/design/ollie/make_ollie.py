"""Builds Ollie in 3D (a .glb) from the measures of his 2D drawing.

    python3 make_ollie.py out.glb        (needs numpy; see README.md)

One skinned mesh, two materials (matt, glossy), colours in the vertices, no
textures: two draw calls. Every part hangs on ONE joint, except the wings,
which bend. So nothing tears, and a hat hung on `head` follows him.

What he can wear is in the same file, each thing a mesh of its own named
`wear_<thing>`, so small it cannot be seen until the app shows it
(src/coach/wear3d.ts).

Units: the drawing's 100 px are 1. He stands on y = 0 and looks along +z.
"""
import json
import struct
import sys
from math import cos, pi, sin

import numpy as np

S = 1 / 100
UP, RIGHT, FRONT = np.eye(3)[[1, 0, 2]]


def P(x, y, z=0):
    """A point of the drawing (120x152, y down), with a depth."""
    return np.array([(x - 60) * S, (148 - y) * S, z * S])


def paint(h, k=1.0):
    """Linear light. k darkens: the viewer's light is stronger than paper."""
    c = np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4) * k


FUR, BELLY = paint("#c7a98e", 0.74), paint("#f4f1e2", 0.92)
GREY, WING, TIP = paint("#8c837b", 0.75), paint("#b3a599", 0.74), paint("#8f847b", 0.7)
YELLOW, YELLOW_DARK = paint("#ffcc00"), paint("#eeb200", 0.95)
INK, WHITE, BLUSH = paint("#1c0f03"), paint("#ffffff"), paint("#e39a80", 0.9)
APPLE, LEAF, WATER, CAP = paint("#e5443a", 0.8), paint("#5fae4b", 0.8), paint("#7cc4f5", 0.85), paint("#2f6fed", 0.75)

smooth = lambda x: (lambda u: u * u * (3 - 2 * u))(np.clip(x, 0, 1))
unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-20)

# ------------------------------------------------------------------ rotations
def quat(axis, deg):
    a = np.radians(np.asarray(deg, float)) / 2
    return np.concatenate([np.sin(a)[..., None] * unit(np.asarray(axis, float)), np.cos(a)[..., None]], -1)


def mul(*qs):
    """The last one turns first."""
    a = qs[0]
    for b in qs[1:]:
        av, aw, bv, bw = a[..., :3], a[..., 3:], b[..., :3], b[..., 3:]
        a = np.concatenate([aw * bv + bw * av + np.cross(av, bv), aw * bw - (av * bv).sum(-1, keepdims=True)], -1)
    return a


def turned(q, v):
    return v + 2 * np.cross(q[..., :3], np.cross(q[..., :3], v) + q[..., 3:] * v)


rx, ry, rz = (lambda d: quat(RIGHT, d)), (lambda d: quat(UP, d)), (lambda d: quat(FRONT, d))


# -------------------------------------------------------------------- surfaces
def surface(f, nu, nv, inside):
    """f(u, v): u goes round, v from end to end. `inside(points)` gives the
    point of the part's core behind each one: normals look away from it."""
    U, V = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
    p, e, W = f(U, V), 1e-4, np.clip(V, 4e-3, 1 - 4e-3)
    n = unit(np.cross(f(U + e, W) - f(U - e, W), f(U, W + e) - f(U, W - e)))
    i = np.arange(nv)[:, None] * (nu + 1) + np.arange(nu)[None]
    t = np.concatenate([np.stack([i, i + 1, i + nu + 1], -1).reshape(-1, 3), np.stack([i + 1, i + nu + 2, i + nu + 1], -1).reshape(-1, 3)])
    p, n = p.reshape(-1, 3), n.reshape(-1, 3)
    if ((p - inside(p, V.reshape(-1))) * n).sum() < 0:
        n = -n
    lost = np.linalg.norm(n, axis=1) < 0.5  # a pole, where the surface has no slope
    n[lost] = unit(p - inside(p, V.reshape(-1)))[lost]
    face = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    t = t[np.linalg.norm(face, axis=1) > 1e-9]
    face = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    flip = (face * n[t].sum(1)).sum(1) < 0
    t[flip] = t[flip][:, ::-1]
    return p, n, t


def ball(c, r, nu=16, nv=10, square=1.0, taper=0.0, bend=None):
    """An ellipsoid; `square` < 1 is boxier, `taper` narrows its top."""
    c, r = np.asarray(c, float), np.broadcast_to(np.asarray(r, float), 3)
    pw = lambda x: np.sign(x) * np.abs(x) ** square

    def f(U, V):
        a, b = 2 * pi * U, pi * V
        y, k = pw(np.cos(b)), 1 - taper * pw(np.cos(b))
        d = np.stack([k * pw(np.sin(b)) * np.cos(a), y, k * pw(np.sin(b)) * np.sin(a)], -1) * r
        return c + (bend(d) if bend else d)

    return surface(f, nu, nv, lambda p, v: c)


def tube(path, rad, nu=10, nv=16, flat=1.0, up=FRONT, closed=False):
    """Follows path(t); `flat` squeezes it sideways; round ends if open."""

    def f(U, V):
        T = V if closed else np.clip((V - 0.15) / 0.7, 0, 1)
        cap = 1 if closed else np.clip(np.minimum(V, 1 - V) / 0.15, 0, 1)
        p, d = path(T), unit(path(T + 1e-3) - path(T - 1e-3))
        r = rad(T) * np.sqrt(np.clip(1 - (1 - cap) ** 2, 0, 1))
        if not closed:
            p = p + d * (np.where(V < 0.5, -1, 1) * (1 - cap) * rad(T))[..., None]
        s = unit(np.cross(d, up))
        w = np.cross(s, d)
        return p + r[..., None] * (np.cos(2 * pi * U)[..., None] * s * flat + np.sin(2 * pi * U)[..., None] * w)

    return surface(f, nu, nv, lambda p, v: path(v if closed else np.clip((v - 0.15) / 0.7, 0, 1)))


def cap(c, u, r, half, nu=22, nv=6, bulge=0.0):
    """The part of a sphere within `half` degrees of the direction u."""
    a1 = unit(np.cross(UP, u))
    a2 = np.cross(u, a1)

    def f(U, V):
        b, a = np.radians(half) * V, 2 * pi * U
        d = np.cos(b)[..., None] * u + np.sin(b)[..., None] * (np.cos(a)[..., None] * a1 + np.sin(a)[..., None] * a2)
        return c + (r + bulge * (1 - V**4))[..., None] * d

    return surface(f, nu, nv, lambda p, v: c)


def curve(*q):
    a, b, c = (np.asarray(x, float) for x in q)
    return lambda T: ((1 - T) ** 2)[..., None] * a + (2 * T * (1 - T))[..., None] * b + (T**2)[..., None] * c


# ---------------------------------------------------------- joints and the skin
joints, parts = {}, []  # name -> (parent, position, how it rests)


def joint(name, parent, at, rest=None):
    joints[name] = (parent, np.asarray(at, float), rest or {})


def add(on, mesh, colour, gloss=False):
    """`on`: a joint, or a function of the points giving [(joint, weight)]."""
    p, n, t = mesh
    c = np.broadcast_to(colour(p) if callable(colour) else colour, p.shape)
    parts.append((p, n, t, c, on(p) if callable(on) else [(on, np.ones(len(p)))], gloss))


HIDDEN = dict(scale=np.full(3, 1e-4))
BODY, BODY_R = P(60, 108), np.array([35, 37, 31]) * S
HEAD, HEAD_R = P(60, 53), 32 * S

joint("root", None, P(60, 148))
joint("body", "root", P(60, 143))
joint("tail", "body", P(60, 132, -26))
# `gaze` and `peek` are the app's: no clip turns them, so he can look at a
# finger in the middle of any (src/coach/touch.ts).
joint("gaze", "body", P(60, 82))
joint("head", "gaze", P(60, 82))


def fur(p):
    """Baked shade: under the head, and towards the ground."""
    under = smooth(1 - (np.linalg.norm(p - HEAD, axis=1) - HEAD_R) / 0.13)
    return FUR * (1 - 0.34 * under - 0.16 * smooth((0.3 - p[:, 1]) / 0.25))[:, None]


def body_z(x, y):
    """The front of the torso, exactly as ball() below makes it."""
    v = (y - BODY[1]) / BODY_R[1]
    b = np.sign(v) * np.abs(v) ** (1 / 0.96)
    k = (1 - 0.06 * v) * np.sqrt(np.clip(1 - b**2, 0, 1)) ** 0.96
    return BODY[2] + BODY_R[2] * k * np.sqrt(np.clip(1 - ((x - BODY[0]) / (BODY_R[0] * k + 1e-9)) ** 2, 0, 1)) ** 1.0


add("body", ball(BODY, BODY_R, 36, 24, 0.96, 0.06), fur)


def belly(U, V):
    a, edge = 2 * pi * U, np.clip((V - 0.75) / 0.25, 0, 1)
    q = np.minimum(V / 0.75, 1) * 0.97 + edge * 0.03
    x, y = 20 * S * q * np.cos(a), P(60, 113)[1] + 24 * S * q * np.sin(a)
    return np.stack([x, y, body_z(x, y) + 0.013 * np.sqrt(1 - edge**2 * 0.999) - 0.008 * edge**2], -1)


add("body", surface(belly, 36, 10, lambda p, v: BODY), lambda p: BELLY * (1 - 0.12 * smooth((0.24 - p[:, 1]) / 0.2) - 0.14 * smooth((p[:, 1] - 0.5) / 0.12))[:, None])
add("tail", ball(P(60, 133, -29), np.array([9, 5.5, 12]) * S, 12, 8), TIP)

for side, x in (("L", 45.5), ("R", 74.5)):
    joint("foot" + side, "root", P(x, 143, 2))
    for dx, dz in ((-5.4, 0), (0, 3), (5.4, 0)):
        add("foot" + side, ball(P(x + dx, 144.6, 13 + dz), np.array([4.1, 3.4, 8]) * S, 10, 7), GREY)

# The head, its band and its tufts.
add("head", ball(HEAD, HEAD_R, 36, 24), lambda p: FUR * (1 - 0.26 * smooth((HEAD[1] - 0.17 - p[:, 1]) / 0.14))[:, None])
eyes = {}  # side -> its centre, and where it looks: the glasses sit before them
OPEN = 140  # how far a lid turns up into the head
TILT = rx(-12)  # the band sits higher in front


def band(T):
    a = 2 * pi * T
    return HEAD + turned(TILT, np.stack([0.255 * np.sin(a), np.full_like(a, 0.195), 0.255 * np.cos(a)], -1))


add("head", tube(band, lambda T: np.full_like(T, 3.8 * S), 8, 44, 0.8, turned(TILT, UP), True), YELLOW)
add("head", ball(band(np.array(0.0)) + [0, 0.004, 0.028], [0.048, 0.048, 0.03], 14, 9), YELLOW)

for side, k in (("L", -1), ("R", 1)):
    a, b, c = P(60 + k * 16, 31, -3), P(60 + k * 23, 20, -4), P(60 + k * 32, 8, -5)
    joint("tuft" + side, "head", a)
    add("tuft" + side, tube(curve(a, b, c), lambda T: (7.8 * (1 - T) ** 0.8 + 1.3) * S, 12, 10), lambda p, a=a: TIP + (GREY - TIP) * smooth((p[:, 1] - a[1]) / 0.12)[:, None])

    # An eye is a ball sunk in the head: lids and pupils only ever TURN about
    # its centre, so they follow its surface at every angle.
    yaw, pitch = np.radians(k * 25), np.radians(-3.5)
    u = np.array([sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)])
    eye, eye_r, rim = HEAD + 0.208 * u, 0.160, 0.139
    across, over = unit(np.cross(UP, u)), np.cross(u, unit(np.cross(UP, u)))
    joint("eye" + side, "head", eye)
    joint("peek" + side, "eye" + side, eye)
    joint("pupil" + side, "peek" + side, eye)
    joint("lid" + side, "eye" + side, eye, dict(rotation=quat(across, -OPEN)))
    add("eye" + side, cap(eye, u, eye_r, 66), WHITE, True)
    ring = lambda T, c=HEAD + 0.2885 * u, a=across, o=over: c + (rim + 0.003) * (np.cos(2 * pi * T)[..., None] * a + np.sin(2 * pi * T)[..., None] * o)
    add("eye" + side, tube(ring, lambda T: np.full_like(T, 0.0085), 6, 30, 1, u, True), INK, True)
    look = unit(u + across * -k * 0.27 + over * 0.03)  # towards you, a little inwards
    pa = unit(np.cross(UP, look))
    add("pupil" + side, cap(eye, look, eye_r + 0.001, 27, 20, 4, 0.004), INK, True)
    for h, v, r in ((0.17, 0.19, 8.5), (-0.17, -0.17, 3.6)):
        add("pupil" + side, cap(eye, unit(look + h * pa + v * np.cross(look, pa)), eye_r + 0.007, r, 12, 2, 0.002), WHITE, True)
    eyes[side] = eye, u, across, over
    # The lid, made shut. At rest it is turned up into the head.
    add("lid" + side, cap(eye, u, eye_r + 0.016, 63, 24, 9), FUR * 0.95)
    lash = lambda T, e=eye, u=u, a=across, o=over: e + (eye_r + 0.014) * (cos(np.radians(60)) * u + sin(np.radians(60)) * (np.sin(np.radians(150) * (T - 0.5))[..., None] * a - np.cos(np.radians(150) * (T - 0.5))[..., None] * o))
    add("lid" + side, tube(lash, lambda T: np.full_like(T, 0.0125), 6, 14, 1, u), INK, True)
    # The smile of the drawing, shown instead of the eye.
    joint("smile" + side, "head", HEAD + 0.32 * u, HIDDEN)
    smile = lambda T, u=u, a=across, o=over: HEAD + 0.327 * unit(0.2885 * u + (0.105 * (2 * T - 1))[..., None] * a + (0.085 * (1 - (2 * T - 1) ** 2) - 0.035)[..., None] * o)
    add("smile" + side, tube(smile, lambda T: np.full_like(T, 0.021), 8, 16, 1, u), INK, True)
    # Shut: one soft line. Lids all the way down would be two big bulges.
    joint("shut" + side, "head", HEAD + 0.32 * u, HIDDEN)
    line = lambda T, u=u, a=across, o=over: HEAD + 0.325 * unit(0.2885 * u + (0.108 * (2 * T - 1))[..., None] * a - (0.030 + 0.034 * (1 - (2 * T - 1) ** 2))[..., None] * o)
    add("shut" + side, tube(line, lambda T: np.full_like(T, 0.0145), 8, 14, 1, u), INK, True)
    # Cheeks: they fill when he chews.
    cheek = unit(np.array([k * 0.80, -0.40, 0.56]))
    joint("cheek" + side, "head", HEAD + (HEAD_R - 0.02) * cheek)
    add("cheek" + side, cap(HEAD, cheek, HEAD_R - 0.004, 8.5, 14, 4, 0.010), BLUSH)

    # The wing: three bones, and three feathers for fingers.
    q = [P(60 + k * 27, 93, 2), P(60 + k * 45, 107, 5), P(60 + k * 38, 131, 8)]
    arm = curve(*q)
    shoulder, elbow, wrist = q[0], arm(np.array(0.47)), arm(np.array(0.86))
    joint("wing" + side, "body", shoulder)
    joint("fore" + side, "wing" + side, elbow)
    joint("hand" + side, "fore" + side, wrist)
    along = arm(np.linspace(0, 1, 60))

    def bend(p, s=side, along=along):
        T = np.linspace(0, 1, 60)[np.linalg.norm(p[:, None] - along[None], axis=-1).argmin(1)]
        e, h = smooth((T - 0.30) / 0.34), smooth((T - 0.74) / 0.22)
        return [("wing" + s, 1 - e), ("fore" + s, e * (1 - h)), ("hand" + s, e * h)]

    shade = lambda p, w=wrist: TIP + (WING - TIP) * smooth((p[:, 1] - w[1] + 0.06) / 0.22)[:, None]
    add(bend, tube(arm, lambda T: (6.2 + 6.2 * np.sin(pi * np.clip(T * 0.8 + 0.1, 0, 1)) - 2.2 * T) * S, 12, 16, 0.62), shade)
    down = unit(q[2] - q[1])
    for spread, long in ((-1, 6.2), (0, 8.0), (1, 6.2)):
        d = unit(down + spread * 0.42 * FRONT)
        lie = lambda v, d=d: v[..., :1] * unit(np.cross(d, FRONT)) + v[..., 1:2] * d + v[..., 2:] * unit(np.cross(unit(np.cross(d, FRONT)), d))
        add("hand" + side, ball(wrist + spread * 0.034 * FRONT + d * 0.055, [0.026, (long + 1.2) * S, 0.034], 10, 9, 1, 0, lie), TIP)
    joint("bicep" + side, "wing" + side, arm(np.array(0.26)), HIDDEN)
    add("bicep" + side, ball(arm(np.array(0.27)) + [k * 0.035, 0.012, 0.0], [0.062, 0.075, 0.066], 14, 9), WING)

# The beak: two rounded wedges, the lower one opens.
tip = lambda long, drop: lambda d: np.stack([d[..., 0] * (1 - 0.5 * np.clip(d[..., 2] / long, 0, 1)), d[..., 1] - drop * np.clip(d[..., 2] / long, 0, 1) ** 2, d[..., 2]], -1)
beak = HEAD + [0, -0.150, 0.275]
add("head", ball(beak + [0, 0.006, 0], [0.066, 0.042, 0.135], 16, 10, 1.1, 0, tip(0.135, 0.030)), YELLOW)
joint("jaw", "head", beak + [0, -0.018, 0.01])
add("jaw", ball(beak + [0, -0.026, -0.005], [0.050, 0.028, 0.100], 14, 8, 1.1, 0, tip(0.1, 0.012)), YELLOW_DARK)

# What he is given: held in his right wing, unseen until a clip shows it.
grip = joints["handR"][1] + np.array([-0.015, -0.07, 0.075])
joint("apple", "handR", grip, HIDDEN)
add("apple", ball(grip, [0.078, 0.072, 0.078], 16, 10, 1, -0.12), APPLE, True)
add("apple", tube(curve(grip + [0, 0.05, 0], grip + [0.004, 0.08, 0], grip + [0.014, 0.10, 0]), lambda T: np.full_like(T, 0.008), 6, 5), GREY)
add("apple", ball(grip + [0.040, 0.094, 0], [0.034, 0.010, 0.018], 8, 6), LEAF)
joint("bottle", "handR", grip, HIDDEN)
add("bottle", ball(grip, [0.052, 0.105, 0.052], 16, 10, 0.45), WATER, True)
add("bottle", ball(grip + [0, 0.122, 0], [0.030, 0.030, 0.030], 12, 8, 0.5), CAP)

# --------------------------------------------------------- what he can wear
# Each hangs on one joint and is stiff; what should swing has a joint for it.
wear = {}  # name -> (joint, [(mesh, colour, material)])
RED, RED_DARK, TEAL, CREAM = paint("#e2453c", 0.8), paint("#b92f2c", 0.75), paint("#23a893", 0.8), paint("#fbeedb", 0.9)
GOLD, ROYAL, STEEL, PINK = paint("#ffc23a"), paint("#3a6df0", 0.8), paint("#59616e", 0.7), paint("#ff7fa5", 0.9)


def wearing(name, on, *things):
    wear.setdefault(name, []).append((on, things))


def ring(at, rx_, rz_, r, flat=1.0, turn=None, nu=8, nv=40):
    """A band lying round `at`."""
    lie = lambda T: np.stack([rx_ * np.sin(2 * pi * T), np.zeros_like(T), rz_ * np.cos(2 * pi * T)], -1)
    up = UP if turn is None else turned(turn, UP)
    return tube(lambda T: at + (lie(T) if turn is None else turned(turn, lie(T))), lambda T: np.full_like(T, r), nu, nv, flat, up, True)


def moved(mesh, turn, at):
    """A mesh made round the origin, turned and put in its place."""
    return turned(turn, mesh[0]) + at, turned(turn, mesh[1]), mesh[2]


def round_him(a, y, off):
    """A point just outside the torso: a = 0 is his front."""
    v = np.clip((y - BODY[1]) / BODY_R[1], -1, 1)
    b = np.sign(v) * np.abs(v) ** (1 / 0.96)
    k = (1 - 0.06 * v) * np.sqrt(np.clip(1 - b**2, 0, 1)) ** 0.96
    return np.stack([(BODY_R[0] * k + off) * np.sin(a), y, (BODY_R[2] * k + off) * np.cos(a)], -1)


def disc_of(r, half, nu=26, soft=0.35):
    """A coin round the y axis, its rim rounded."""
    line = np.array([[0, 1], [1 - soft * half / r, 1], [1 - 0.12 * half / r, 0.72], [1, 0], [1 - 0.12 * half / r, -0.72], [1 - soft * half / r, -1], [0, -1]])

    def f(U, V):
        at = np.linspace(0, 1, len(line))
        q, h = r * np.interp(V, at, line[:, 0]), half * np.interp(V, at, line[:, 1])
        return np.stack([q * np.sin(2 * pi * U), h, q * np.cos(2 * pi * U)], -1)

    return surface(f, nu, 6, lambda p, v: np.zeros(3))


def crown():
    """Five points, inside and out."""
    turn, at = mul(rz(-9), rx(-8)), HEAD + [0.012, 0.272, 0.0]
    peak = lambda U: np.abs(((U * 5) % 1) * 2 - 1)

    def f(U, V):
        a, out = 2 * pi * U, V < 0.5
        h = np.where(out, V * 2, 2 - V * 2)
        y = h * (0.085 + 0.075 * peak(U))
        r = 0.146 + 0.10 * y + np.where(out, 0.007, -0.007) * np.clip((1 - h) * 6, 0, 1)
        return np.stack([r * np.sin(a), y, r * np.cos(a)], -1)

    def core(p, v):
        a, r = np.arctan2(p[:, 0], p[:, 2]), 0.146 + 0.10 * p[:, 1]
        return np.stack([r * np.sin(a), p[:, 1], r * np.cos(a)], -1)

    things = [(surface(f, 40, 6, core), GOLD, "metal"), (ring(np.zeros(3), 0.147, 0.147, 0.013, nu=6, nv=28), GOLD, "metal")]
    for i in range(5):
        a = 2 * pi * i / 5
        things.append((ball([0.163 * sin(a), 0.168, 0.163 * cos(a)], 0.017, 8, 5), GOLD, "metal"))
        b = a + pi / 5
        things.append((ball([0.155 * sin(b), 0.045, 0.155 * cos(b)], [0.019, 0.022, 0.019], 8, 5), (RED, ROYAL)[i % 2], "glossy"))
    return [(moved(m, turn, at), c, g) for m, c, g in things]


wearing("crown", "head", *crown())

hat = HEAD + [0, 0.262, -0.01]
wearing("chef", "head", *[(moved(m, rz(7), hat), c, "matt") for m, c in (
    (ball([0, 0.075, 0], [0.142, 0.085, 0.142], 22, 7, 0.35), CREAM),
    (ball([0, 0.235, 0], [0.165, 0.125, 0.165], 20, 9), WHITE * 0.93),
    *((ball([0.112 * sin(a), 0.205 + 0.012 * (i % 2), 0.112 * cos(a)], [0.098, 0.092, 0.098], 12, 8), WHITE * 0.93) for i, a in enumerate(np.arange(6) * pi / 3)),
)])


def flower():
    u = unit(np.array([-0.60, 0.60, 0.60]))
    a1 = unit(np.cross(UP, u))
    a2 = np.cross(u, a1)
    lie = lambda v: v[..., :1] * a1 + v[..., 1:2] * a2 + v[..., 2:] * u
    at = HEAD + (HEAD_R + 0.030) * u
    things = [(ball(at + 0.022 * u, 0.034, 14, 9), YELLOW, "matt")]
    for i in range(6):
        a = 2 * pi * i / 6
        d = cos(a) * a1 + sin(a) * a2
        petal = lambda v, a=a: lie(np.stack([v[..., 0] * cos(a) - v[..., 1] * sin(a), v[..., 0] * sin(a) + v[..., 1] * cos(a), v[..., 2] + 2.2 * v[..., 0] ** 2], -1))
        things.append((ball(at + 0.066 * d, [0.052, 0.038, 0.014], 10, 5, 1, 0, petal), lambda p, at=at: PINK + (CREAM - PINK) * smooth(1 - (np.linalg.norm(p - at, axis=1) - 0.02) / 0.05)[:, None], "matt"))
    for a in (-0.5, -1.15):
        d = -cos(a) * a1 + sin(a) * a2
        leaf = lambda v, d=d: v[..., :1] * d + v[..., 1:2] * np.cross(u, d) + v[..., 2:] * u
        things.append((ball(at + 0.105 * d - 0.014 * u, [0.055, 0.026, 0.009], 8, 5, 1, 0, leaf), LEAF, "matt"))
    return things


wearing("flower", "head", *flower())



def bezier(*q):
    a, b, c, d = (np.asarray(x, float) for x in q)
    return lambda T: ((1 - T) ** 3)[..., None] * a + (3 * T * (1 - T) ** 2)[..., None] * b + (3 * T**2 * (1 - T))[..., None] * c + (T**3)[..., None] * d


def santa():
    """It falls to the side away from what he holds, in front of his ear."""
    at, turn = HEAD + [0, 0.282, 0.0], mul(rz(6), rx(-5))
    fall = bezier([0, 0.0, 0], [0.0, 0.34, -0.03], [0.24, 0.40, 0.03], [0.285, 0.095, 0.135])
    wide = lambda T: 0.158 * (1 - smooth(T * 0.98)) ** 0.75 + 0.026
    folds = lambda p: SANTA * (1 - 0.22 * smooth((p[:, 0] - 0.12) / 0.16))[:, None]
    fluff = lambda T: 0.056 + 0.005 * np.sin(2 * pi * 9 * T)
    return [
        (moved(tube(fall, wide, 18, 18, 1, FRONT), turn, at), lambda p: folds(p - at), "matt"),
        (moved(tube(lambda T: np.stack([0.166 * np.sin(2 * pi * T), 0 * T, 0.166 * np.cos(2 * pi * T)], -1), fluff, 8, 36, 1, UP, True), turn, at), SNOW, "matt"),
        (moved(ball([0.290, 0.062, 0.142], 0.064, 14, 9), turn, at), SNOW, "matt"),
    ]


SANTA, SNOW, EMBER = paint("#dd2f35", 0.82), paint("#ffffff", 0.95), paint("#ff6b4a", 0.85)
wearing("santa", "head", *santa())


def headphones():
    """Over the top, in front of his ears, and a cup on each side."""
    arch = lambda T: HEAD + np.stack([0.362 * np.sin(pi * (T - 0.5)), 0.368 * np.cos(pi * (T - 0.5)) - 0.01, 0.105 * np.cos(pi * (T - 0.5)) - 0.01], -1)
    things = [(tube(arch, lambda T: 0.020 + 0.012 * np.sin(pi * T) ** 2, 8, 26, 1.0, FRONT), EMBER, "matt")]
    for k in (-1, 1):
        turn = mul(rz(-90 * k), ry(0))
        cup = lambda out: HEAD + [k * out, -0.035, -0.012]
        things += [(moved(disc_of(0.112, 0.036, 20, 1.0), turn, cup(0.325)), INK_SOFT, "matt"), (moved(disc_of(0.098, 0.034, 20, 0.9), turn, cup(0.368)), EMBER, "glossy"),
                   (moved(disc_of(0.050, 0.010, 16), turn, cup(0.402)), CREAM, "matt")]
    return things


INK_SOFT = paint("#2b2a33")
wearing("headphones", "head", *headphones())


def sunglasses():
    things, wide, tall, far = [], 0.147, 0.136, 0.198
    pw = lambda x, e: np.sign(x) * np.abs(x) ** e
    inner = []
    for side, k in (("L", -1), ("R", 1)):
        eye, u, across, over = eyes[side]

        def at(a, q, off=0.0, eye=eye, u=u, across=across, over=over):
            """Following the eye's roundness, a little squarer than a circle."""
            x, y = q * wide * pw(np.cos(a), 0.78), q * tall * pw(np.sin(a), 0.78) + 0.014
            z = np.sqrt(far**2 - x**2 - y**2) + off
            return eye + x[..., None] * across + y[..., None] * over + z[..., None] * u

        low, high = eye[1] - tall, eye[1] + tall
        things += [
            (surface(lambda U, V, at=at: at(2 * pi * U, V), 28, 6, lambda p, v, eye=eye: eye), lambda p, low=low, high=high: LENS_LOW + (LENS - LENS_LOW) * smooth((p[:, 1] - low) / (high - low) * 1.25)[:, None], "glossy"),
            (tube(lambda T, at=at: at(2 * pi * T, np.ones_like(T)), lambda T: np.full_like(T, 0.0135), 7, 34, 1, u, True), INK_SOFT, "glossy"),
        ]
        inner.append(at(np.array(pi if k > 0 else 0.0), np.array(0.98)) + [0, 0.035, 0])
        out = at(np.array(0.0 if k > 0 else pi), np.array(1.0))
        things.append((tube(curve(out + [0, 0.03, 0], HEAD + [k * 0.352, 0.045, 0.12], HEAD + [k * 0.318, 0.03, -0.09]), lambda T: np.full_like(T, 0.012), 6, 10), INK_SOFT, "glossy"))
    a, b = inner
    things.append((tube(curve(a, (a + b) / 2 + [0, 0.018, 0.012], b), lambda T: np.full_like(T, 0.013), 6, 8), INK_SOFT, "glossy"))
    return things


LENS, LENS_LOW = paint("#2a1f4a"), paint("#ff7d4d", 0.9)
wearing("sunglasses", "head", *sunglasses())

NECK = P(60, 82.5)
joint("scarfEnd", "body", P(50, 88, 24))
wearing("scarf", "body", (tube(lambda T: round_him(2 * pi * T, 0.655 + 0.018 * np.cos(2 * pi * T), 0.022), lambda T: np.full_like(T, 0.062), 9, 34, 0.72, UP, True), TEAL, "matt"),
        (ball(round_him(np.array(-0.36), np.array(0.63), 0.075), [0.062, 0.058, 0.042], 14, 9), TEAL * 0.92, "matt"))


def tail(a, low, off, wide):
    """A flat end of the scarf: down over the belly, wider as it goes."""

    def f(U, V):
        q, T = 2 * pi * U, np.clip((V - 0.04) / 0.92, 0, 1)
        shut = np.sqrt(np.clip(1 - np.clip(np.abs(V - 0.5) * 2 - 0.92, 0, 1) ** 2 / 0.08**2, 0, 1))
        w = (0.045 + (wide - 0.045) * smooth(T * 1.4)) * (0.55 + 0.45 * shut)
        mid = -0.36 + (a + 0.36) * T
        lift = off + 0.035 * (1 - T) ** 2 + 0.019 * np.sin(q) * shut
        return round_him(mid + w * np.sign(np.cos(q)) * np.abs(np.cos(q)) ** 0.6 / 0.33, 0.630 + (low - 0.630) * V, lift)

    core = lambda p, v: round_him(-0.36 + (a + 0.36) * np.clip((v - 0.04) / 0.92, 0, 1), p[:, 1], off + 0.035 * (1 - np.clip((v - 0.04) / 0.92, 0, 1)) ** 2)
    band = lambda p: np.where((np.abs((p[:, 1] - low) / (0.630 - low) - 0.22) < 0.09)[:, None], CREAM, TEAL)
    return surface(f, 14, 14, core), band, "matt"


wearing("scarf", "scarfEnd", tail(-0.66, 0.335, 0.026, 0.058), tail(-0.20, 0.285, 0.044, 0.062))

joint("medal", "body", round_him(np.array(0.0), np.array(0.62), 0.03))
droop = lambda T: 0.665 - 0.155 * np.clip(np.cos(2 * pi * T), 0, 1) ** 5
wearing("medal", "body", (tube(lambda T: round_him(2 * pi * T, droop(T), 0.006), lambda T: np.full_like(T, 0.024), 6, 46, 0.4, UP, True), ROYAL, "matt"))
disc = round_him(np.array(0.0), np.array(0.430), 0.024)
tilted = lambda v: turned(rx(-14), v)
wearing("medal", "medal", (moved(disc_of(0.084, 0.016), rx(76), disc), GOLD * 0.82, "glossy"),
        (tube(lambda T: disc + tilted(np.stack([0.066 * np.sin(2 * pi * T), 0.066 * np.cos(2 * pi * T), np.full_like(T, 0.017)], -1)), lambda T: np.full_like(T, 0.008), 5, 24, 1, turned(rx(-14), FRONT), True), GOLD, "metal"),
        (ball(disc + [0, 0.086, 0.004], [0.020, 0.016, 0.012], 10, 6), GOLD, "metal"))


def star(U, V):
    a = 2 * pi * U
    r = 0.046 * (0.48 + 0.52 * np.abs(((U * 5) % 1) * 2 - 1)) * V
    return disc + tilted(np.stack([r * np.sin(a), r * np.cos(a), 0.018 + 0.012 * (1 - V)], -1))


wearing("medal", "medal", (surface(star, 40, 3, lambda p, v: disc), WHITE, "matt"))


def bowtie():
    at, lean = round_him(np.array(0.0), np.array(0.610), 0.048), rx(-12)
    things = [(tube(lambda T: round_him(2 * pi * T, 0.665 - 0.045 * np.clip(np.cos(2 * pi * T), 0, 1) ** 3, 0.012), lambda T: np.full_like(T, 0.020), 6, 30, 0.6, UP, True), VIOLET_DARK, "matt")]
    for k in (-1, 1):
        # Narrow at the knot, full at the end.
        flare = lambda d: np.stack([d[..., 0], d[..., 1] * (0.62 + 0.52 * smooth((k * d[..., 0] + 0.09) / 0.17)), d[..., 2] * (0.75 + 0.35 * smooth((k * d[..., 0] + 0.09) / 0.17))], -1)
        things.append((moved(ball([k * 0.098, 0, 0], [0.095, 0.083, 0.040], 18, 11, 0.72, 0, flare), lean, at), VIOLET, "matt"))
        for x, y in ((0.075, 0.018), (0.108, -0.035), (0.122, 0.044), (0.152, 0.004), (0.150, -0.055)):
            things.append((moved(ball([k * x, y, 0.036], [0.0115, 0.0115, 0.010], 7, 4), lean, at), CREAM, "matt"))
    things.append((moved(ball([0, 0, 0.012], [0.032, 0.040, 0.036], 12, 8, 0.75), lean, at), VIOLET_DARK, "matt"))
    return things


VIOLET, VIOLET_DARK = paint("#7a5cf0", 0.85), paint("#5a3fd0", 0.8)
wearing("bowtie", "body", *bowtie())

joint("cape", "body", P(60, 84, -20))


def cloth(U, V):
    a = pi + np.radians(118) * (2 * U - 1)
    fold = V * (0.028 * np.cos(9 * np.pi * U) + 0.03 * np.cos(2 * a))
    wide = 0.265 + 0.30 * V**0.8 + fold
    deep = 0.235 + 0.20 * V**0.9 + fold
    return np.stack([wide * np.sin(a), 0.685 - 0.60 * V + 0.02 * V * np.cos(9 * np.pi * U), deep * np.cos(a)], -1)


wearing("cape", "cape", (surface(cloth, 40, 8, lambda p, v: p * [0, 1, 0]), lambda p: RED_DARK + (RED - RED_DARK) * smooth(p[:, 1] / 0.4)[:, None], "cloth"))
wearing("cape", "body", (tube(lambda T: round_him(2 * pi * T, 0.67 - 0.035 * np.clip(np.cos(2 * pi * T), 0, 1) ** 3, 0.018), lambda T: np.full_like(T, 0.032), 7, 32, 0.8, UP, True), RED, "matt"),
        (ball(round_him(np.array(0.0), np.array(0.622), 0.055), [0.040, 0.040, 0.020], 16, 8), GOLD, "metal"))


def beanie():
    """Pulled over his band; the tips of his ears come out through the wool."""
    on_band = lambda v: HEAD + turned(TILT, v)
    lie = lambda T, r, y: np.stack([r * np.sin(2 * pi * T), np.full_like(T, y), r * np.cos(2 * pi * T)], -1)
    ribs = lambda p: np.cos(12 * np.arctan2(*(p - HEAD)[:, [0, 2]].T))[:, None]

    # Its rings lie where the stripe begins and ends, so that its edges are sharp.
    rings = np.radians([0, 10, 18.4, 19.6, 28.4, 29.6, 39, 49, 59, 69, 79, 86, 90])

    def dome(U, V):
        b = np.interp(V, np.linspace(0, 1, 13), rings)
        knit = 1 + 0.012 * np.cos(2 * pi * 9 * U) * np.cos(b)
        return on_band(np.stack([0.292 * knit * np.cos(b) * np.sin(2 * pi * U), 0.185 + 0.275 * np.sin(b), 0.292 * knit * np.cos(b) * np.cos(2 * pi * U)], -1))

    def wool(p):
        up = turned(TILT * [-1, -1, -1, 1], p - HEAD)
        blue = WOOL * (1 - 0.16 * smooth(0.5 - 0.9 * np.cos(9 * np.arctan2(up[:, 0], up[:, 2]))))[:, None]
        return np.where((np.abs(up[:, 1] - 0.297) < 0.022)[:, None], CREAM, blue)

    top = on_band(np.array([0, 0.505, 0.0]))
    fluffy = lambda d: d * (1 + 0.07 * np.sin(d[..., :1] * 75) * np.sin(d[..., 1:2] * 75 + 1) * np.sin(d[..., 2:] * 75 + 2))
    return [
        (surface(dome, 36, 12, lambda p, v: HEAD + [0, 0.1, 0]), wool, "matt"),
        (tube(lambda T: on_band(lie(T, 0.284, 0.197)), lambda T: 0.060 + 0.0045 * np.cos(2 * pi * 12 * T), 7, 48, 0.72, turned(TILT, UP), True), lambda p: CREAM * (0.94 + 0.06 * ribs(p)), "matt"),
        (ball(top, 0.094, 18, 11, 1, 0, fluffy), EMBER, "matt"),
    ]


WOOL = paint("#3f7be0", 0.85)
wearing("beanie", "head", *beanie())


def glasses():
    """Round, and only the frames: glass would be one more thing to blend."""
    things, r, far, inner = [], 0.157, 0.206, []
    for side, k in (("L", -1), ("R", 1)):
        eye, u, across, over = eyes[side]
        at = lambda a, eye=eye, u=u, across=across, over=over: eye + r * np.cos(a)[..., None] * across + r * np.sin(a)[..., None] * over + np.sqrt(far**2 - r**2) * u
        things.append((tube(lambda T, at=at: at(2 * pi * T), lambda T: np.full_like(T, 0.0165), 6, 32, 1, u, True), AMBER, "glossy"))
        inner.append(at(np.array(pi * 0.80 if k > 0 else pi * 0.20)))
        out = at(np.array(pi * 0.06 if k > 0 else pi * 0.94))
        things.append((tube(curve(out, HEAD + [k * 0.360, 0.040, 0.12], HEAD + [k * 0.318, 0.03, -0.09]), lambda T: np.full_like(T, 0.013), 6, 10), AMBER, "glossy"))
    a, b = inner
    things.append((tube(curve(a, (a + b) / 2 + [0, 0.020, 0.014], b), lambda T: np.full_like(T, 0.015), 6, 8), AMBER, "glossy"))
    return things


AMBER = paint("#b5651d", 0.85)
wearing("glasses", "head", *glasses())


def plate(a0, y0, outline, off, thick, nu=40):
    """A flat piece that lies on him, its middle at a0 round and y0 up."""

    def f(U, V):
        q, edge = np.minimum(V / 0.7, 1), np.clip((V - 0.7) / 0.3, 0, 1)
        r = outline(U) * (q * 0.94 + 0.06 * np.sin(pi / 2 * edge))
        return round_him(a0 + r * np.sin(2 * pi * U) / 0.34, y0 + r * np.cos(2 * pi * U), off + thick * np.cos(pi / 2 * edge))

    return surface(f, nu, 4, lambda p, v: round_him(np.array(a0), np.array(y0), -0.12))


def shield(U, k=1.0):
    """The drawing's outline, as how far it is at each angle."""
    right = np.array([[0, 17], [6, 13.4], [14.5, 13.8], [17.3, 5], [16.5, -4.5], [10, -12.5], [0, -16.5]]) * S
    fine = np.concatenate([np.linspace(a, b, 12) for a, b in zip(right, right[1:])])
    a = np.abs(((U + 0.5) % 1) - 0.5) * 2 * pi
    return k * np.interp(a, np.arctan2(fine[:, 0], fine[:, 1]), np.hypot(fine[:, 0], fine[:, 1]))


def belt():
    y, star_ = 0.272, lambda U: 0.080 * (0.46 + 0.54 * np.abs(((U * 5) % 1) * 2 - 1))
    low = lambda T: y + 0.022 - 0.022 * np.cos(2 * pi * T)
    things = [(tube(lambda T: round_him(2 * pi * T, low(T), 0.010), lambda T: np.full_like(T, 0.074), 6, 36, 0.24, UP, True), INK_SOFT, "glossy"),
              (plate(0.0, y, shield, 0.022, 0.022, 36), GOLD * 0.9, "metal"),
              (plate(0.0, y, lambda U: shield(U, 0.78), 0.040, 0.014, 36), GOLD * 0.82, "glossy"),
              (plate(0.0, y + 0.004, star_, 0.050, 0.014, 20), WHITE, "matt")]
    for k in (-1, 1):
        things += [(plate(k * 0.78, y + 0.008, lambda U: np.full_like(U, 0.064), 0.020, 0.018, 18), GOLD * 0.9, "metal"),
                   (plate(k * 0.78, y + 0.008, lambda U: np.full_like(U, 0.042), 0.034, 0.010, 14), GOLD * 0.82, "glossy"),
                   (ball(round_him(np.array(k * 0.335), np.array(y + 0.050), 0.050), 0.014, 8, 6), RED, "glossy")]
    return things


wearing("belt", "body", *belt())


def duck():
    """A swimming ring: his wings hang inside it. Its head is on the side of
    the wing that holds nothing."""
    y, r = 0.215, 0.086
    ring = lambda a: np.stack([0.515 * np.sin(a), y + 0.012 * np.cos(a), 0.420 * np.cos(a) - 0.01], -1)
    a = 0.66
    at, out = ring(np.array(a)), unit(np.array([sin(a), 0, cos(a)]))
    side = np.cross(UP, out)
    put = lambda f, u, o: f * out + u * UP + o * side
    lie = lambda d: d[..., :1] * side + d[..., 1:2] * UP + d[..., 2:] * out
    head = at + put(0.012, 0.222, 0)
    back = ring(np.array(a + pi))
    things = [
        (tube(lambda T: ring(2 * pi * T), lambda T: np.full_like(T, r), 10, 44, 1, UP, True), lambda p: DUCK_DARK + (DUCK - DUCK_DARK) * smooth((p[:, 1] - y + 0.07) / 0.06)[:, None], "glossy"),
        (ball(at + put(0, 0.10, 0), [0.088, 0.110, 0.088], 12, 6), DUCK, "glossy"),
        (ball(head, 0.118, 16, 11), DUCK, "glossy"),
        (ball(head + put(0.125, -0.028, 0), [0.066, 0.024, 0.062], 12, 7, 1, 0, lie), EMBER, "glossy"),
        (tube(curve(head + put(-0.02, 0.10, 0), head + put(-0.01, 0.16, 0), head + put(-0.06, 0.168, 0)), lambda T: 0.018 - 0.008 * T, 6, 6), DUCK, "glossy"),
        (tube(curve(back + [0, 0.05, 0], back - 0.05 * out + [0, 0.10, 0], back - 0.12 * out + [0, 0.17, 0]), lambda T: 0.058 * (1 - T) ** 0.7 + 0.014, 9, 8), DUCK, "glossy"),
    ]
    for k in (-1, 1):
        look = unit(put(0.80, 0.24, k * 0.60))
        things += [(ball(head + 0.109 * look, 0.021, 10, 7), INK, "glossy"), (ball(head + 0.127 * unit(look + 0.06 * UP), 0.0065, 6, 4), WHITE, "glossy"),
                   (ball(head + 0.110 * unit(put(0.72, -0.20, k * 0.75)), [0.018, 0.012, 0.018], 8, 5), EMBER * 0.9 + 0.1, "matt")]
    return things


DUCK, DUCK_DARK = paint("#ffcf33", 0.95), paint("#f0ae12", 0.85)
wearing("duck", "body", *duck())


# In his left hand: the right one feeds him and waves.
held = joints["handL"][1] + np.array([-0.020, -0.070, 0.070])


def dumbbell():
    turn = mul(ry(-32), rz(90))
    plate = lambda y, r, h: (disc_of(r, h, 20)[0] + [0, y, 0], *disc_of(r, h, 20)[1:])
    things = [(tube(lambda T: np.stack([T * 0, 0.26 * (T - 0.5), T * 0], -1), lambda T: np.full_like(T, 0.017), 8, 6), STEEL * 1.5, "metal")]
    for k in (-1, 1):
        things += [(plate(k * 0.095, 0.082, 0.021), RED, "matt"), (plate(k * 0.133, 0.062, 0.018), STEEL, "matt")]
    return [(moved(m, turn, held), c, g) for m, c, g in things]


wearing("dumbbell", "handL", *dumbbell())


def teddy():
    """Held round the middle, and upright like the balloon, whose joint it has."""
    turn, at = mul(rz(8), ry(-14)), held + [-0.050, 0.065, 0.030]
    fur, light, things = HONEY, HONEY_LIGHT, []
    put = lambda c, r, colour, gloss="matt", nu=12, nv=8: things.append((moved(ball(np.multiply(c, BEAR), np.multiply(r, BEAR), nu, nv), turn, at), colour, gloss))
    put([0, -0.030, 0], [0.082, 0.092, 0.070], fur, nu=16, nv=10)
    put([0, -0.036, 0.022], [0.054, 0.064, 0.056], light)
    put([0, 0.118, 0.006], [0.090, 0.080, 0.078], fur, nu=16, nv=10)
    put([0, 0.098, 0.066], [0.040, 0.031, 0.030], light)
    put([0, 0.110, 0.094], [0.014, 0.011, 0.009], INK, "glossy", 8, 5)
    for k in (-1, 1):
        put([k * 0.066, 0.182, 0], [0.035, 0.035, 0.022], fur, nu=10, nv=6)
        put([k * 0.066, 0.182, 0.014], [0.021, 0.021, 0.013], light, nu=8, nv=5)
        put([k * 0.035, 0.133, 0.075], [0.0115, 0.013, 0.009], INK, "glossy", 8, 5)
        put([k * 0.088, 0.000, 0.022], [0.030, 0.050, 0.030], fur, nu=9, nv=6)
        put([k * 0.052, -0.108, 0.042], [0.036, 0.034, 0.050], fur, nu=10, nv=6)
        put([k * 0.052, -0.108, 0.082], [0.022, 0.021, 0.014], light, nu=8, nv=5)
    # A ribbon at the neck.
    things.append((moved(tube(lambda T: BEAR * np.stack([0.060 * np.sin(2 * pi * T), 0.050 + 0 * T, 0.054 * np.cos(2 * pi * T)], -1), lambda T: np.full_like(T, 0.018), 6, 18, 1, UP, True), turn, at), RED, "matt"))
    return things


BEAR = 1.18  # his size
HONEY, HONEY_LIGHT = paint("#b9763f", 0.85), paint("#f0cf9f", 0.88)
joint("balloon", "handL", held)
wearing("teddy", "balloon", *teddy())


def carrot():
    """Its leaves up, its tip down, whatever his wing does: the balloon's joint."""
    turn, at = mul(rz(10), ry(-20), rx(8)), held + [0.008, 0.078, 0.030]
    bite = lambda T: 0.006 * np.exp(-(((T[..., None] - np.array([0.22, 0.40, 0.56, 0.72])) / 0.03) ** 2)).sum(-1)
    body = tube(lambda T: np.stack([0.012 * np.sin(3 * T), 0.155 - 0.34 * T, 0 * T], -1), lambda T: 0.074 * (1 - T) ** 0.72 + 0.012 - bite(T) * (1 - 0.5 * T), 12, 26)
    lines = lambda p: CARROT * (1 - 0.30 * np.exp(-((((0.155 - turned(turn * [-1, -1, -1, 1], p - at)[:, 1:2]) / 0.34 - np.array([0.22, 0.40, 0.56, 0.72])) / 0.022) ** 2)).sum(1))[:, None]
    things = [(moved(body, turn, at), lines, "matt")]
    for x, z, y in ((-0.085, 0.02, 0.15), (0.0, -0.015, 0.20), (0.085, 0.015, 0.14)):
        leaf = tube(curve([x * 0.15, 0.17, 0], [x * 0.5, 0.17 + y * 0.6, z], [x, 0.17 + y, z]), lambda T: 0.013 + 0.018 * np.sin(pi * np.clip(T, 0, 1)) ** 0.8, 7, 8, 0.8)
        things.append((moved(leaf, turn, at), LEAF, "matt"))
    return things


CARROT = paint("#ff8a2b", 0.9)
wearing("carrot", "balloon", *carrot())


STRING, AWAY = 0.60, rz(9)  # how long, and leaning away from his head


def heart(U, V):
    """The drawn outline, puffed up."""
    a, r = 2 * pi * U, np.sin(pi * V)
    x = np.sin(a) ** 3
    y = (13 * np.cos(a) - 5 * np.cos(2 * a) - 2 * np.cos(3 * a) - np.cos(4 * a)) / 16
    return np.stack([0.158 * r * x, STRING + 0.150 + 0.150 * r * (y + 0.06) + 0.012 * (1 - r), 0.082 * np.cos(pi * V)], -1)


wearing("balloon", "balloon",
        (moved(surface(heart, 36, 14, lambda p, v: np.array([0, STRING + 0.150, 0])), AWAY, held), PINK * [1, 0.75, 0.85], "glossy"),
        (moved(ball([0, STRING, 0], [0.016, 0.014, 0.016], 8, 5), AWAY, held), PINK * 0.8, "matt"),
        (moved(tube(lambda T: np.stack([0.018 * np.sin(5 * T), -0.05 + (STRING + 0.05) * T, 0.012 * np.sin(7 * T)], -1), lambda T: np.full_like(T, 0.0055), 4, 14), AWAY, held), CREAM, "matt"))

names = list(joints)
where = {n: joints[n][1] for n in names}

# ---------------------------------------------------------------------- motion
FPS = 30


def keys(t, *kv):
    """Eased between (time, value) pairs."""
    kt, v = np.array(kv, float).T
    i = np.clip(np.searchsorted(kt, t, "right") - 1, 0, len(kt) - 2)
    u = np.clip((t - kt[i]) / (kt[i + 1] - kt[i]), 0, 1)
    return v[i] + (v[i + 1] - v[i]) * u**3 * (u * (6 * u - 15) + 10)


def spring(drive, loop, stiff=130.0, damp=9.0):
    """What hangs on him (tufts, tail) lags behind and swings past."""
    x = v = 0.0
    out = np.zeros_like(drive)
    for _ in range(3 if loop else 1):
        for i, d in enumerate(drive):
            for _ in range(4):
                v += (stiff * (d - x) - damp * v) / (FPS * 4)
                x += v / (FPS * 4)
            out[i] = x
    if not loop:  # still by the time the clip ends
        out *= 1 - smooth((np.arange(len(out)) - len(out) + 1 + 0.35 * FPS) / (0.35 * FPS))
    return out


def wing_pose(side, target, out=0.12, end=None):
    """The turns of shoulder and elbow that put the hand at `target`."""
    s, e, h = where["wing" + side], where["fore" + side], where["hand" + side] + unit(where["hand" + side] - where["fore" + side]) * 0.06
    h = where[end] if end else h
    k = 1 if side == "R" else -1
    rot = lambda w: quat(w if np.linalg.norm(w) > 1e-9 else UP, np.degrees(np.linalg.norm(w)))
    hint = (s + np.asarray(target)) / 2 + np.array([k * out, -0.05, 0.04])

    def miss(w):
        qs, qe = rot(w[:3]), rot(w[3:])
        el = s + turned(qs, e - s)
        return np.concatenate([(el + turned(mul(qs, qe), h - e) - target) * 12, (el - hint) * 1.5, w * 0.06])

    w = np.zeros(6)
    for _ in range(60):
        r = miss(w)
        J = np.stack([(miss(w + d) - r) / 1e-5 for d in np.eye(6) * 1e-5], 1)
        w = w - 0.6 * np.linalg.solve(J.T @ J + 1e-3 * np.eye(6), J.T @ r)
    return rot(w[:3]), rot(w[3:])


def between(a, b, k):
    """From turn a to turn b, k from 0 to 1."""
    k = np.asarray(k)[..., None]
    if (a * b).sum(-1).max() < 0:
        b = -b
    return unit(a * (1 - k) + b * k)


class Clip:
    def __init__(self, seconds, loop=False):
        self.t = np.linspace(0, seconds, round(seconds * FPS) + 1)
        self.loop, self.tracks, z = loop, {}, np.zeros_like(self.t)
        self.lids, self.smile, self.jaw, self.hop, self.squash = z, z > 1, z, z, z + 1
        self.nod, self.yaw, self.tilt, self.look, self.lookup, self.ears, self.lean = z, z, z, z, z, z, z
        self.wind = z  # what the air does to a cape; a loop sets it
        self.wings = {s: (rz(z + k * 3), rz(z)) for s, k in (("L", -1), ("R", 1))}

    def blink(self, *at):
        self.lids = np.maximum(self.lids, sum(np.clip(1.25 * np.exp(-(((self.t - a) / 0.062) ** 2)), 0, 1) for a in at))

    def show(self, name, on):
        """A prop pops in and out."""
        self.tracks[name, "scale"] = np.stack([np.maximum(on, 1e-4)] * 3, -1)

    def reach(self, side, target, k, out=0.12, holding=None, upright=None):
        """The wing goes to a point, k from 0 (hanging) to 1 (there). What it
        is `holding` ends there, its top towards `upright`."""
        qs, qe = wing_pose(side, np.asarray(target, float), out, holding)
        if upright is not None:
            back = mul(qs, qe) * [-1, -1, -1, 1]
            to = unit(np.asarray(upright, float))
            stand = mul(back, quat(np.cross(UP, to), np.degrees(np.arccos(to[1]))))
            self.tracks[holding, "rotation"] = between(np.array([0, 0, 0, 1.0]), stand, k)
        self.wings[side] = (between(self.wings[side][0], qs, k), between(self.wings[side][1], qe, k))

    def finish(self):
        T, t = self.tracks, self.t
        s = self.squash
        T["body", "scale"] = np.stack([1 / np.sqrt(s), s, 1 / np.sqrt(s)], -1)
        T["body", "rotation"] = rz(self.lean)
        if np.ptp(self.hop):
            T["root", "translation"] = where["root"] + self.hop[:, None] * UP
        T["head", "rotation"] = mul(ry(self.yaw), rx(self.nod), rz(self.tilt))
        T["jaw", "rotation"] = rx(30 * self.jaw)
        rate = lambda x: np.gradient(x, t)
        push = np.clip(-(rate(self.hop) * 9 + rate(s) * 5), -26, 26)
        sway = np.clip(-rate(self.tilt) * 0.10 - rate(self.yaw) * 0.05, -16, 16)
        flick = spring(self.ears + push, self.loop)
        side = spring(sway, self.loop)
        T["tuftL", "rotation"], T["tuftR", "rotation"] = mul(rz(flick + side), rx(-self.nod * 0.2)), mul(rz(-flick + side), rx(-self.nod * 0.2))
        T["tail", "rotation"] = mul(ry(side * 1.4), rx(spring(push * 0.9, self.loop)))
        for n, k in (("L", -1), ("R", 1)):
            lid = np.clip(self.lids, 0, 1)
            # From the frame BEFORE the lid is that low: it moves on between frames.
            shut = (np.maximum(lid, np.append(lid[1:], lid[-1])) > 0.72) & ~self.smile
            seen = ~self.smile & ~shut
            T["eye" + n, "scale"] = np.where(seen, 1, 1e-4)[:, None] * np.ones(3)
            T["smile" + n, "scale"] = np.where(self.smile, 1, 1e-4)[:, None] * np.ones(3)
            T["shut" + n, "scale"] = np.where(shut, 1, 1e-4)[:, None] * np.ones(3)
            yaw = np.radians(k * 25)
            T["lid" + n, "rotation"] = quat(np.array([cos(yaw), 0, -sin(yaw)]), -OPEN * (1 - lid))
            T["pupil" + n, "rotation"] = mul(ry(self.look), rx(-self.lookup))
            T["wing" + n, "rotation"], T["fore" + n, "rotation"] = self.wings[n]
        self.hang(push, side, rate)
        return self

    def hang(self, push, side, rate):
        """What he wears swings. A balloon stays upright whatever the wing
        does, and is late to follow it."""
        T = self.tracks
        lag = spring(np.clip(-push * 0.8, -5, 22) + side, self.loop, 60, 7)
        T["cape", "rotation"] = mul(rx(np.clip(3 + 3 * self.wind + lag, -2, 30) - 3), rz(1.5 * self.wind + side * 0.5))
        T["scarfEnd", "rotation"] = mul(rz(1.5 * self.wind + side * 1.1), rx(-np.clip(lag, 0, 22)))
        T["medal", "rotation"] = mul(rz(side * 1.3 + 0.8 * self.wind), rx(-np.clip(lag, 0, 14)))
        arm = mul(T["body", "rotation"], *self.wings["L"])
        hand = turned(T["body", "rotation"], where["wingL"] - where["body"] + turned(self.wings["L"][0], where["foreL"] - where["wingL"] + turned(self.wings["L"][1], where["balloon"] - where["foreL"])))
        late = spring(np.clip(rate(hand[:, 0]) * 14, -24, 24), self.loop, 45, 6) + 2.5 * self.wind
        T["balloon", "rotation"] = mul(arm * [-1, -1, -1, 1], rz(late))


CLIPS = {}


def clip(seconds, loop=False):
    def keep(make):
        c = Clip(seconds, loop)
        make(c, c.t)
        CLIPS[make.__name__] = c.finish()
        return make

    return keep


def arm_up(side, out, bend=0.0, palm=0.0):
    """A wing raised sideways by `out`, its elbow bent further by `bend`, the
    palm turned to you by `palm` (all in degrees, the same for both sides)."""
    k = 1 if side == "R" else -1
    return mul(rz(k * out), ry(-k * palm)), mul(ry(k * palm), rz(k * bend), ry(-k * palm))


def breathe(c, t, period, depth):
    w = 2 * pi * t / period
    c.squash, c.wind = 1 + depth * np.sin(w), np.sin(w)
    for n, k in (("L", -1), ("R", 1)):
        c.wings[n] = (rz(k * (4 + 3 * np.sin(w - 0.8))), rz(k * (2 + 2 * np.sin(w - 1.3))))


@clip(8, True)
def idle(c, t):
    breathe(c, t, 8 / 3, 0.016)
    c.yaw = keys(t, (0, 0), (1.8, 0), (2.3, 17), (3.6, 17), (4.2, -12), (5.4, -12), (6.0, 0), (8, 0))
    c.tilt = keys(t, (0, 0), (1.9, 0), (2.5, 9), (3.6, 9), (4.3, -4), (5.4, -4), (6.1, 0), (8, 0))
    c.look = keys(t, (0, 0), (1.65, 0), (1.85, 10), (3.4, 10), (3.95, -10), (5.2, -10), (5.75, 0), (8, 0))
    c.nod = 1.6 * np.sin(2 * pi * t / (8 / 3) - 0.7)
    c.ears = keys(t, (0, 0), (6.5, 0), (6.62, 11), (6.75, 0), (6.9, 9), (7.1, 0), (8, 0))
    c.blink(1.75, 4.0, 6.55, 6.85)


@clip(6, True)
def tired(c, t):
    """Idle on a bad day: heavy lids, low ears. Sleepy, never in pain."""
    breathe(c, t, 6, 0.024)
    c.squash = c.squash - 0.035
    c.lids = 0.42 + 0.07 * np.sin(2 * pi * t / 6) + keys(t, (0, 0), (2.4, 0), (3.2, 0.5), (3.9, 0.5), (4.5, 0), (6, 0))
    c.nod = 9 + 3 * np.sin(2 * pi * t / 6 - 0.6) + keys(t, (0, 0), (2.4, 0), (3.5, 5), (4.1, -1), (4.8, 0), (6, 0))
    c.tilt, c.ears, c.lookup = 3 * np.sin(2 * pi * t / 6), t * 0 - 24, t * 0 - 6


@clip(4, True)
def talking(c, t):
    w = 2 * pi * t / 4
    breathe(c, t, 2, 0.013)
    c.jaw = np.clip(0.62 * np.sin(11 * w) + 0.42 * np.sin(7 * w + 1), 0, 1) * keys(t, (0, 1), (1.75, 1), (1.9, 0), (2.1, 0), (2.25, 1), (4, 1))
    c.yaw, c.tilt, c.nod = 7 * np.sin(w), 4 * np.sin(2 * w), 3 * np.sin(4 * w)
    c.ears = 5 * np.sin(4 * w)
    c.reach("R", [0.52, 0.56, 0.26], keys(t, (0, 0), (0.5, 1), (1.6, 0.85), (2.1, 0), (4, 0)))
    c.reach("L", [-0.52, 0.54, 0.26], keys(t, (0, 0), (2.1, 0), (2.6, 1), (3.4, 0.85), (4, 0)))
    c.blink(1.0, 3.0)


@clip(4, True)
def thinking(c, t):
    """A wing at his chin, eyes up: the answer is on its way."""
    breathe(c, t, 2, 0.012)
    c.reach("R", [0.09, 0.665, 0.37], t * 0 + 1, 0.16)
    tap = 3.5 * np.clip(np.sin(2 * pi * t * 1.5), 0, 1)
    c.wings["R"] = (c.wings["R"][0], mul(c.wings["R"][1], rx(-tap)))
    c.nod, c.tilt = t * 0 - 3, 7 + 4 * np.sin(2 * pi * t / 4)
    c.yaw = 5 * np.sin(2 * pi * t / 4 + 1)
    c.look, c.lookup = 11 * np.sin(2 * pi * t / 4), t * 0 + 13
    c.blink(1.4, 3.3)


@clip(2.4)
def wave(c, t):
    c.squash = keys(t, (0, 1), (0.16, 0.94), (0.36, 1.05), (0.6, 1), (2.4, 1))
    up = keys(t, (0, 0), (0.12, -0.06), (0.45, 1), (1.85, 1), (2.3, 0), (2.4, 0))
    to = 22 * np.sin(2 * pi * (t - 0.45) * 2.1) * keys(t, (0, 0), (0.42, 0), (0.6, 1), (1.6, 1), (1.85, 0), (2.4, 0))
    c.wings["R"] = arm_up("R", 3 + 96 * up, 56 * up + to, 80 * up)
    c.tilt, c.yaw = keys(t, (0, 0), (0.45, -9), (1.8, -9), (2.4, 0)), keys(t, (0, 0), (0.45, 5), (1.8, 5), (2.4, 0))
    c.jaw = keys(t, (0, 0), (0.4, 0), (0.6, 0.8), (1.0, 0.5), (1.3, 0.8), (1.7, 0), (2.4, 0))
    c.smile = (t > 0.52) & (t < 1.8)
    c.lids = keys(t, (0, 0), (0.42, 0), (0.52, 1), (1.8, 1), (1.92, 0), (2.4, 0))


@clip(2.3)
def celebrate(c, t):
    jump = lambda a, d, h: np.where((t > a) & (t < a + d), 4 * h * ((t - a) / d) * (1 - (t - a) / d), 0)
    c.hop = jump(0.28, 0.52, 0.27) + jump(0.98, 0.46, 0.18)
    c.squash = keys(t, (0, 1), (0.20, 0.82), (0.34, 1.12), (0.58, 1.03), (0.80, 1.08), (0.90, 0.84), (1.02, 1.09), (1.24, 1.02), (1.42, 1.06), (1.54, 0.88), (1.74, 1.03), (2.0, 1), (2.3, 1))
    up = keys(t, (0, 0), (0.18, -0.10), (0.42, 1), (1.62, 1), (2.1, 0), (2.3, 0))
    flap = 13 * np.sin(2 * pi * t * 4.2) * keys(t, (0, 0), (0.4, 0), (0.5, 1), (1.5, 1), (1.65, 0), (2.3, 0))
    for n, k in (("L", -1), ("R", 1)):
        c.wings[n] = arm_up(n, 3 + 122 * up + flap, 16 * up + 0.8 * flap, 78 * up)
    c.nod = keys(t, (0, 0), (0.18, 8), (0.42, -8), (1.6, -6), (2.0, 0), (2.3, 0))
    c.tilt = 7 * np.sin(2 * pi * (t - 0.3) / 1.4) * keys(t, (0, 0), (0.3, 0), (0.5, 1), (1.5, 1), (1.7, 0), (2.3, 0))
    c.jaw = keys(t, (0, 0), (0.3, 0), (0.45, 1), (1.55, 0.8), (1.8, 0), (2.3, 0))
    c.smile = (t > 0.30) & (t < 1.75)
    c.lids = keys(t, (0, 0), (0.2, 0), (0.3, 1), (1.75, 1), (1.87, 0), (2.3, 0))


@clip(1.8)
def react(c, t):
    """Surprised, pleasantly: he had not seen you."""
    c.squash = keys(t, (0, 1), (0.10, 0.90), (0.26, 1.08), (0.44, 0.985), (0.65, 1), (1.8, 1))
    c.hop = np.where((t > 0.12) & (t < 0.38), 0.05 * np.sin(pi * (t - 0.12) / 0.26), 0)
    c.yaw = keys(t, (0, 0), (0.12, 0), (0.36, -20), (0.8, -17), (1.2, 0), (1.8, 0))
    c.tilt = keys(t, (0, 0), (0.36, 6), (0.8, 4), (1.15, 0), (1.45, -8), (1.8, 0))
    c.look = keys(t, (0, 0), (0.85, 0), (1.0, 9), (1.25, 0), (1.8, 0))
    c.ears = keys(t, (0, 0), (0.1, -10), (0.28, 20), (0.8, 12), (1.2, 0), (1.8, 0))
    out = keys(t, (0, 0), (0.1, 0), (0.28, 1), (0.75, 0.75), (1.15, 0), (1.8, 0))
    for n, k in (("L", -1), ("R", 1)):
        c.wings[n] = (rz(k * (3 + 40 * out)), rz(k * 26 * out))
    c.jaw = keys(t, (0, 0), (0.15, 0), (0.3, 0.7), (0.8, 0.4), (1.1, 0), (1.8, 0))
    c.blink(0.95)


@clip(3.6)
def flex(c, t):
    """Both arms up, and the muscle pops twice, each side admired in turn."""
    up = keys(t, (0, 0), (0.16, -0.08), (0.55, 1), (2.9, 1), (3.35, 0), (3.6, 0))
    pump = keys(t, (0, 0), (0.55, 0.2), (0.85, 1), (1.2, 0.35), (1.5, 1), (1.95, 1), (2.25, 0.35), (2.55, 1), (2.9, 0.8), (3.2, 0), (3.6, 0))
    for n, k in (("L", -1), ("R", 1)):
        c.wings[n] = arm_up(n, 3 + 80 * up, (62 + 38 * pump) * up, 25 * up)
        c.tracks["bicep" + n, "scale"] = np.maximum(np.stack([0.85 + 0.3 * pump, 0.85 + 0.35 * pump, 0.85 + 0.3 * pump], -1) * np.clip(up, 0, 1)[:, None], 1e-4)
    c.squash = keys(t, (0, 1), (0.16, 0.93), (0.55, 1.05), (0.85, 0.96), (1.2, 1.03), (1.5, 0.96), (1.95, 0.97), (2.25, 1.03), (2.55, 0.96), (2.9, 1), (3.3, 1.02), (3.6, 1))
    c.yaw = keys(t, (0, 0), (0.55, 0), (0.85, 24), (1.75, 24), (2.2, -24), (2.85, -24), (3.3, 0), (3.6, 0))
    c.tilt = keys(t, (0, 0), (0.85, -5), (1.75, -5), (2.2, 5), (2.85, 5), (3.3, 0), (3.6, 0))
    c.lean = keys(t, (0, 0), (0.55, 0), (0.85, -4), (1.75, -4), (2.2, 4), (2.85, 4), (3.3, 0), (3.6, 0))
    c.look = keys(t, (0, 0), (0.6, 0), (0.8, 9), (1.75, 9), (2.0, -9), (2.85, -9), (3.1, 0), (3.6, 0))
    c.lids = keys(t, (0, 0), (0.5, 0), (0.75, 0.36), (2.9, 0.36), (3.2, 0), (3.6, 0))
    c.blink(1.97)


def fed(c, t, prop, bites):
    """The wing brings it to the beak; the head goes to meet it."""
    c.show(prop, keys(t, (0, 0), (0.15, 0), (0.35, 1.12), (0.45, 1), (bites[-1] + 0.1, 1), (bites[-1] + 0.28, 0), (t[-1], 0)))
    at = keys(t, (0, 0), (0.25, 0), (0.75, 1), (bites[-1] + 0.15, 1), (bites[-1] + 0.65, 0), (t[-1], 0))
    return at


@clip(3)
def eat(c, t):
    at = fed(c, t, "apple", (0.95, 1.5))
    c.reach("R", [0.085, 0.715, 0.41], at, 0.2, "apple", [0.1, 1, 0.1])
    bite = sum(np.exp(-(((t - a) / 0.10) ** 2)) for a in (0.95, 1.5))
    chew = keys(t, (0, 0), (1.55, 0), (1.7, 1), (2.45, 1), (2.6, 0), (3, 0))
    c.nod = 12 * bite + 3 * chew * np.sin(2 * pi * t * 4)
    c.yaw = 6 * np.clip(at, 0, 1)
    c.jaw = np.clip(keys(t, (0, 0), (0.6, 0), (0.85, 1), (1.0, 0.1), (1.2, 0.15), (1.4, 1), (1.55, 0), (3, 0)) + 0.35 * chew * np.clip(np.sin(2 * pi * t * 4), 0, 1), 0, 1)
    c.squash = 1 + 0.018 * chew * np.sin(2 * pi * t * 4) + keys(t, (0, 0), (2.45, 0), (2.6, -0.05), (2.75, 0.04), (3, 0))
    for n in "LR":
        c.tracks["cheek" + n, "scale"] = 1 + (0.55 * chew + 0.12 * chew * np.sin(2 * pi * t * 4))[:, None] * np.ones(3)
    c.smile = (t > 1.62) & (t < 2.66)
    c.lids = keys(t, (0, 0), (1.5, 0), (1.62, 1), (2.66, 1), (2.8, 0), (3, 0))


@clip(3)
def drink(c, t):
    at = fed(c, t, "bottle", (0.9, 1.75))
    c.reach("R", [0.105, 0.712, 0.425], at, 0.2, "bottle", [-0.72, 0.66, 0.0])
    gulp = keys(t, (0, 0), (0.8, 0), (0.95, 1), (1.75, 1), (1.9, 0), (3, 0)) * np.sin(2 * pi * t * 3)
    c.nod = keys(t, (0, 0), (0.55, 0), (0.9, -3), (1.75, -5), (2.1, 0), (3, 0)) + 1.5 * gulp
    c.jaw = keys(t, (0, 0), (0.6, 0), (0.85, 0.55), (1.75, 0.5), (1.95, 0), (2.15, 0), (2.3, 0.8), (2.6, 0), (3, 0))
    c.squash = 1 + 0.02 * gulp + keys(t, (0, 0), (2.0, 0), (2.15, -0.05), (2.35, 0.045), (2.6, 0), (3, 0))
    c.ears = keys(t, (0, 0), (2.1, 0), (2.25, 16), (2.6, 0), (3, 0))
    c.smile = (t > 0.95) & (t < 2.62)
    c.lids = keys(t, (0, 0), (0.83, 0), (0.95, 1), (2.62, 1), (2.76, 0), (3, 0))


# ---------------------------------------------- touched, and left to himself
@clip(2.4, True)
def cuddle(c, t):
    """Stroked on the head, for as long as it lasts: he melts into the hand."""
    w = 2 * pi * t / 2.4
    breathe(c, t, 2.4, 0.02)
    c.squash = c.squash - 0.03
    c.tilt, c.yaw, c.nod = 9 * np.sin(w), 5 * np.sin(w + 0.5), 5 + 2.5 * np.sin(2 * w)
    c.lean, c.ears = 2.6 * np.sin(w - 0.3), t * 0 - 20
    c.smile, c.lids = t > -1, t * 0 + 1
    for n, k in (("L", -1), ("R", 1)):
        c.wings[n] = (rz(k * (11 + 3 * np.sin(w + k))), rz(k * (13 + 4 * np.sin(w + k - 0.5))))
        c.tracks["cheek" + n, "scale"] = 1.32 + 0.07 * np.sin(2 * w)[:, None] * np.ones(3)


@clip(2.2)
def tickle(c, t):
    """He laughs with all of him, his wings on his belly."""
    on = keys(t, (0, 0), (0.12, 0.4), (0.3, 1), (1.45, 1), (1.95, 0), (2.2, 0))
    giggle = np.sin(2 * pi * t * 5.5) * on
    c.squash = 1 + 0.035 * giggle + keys(t, (0, 0), (0.14, -0.08), (0.34, 0.03), (1.45, 0.02), (1.7, -0.04), (1.95, 0.015), (2.2, 0))
    c.reach("R", [0.13, 0.36, 0.345], on, 0.22)
    c.reach("L", [-0.13, 0.43, 0.345], on, 0.22)
    c.lean = 6.5 * np.sin(2 * pi * t * 1.35) * on
    c.tilt, c.nod = -8 * np.sin(2 * pi * t * 1.35 - 0.5) * on, -11 * on + 3 * giggle
    c.jaw = np.clip(0.62 + 0.38 * np.sin(2 * pi * t * 5.5 + 1), 0, 1) * on
    c.ears = 9 * np.sin(2 * pi * t * 2.7) * on
    c.smile = (t > 0.18) & (t < 1.72)
    c.lids = keys(t, (0, 0), (0.08, 0), (0.18, 1), (1.72, 1), (1.84, 0), (2.2, 0))


@clip(3.4)
def yawn(c, t):
    """A big one, a wing before his beak, and a little shake to wake up."""
    big = keys(t, (0, 0), (0.35, 0.12), (1.0, 1), (1.65, 1), (2.05, 0), (3.4, 0))
    c.jaw, c.nod = 1.9 * big, -4 * big + keys(t, (0, 0), (2.0, 0), (2.3, 8), (2.75, 0), (3.4, 0))
    c.squash = 1 + 0.055 * big + keys(t, (0, 0), (1.9, 0), (2.3, -0.045), (2.8, 0), (3.4, 0))
    c.reach("R", [0.19, 0.745, 0.42], keys(t, (0, 0), (0.45, 0), (1.05, 1), (1.75, 1), (2.3, 0), (3.4, 0)), 0.24)
    c.tilt, c.ears = 6 * big, -26 * big
    c.lids = keys(t, (0, 0), (0.3, 0.3), (0.75, 1), (2.0, 1), (2.35, 0.5), (2.6, 0), (3.4, 0))
    c.yaw = 9 * np.sin(2 * pi * (t - 2.45) * 3.6) * keys(t, (0, 0), (2.4, 0), (2.55, 1), (2.9, 0.5), (3.15, 0), (3.4, 0))
    c.blink(2.95)


@clip(2.0)
def fluff(c, t):
    """He shakes his feathers into place, all of them."""
    on = keys(t, (0, 0), (0.25, 0), (0.42, 1), (1.05, 1), (1.45, 0), (2.0, 0))
    shake = np.sin(2 * pi * (t - 0.3) * 6) * on
    c.squash = keys(t, (0, 1), (0.25, 0.9), (0.5, 0.94), (1.05, 0.95), (1.35, 1.045), (1.65, 0.99), (2.0, 1))
    c.yaw, c.lean, c.tilt = 15 * shake, 2.6 * np.sin(2 * pi * (t - 0.36) * 6) * on, 4 * np.sin(2 * pi * (t - 0.4) * 6) * on
    for n, k in (("L", -1), ("R", 1)):
        c.wings[n] = (rz(k * (3 + 21 * on + 7 * k * shake)), rz(k * 17 * on))
    c.lids = keys(t, (0, 0), (0.2, 0), (0.32, 1), (1.1, 1), (1.3, 0), (2.0, 0))
    c.blink(1.62)


@clip(3.8)
def peer(c, t):
    """As owls do: who is it there, seen from one side and then the other."""
    near = keys(t, (0, 0), (0.5, 1), (3.0, 1), (3.5, 0), (3.8, 0))
    c.tilt = keys(t, (0, 0), (0.35, 0), (0.85, 34), (1.6, 34), (2.15, -36), (2.95, -36), (3.45, 0), (3.8, 0))
    c.nod, c.squash = 5 * near, 1 + 0.03 * near
    c.lean = keys(t, (0, 0), (0.35, 0), (0.85, -4), (1.6, -4), (2.15, 4), (2.95, 4), (3.45, 0), (3.8, 0))
    c.ears = 10 * near
    c.blink(1.15, 1.32, 2.6)


@clip(3.2)
def spin(c, t):
    """The trick only an owl can do: his head goes all the way round."""
    c.yaw = keys(t, (0, 0), (0.35, 26), (0.55, 26), (1.75, -372), (2.0, -360), (3.2, -360))
    c.squash = keys(t, (0, 1), (0.35, 0.95), (0.7, 1.03), (1.75, 1.03), (1.95, 0.965), (2.2, 1), (3.2, 1))
    c.ears = keys(t, (0, 0), (0.4, 0), (0.7, 12), (1.7, 12), (1.95, -8), (2.3, 0), (3.2, 0))
    c.tilt = keys(t, (0, 0), (2.0, 0), (2.2, -9), (2.85, -9), (3.15, 0), (3.2, 0))
    c.jaw = keys(t, (0, 0), (2.0, 0), (2.2, 0.65), (2.7, 0.4), (3.0, 0), (3.2, 0))
    c.smile = (t > 2.1) & (t < 2.86)
    c.lids = keys(t, (0, 0), (2.0, 0), (2.1, 1), (2.86, 1), (2.98, 0), (3.2, 0))


@clip(3.4)
def hug(c, t):
    """The teddy, held close."""
    on = keys(t, (0, 0), (0.6, 1), (2.6, 1), (3.15, 0), (3.4, 0))
    c.reach("L", [-0.10, 0.33, 0.41], on, 0.22)
    c.reach("R", [0.10, 0.40, 0.37], keys(t, (0, 0), (0.25, 0), (0.85, 1), (2.5, 1), (3.0, 0), (3.4, 0)), 0.26)
    c.nod, c.tilt = 5 * on, on * (11 + 4 * np.sin(2 * pi * t * 0.8))
    c.lean, c.squash = 3.2 * np.sin(2 * pi * t * 0.8) * on, 1 - 0.02 * on
    c.ears = -16 * on
    c.smile = (t > 0.62) & (t < 2.62)
    c.lids = keys(t, (0, 0), (0.5, 0), (0.62, 1), (2.62, 1), (2.76, 0), (3.4, 0))


@clip(3.6)
def lift(c, t):
    """The dumbbell, three times. The third takes some doing."""
    up = keys(t, (0, 0), (0.25, 0), (0.7, 1), (1.05, 0.12), (1.5, 1), (1.85, 0.12), (2.15, 0.55), (2.35, 0.5), (2.7, 1), (3.0, 1), (3.4, 0), (3.6, 0))
    c.wings["L"] = (mul(rz(-(3 + 20 * up)), rx(-34 * up)), mul(rx(-88 * up), rz(-8 * up)))
    strain = keys(t, (0, 0), (1.9, 0), (2.2, 1), (2.6, 1), (2.8, 0), (3.6, 0))
    c.look, c.yaw, c.lookup = -9 * up, -13 * np.clip(up * 1.4, 0, 1), -5 * up
    c.lean, c.tilt = 3 * up, -5 * up + 1.4 * np.sin(2 * pi * t * 9) * strain
    c.squash = 1 - 0.045 * strain + keys(t, (0, 0), (2.7, 0), (2.9, 0.04), (3.3, 0), (3.6, 0))
    c.lids = 0.5 * strain + keys(t, (0, 0), (2.72, 0), (2.82, 1), (3.2, 1), (3.32, 0), (3.6, 0))
    c.smile = (t > 2.8) & (t < 3.22)
    c.ears = -14 * strain


@clip(3.4)
def tug(c, t):
    """The balloon: he pulls it down twice and watches it swing."""
    pull = keys(t, (0, 0), (0.35, 1), (0.75, 0.15), (1.1, 1), (1.5, 0.3), (2.6, 0.3), (3.1, 0), (3.4, 0))
    seen = keys(t, (0, 0), (0.3, 1), (2.7, 1), (3.15, 0), (3.4, 0))
    c.wings["L"] = (rz(-(3 + 34 * pull)), rz(-26 * pull))
    c.yaw, c.tilt, c.nod = -20 * seen, -6 * seen, -9 * seen
    c.look, c.lookup = -10 * seen, 10 * seen
    c.squash = 1 - 0.03 * pull + 0.02 * seen
    c.jaw = keys(t, (0, 0), (1.45, 0), (1.65, 0.7), (2.2, 0.45), (2.5, 0), (3.4, 0))
    c.ears = 9 * seen
    c.blink(2.35, 2.95)


def five(side):
    """Up to meet your finger, and a little proud of it."""

    def make(c, t):
        k = 1 if side == "R" else -1
        up = keys(t, (0, 0), (0.1, -0.05), (0.32, 1), (1.05, 1), (1.6, 0), (2.0, 0))
        clap = keys(t, (0, 0), (0.3, 0), (0.4, 1), (0.62, 0), (2.0, 0))
        c.wings[side] = arm_up(side, 3 + 92 * up - 9 * clap, 58 * up + 10 * clap, 80 * up)
        c.wings["L" if side == "R" else "R"] = (rz(-k * (3 + 13 * up)), rz(-k * 12 * up))
        c.squash = keys(t, (0, 1), (0.12, 0.92), (0.34, 1.07), (0.46, 0.95), (0.68, 1.03), (0.95, 1), (2.0, 1))
        c.lean, c.tilt, c.yaw = k * 4 * up, -k * 8 * up, k * 9 * up
        c.jaw = keys(t, (0, 0), (0.3, 0), (0.42, 0.9), (0.9, 0.6), (1.3, 0), (2.0, 0))
        c.ears = 12 * clap
        c.smile = (t > 0.36) & (t < 1.36)
        c.lids = keys(t, (0, 0), (0.24, 0), (0.36, 1), (1.36, 1), (1.48, 0), (2.0, 0))

    make.__name__ = "five" + side
    return make


for side in "LR":
    clip(2.0)(five(side))


# ------------------------------------------------------------------ the .glb
class File:
    def __init__(self):
        self.data, self.views, self.accessors = bytearray(), [], []

    def put(self, a, kind, normalised=False, target=None, bounds=False):
        a = np.ascontiguousarray(a)
        self.data += b"\0" * (-len(self.data) % 4)
        view = dict(buffer=0, byteOffset=len(self.data), byteLength=a.nbytes)
        if target:
            view["target"] = target
        if target == 34962:
            view["byteStride"] = a.dtype.itemsize * a.shape[1]
        self.views.append(view)
        self.data += a.tobytes()
        code = {"int8": 5120, "uint8": 5121, "int16": 5122, "uint16": 5123, "float32": 5126}[a.dtype.name]
        d = dict(bufferView=len(self.views) - 1, componentType=code, count=len(a), type=kind)
        if normalised:
            d["normalized"] = True
        if bounds:
            width = 3 if kind == "VEC3" else 1
            two = a.reshape(len(a), -1)[:, :width]
            d["min"], d["max"] = two.min(0).tolist(), two.max(0).tolist()
        self.accessors.append(d)
        return len(self.accessors) - 1


def thinned(t, v, tolerance):
    """The keys that are needed: what lies on the line between two goes."""
    keep, todo = {0, len(t) - 1}, [(0, len(t) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        u = ((t[a + 1 : b] - t[a]) / (t[b] - t[a]))[:, None]
        off = np.abs(v[a] * (1 - u) + v[b] * u - v[a + 1 : b]).max(1)
        if off.max() > tolerance:
            m = a + 1 + int(off.argmax())
            keep.add(m)
            todo += [(a, m), (m, b)]
    return sorted(keep)


def build(path):
    out = File()
    points = np.concatenate([p[0] for p in parts])
    # (what he wears has whole numbers of its own, see `dressed` below)
    centre, size = (points.max(0) + points.min(0)) / 2, float(np.abs(points - (points.max(0) + points.min(0)) / 2).max())
    primitives, triangles = [], 0
    four = lambda a, kind: np.concatenate([a, np.zeros((len(a), 1), a.dtype)], 1).astype(kind)
    for gloss in (False, True):
        mine = [p for p in parts if p[5] is gloss]
        start = np.cumsum([0] + [len(p[0]) for p in mine])
        p, n, c = (np.concatenate([m[i] for m in mine]) for i in (0, 1, 3))
        t = np.concatenate([m[2] + s for m, s in zip(mine, start)])
        J, W = np.zeros((len(p), 4), np.uint8), np.zeros((len(p), 4), np.uint8)
        for m, s in zip(mine, start):
            ws = np.stack([w for _, w in m[4]], 1)
            wi = np.round(ws * 255).astype(int)
            wi[np.arange(len(wi)), wi.argmax(1)] += 255 - wi.sum(1)
            for i, (name, _) in enumerate(m[4]):
                J[s : s + len(ws), i] = np.where(wi[:, i] > 0, names.index(name), 0)
                W[s : s + len(ws), i] = wi[:, i]
        triangles += len(t)
        attributes = dict(
            POSITION=out.put(four(np.round((p - centre) / size * 32767), np.int16), "VEC3", True, 34962, True),
            NORMAL=out.put(four(np.round(n * 127), np.int8), "VEC3", True, 34962),
            COLOR_0=out.put(np.concatenate([np.round(np.clip(c, 0, 1) * 255), np.full((len(c), 1), 255)], 1).astype(np.uint8), "VEC4", True, 34962),
            JOINTS_0=out.put(J, "VEC4", False, 34962),
            WEIGHTS_0=out.put(W, "VEC4", True, 34962),
        )
        primitives.append(dict(attributes=attributes, indices=out.put(t.astype(np.uint16).ravel(), "SCALAR", target=34963), material=int(gloss)))

    inverse = np.zeros((len(names), 4, 4), np.float32)
    nodes = []
    for i, name in enumerate(names):
        parent, at, rest = joints[name]
        # Back from the whole numbers to his size, then to the joint.
        inverse[i, [0, 1, 2], [0, 1, 2]], inverse[i, 3, :3], inverse[i, 3, 3] = size, centre - at, 1
        node = dict(name=name, translation=(at - (where[parent] if parent else 0)).round(6).tolist())
        node |= {k: np.asarray(v, float).round(6).tolist() for k, v in rest.items()}
        children = [j for j, m in enumerate(names) if joints[m][0] == name]
        nodes.append(node | (dict(children=children) if children else {}))
    look = {"matt": 0, "glossy": 1, "metal": 2, "cloth": 3}
    meshes = [dict(name="ollie", primitives=primitives)]
    for name, on_joints in wear.items():
        for on in dict.fromkeys(j for j, _ in on_joints):
            things = [x for j, xs in on_joints if j == on for x in xs]
            every = np.concatenate([m[0] for m, _, _ in things])
            mid = (every.max(0) + every.min(0)) / 2
            big = float(np.abs(every - mid).max())
            dressed = []
            for kind in dict.fromkeys(g for _, _, g in things):
                mine = [x for x in things if x[2] == kind]
                start = np.cumsum([0] + [len(m[0]) for m, _, _ in mine])
                p, n = (np.concatenate([m[i] for m, _, _ in mine]) for i in (0, 1))
                c = np.concatenate([np.broadcast_to(c(m[0]) if callable(c) else c, m[0].shape) for m, c, _ in mine])
                t = np.concatenate([m[2] + s for (m, _, _), s in zip(mine, start)])
                triangles += len(t)
                dressed.append(dict(attributes=dict(
                    POSITION=out.put(four(np.round((p - mid) / big * 32767), np.int16), "VEC3", True, 34962, True),
                    NORMAL=out.put(four(np.round(n * 127), np.int8), "VEC3", True, 34962),
                    COLOR_0=out.put(np.concatenate([np.round(np.clip(c, 0, 1) * 255), np.full((len(c), 1), 255)], 1).astype(np.uint8), "VEC4", True, 34962),
                ), indices=out.put(t.astype(np.uint16).ravel(), "SCALAR", target=34963), material=look[kind]))
            meshes.append(dict(name=name, primitives=dressed))
            nodes.append(dict(name=f"wear_{name}", scale=[1e-4] * 3, children=[len(nodes) + 1]))
            nodes[names.index(on)].setdefault("children", []).append(len(nodes) - 1)
            nodes.append(dict(mesh=len(meshes) - 1, translation=(mid - where[on]).round(6).tolist(), scale=[big] * 3))
    skin = dict(joints=list(range(len(names))), inverseBindMatrices=out.put(inverse.reshape(-1, 16), "MAT4"), skeleton=0)
    nodes.append(dict(name="ollie", mesh=0, skin=0))

    animations = []
    for name, c in CLIPS.items():
        samplers, channels, times = [], [], {}
        for (on, what), v in c.tracks.items():
            rest = joints[on][2].get(what, dict(rotation=[0, 0, 0, 1], scale=[1, 1, 1], translation=where[on])[what])
            if np.abs(v - rest).max() < 1e-4:
                continue
            if what == "rotation":  # the short way from one key to the next
                v = v * np.cumprod(np.where((np.diff(v, axis=0, prepend=v[:1]) ** 2).sum(1) > 2, -1, 1))[:, None]
            # Eyes, smile and shut line change places at once, never half-way.
            swap = what == "scale" and on[:-1] in ("eye", "smile", "shut")
            k = [0, *(np.flatnonzero(np.diff(v[:, 0])) + 1)] if swap else thinned(c.t, v, dict(rotation=0.0018, scale=0.0025, translation=0.0008)[what])
            when = c.t[k].astype(np.float32)
            if when.tobytes() not in times:
                times[when.tobytes()] = out.put(when, "SCALAR", bounds=True)
            value = out.put(np.round(v[k] * 32767).astype(np.int16), "VEC4", True) if what == "rotation" else out.put(v[k].astype(np.float32), "VEC3")
            samplers.append(dict(input=times[when.tobytes()], output=value, **(dict(interpolation="STEP") if swap else {})))
            channels.append(dict(sampler=len(samplers) - 1, target=dict(node=names.index(on), path=what)))
        animations.append(dict(name=name, samplers=samplers, channels=channels))

    material = lambda name, rough, metal=0, both=False: dict(name=name, doubleSided=both, pbrMetallicRoughness=dict(metallicFactor=metal, roughnessFactor=rough))
    doc = dict(
        asset=dict(version="2.0", generator="design/ollie/make_ollie.py"),
        extensionsUsed=["KHR_mesh_quantization"], extensionsRequired=["KHR_mesh_quantization"],
        scene=0, scenes=[dict(nodes=[0, len(nodes) - 1])], nodes=nodes, skins=[skin],
        meshes=meshes, materials=[material("matt", 0.82), material("glossy", 0.2), material("metal", 0.28, 1), material("cloth", 0.7, 0, True)],
        animations=animations, accessors=out.accessors, bufferViews=out.views, buffers=[dict(byteLength=len(out.data) + -len(out.data) % 4)],
    )
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    data = bytes(out.data) + b"\0" * (-len(out.data) % 4)
    with open(path, "wb") as file:
        file.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(data)))
        file.write(struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(data), b"BIN\0") + data)
    print(f"{path}: {triangles} triangles, {(28 + len(text) + len(data)) / 1000:.0f} kB, clips: {', '.join(f'{n} {c.t[-1]:g}s' for n, c in CLIPS.items())}")


if __name__ == "__main__":
    build(sys.argv[1])
