# Builds the nature models from the card sheet: near and far versions, plain meshes.
import bpy, sys, math, random
from mathutils import Vector, Matrix
out=sys.argv[1]; Z=Vector((0,0,1))
class M:
    def __init__(s): s.v=[];s.n=[];s.c=[];s.u=[];s.f=[]
    def vert(s,p,n,c,uv): s.v.append(p); s.n.append(n.normalized()); s.c.append((*c,1)); s.u.append(uv); return len(s.v)-1
    def make(s,name):
        me=bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in s.v],[],s.f); me.update()
        a=me.color_attributes.new('Col','FLOAT_COLOR','POINT'); 
        for i,c in enumerate(s.c): a.data[i].color=c
        u=me.uv_layers.new(name='UV')
        for l in me.loops: u.data[l.index].uv=s.u[l.vertex_index]
        me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); me.normals_split_custom_set_from_vertices([tuple(n) for n in s.n])
        o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o)
        return sum(len(p.vertices)-2 for p in me.polygons)
def cell(k,u,v): return ((k%4+.006+u*.988)/4, (1-k//4+.006+v*.988)/2)   # v up
BARK,BIRCH,MOSS,FERN=4,5,6,7; WHITE=((2*512+14)/2048,1-14/1024)
def card(m,k,p,d,up,L,W,crop,droop,fold,segs,cin,cout,ctr,bias,vtop=1.):
    """A bent leaf card from p along d. crop: used half width of the cell."""
    s=d.cross(up).normalized(); u=s.cross(d).normalized(); rows=[]
    for i in range(segs+1):
        t=i/segs; q=p+d*L*t-Z*droop*L*t*t; col=tuple(cin[j]+(cout[j]-cin[j])*t for j in range(3)); r=[]
        for x in ((-1,0,1) if fold else (-1,1)):
            w=q+s*W*x-u*fold*W*abs(x); r.append(m.vert(w,(w-ctr).normalized()*bias+u*(1-bias)+Z*.25,col,cell(k,.5+x*crop,.02+t*(vtop-.02))))
        rows.append(r)
    for a,b in zip(rows,rows[1:]):
        for j in range(len(a)-1): m.f.append((a[j],a[j+1],b[j+1],b[j]))
def tube(m,k,pts,rad,sides,col,vs,ring_noise=None,around=1):   # around: times the bark repeats round the trunk
    prev=None
    for i,(p,r) in enumerate(zip(pts,rad)):
        d=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized(); s=d.cross(Vector((.13,.99,.05))).normalized(); w=s.cross(d); ring=[]
        for j in range(sides+1):
            a=j/sides*math.tau; n=s*math.cos(a)+w*math.sin(a); rr=r*(ring_noise(i,j%sides) if ring_noise else 1); v=vs*i; v=abs((v+1)%2-1)
            c=col(p+n*rr,n) if callable(col) else col; ring.append(m.vert(p+n*rr,n,c,WHITE if k<0 else cell(k,abs((j/sides*around+1)%2-1) if around>1 else j/sides,v)))
        if prev:
            for j in range(sides): m.f.append((prev[j],prev[j+1],ring[j+1],ring[j]))
        prev=ring
def pine(lo):
    R=random.Random(7); m=M(); H=10.; 
    P=[Vector((.10*math.sin(z*.5),.08*math.cos(z*.7),z)) for z in ((0,.35,3,6.5,9.4) if not lo else (0,3,9.4))]; tube(m,BARK,P,(.42,.27,.21,.11,.03) if not lo else (.36,.21,.03),8 if not lo else 5,(.95,.9,.85),.9)
    zs=((1.7,1.75),(4.4,1.15),(7.2,.55),(9.0,.02)) if not lo else ((1.8,1.7),(9.0,.02))    # dark heart, so the tree reads as solid where it blocks sight
    tube(m,-1,[Vector((0,0,z)) for z,_ in zs],[r*(.60 if not lo else .78) for _,r in zs],7 if not lo else 5,(.030,.060,.026) if not lo else (.075,.125,.052),.5)
    W=13 if not lo else 8
    for i in range(W):
        t=i/(W-1); z=1.75+t*7.35; rad=2.75*(1-t)**.82+.42; n=round((9 if not lo else 6)*(1-t)+(4 if not lo else 3)); off=R.random()*6.28
        for k in range(n):
            a=off+(k+R.uniform(-.18,.18))/n*math.tau; pit=.10+.50*t-R.uniform(0,.12); d=Vector((math.cos(a)*math.cos(pit),math.sin(a)*math.cos(pit),math.sin(pit))); L=rad*R.uniform(.84,1.12)
            z0=z+R.uniform(-.2,.2); g=.55+.35*t; tone=R.uniform(.85,1.12); cin=(.42*g,.46*g,.44*g); cout=(1.18*tone,1.14*tone,.88*tone)
            card(m,R.randrange(2),Vector((0,0,z0)),d,Z,L,L*.44 if not lo else L*.80,.36,.40-.12*t,.42,2 if not lo else 1,cin,cout,Vector((0,0,z0-1.6)),.55)
            if not lo and k%2==0:   # hanging spray under the branch fills the side view
                e=Vector((math.cos(a+.3),math.sin(a+.3),-.25)).normalized(); card(m,R.randrange(2),Vector((0,0,z0-.15)),e,(Z.cross(e)+Z*.35).normalized(),L*.86,L*.34,.36,.22,0,1,(.34*g,.40*g,.38*g),(.86*tone,.88*tone,.74*tone),Vector((0,0,z0-1.6)),.8)
    for k in range(3 if not lo else 2): a=k*math.pi/(3 if not lo else 2); card(m,k%2,Vector((0,0,8.5)),Z,Vector((math.cos(a),math.sin(a),0)),1.9,.30,.30,0,0,1,(.7,.7,.62),(1.25,1.2,.92),Vector((0,0,7.5)),.8)
    return m
def broad(lo):
    R=random.Random(11); m=M(); base=[(0,0,0,.30),(.05,.02,.35,.2),(-.08,.06,1.3,.16),(.06,.0,2.5,.12)]
    tube(m,BIRCH,[Vector(b[:3]) for b in base],[b[3] for b in base],8 if not lo else 5,lambda p,n:(1,1,1) if p.z>.4 else (.62,.6,.55),.8)
    lobes=[(0,0,4.0,1.25),(1.15,.3,3.15,1.05),(-1.0,.65,3.3,1.08),(-.4,-1.15,3.1,1.05),(.65,-.85,3.7,.95),(.3,1.1,3.65,.95)]
    for x,y,z,r in lobes:
        if z>3.02 and not lo: a=Vector((0,0,1.7+R.random()*.6)); b=Vector((x,y,z)); tube(m,BIRCH,[a,(a+b)/2+Vector((0,0,-.12)),b],[.085,.06,.03],5,(.95,.93,.9),.6)
    for x,y,z,r in lobes:
        c=Vector((x,y,z)); q=r*.50   # shaded heart of each clump
        tube(m,-1,[c+Vector((0,0,k*q)) for k in ((-.95,-.4,.4,.95) if not lo else (-.95,0,.95))],[q*k for k in ((.2,.92,.92,.2) if not lo else (.2,1,.2))],6 if not lo else 5,(.40,.20,.035),.5)
        n=(20 if z>3.9 else 16) if not lo else 5
        for i in range(n):
            y0=1-1.75*(i+R.random())/n; h=i*2.4+R.random()*.5; s=math.sqrt(max(0,1-y0*y0)); d=Vector((math.cos(h)*s,math.sin(h)*s,y0)); p=c+d*r*.60
            tn=(Vector((R.uniform(-1,1),R.uniform(-1,1),R.uniform(-1,1))).cross(d)).normalized(); e=(d*.34+tn*.9+Z*.3).normalized(); L=r*R.uniform(1.15,1.4)*(1.35 if lo else 1); g=.72+.32*(p.z-2.4)/2.2; w=R.uniform(.86,1.1)
            up=(d-e*d.dot(e)).normalized(); card(m,2+R.randrange(2),p-e*L*.42,e,up,L,L*.47,.46,.10,.30,1 if lo else 2,(.72*g*w,.60*g*w,.55*g*w),(1.12*g*w,1.0*g*w,.92*g*w),Vector((0,0,2.7)),.62,.84)
    return m
def log(lo):
    R=random.Random(5); m=M(); N=9 if not lo else 3; rn=[[R.uniform(.88,1.1) for _ in range(12)] for _ in range(N+1)]
    pts=[Vector((-2.65+5.3*i/N,.05*math.sin(i*1.1),.36+.03*math.sin(i*2))) for i in range(N+1)]; rad=[.40-.012*i for i in range(N+1)]
    tube(m,BARK,pts,rad,12 if not lo else 6,lambda p,n:(2.4,2.2,2.0) if n.z>-.2 else (1.3,1.2,1.1),.34,(lambda i,j:rn[i][j]),4 if not lo else 1)
    for e,sg in ((0,-1),(N,1)):          # rotten, hollow ends
        c=pts[e]; k=[c+Vector((0,math.cos(j/8*math.tau),math.sin(j/8*math.tau)))*rad[e]*.95 for j in range(9)]; o=m.vert(c-Vector((sg*.28,0,0)),Vector((sg,0,0)),(.10,.07,.05),cell(BARK,.5,.5)); ring=[m.vert(q,Vector((sg,0,0)),(1.15,.85,.6),cell(BARK,.5+.4*math.cos(j),.5+.4*math.sin(j))) for j,q in enumerate(k)]
        for j in range(8): m.f.append((o,ring[j],ring[j+1]) if sg>0 else (o,ring[j+1],ring[j]))
    n=N; prev=None                        # moss blanket lying on top, ragged edge
    for i in range(n+1):
        a0,a1=.22+R.random()*.55,math.pi-.22-R.random()*.6; r=[]
        for j in range(6): a=a0+(a1-a0)*j/5; d=Vector((0,math.cos(a),math.sin(a))); lift=.045*math.sin(j/5*math.pi)-.012*(j in(0,5)); r.append(m.vert(pts[i]+d*(rad[i]*1.06+lift),d,(1.15,1.05,.98),cell(MOSS,j/5*.6+.2,abs((i*.45+1)%2-1))))
        if prev:
            for j in range(5): m.f.append((prev[j],prev[j+1],r[j+1],r[j]))
        prev=r
    if lo: return m
    def cap(c,r,h,col,und,ax=Z,half=False):
        s=ax.cross(Vector((.3,.9,.1))).normalized(); w=s.cross(ax); K=8
        for rr,hh,cc,rn2,hn,cn,nz in ((0,h,tuple(min(1,x*1.25) for x in col),.7,h*.62,col,1),(.7,h*.62,col,1,0,tuple(x*.6 for x in col),.6),(1,0,und,.12,h*.12,tuple(x*.5 for x in und),-1)):
            A=[];B=[]
            for j in range(K+1): a=j/K*math.tau; d=s*math.cos(a)+w*math.sin(a); A.append(m.vert(c+d*r*rr+ax*hh,(d*.6+ax*nz),cc,WHITE)); B.append(m.vert(c+d*r*rn2+ax*hn,(d*.8+ax*nz),cn,WHITE))
            for j in range(K): m.f.append((A[j],A[j+1],B[j+1],B[j]))
    for i in range(7):                    # bracket fungus up one side
        x=-1.5+i*.23+R.uniform(-.05,.05); a=.25+R.random()*.7; cap(Vector((x,-.34*math.cos(a)-.02,.36+.36*math.sin(a))),R.uniform(.08,.15),.035,(.72,.42,.16),(.86,.76,.56))
    for i in range(9):                    # brown mushrooms at the foot and on top
        x=R.uniform(.5,1.9); y,z=(R.uniform(.28,.40),.0) if i<6 else (R.uniform(-.1,.12),.74); h=R.uniform(.13,.24); tube(m,BIRCH,[Vector((x,y,z)),Vector((x+.01,y,z+h))],[.022,.016],5,(.95,.88,.75),.3); cap(Vector((x+.01,y,z+h-.015)),R.uniform(.05,.09),.06,(.42,.20,.08),(.80,.66,.46))
    return m
for name,fn in (('pine',pine),('cityTree',broad),('log',log)):
    bpy.ops.wm.read_factory_settings(use_empty=True); a=fn(False).make('near'); b=fn(True).make('far')
    bpy.ops.export_scene.gltf(filepath=f'{out}/{name}.glb',export_format='GLB',export_materials='NONE',export_vertex_color='ACTIVE',export_all_vertex_colors=False,export_active_vertex_color_when_no_material=True,export_yup=True)
    print('MODEL',name,'near',a,'far',b,'triangles')
