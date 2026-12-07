"""Gera lib/ecgData.ts a partir de ecg_ruido.txt (exportação com passo de tempo variável).

1. interpola linearmente numa grade uniforme de 40 kHz;
2. passa-baixas ideal (FFT) em 2,4 kHz como antialiasing;
3. decima por 8 -> fs = 5 kHz;
4. quantiza em int16 (0,1 µV por LSB, em torno de um offset) e grava em base64.

Uso: python3 scripts/gen_ecg.py
"""
import base64
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
FS_HI, DEC = 40_000, 8
FS = FS_HI // DEC
LSB = 1e-7  # V

d = np.loadtxt(ROOT / "ecg_ruido.txt")
t, v = d[:, 0], d[:, 1]
n_hi = int(round(t[-1] * FS_HI))
x = np.interp(np.arange(n_hi) / FS_HI, t, v)

X = np.fft.rfft(x)
f = np.fft.rfftfreq(n_hi, 1 / FS_HI)
X[f > 0.48 * FS] = 0
y = np.fft.irfft(X, n_hi)[::DEC]

offset = round(float((y.max() + y.min()) / 2) / LSB) * LSB
q = np.round((y - offset) / LSB)
assert q.min() >= -32768 and q.max() <= 32767, (q.min(), q.max())
b64 = base64.b64encode(q.astype("<i2").tobytes()).decode()
err = np.abs(q * LSB + offset - y).max()

(ROOT / "lib" / "ecgData.ts").write_text(
    "// Gerado por scripts/gen_ecg.py a partir de ecg_ruido.txt — não editar à mão.\n"
    f"// {len(y)} amostras int16 little-endian, fs = {FS} Hz; v = offset + n·lsb (volts).\n"
    f"export const ECG_FS = {FS};\n"
    f"export const ECG_OFFSET = {offset:.7g};\n"
    f"export const ECG_LSB = {LSB!r};\n"
    f'export const ECG_B64 =\n  "{b64}";\n'
)
print(f"{len(y)} amostras, offset {offset:.4e} V, erro máx {err:.2e} V, base64 {len(b64)/1024:.0f} KiB")
