"""field_wire_resistance.py - RF resistance of WD-1A/TT field wire.

You do not need this to run Antenna Bench. It shows where the numbers for WD-1A in
src/model/conductors.ts came from. To run it:  pip install numpy
                                               python tools\\field_wire_resistance.py

WHY. Each WD-1A conductor is 4 copper and 3 steel strands twisted together. Steel is a
very poor conductor of radio current. How much current uses the copper, and how much is
stuck in the steel?

HOW. Cut the wire across and look at the end: seven circles touching. Split the edge of
each circle into 48 short pieces. Every piece feels the same push along the wire, and
that push is used up by two things: the resistance of its own metal, and the magnetism
of the current in all the pieces. That is one equation per piece. Solve them together
and you get the current in every piece, then add up the heat.

NOT KNOWN. The specification does not say whether the center strand is copper or steel,
or how magnetic the steel is. Both are tried below. The table in conductors.ts is the
average of the two layouts, and they differ from it by about 15%.
"""
import numpy as np

MU0 = 4e-7 * np.pi
COPPER = 5.8e7 * 0.98   # tinned copper, siemens per meter
ZINC = 1.69e7
STEEL = 6e6
STRAND = 0.011 * 0.0254 / 2   # strand radius in meters (.011 inch diameter, MIL-DTL-49104)


def surface_impedance(hertz, conductivity, permeability=1):
    """Ohms per square of a thick metal surface. 1j is Python's imaginary unit."""
    return (1 + 1j) * np.sqrt(np.pi * hertz * MU0 * permeability / conductivity)


def galvanized(hertz, permeability):
    """Steel with a 3 micron coat of zinc."""
    z1 = surface_impedance(hertz, ZINC)
    z2 = surface_impedance(hertz, STEEL, permeability)
    t = np.tanh((1 + 1j) * np.sqrt(np.pi * hertz * MU0 * ZINC) * 3e-6)
    return z1 * (z2 + z1 * t) / (z1 + z2 * t)


def resistance(hertz, strand_impedances, pieces=48):
    """Ohms per meter for one center strand with six around it."""
    centers = [(0, 0)] + [(2 * STRAND * np.cos(k * np.pi / 3), 2 * STRAND * np.sin(k * np.pi / 3)) for k in range(6)]
    angles = (np.arange(pieces) + 0.5) * 2 * np.pi / pieces
    width = 2 * np.pi * STRAND / pieces
    points = np.array([(cx + STRAND * np.cos(a), cy + STRAND * np.sin(a)) for cx, cy in centers for a in angles])
    metal = np.repeat(strand_impedances, pieces)

    # Distance between every pair of pieces. A piece's "distance to itself" is its width / 2e.
    gaps = np.hypot(points[:, None, 0] - points[None, :, 0], points[:, None, 1] - points[None, :, 1])
    gaps = np.maximum(gaps, width / (2 * np.e))

    equations = 1j * hertz * MU0 * -np.log(gaps / 10) * width + np.diag(metal)
    current = np.linalg.solve(equations, np.ones(len(points)))
    total = current.sum() * width
    return (np.abs(current) ** 2 * metal.real).sum() * width / abs(total) ** 2


print("  MHz   steel center  copper center   average   (ohms per meter)")
for mhz in (1.9, 3.65, 7.1, 14.2, 28.5, 50, 146):
    c = surface_impedance(mhz * 1e6, COPPER)
    s = galvanized(mhz * 1e6, permeability=100)
    steel_center = resistance(mhz * 1e6, [s, c, s, c, s, c, c])
    copper_center = resistance(mhz * 1e6, [c, s, c, s, c, s, c])
    print(f"{mhz:6}   {steel_center:8.2f}   {copper_center:11.2f}   {(steel_center + copper_center) / 2:10.2f}")
