import bpy
names=['sheet_front.png','sheet_three_quarter.png','sheet_side.png','sheet_back.png']
W,H=600,800
imgs=[bpy.data.images.load(n) for n in names]
o=bpy.data.images.new('o',W*4,H,alpha=False)
px=[0.0]*(W*4*H*4); stride=W*4
P=[list(i.pixels) for i in imgs]
for y in range(H):
    for k,p in enumerate(P):
        s=(y*W*4+k*W)*4
        px[s:s+stride]=p[y*stride:(y+1)*stride]
o.pixels=px; o.filepath_raw='character_sheet.png'; o.file_format='PNG'; o.save()
