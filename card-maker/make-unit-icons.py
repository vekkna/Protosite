"""Write white silhouette SVG artwork for the units that have none."""
import math, sys
from pathlib import Path

OUT = Path(sys.argv[1])
HEAD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 512 512">\n<g fill="#fff" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">\n'
TAIL = '</g>\n</svg>\n'

def ring(cx, cy, r, w):
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke-width="{w}"/>\n'

def wheel(cx, cy, r, spokes=8, rim=18, spoke=11, hub=18):
    s = ring(cx, cy, r, rim)
    for k in range(spokes):
        a = 2 * math.pi * k / spokes
        s += f'<line x1="{cx}" y1="{cy}" x2="{cx + r*math.cos(a):.1f}" y2="{cy + r*math.sin(a):.1f}" stroke-width="{spoke}"/>\n'
    return s + f'<circle cx="{cx}" cy="{cy}" r="{hub}" stroke="none"/>\n'

def shield(cx, cy, r=58, inner=44):
    return (f'<path fill-rule="evenodd" stroke="none" d="M{cx-r},{cy} a{r},{r} 0 1,0 {2*r},0 a{r},{r} 0 1,0 -{2*r},0 Z '
            f'M{cx-inner},{cy} a{inner},{inner} 0 1,0 {2*inner},0 a{inner},{inner} 0 1,0 -{2*inner},0 Z"/>\n'
            f'<circle cx="{cx}" cy="{cy}" r="16" stroke="none"/>\n')

icons = {}

# Pike Phalanx: a hedge of long pikes over a locked row of round shields.
s = '<g transform="rotate(18 256 300)" stroke="none">\n'
for x in (150, 203, 256, 309, 362):
    s += f'<rect x="{x-6}" y="84" width="12" height="400" rx="5"/>\n'
    s += f'<path d="M{x-14},100 Q{x-15},52 {x},6 Q{x+15},52 {x+14},100 Z"/>\n'
    s += f'<rect x="{x-11}" y="96" width="22" height="12" rx="3"/>\n'
s += '</g>\n'
for cx in (70, 190, 310, 430):
    s += shield(cx, 420, 60, 46)
icons['pike-phalanx'] = s

# Longbowmen: a tall, taut longbow drawn to the ear.
icons['longbowmen'] = (
    '<path d="M300,18 Q470,256 300,494" fill="none" stroke-width="22"/>\n'
    '<circle cx="300" cy="18" r="14" stroke="none"/><circle cx="300" cy="494" r="14" stroke="none"/>\n'
    '<path d="M300,18 L128,256 L300,494" fill="none" stroke-width="6"/>\n'
    '<line x1="128" y1="256" x2="452" y2="256" stroke-width="11"/>\n'
    '<path stroke="none" d="M500,256 L438,226 L452,256 L438,286 Z"/>\n'
    '<path stroke="none" d="M120,256 L84,222 L150,222 L184,256 Z M120,256 L84,290 L150,290 L184,256 Z"/>\n')

# Handgunners: a matchlock arquebus - long barrel, curved wooden stock,
# S-shaped serpentine holding a smouldering match cord, long trigger lever.
icons['handgunners'] = (
    '<g transform="rotate(-35 256 256)">\n'
    # barrel, muzzle ring and breech
    '<rect x="196" y="234" width="290" height="17" rx="4" stroke="none"/>\n'
    '<rect x="478" y="229" width="14" height="27" rx="3" stroke="none"/>\n'
    '<rect x="196" y="230" width="22" height="25" rx="3" stroke="none"/>\n'
    # fore-stock under the barrel, with the ramrod seated along its underside
    '<path stroke="none" d="M150,248 L430,251 L430,264 L150,274 Z"/>\n'
    '<line x1="230" y1="273" x2="450" y2="265" stroke-width="6"/>\n'
    # curved, drooping butt stock
    '<path stroke="none" d="M22,268 Q70,250 150,242 L214,242 L214,276 Q170,278 130,296 L42,338 Q14,312 22,268 Z"/>\n'
    # lock plate and priming pan
    '<rect x="166" y="250" width="58" height="18" rx="4" stroke="none"/>\n'
    '<rect x="216" y="224" width="24" height="10" rx="3" stroke="none"/>\n'
    # serpentine: one S-shaped lever - trigger below, jaws holding the match over the pan above
    '<path d="M140,318 Q196,306 190,264 Q184,230 220,220" fill="none" stroke-width="11"/>\n'
    '<circle cx="190" cy="262" r="9" stroke="none"/>\n'
    # smouldering match cord curling back from the jaws
    '<path d="M222,218 Q240,192 214,182 Q188,172 200,146 Q208,130 194,118" fill="none" stroke-width="6"/>\n'
    '<circle cx="224" cy="218" r="8" stroke="none"/>\n'
    '</g>\n')

# Chariots: scythed wheel, open car and draught pole.
icons['chariots'] = (
    '<path stroke="none" fill-rule="evenodd" d="M84,262 L392,262 L404,236 L360,226 Q292,120 150,132 Q104,140 96,190 Z M136,236 L334,236 Q276,158 164,164 Q130,172 128,200 Z"/>\n'
    '<line x1="380" y1="250" x2="500" y2="198" stroke-width="16"/>\n'
    '<path stroke="none" d="M500,198 L482,180 L476,222 Z"/>\n'
    + wheel(210, 370, 100, spokes=10)
    + '<path stroke="none" d="M228,362 L496,392 L496,404 L228,384 Z"/>\n'
    '<path stroke="none" d="M496,392 Q510,398 496,404 Z"/>\n')

# Bombard: a great banded siege gun on its timber bed, with stone shot.
icons['bombard'] = (
    '<g transform="rotate(-14 256 280)" stroke="none">\n'
    '<rect x="90" y="214" width="340" height="124" rx="18"/>\n'
    '<rect x="420" y="196" width="40" height="160" rx="8"/>\n'
    '<rect x="70" y="232" width="40" height="88" rx="10"/>\n'
    '<rect x="160" y="200" width="22" height="152" rx="5"/>\n'
    '<rect x="250" y="200" width="22" height="152" rx="5"/>\n'
    '<rect x="340" y="200" width="22" height="152" rx="5"/>\n'
    '</g>\n'
    '<rect x="40" y="372" width="420" height="30" rx="6" stroke="none"/>\n'
    '<path stroke="none" d="M60,402 L110,402 L94,470 L76,470 Z M380,402 L430,402 L414,470 L396,470 Z"/>\n'
    '<g stroke="none"><circle cx="196" cy="458" r="28"/><circle cx="256" cy="458" r="28"/><circle cx="316" cy="458" r="28"/></g>\n')

# Volley Gun: a rack of barrels bound together on a wheeled cart.
s = '<g stroke="none">\n'
for i in range(5):
    y = 90 + i * 44
    s += f'<rect x="150" y="{y}" width="296" height="30" rx="7"/>\n'
    s += f'<rect x="436" y="{y-5}" width="20" height="40" rx="5"/>\n'
s += '<rect x="112" y="78" width="46" height="250" rx="10"/>\n'
s += '<rect x="226" y="80" width="20" height="246" rx="5"/>\n'
s += '<rect x="342" y="80" width="20" height="246" rx="5"/>\n'
s += '<rect x="40" y="338" width="420" height="26" rx="6"/>\n'
s += '<path d="M60,350 L20,480 L44,486 L86,362 Z"/>\n'
s += '</g>\n'
s += wheel(330, 418, 76, spokes=8, rim=16, spoke=10, hub=16)
icons['volley-gun'] = s

# War Wagon: a planked battle wagon with loopholes and a gun at the port.
icons['war-wagon'] = (
    '<path stroke="none" fill-rule="evenodd" d="'
    'M40,150 L472,150 L472,318 L40,318 Z '
    'M40,206 L472,206 L472,214 L40,214 Z M40,262 L472,262 L472,270 L40,270 Z '
    'M100,226 L136,226 L136,250 L100,250 Z M238,226 L274,226 L274,250 L238,250 Z M376,226 L412,226 L412,250 L376,250 Z"/>\n'
    '<g stroke="none">'
    '<rect x="40" y="112" width="44" height="46" rx="4"/><rect x="124" y="112" width="44" height="46" rx="4"/>'
    '<rect x="208" y="112" width="44" height="46" rx="4"/><rect x="292" y="112" width="44" height="46" rx="4"/>'
    '<rect x="376" y="112" width="44" height="46" rx="4"/><rect x="440" y="112" width="32" height="46" rx="4"/>'
    '<rect x="242" y="232" width="250" height="12" rx="5" transform="rotate(-8 256 238)"/>'
    '</g>\n'
    + wheel(132, 392, 74, spokes=8, rim=16, spoke=10, hub=16)
    + wheel(380, 392, 74, spokes=8, rim=16, spoke=10, hub=16))

# Scale (and raise) each drawing so it sits inside the card's tapering shield,
# measured by rendering every card in both formats and colours with zero spill.
FIT = {'pike-phalanx': 0.738, 'longbowmen': 0.856, 'handgunners': 1.0, 'chariots': 0.769,
       'bombard': 0.86, 'volley-gun': 0.712, 'war-wagon': 0.865}
RAISE = -40

for name, body in icons.items():
    wrapped = f'<g transform="translate(256 {256 + RAISE}) scale({FIT[name]}) translate(-256 -256)">\n{body}</g>\n'
    (OUT / f'unit-{name}.svg').write_text(HEAD + wrapped + TAIL, encoding='utf-8')
    print('wrote', OUT / f'unit-{name}.svg')
