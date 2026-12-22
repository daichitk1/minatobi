import sys; from PIL import Image
f=sys.argv[1].split(','); w=int(sys.argv[2]) if len(sys.argv)>2 else 960; h=w*9//16
W=Image.new('RGB',(w*2,h*((len(f)+1)//2)))
for i,t in enumerate(f): W.paste(Image.open(f'shots/{t}.jpg').resize((w,h)),((i%2)*w,(i//2)*h))
W.save('shots/sheet.jpg',quality=88)
