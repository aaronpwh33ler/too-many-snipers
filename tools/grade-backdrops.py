import sys; from PIL import Image, ImageFilter, ImageChops; import numpy as np
T={'canyon':((.62,.78,.95),(1.12,.98,.78)),'foundry':((.72,.74,.86),(1.2,.92,.68)),'rooftops':((.66,.76,.94),(1.18,.95,.74)),'quarry':((.7,.72,.84),(1.2,.96,.72))}
out=sys.argv[1]
for m,(sh,hi) in T.items():
    im=Image.open(f'bd_{m}_0.png').convert('RGB').resize((1920,1080),Image.LANCZOS); im=im.filter(ImageFilter.GaussianBlur(1.6))  # behind the hero, so slightly out of focus
    a=np.asarray(im).astype(np.float32)/255; y=(a*[.3,.59,.11]).sum(-1,keepdims=True)
    a=y+(a-y)*.62; a=a**1.28*.86                       # calmer colour, later in the day
    k=np.clip(y*1.5,0,1); a=a*(np.array(sh)*(1-k)+np.array(hi)*k)
    H,W=a.shape[:2]; v=np.linspace(0,1,H)[:,None,None]; u=np.linspace(0,1,W)[None,:,None]
    haze=np.exp(-((v-.36)/.16)**2)*.2; a=a*(1-haze)+np.array(hi)*.62*haze  # mist in the valley
    sun=np.exp(-(((u-.62)/.42)**2+((v-.2)/.4)**2))*.17; a=1-(1-a)*(1-sun*np.array([1,.78,.5]))
    a*=1-.42*np.clip(np.hypot((u-.55)*1.15,(v-.45)*1.1)-.32,0,1)**1.2*1.6
    Image.fromarray((np.clip(a,0,1)*255).astype(np.uint8)).save(f'{out}/{m}.jpg',quality=80,optimize=True,progressive=True)
