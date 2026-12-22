from PIL import Image, ImageDraw
import random
random.seed(3); S=8192; im=Image.new('RGB',(S,S),(150,150,148)); d=ImageDraw.Draw(im)
px=S/64; py=S/2/100
for f in range(0,30):
    y=S/2-(f+1)*3.6*py*0.93
    for c in range(0,20):
        x=c*3.2*px; g=random.randint(40,75); d.rectangle([x+.5*px,y+.8*py,x+2.9*px,y+2.8*py],fill=(g,g+8,g+14))
for i in range(300):
    x=random.random()*S; y=S/2+random.random()*S/2; w=random.randint(60,500); g=random.randint(110,175); d.rectangle([x,y,x+w,y+w*.6],fill=(g,g,g-4))
im.save('test/facade.webp',quality=60)
