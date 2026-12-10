# python3 make_audio.py <out.wav>  - 5 s: breathing growl under the mouth opening, plus talon steps that speed up
import math, random, struct, sys, wave
SR, DUR = 22050, 5.0
rng = random.Random(3)
N = int(SR * DUR)
buf = [0.0] * N

def env_growl(t):
    # silent, swells with the mouth opening (1.5 s to 4.5 s), falls away
    if t < 1.2 or t > 4.7:
        return 0.0
    x = (t - 1.2) / 3.5
    return math.sin(math.pi * x) ** 1.3

lp = 0.0
for i in range(N):
    t = i / SR
    e = env_growl(t)
    if e > 0:
        f = 48 + 10 * math.sin(2 * math.pi * 6.5 * t) + 14 * e       # rumble pitch with shudder
        saw = 2 * ((t * f) % 1.0) - 1
        pulse = 0.6 + 0.4 * math.sin(2 * math.pi * 22 * t)           # rattling throat
        noise = rng.uniform(-1, 1)
        raw = (0.75 * saw + 0.5 * noise) * pulse * e
        lp += 0.12 * (raw - lp)                                       # low-pass for weight
        buf[i] += lp * 0.9

# talon steps: dry ticks, gap shrinks from 0.65 s to 0.2 s
t = 0.35
gap = 0.65
while t < DUR - 0.2:
    start = int(t * SR)
    for k in range(int(0.07 * SR)):
        if start + k < N:
            d = math.exp(-k / (0.012 * SR))
            buf[start + k] += (rng.uniform(-1, 1) * 0.5 + math.sin(2 * math.pi * 900 * k / SR) * 0.3) * d * 0.55
    t += gap
    gap = max(0.2, gap * 0.9)

peak = max(abs(x) for x in buf) or 1
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, x / peak * 0.9)) * 32767)) for x in buf))
print('wrote', sys.argv[1])
