"""Offline asset authoring only. No audio or model is fetched by the game."""
import json, subprocess, os, pathlib, time
os.environ.update(HF_HUB_OFFLINE="1",TOKENIZERS_PARALLELISM="false",NUMBA_CACHE_DIR=str(pathlib.Path("output/numba").resolve()))
import torch, numpy as np, lameenc
from qwen_tts import Qwen3TTSModel

torch.manual_seed(817)
model=Qwen3TTSModel.from_pretrained("output/qwen",device_map="cuda:0",dtype=torch.bfloat16,attn_implementation="sdpa")
texts=json.loads(subprocess.check_output(['node','-e','import {names,choices,calls} from "./tiles.js";process.stdout.write(JSON.stringify([...names,...calls,...choices]))']))
out=pathlib.Path("resources/play")
out.mkdir(exist_ok=True,parents=True)
for code,speaker,instruction in [("cn","Vivian","用清晰、自然、轻快的普通话，像打麻将一样简洁报牌。"),("sc","Eric","用四川话自然地打麻将报牌，不要重复。"),("bj","Dylan","用地道的北京话轻快报牌，不要重复。")]:
    todo=[i for i in range(len(texts)) if not (out/f"{code}-{i}.mp3").exists()]
    for at in range(0,len(todo),6):
        ids=todo[at:at+6]
        lines=[texts[i] if texts[i][-1] in "。！" else texts[i]+"。" for i in ids]
        wavs,rate=model.generate_custom_voice(text=lines,language=["Chinese"]*len(ids),speaker=[speaker]*len(ids),instruct=[instruction]*len(ids),max_new_tokens=88 if max(ids)>=len(texts)-6 else 36,do_sample=False,subtalker_dosample=False)
        for idx,wav in zip(ids,wavs):
            signal=np.asarray(wav).flatten()
            active=np.flatnonzero(np.abs(signal)>max(.003,np.max(np.abs(signal))*.025))
            if not len(active):raise RuntimeError("Silent output")
            signal=signal[max(0,active[0]-1400):active[-1]+2200]
            signal*=.81/max(.03,np.max(np.abs(signal)))
            enc=lameenc.Encoder()
            enc.set_in_sample_rate(rate)
            enc.set_channels(1)
            enc.set_bit_rate(80)
            enc.set_quality(2)
            data=enc.encode((signal*32767).astype('<i2').tobytes())+enc.flush()
            (out/f"{code}-{idx}.mp3").write_bytes(data)
            print(code,idx,texts[idx],round(len(signal)/rate,2),len(data),flush=True)
