# Renders the leaf and needle cards from real modelled sprays (Cycles, straight down).
import bpy, sys, math, random
from mathutils import Vector, Matrix
out, what = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
def mat(name, col, rough=.7, vary=.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; b = n['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    at = n.new('ShaderNodeAttribute'); at.attribute_name = 'Col'; l.new(at.outputs['Color'], b.inputs['Base Color'])
    return m
class M:
    def __init__(s): s.v=[]; s.f=[]; s.c=[]
    def add(s, vs, fs, cs):
        o=len(s.v); s.v+=vs; s.f+=[tuple(i+o for i in f) for f in fs]; s.c+=cs
    def make(s):
        me=bpy.data.meshes.new('m'); me.from_pydata([tuple(v) for v in s.v],[],s.f); a=me.color_attributes.new('Col','FLOAT_COLOR','POINT')
        for i,c in enumerate(s.c): a.data[i].color=(*c,1)
        me.materials.append(mat('a',(1,1,1))); o=bpy.data.objects.new('m',me); sc.collection.objects.link(o); return o
R = random.Random({'pineA':3,'pineB':8,'leafA':5,'leafB':12,'fern':4}[what]); m=M()
def mix(a,b,t): return tuple(a[i]+(b[i]-a[i])*t for i in range(3))
def stem(a,b,r0,r1,c):
    d=(b-a).normalized(); s=d.cross(Vector((0,0,1))).normalized(); u=s.cross(d); vs=[]
    for p,r in ((a,r0),(b,r1)): vs+=[p+(s*math.cos(k*1.2566)+u*math.sin(k*1.2566))*r for k in range(5)]
    m.add(vs,[(k,(k+1)%5,5+(k+1)%5,5+k) for k in range(5)],[c]*10)
def blade(p,d,L,w,c0,c1,up=Vector((0,0,1)),fold=.25,n=4,droop=.0,shape=lambda t:math.sin(math.pi*min(1,t*.92+.06))**.8):
    s=d.cross(up).normalized(); u=s.cross(d).normalized(); vs=[];cs=[];fs=[]
    for i in range(n+1):
        t=i/n; q=p+d*L*t-u*droop*L*t*t; h=w*shape(t); vs+=[q-s*h+u*h*fold,q,q+s*h+u*h*fold]; c=mix(c0,c1,t); cs+=[c,mix(c,(0.02,0.03,0.01),.22),mix(c,(.9,.95,.5),.10)]
    for i in range(n): o=i*3; fs+=[(o,o+1,o+4,o+3),(o+1,o+2,o+5,o+4)]
    m.add(vs,fs,cs)
def twig(a,b,r,dens,L,dark,light):
    stem(a,b,r,r*.4,(.12,.07,.035)); d=(b-a); ln=d.length; d.normalize(); s=d.cross(Vector((0,0,1))).normalized(); n=int(ln*dens)
    for i in range(n):
        t=(i+R.random())/n; ph=R.uniform(-1.7,1.7); side=s*math.sin(ph)+Vector((0,0,1))*math.cos(ph)*.75
        nd=(d*R.uniform(.55,.95)+side).normalized(); k=R.random(); tip=t**2*.55
        blade(a+(b-a)*t,nd,L*R.uniform(.75,1.15)*(1-.25*t),L*.05,mix(dark,light,k*.35+tip*.5),mix(dark,light,.35+k*.4+tip*.5),n=2,fold=0,droop=.08)
    for i in range(10):
        nd=(d+Vector((R.uniform(-.5,.5),R.uniform(-.5,.5),R.uniform(0,.5)))).normalized(); blade(b,nd,L*.8,L*.05,mix(dark,light,.6),light,n=2,fold=0)
if what.startswith('pine'):
    dark,light=(.018,.060,.022),(.115,.235,.050); a=Vector((0,-.96,0)); b=Vector((.03,.80,.05)); twig(a,b,.022,150,.135,dark,light)
    N=9 if what=='pineA' else 11
    for i in range(N):
        t=.10+.80*i/(N-1); p=a+(b-a)*t
        for sd in (-1,1):
            ln=(.80 if what=='pineA' else .72)*math.sin(math.pi*min(1,.30+t*.62))**.9*R.uniform(.82,1.08); ang=math.radians(R.uniform(48,60)-t*14)
            q=p+Vector((sd*math.sin(ang),math.cos(ang),R.uniform(-.12,.16)))*ln; q.x=max(-.9,min(.9,q.x)); q.y=min(.93,q.y); twig(p,q,.012,170,.125,dark,light)
            if ln>.38:
                for f,s2 in ((.4,1),(.62,-1)):
                    p2=p+(q-p)*f; e=(q-p).normalized(); e=Matrix.Rotation(s2*sd*.72,3,'Z')@e; q2=p2+e*ln*.34; q2.x=max(-.93,min(.93,q2.x)); twig(p2,q2,.007,170,.11,dark,light)
elif what.startswith('leaf'):
    def leaf(p,ang,L,z,c):
        tilt=Vector((R.uniform(-.45,.45),R.uniform(-.45,.45),1)).normalized(); d=Vector((math.sin(ang),math.cos(ang),R.uniform(-.25,.35))).normalized()
        blade(p+Vector((0,0,z)),d,L,L*.36,mix(c,(.25,.05,.01),.25),c,up=tilt,fold=.28,n=7,droop=.18,shape=lambda t:(math.sin(math.pi*t**.78)**.75)*(1+.07*math.sin(t*44)))
    pal=[(.78,.40,.035),(.86,.52,.05),(.70,.26,.025),(.90,.62,.10),(.55,.42,.05)] ; tips=[]
    a=Vector((0,-.95,-.1)); 
    def grow(p,ang,ln,r,dep):
        q=p+Vector((math.sin(ang),math.cos(ang),0))*ln; stem(p,q,r,r*.6,(.14,.09,.06)); 
        for i in range(3 if dep else 2): tips.append((p+(q-p)*R.uniform(.35,1.),ang+R.uniform(-1.6,1.6)))
        tips.append((q,ang))
        if dep:
            for k in ((-.75,.72),(.0,.8),(.75,.72)) if dep>1 else ((-.65,.75),(.6,.75)): grow(q,ang+k[0]+R.uniform(-.15,.15),ln*k[1],r*.6,dep-1)
    grow(a,0,.50,.022,3); 
    for p,an in tips:
        for k in range(2):
            L=R.uniform(.17,.25); pp=Vector((max(-.72,min(.72,p.x)),max(-.8,min(.70,p.y)),0)); leaf(pp,an+R.uniform(-1.1,1.1),L,R.uniform(0,.28),mix(R.choice(pal),R.choice(pal),R.random()))
else:
    a=Vector((0,-.97,0)); b=Vector((.04,.92,.1)); stem(a,b,.018,.006,(.10,.13,.03)); N=19
    for i in range(N):
        t=.10+.88*i/(N-1); p=a+(b-a)*t; ln=.62*math.sin(math.pi*min(1,.24+t*.74))**.85+.05
        for sd in (-1,1):
            ang=1.25-t*.5; d=Vector((sd*math.sin(ang),math.cos(ang),.10)).normalized(); cc=mix((.07,.19,.03),(.20,.33,.06),R.random()*.5+t*.4)
            blade(p,d,ln,.058*(1-t*.35),(.04,.11,.02),cc,n=12,fold=.35,droop=.12,shape=lambda q:(1-q)**.6*(.72+.28*abs(math.sin(q*30))))
m.make()
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.75,.85,1,1); w.node_tree.nodes['Background'].inputs[1].default_value=1.15
s=bpy.data.lights.new('s','SUN'); s.energy=2.6; s.angle=.35; s.color=(1,.94,.82); so=bpy.data.objects.new('s',s); so.rotation_euler=(-.55,-.45,0); sc.collection.objects.link(so)
c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.ortho_scale=2; co=bpy.data.objects.new('c',c); co.location=(0,0,5); sc.collection.objects.link(co); sc.camera=co
sc.render.engine='CYCLES'; sc.cycles.samples=48; sc.cycles.use_denoising=False; sc.cycles.max_bounces=3; sc.render.threads_mode='FIXED'; sc.render.threads=4
sc.render.film_transparent=True; sc.render.resolution_x=sc.render.resolution_y=512; sc.view_settings.view_transform='Standard'
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA'; sc.render.filepath=out+'/'+what+'.png'; bpy.ops.render.render(write_still=True)
