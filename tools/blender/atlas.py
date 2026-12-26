# Packs the rendered cards and painted bark into one sheet (2048 x 1024).
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, distance_transform_edt
d, out = sys.argv[1], sys.argv[2]; C=512
A=np.zeros((1024,2048,4),float)
for i,n in enumerate(['pineA','pineB','leafA','leafB']): A[:C,i*C:(i+1)*C]=np.asarray(Image.open(f'{d}/{n}.png'),float)/255
A[C:,3*C:]=np.asarray(Image.open(f'{d}/fern.png'),float)/255
r=np.random.default_rng(4); yy,xx=np.mgrid[0:C,0:C]/C
def wn(cx,cy): g=r.random((cy,cx)); return map_coordinates(g,[yy*cy,xx*cx],order=3,mode='grid-wrap')
def vor(n,sx,sy):
    px,py=r.random(n),r.random(n); d1=np.full((C,C),9.); d2=d1.copy(); idx=np.zeros((C,C),int); w=(wn(6,6)-.5)*.06
    for i in range(n):
        q=np.hypot(((xx+w-px[i]+.5)%1-.5)*sx,((yy-py[i]+.5)%1-.5)*sy); m=q<d1; d2=np.where(m,d1,np.minimum(d2,q)); idx[m]=i; d1=np.where(m,q,d1)
    return idx,d2-d1
def lit(h,k): h=gaussian_filter(h,1.4,mode='wrap'); return ((np.roll(h,-2,1)-np.roll(h,2,1))+(np.roll(h,-2,0)-np.roll(h,2,0)))*k
def col(*c): return np.array(c)/255
idx,e=vor(110,2.6,.8); h=np.clip(e/.09,0,1); t=(r.random(110)[idx]*.5+wn(40,10)*.5)[...,None]
bark=(col(74,54,42)*(1-t)+col(146,112,86)*t)*(.32+.68*h)[...,None]+lit(h,.35)[...,None]
b=(.80+.14*wn(5,24)+.06*wn(60,60))[...,None]*col(238,230,214)
for _ in range(64):
    x,y,w,hh=r.random(),r.random(),r.uniform(.03,.17),r.uniform(.003,.012); m=np.exp(-(((xx-x+.5)%1-.5)/w)**4-(((yy-y+.5)%1-.5)/hh)**2)[...,None]; b=b*(1-m*.85)+col(52,42,38)*m*.85
idx,e=vor(260,1,1); mt=(r.random(260)[idx]*.35+wn(50,50)*.45+wn(8,8)*.2)[...,None]; hm=np.clip(e/.03,0,1)
moss=(col(46,66,22)*(1-mt)+col(142,158,62)*mt)*(.62+.38*hm)[...,None]+lit(hm,.12)[...,None]
for i,t in enumerate([bark,b,moss]): A[C:,i*C:(i+1)*C,:3]=t; A[C:,i*C:(i+1)*C,3]=1
A[2:26,2*C+2:2*C+26]=1                                             # plain white, for parts coloured per vertex
A[...,:3]=np.clip(A[...,:3],0,1)
for i in range(8):                                                 # bleed colour under the cut-outs so edges never go dark
    y,x=(i//4)*C,(i%4)*C; c=A[y:y+C,x:x+C]; s=c[...,3]>.6
    if s.all(): continue
    ix=distance_transform_edt(~s,return_distances=False,return_indices=True); c[...,:3]=c[...,:3][ix[0],ix[1]]
Image.fromarray((A*255).astype(np.uint8)).save(out,'WEBP',quality=84,alpha_quality=90,exact=True,method=6)
