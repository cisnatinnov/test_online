from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'output' / 'pdf'
OUT.mkdir(parents=True, exist_ok=True)
for name, file in [('Body','segoeui.ttf'),('Bold','segoeuib.ttf'),('Light','segoeuil.ttf')]:
    pdfmetrics.registerFont(TTFont(name, 'C:/Windows/Fonts/' + file))
W,H=595.28,841.89
INK='#10272C'; MUTED='#52676C'; MINT='#52D8B9'; PAPER='#F5F7F3'; RULE='#D9E3DE'
c=canvas.Canvas(str(OUT/'PEAS-Portfolio.pdf'),pagesize=(W,H))
c.setTitle('PEAS | Featured Project Portfolio')
c.setAuthor('PEAS Portfolio')

def rect(x,y,w,h,color):
    c.setFillColor(HexColor(color)); c.rect(x,H-y-h,w,h,fill=1,stroke=0)
def line(x,y,x2,y2,color=RULE):
    c.setStrokeColor(HexColor(color)); c.setLineWidth(.6); c.line(x,H-y,x2,H-y2)
def text(s,x,y,size=11,font='Body',color=INK):
    c.setFont(font,size); c.setFillColor(HexColor(color)); c.drawString(x,H-y-size,s)
def para(s,x,y,w,size=11,color=INK,leading=None,font='Body'):
    p=Paragraph(s,ParagraphStyle('p',fontName=font,fontSize=size,leading=leading or size*1.5,textColor=HexColor(color)))
    _,h=p.wrap(w,800)
    p.drawOn(c,x,H-y-h)
    return h
def base(n,label):
    rect(0,0,W,H,PAPER)
    text('PEAS / PROJECT PORTFOLIO',40,27,8,'Bold')
    text(label,348,27,8,'Body',MUTED)
    line(40,52,W-40,52)
    line(40,791,W-40,791)
    text('PERSONAL EVERYDAY ASSISTANT SYSTEM',40,804,7,'Body',MUTED)
    text(f'{n:02d} / 04',516,804,8,'Bold')
def title(kicker,heading,sub):
    text(kicker,40,78,9,'Bold',MUTED)
    text(heading,40,104,31,'Light')
    para(sub,40,153,510,11,MUTED)
def card(x,y,w,num,heading,body):
    text(num,x,y,9,'Bold',MUTED)
    text(heading,x,y+22,15,'Bold')
    return para(body,x,y+49,w,10.5,MUTED)
def image(path,x,y,w):
    from PIL import Image
    im=Image.open(path); h=w*im.height/im.width
    c.drawImage(str(path),x,H-y-h,w,h,mask='auto')
    return h

base(1,'FEATURED PROJECT / 2026')
text('Full Stack Developer',40,80,13,'Bold',MUTED)
text('Everyday tools.',40,115,44,'Light')
text('One connected space.',40,169,38,'Light')
para('PEAS brings personal health, finances, estate operations, conversations, a library, and an AI assistant into a shared workspace.',40,237,475,13,MUTED)
image(ROOT/'artifacts/peas-home.png',40,319,515)
text('PRODUCT INTERFACE / PUBLIC HOME',40,620,8,'Bold',MUTED)
para('<link href="https://github.com/cisnatinnov/test_online" color="#10272C">GitHub / github.com/cisnatinnov/test_online</link>',40,634,515,8)
line(40,649,555,649)
for x,big,small in [(40,'07','Connected modules'),(215,'05','Interface languages'),(390,'PWA','Installable frontend')]:
    text(big,x,671,29,'Light'); text(small,x,711,10,'Body',MUTED)
text('Vue 3  /  Node.js  /  Express  /  PostgreSQL  /  Socket.IO',40,755,9,'Bold')
c.showPage()

base(2,'PRODUCT / WORKFLOWS')
title('01 / THE PRODUCT','A practical everyday hub.','A consistent navigation system connects distinct tools while keeping user access and ownership central to each workflow.')
cards=[
('01','Health tracking','Record BMI, blood sugar, and vital signs. Review historical readings, trends, and application-generated risk flags.'),
('02','Personal finance','Track expenses and savings, compare categories and trends, and export daily, weekly, or monthly PDF reports.'),
('03','Estate planning','Map trees on an estate grid, inspect height statistics, and calculate drone paths with distance limits.'),
('04','Real-time chat','Use direct and group rooms with presence and typing indicators. Reconnection restores room subscriptions.'),
('05','Library operations','Search the catalogue, borrow and return books, and manage stock, due dates, overdue tolerance, and fines.'),
('06','AI and learning tools','Stream assistant replies with Stop and New chat controls; explore utilities including an equation grapher.')]
for i,(num,h,b) in enumerate(cards):
    x=40+(i%2)*270; y=226+(i//2)*159
    line(x,y,x+244,y)
    card(x,y+15,244,num,h,b)
rect(40,719,515,47,'#E4EDE7')
para('<b>Shared experience:</b> responsive navigation, five languages, and an installable app shell with cached static assets.',54,729,487,9.5,MUTED)
c.showPage()

base(3,'ENGINEERING / ARCHITECTURE')
title('02 / THE SYSTEM','Connected by design.','A Vue client, an Express API, and relational persistence support the core product. Real-time messaging and streamed AI sit alongside the REST workflows.')
layers=[(219,'CLIENT','Vue 3 + Vite','Pinia state / Vue Router / Vue I18n / PWA'),(314,'APPLICATION','Node.js + Express','REST endpoints / JWT + 2FA / validation / Socket.IO'),(409,'PERSISTENCE','Sequelize + PostgreSQL','Users / health records / finances / estates / books / chat')]
for y,k,h,b in layers:
    rect(40,y,515,76,'#E5EDE7');text(k,55,y+13,8,'Bold',MUTED);text(h,169,y+11,15,'Bold');text(b,169,y+38,9,'Body',MUTED)
    if y<409: line(297,y+76,297,y+95,INK)
card(40,518,244,'A','Access boundaries','Authenticated routes and role checks protect workflows. Record queries scope non-admin users to their own data.')
card(310,518,244,'B','Data integrity','Transactions protect record transitions and library operations. Validation rejects invalid financial amounts and estate coordinates.')
line(40,669,555,669)
text('AI INTEGRATION',40,688,9,'Bold',MUTED)
para('The server holds provider credentials and forwards streamed replies to the client. Stop cancels the request. Conversation context stays within the active session; app records are not automatically included.',40,713,515,10.5,MUTED)
c.showPage()

base(4,'CRAFT / EVIDENCE')
title('03 / ENGINEERING QUALITY','Built beyond the happy path.','Implementation details demonstrate attention to session behavior, asynchronous delivery, privacy, and usability across the application.')
card(40,215,245,'01','Resilient sessions','Session expiry triggers logout. Cross-tab storage events synchronize sign-out, and corrupted persisted auth state is handled safely.')
card(310,215,245,'02','Reliable messaging','Duplicate delivery is ignored. Room changes guard against delayed responses, and unsent disconnected input is preserved.')
image(ROOT/'artifacts/readable-graph.png',40,377,260)
text('LEARNING TOOL / EQUATION GRAPHER',40,530,7,'Bold',MUTED)
text('A cohesive interface',325,377,16,'Bold')
para('Graphite surfaces, mint accents, readable graph labels, keyboard focus styling, and reduced-motion support give the varied modules a common visual language.',325,410,230,10.5,MUTED)
line(40,565,555,565)
text('VERIFICATION',40,585,9,'Bold',MUTED)
para('Automated checks cover backend API flows and frontend behavior, including authorization, borrowing, validation, chat, and AI streaming edge cases.',40,611,515,10.5,MUTED)
para('113 backend checks passed in the current environment.',40,660,515,11,INK,font='Bold')
para('Verification limits: local socket restrictions blocked API tests; temporary-file permissions blocked frontend tests. Integration tests use SQLite and AI tests use mocked replies. Live provider delivery and production load are not verified.',40,699,515,9,MUTED)
text('Prepared from the project source and existing UI captures / 01 November 2026',40,759,8,'Body',MUTED)
c.save()
print(OUT/'PEAS-Portfolio.pdf')
