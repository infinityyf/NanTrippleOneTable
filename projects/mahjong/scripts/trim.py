# Shorten sustained vowels without changing the pitch of a call.
from pathlib import Path
import numpy as np, soundfile as sf, lameenc
import librosa
for f in sorted(Path("resources/play").glob("*.mp3")):
    n = int(f.stem.split('-')[1])
    data, rate = sf.read(f)
    if n>=62 or len(data)<1.28*rate: continue
    if n==49 and f.stem.startswith("sc"):
        data=data[:int(rate*.95)]
    data=librosa.effects.time_stretch(data,rate=max(1,min(1.95,len(data)/(rate*1.06))))
    data[-2160:]*=np.linspace(1,0,2160)
    enc=lameenc.Encoder()
    enc.set_in_sample_rate(rate)
    enc.set_channels(1)
    enc.set_bit_rate(80)
    enc.set_quality(2)
    f.write_bytes(enc.encode((np.clip(data,-1,1)*32767).astype('<i2').tobytes())+enc.flush())
    print(f.stem,round(len(data)/rate,2))
