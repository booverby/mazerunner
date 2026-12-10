import bpy
names=['before.png','after.png','after_f0.png','after_f1.png','after_f2.png','after_f3.png']
W=700
def row(ns,out):
    imgs=[bpy.data.images.load(n) for n in ns]
    o=bpy.data.images.new(out,W*len(ns),W,alpha=False)
    px=[0.0]*(W*len(ns)*W*4)
    P=[list(i.pixels) for i in imgs]
    stride=W*4
    for y in range(W):
        for k,p in enumerate(P):
            px[(y*W*len(ns)+k*W)*4:(y*W*len(ns)+k*W)*4+stride]=p[y*stride:(y+1)*stride]
    o.pixels=px; o.filepath_raw=out; o.file_format='PNG'; o.save()
row(names[:2],'before_vs_after.png')
row(['after_f0.png','after_f1.png','after_f2.png','after_f3.png'],'after_frames.png')
